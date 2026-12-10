import {
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SafeUser } from '@app/users/types/safe-user.type';
import { GraphError } from './graph-api.service';
import { FOLLOW_UP_MESSAGES } from './lead-follow-up.constants';
import { LeadFollowUpService } from './lead-follow-up.service';

const NOW = new Date('2026-11-20T12:00:00.000Z');
const admin = {
  id: 'admin-1',
  roles: ['ADMIN'],
  clientId: null,
} as never as SafeUser;
const owner = {
  id: 'owner-1',
  roles: ['CLIENT'],
  clientId: 'client-1',
} as never as SafeUser;
const query = {
  page: 2,
  limit: 20,
  orderBy: 'lastMessageAt' as const,
  orderDir: 'asc' as const,
};
const chat = {
  id: 'chat-1',
  clientId: 'client-1',
  platform: 'FACEBOOK',
  senderId: 'customer-1',
  receiverId: 'page-1',
};
const exchange = (over: Record<string, unknown> = {}) => ({
  id: 'exchange-1',
  message: 'how much is it?',
  reply: 'it is 100',
  answered: true,
  isLeadRecovery: false,
  createdAt: new Date('2026-11-18T12:00:00.000Z'), // two days ago
  ...over,
});

describe('LeadFollowUpService', () => {
  let leads: { findFollowUpCandidates: jest.Mock };
  let conversations: {
    findOne: jest.Mock;
    findLastMessagesByIdForWorkflow: jest.Mock;
    createLeadRecoveryReply: jest.Mock;
  };
  let clients: { getGraphToken: jest.Mock };
  let graph: { host: jest.Mock; post: jest.Mock };
  let service: LeadFollowUpService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    leads = {
      findFollowUpCandidates: jest
        .fn()
        .mockResolvedValue({ rows: [], total: 0 }),
    };
    conversations = {
      findOne: jest.fn().mockResolvedValue(chat),
      findLastMessagesByIdForWorkflow: jest
        .fn()
        .mockResolvedValue([exchange()]),
      createLeadRecoveryReply: jest
        .fn()
        .mockResolvedValue({ id: 'exchange-2', isLeadRecovery: true }),
    };
    clients = {
      getGraphToken: jest
        .fn()
        .mockResolvedValue({ token: 'page-token', api: 'facebook' }),
    };
    graph = {
      host: jest.fn((api: string) => `https://graph.${api}.test`),
      post: jest.fn().mockResolvedValue(undefined),
    };
    service = new LeadFollowUpService(
      leads as never,
      conversations as never,
      clients as never,
      graph as never,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  describe('list', () => {
    it('reads chats silent for 24 hours to 7 days (less 1 hour), one page at a time', async () => {
      await service.list(query, admin, NOW);

      expect(leads.findFollowUpCandidates).toHaveBeenCalledWith(
        {
          oldest: new Date('2026-11-13T13:00:00.000Z'),
          newest: new Date('2026-11-19T12:00:00.000Z'),
        },
        { clientId: undefined, skip: 20, take: 20, orderDir: 'asc' },
      );
    });

    it('maps each candidate with its deadline and a suggestion from the list', async () => {
      const lastMessageAt = new Date('2026-11-18T12:00:00.000Z');
      leads.findFollowUpCandidates.mockResolvedValue({
        rows: [
          {
            leadId: 'lead-1',
            clientId: 'client-1',
            platform: 'FACEBOOK',
            accountId: 'page-1',
            senderId: 'customer-1',
            chatId: 'chat-1',
            exchangeId: 'exchange-1',
            lastMessageAt,
          },
        ],
        total: 21,
      });

      const page = await service.list(query, admin, NOW);

      expect(page.meta).toEqual({
        total: 21,
        page: 2,
        limit: 20,
        totalPages: 2,
      });
      expect(page.data[0]).toEqual({
        chatId: 'chat-1',
        leadId: 'lead-1',
        clientId: 'client-1',
        platform: 'FACEBOOK',
        accountId: 'page-1',
        senderId: 'customer-1',
        lastMessageAt,
        sendableUntil: new Date('2026-11-25T11:00:00.000Z'),
        suggestedMessage: expect.any(String) as unknown,
      });
      expect(FOLLOW_UP_MESSAGES).toContain(page.data[0].suggestedMessage);
    });

    it('lets an admin filter by client', async () => {
      await service.list({ ...query, clientId: 'client-9' }, admin, NOW);
      expect(leads.findFollowUpCandidates).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ clientId: 'client-9' }),
      );
    });

    it('scopes a CLIENT user to their own client, whatever they ask for', async () => {
      await service.list({ ...query, clientId: 'client-9' }, owner, NOW);
      expect(leads.findFollowUpCandidates).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ clientId: 'client-1' }),
      );
    });

    it('refuses a CLIENT user with no client', async () => {
      const orphan = { ...owner, clientId: null } as never as SafeUser;
      await expect(service.list(query, orphan, NOW)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(leads.findFollowUpCandidates).not.toHaveBeenCalled();
    });
  });

  describe('send', () => {
    it('sends one HUMAN_AGENT message and stores it as a follow-up', async () => {
      await expect(
        service.send('chat-1', 'still interested?', owner, NOW),
      ).resolves.toEqual({ id: 'exchange-2', isLeadRecovery: true });

      expect(conversations.findOne).toHaveBeenCalledWith('chat-1', owner);
      expect(
        conversations.findLastMessagesByIdForWorkflow,
      ).toHaveBeenCalledWith('customer-1', 'page-1', 'facebook');
      expect(clients.getGraphToken).toHaveBeenCalledWith(
        'client-1',
        'facebook',
      );
      expect(graph.post).toHaveBeenCalledTimes(1);
      expect(graph.post).toHaveBeenCalledWith(
        'https://graph.facebook.test/page-1/messages',
        {
          recipient: { id: 'customer-1' },
          messaging_type: 'MESSAGE_TAG',
          tag: 'HUMAN_AGENT',
          message: { text: 'still interested?' },
        },
        'page-token',
      );
      expect(conversations.createLeadRecoveryReply).toHaveBeenCalledWith({
        chatId: 'chat-1',
        reply: 'still interested?',
      });
    });

    it('uses the host of the token: an Instagram Login token goes to graph.instagram', async () => {
      conversations.findOne.mockResolvedValue({
        ...chat,
        platform: 'INSTAGRAM',
      });
      clients.getGraphToken.mockResolvedValue({
        token: 'ig-token',
        api: 'instagram',
      });

      await service.send('chat-1', 'hi', admin, NOW);

      expect(clients.getGraphToken).toHaveBeenCalledWith(
        'client-1',
        'instagram',
      );
      expect(graph.post).toHaveBeenCalledWith(
        'https://graph.instagram.test/page-1/messages',
        expect.anything(),
        'ig-token',
      );
    });

    it('passes on the 404 or 403 of the scoped chat read, sending nothing', async () => {
      conversations.findOne.mockRejectedValue(
        new NotFoundException('Conversation not found'),
      );
      await expect(
        service.send('chat-9', 'hi', owner, NOW),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(graph.post).not.toHaveBeenCalled();
    });

    const conflictCode = async () => {
      const err = (await service
        .send('chat-1', 'hi', owner, NOW)
        .catch((e: unknown) => e)) as ConflictException;
      expect(err).toBeInstanceOf(ConflictException);
      expect(graph.post).not.toHaveBeenCalled();
      expect(conversations.createLeadRecoveryReply).not.toHaveBeenCalled();
      return (err.getResponse() as { errorCode: string }).errorCode;
    };

    it('refuses a second follow-up before the customer replies', async () => {
      conversations.findLastMessagesByIdForWorkflow.mockResolvedValue([
        exchange(),
        exchange({ id: 'exchange-2', message: '', isLeadRecovery: true }),
      ]);
      await expect(conflictCode()).resolves.toBe('FOLLOW_UP_ALREADY_SENT');
    });

    it('refuses a chat with no exchange', async () => {
      conversations.findLastMessagesByIdForWorkflow.mockResolvedValue([]);
      await expect(conflictCode()).resolves.toBe('FOLLOW_UP_WINDOW_CLOSED');
    });

    it('refuses once the HUMAN_AGENT window has closed', async () => {
      conversations.findLastMessagesByIdForWorkflow.mockResolvedValue([
        exchange({ createdAt: new Date('2026-11-13T12:59:59.999Z') }),
      ]);
      await expect(conflictCode()).resolves.toBe('FOLLOW_UP_WINDOW_CLOSED');
    });

    it('refuses a client with no token', async () => {
      clients.getGraphToken.mockResolvedValue(null);
      await expect(conflictCode()).resolves.toBe('CLIENT_TOKEN_MISSING');
    });

    it("answers 503 when Meta refuses, without Meta's message, and stores nothing", async () => {
      graph.post.mockRejectedValue(
        new GraphError('Graph 400 code=10 sub=2018278: secret detail', false),
      );

      const err = (await service
        .send('chat-1', 'hi', owner, NOW)
        .catch((e: unknown) => e)) as ServiceUnavailableException;

      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.getResponse()).toEqual({
        message: 'The follow-up could not be sent. Try again later',
        errorCode: 'FOLLOW_UP_SEND_FAILED',
      });
      expect(conversations.createLeadRecoveryReply).not.toHaveBeenCalled();
    });
  });
});
