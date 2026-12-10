import { Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ClientsService } from '@app/clients/clients.service';
import { ConversationsService } from '@app/conversations/conversations.service';
import { LeadsService } from '@app/leads/leads.service';
import { LEAD_RECOVERY_LOCK, LEAD_RECOVERY_SENT } from './inbox.constants';
import { N8nDeliveryService } from './n8n-delivery.service';
import { LeadRecoveryService } from './lead-recovery.service';

/** 20 hours after the latest exchange of the default history: inside the 18-22 hour window. */
const NOW = new Date('2026-11-14T12:00:00.000Z');
const LAST_MESSAGE_AT = new Date('2026-11-13T16:00:00.000Z');

const candidate = {
  leadId: 'lead-1',
  clientId: 'client-1',
  platform: 'FACEBOOK' as const,
  accountId: 'page-1',
  senderId: 'customer-1',
  chatId: 'chat-1',
  exchangeId: 'exchange-2',
  lastMessageAt: LAST_MESSAGE_AT,
};

describe('LeadRecoveryService', () => {
  let service: LeadRecoveryService;
  let redis: { set: jest.Mock; eval: jest.Mock };
  let leads: { findRecoveryCandidates: jest.Mock };
  let clients: {
    findChatRouteById: jest.Mock;
    findWorkflowDataFresh: jest.Mock;
  };
  let conversations: { findLastMessagesByIdForWorkflow: jest.Mock };
  let delivery: { send: jest.Mock };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    redis = {
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn().mockResolvedValue(1),
    };
    leads = {
      findRecoveryCandidates: jest.fn().mockResolvedValue([]),
    };
    clients = {
      findChatRouteById: jest.fn().mockResolvedValue({
        clientId: 'client-1',
        chatSubscribed: true,
        chatWorkflowEndpoint: 'chat-shop',
      }),
      findWorkflowDataFresh: jest.fn().mockResolvedValue({
        id: 'client-1',
        chatSubscribed: true,
        chatWorkflowEndpoint: 'chat-shop',
        leadRecoveryEnabled: true,
      }),
    };
    conversations = {
      findLastMessagesByIdForWorkflow: jest.fn().mockResolvedValue([
        {
          id: 'exchange-1',
          message: 'previous question',
          reply: 'previous answer',
          answered: true,
          isLeadRecovery: false,
          createdAt: new Date('2026-11-13T10:00:00.000Z'),
        },
        {
          id: 'exchange-2',
          message: 'latest question',
          reply: 'latest answer',
          answered: true,
          isLeadRecovery: false,
          createdAt: LAST_MESSAGE_AT,
        },
      ]),
    };
    delivery = { send: jest.fn().mockResolvedValue(undefined) };
    service = build(0);
  });

  /** A service whose ConfigService stub holds only LEAD_RECOVERY_SEND_GAP_MS. */
  const build = (gap?: string | number) =>
    new LeadRecoveryService(
      redis as unknown as Redis,
      leads as unknown as LeadsService,
      clients as unknown as ClientsService,
      conversations as unknown as ConversationsService,
      delivery as unknown as N8nDeliveryService,
      { get: jest.fn(() => gap) } as never,
    );

  afterEach(() => jest.restoreAllMocks());

  it('replays the latest exchange of leads whose customer has been silent for 18 to 22 hours', async () => {
    leads.findRecoveryCandidates.mockResolvedValueOnce([candidate]);

    await service.runOnce(NOW);

    expect(redis.set).toHaveBeenCalledWith(
      LEAD_RECOVERY_LOCK,
      expect.any(String),
      'EX',
      7200,
      'NX',
    );
    expect(leads.findRecoveryCandidates).toHaveBeenNthCalledWith(
      1,
      {
        oldest: new Date('2026-11-13T14:00:00.000Z'),
        newest: new Date('2026-11-13T18:00:00.000Z'),
      },
      undefined,
      100,
    );
    expect(clients.findChatRouteById).toHaveBeenCalledWith('client-1');
    expect(clients.findWorkflowDataFresh).toHaveBeenCalledWith('page-1');
    expect(redis.set).toHaveBeenCalledWith(
      `${LEAD_RECOVERY_SENT}exchange-2`,
      '1',
      'EX',
      86400,
      'NX',
    );
    expect(delivery.send).toHaveBeenCalledWith(
      'lead-recovery-lead-1-exchange-2',
      expect.objectContaining({
        kind: 'batch',
        id: 'lead-recovery-lead-1-exchange-2',
        platform: 'facebook',
        accountId: 'page-1',
        senderId: 'customer-1',
        clientId: 'client-1',
        messages: [
          {
            mid: 'exchange-2',
            text: 'latest question',
            timestamp: LAST_MESSAGE_AT.getTime(),
          },
        ],
        latestMessages: [expect.objectContaining({ id: 'exchange-1' })],
        recovery: true,
      }),
    );
    expect(redis.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('DEL', KEYS[1])"),
      1,
      LEAD_RECOVERY_LOCK,
      expect.any(String),
    );
  });

  it('pages on with the last candidate as the cursor', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({
      ...candidate,
      leadId: `lead-${i}`,
    }));
    leads.findRecoveryCandidates
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce([]);

    await service.runOnce(NOW);

    expect(leads.findRecoveryCandidates).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      { leadId: 'lead-99', lastMessageAt: LAST_MESSAGE_AT },
      100,
    );
  });

  it('replays a customer message once: an earlier run already marked it', async () => {
    redis.set.mockImplementation((key: string) =>
      Promise.resolve(key === LEAD_RECOVERY_LOCK ? 'OK' : null),
    );
    leads.findRecoveryCandidates.mockResolvedValueOnce([candidate]);

    await service.runOnce(NOW);

    expect(delivery.send).not.toHaveBeenCalled();
  });

  it('skips a chat whose latest exchange changed since the query', async () => {
    leads.findRecoveryCandidates.mockResolvedValueOnce([
      { ...candidate, exchangeId: 'exchange-1' },
    ]);

    await service.runOnce(NOW);

    expect(delivery.send).not.toHaveBeenCalled();
    expect(redis.set).toHaveBeenCalledTimes(1); // the lock only, no marker
  });

  it('does not send to clients that are not subscribed', async () => {
    clients.findChatRouteById.mockResolvedValue({
      clientId: 'client-1',
      chatSubscribed: false,
      chatWorkflowEndpoint: 'chat-shop',
    });
    leads.findRecoveryCandidates.mockResolvedValueOnce([candidate]);

    await service.runOnce(NOW);

    expect(clients.findWorkflowDataFresh).not.toHaveBeenCalled();
    expect(delivery.send).not.toHaveBeenCalled();
  });

  it('does not send for clients with lead recovery switched off', async () => {
    clients.findWorkflowDataFresh.mockResolvedValue({
      id: 'client-1',
      chatSubscribed: true,
      chatWorkflowEndpoint: 'chat-shop',
      leadRecoveryEnabled: false,
    });
    leads.findRecoveryCandidates.mockResolvedValueOnce([candidate]);

    await service.runOnce(NOW);

    expect(
      conversations.findLastMessagesByIdForWorkflow,
    ).not.toHaveBeenCalled();
    expect(delivery.send).not.toHaveBeenCalled();
  });

  it('does not send another follow-up when the latest exchange is a lead recovery', async () => {
    conversations.findLastMessagesByIdForWorkflow.mockResolvedValue([
      {
        id: 'exchange-1',
        message: 'latest question',
        reply: 'latest answer',
        answered: true,
        isLeadRecovery: false,
        createdAt: new Date('2026-11-13T10:00:00.000Z'),
      },
      {
        id: 'exchange-2',
        message: '',
        reply: 'still interested?',
        answered: true,
        isLeadRecovery: true,
        createdAt: LAST_MESSAGE_AT,
      },
    ]);
    leads.findRecoveryCandidates.mockResolvedValueOnce([candidate]);

    await service.runOnce(NOW);

    expect(delivery.send).not.toHaveBeenCalled();
  });

  it('does not send when the latest exchange is more than 22 hours old', async () => {
    leads.findRecoveryCandidates.mockResolvedValue([candidate]);

    // latest exchange: 2026-11-13T16:00Z. 22 hours later is the last moment to send.
    await service.runOnce(new Date('2026-11-14T14:00:00.000Z'));
    expect(delivery.send).toHaveBeenCalledTimes(1);

    delivery.send.mockClear();
    await service.runOnce(new Date('2026-11-14T14:00:00.001Z'));
    expect(delivery.send).not.toHaveBeenCalled();
  });

  it('skips leads with no stored conversation messages', async () => {
    conversations.findLastMessagesByIdForWorkflow.mockResolvedValue([]);
    leads.findRecoveryCandidates.mockResolvedValueOnce([candidate]);

    await service.runOnce(NOW);

    expect(delivery.send).not.toHaveBeenCalled();
  });

  it('skips the run when another instance owns the distributed lock', async () => {
    redis.set.mockResolvedValue(null);

    await service.runOnce(NOW);

    expect(leads.findRecoveryCandidates).not.toHaveBeenCalled();
    expect(redis.eval).not.toHaveBeenCalled();
  });

  describe('LEAD_RECOVERY_SEND_GAP_MS', () => {
    const second = { ...candidate, leadId: 'lead-2' };

    afterEach(() => jest.useRealTimers());

    it('pauses after each queued replay so n8n does not get every lead at once', async () => {
      jest.useFakeTimers();
      service = build('1000');
      leads.findRecoveryCandidates.mockResolvedValueOnce([candidate, second]);

      const run = service.runOnce(NOW);
      await jest.advanceTimersByTimeAsync(0);
      expect(delivery.send).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(999);
      expect(delivery.send).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(delivery.send).toHaveBeenCalledTimes(2);
      expect(delivery.send).toHaveBeenLastCalledWith(
        'lead-recovery-lead-2-exchange-2',
        expect.anything(),
      );

      await jest.advanceTimersByTimeAsync(1000);
      await run;
    });

    it('stops a run before its next replay on shutdown and releases the lock', async () => {
      jest.useFakeTimers();
      service = build(1000);
      leads.findRecoveryCandidates.mockResolvedValueOnce([candidate, second]);

      const run = service.runOnce(NOW);
      await jest.advanceTimersByTimeAsync(0);
      service.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(1000);
      await run;

      expect(delivery.send).toHaveBeenCalledTimes(1);
      expect(redis.eval).toHaveBeenCalled();
    });

    it('defaults to 2000 ms when unset', async () => {
      jest.useFakeTimers();
      service = build(undefined);
      leads.findRecoveryCandidates.mockResolvedValueOnce([candidate, second]);

      const run = service.runOnce(NOW);
      await jest.advanceTimersByTimeAsync(1999);
      expect(delivery.send).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(delivery.send).toHaveBeenCalledTimes(2);

      await jest.advanceTimersByTimeAsync(2000);
      await run;
    });

    it.each(['-1', '1.5', 'abc', '60001'])('fails at boot for %p', (value) => {
      expect(() => build(value)).toThrow(
        'LEAD_RECOVERY_SEND_GAP_MS must be an integer from 0 to 60000',
      );
    });
  });

  it('schedules a first run after boot and then every hour', async () => {
    jest.useFakeTimers();
    const run = jest.spyOn(service, 'runOnce').mockResolvedValue();
    service.onModuleInit();

    await jest.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(run).toHaveBeenCalledTimes(2);

    service.onModuleDestroy();
    jest.useRealTimers();
  });
});
