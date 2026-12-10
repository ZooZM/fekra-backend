import { INestApplication } from '@nestjs/common';
import request = require('supertest');
import { PrismaService } from '../src/prisma/prisma.service';
import {
  bearer,
  createE2eApp,
  createUser,
  login,
  resetDb,
} from './utils/e2e-app';
import { createChatClient, createClientUser } from './utils/chat-e2e';
import { graphCalls, restoreGraph, stubGraph } from './utils/graph-stub';

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

interface FollowUpPage {
  data: { chatId: string; suggestedMessage: string }[];
  meta: { total: number };
}

describe('Lead follow-ups from the dashboard (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let ownerToken: string;
  let ownChatId: string;
  let otherChatId: string;
  let otherClientId: string;

  const as = (token: string) => ({
    get: (path: string) =>
      request(app.getHttpServer()).get(path).set(bearer(token)),
    post: (path: string) =>
      request(app.getHttpServer()).post(path).set(bearer(token)),
  });

  /** An unfinished lead whose customer last wrote two days ago, with no follow-up since. */
  const silentLead = async (clientId: string, accountId: string) => {
    const senderId = `cust-${accountId}`;
    await prisma.lead.create({
      data: { clientId, platform: 'FACEBOOK', accountId, senderId },
    });
    const chat = await prisma.chat.create({
      data: { clientId, platform: 'FACEBOOK', senderId, receiverId: accountId },
    });
    await prisma.messageReply.create({
      data: {
        chatId: chat.id,
        message: 'how much is it?',
        reply: 'it is 100',
        createdAt: new Date(Date.now() - TWO_DAYS_MS),
      },
    });
    return chat.id;
  };

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await createUser(prisma, 'admin@e2e.test', ['ADMIN']);
    const own = await createChatClient(app, { fbPageId: 'page-follow' });
    const other = await createChatClient(app, { fbPageId: 'page-other' });
    otherClientId = other.id;
    await createClientUser(prisma, 'owner@e2e.test', own.id);
    adminToken = (await login(app, 'admin@e2e.test')).token;
    ownerToken = (await login(app, 'owner@e2e.test')).token;
    ownChatId = await silentLead(own.id, 'page-follow');
    otherChatId = await silentLead(other.id, 'page-other');
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => restoreGraph());

  it('answers 401 without a token', async () => {
    await request(app.getHttpServer()).get('/lead-follow-ups').expect(401);
    await request(app.getHttpServer())
      .post(`/lead-follow-ups/${ownChatId}`)
      .send({ text: 'hi' })
      .expect(401);
  });

  it("shows a CLIENT user only their own client's chats", async () => {
    const res = await as(ownerToken)
      .get(`/lead-follow-ups?clientId=${otherClientId}`)
      .expect(200);
    const ids = (res.body as FollowUpPage).data.map((row) => row.chatId);
    expect(ids).toEqual([ownChatId]);
  });

  it("answers 404 to a CLIENT user sending on another client's chat, and sends nothing", async () => {
    stubGraph(() => ({ status: 200, body: { message_id: 'm-1' } }));
    await as(ownerToken)
      .post(`/lead-follow-ups/${otherChatId}`)
      .send({ text: 'hi' })
      .expect(404);
    expect(graphCalls()).toHaveLength(0);
  });

  it('answers 422 for a bad chat id, an empty text or an unknown key', async () => {
    await as(adminToken)
      .post('/lead-follow-ups/not-a-uuid')
      .send({ text: 'hi' })
      .expect(422);
    await as(adminToken)
      .post(`/lead-follow-ups/${ownChatId}`)
      .send({ text: '   ' })
      .expect(422);
    await as(adminToken)
      .post(`/lead-follow-ups/${ownChatId}`)
      .send({ text: 'hi', tag: 'X' })
      .expect(422);
  });

  it('lists every client for an admin, with a suggestion', async () => {
    const res = await as(adminToken).get('/lead-follow-ups').expect(200);
    const page = res.body as FollowUpPage;
    expect(page.meta.total).toBe(2);
    expect(page.data.map((row) => row.chatId).sort()).toEqual(
      [ownChatId, otherChatId].sort(),
    );
    expect(page.data[0].suggestedMessage).toEqual(expect.any(String));
  });

  it('sends one follow-up, stores it, and then refuses a second one', async () => {
    stubGraph(() => ({ status: 200, body: { message_id: 'm-1' } }));

    await as(ownerToken)
      .post(`/lead-follow-ups/${ownChatId}`)
      .send({ text: 'still interested?' })
      .expect(201);

    expect(
      graphCalls().filter((url) => url.pathname.endsWith('/messages')),
    ).toHaveLength(1);
    const stored = await prisma.messageReply.findFirstOrThrow({
      where: { chatId: ownChatId, isLeadRecovery: true },
    });
    expect(stored).toMatchObject({ message: '', reply: 'still interested?' });

    const again = await as(ownerToken)
      .post(`/lead-follow-ups/${ownChatId}`)
      .send({ text: 'hello?' })
      .expect(409);
    expect((again.body as { errorCode: string }).errorCode).toBe(
      'FOLLOW_UP_ALREADY_SENT',
    );

    const list = await as(ownerToken).get('/lead-follow-ups').expect(200);
    expect((list.body as FollowUpPage).data).toHaveLength(0);
  });
});
