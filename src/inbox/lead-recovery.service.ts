import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { Platform as DbPlatform } from '@app/generated/prisma/client';
import { ClientsService } from '@app/clients/clients.service';
import { ConversationsService } from '@app/conversations/conversations.service';
import { LeadsService } from '@app/leads/leads.service';
import { FollowUpCandidate, FollowUpCursor } from '@app/leads/types/lead.types';
import {
  LEAD_RECOVERY_LOCK,
  LEAD_RECOVERY_SENT,
  REDIS,
} from './inbox.constants';
import { N8nDeliveryService } from './n8n-delivery.service';
import { Platform } from './inbox.types';

const HOUR_MS = 60 * 60 * 1000;
const RECOVERY_INTERVAL_MS = HOUR_MS;
const FIRST_RUN_DELAY_MS = 60_000;
const RECOVERY_PAGE_SIZE = 100;
/** Released at the end of a run; the TTL only frees the lock after a crash. */
const LOCK_TTL_SECONDS = 2 * 60 * 60;
/**
 * The follow-up is an automated RESPONSE, which Meta accepts only within 24 hours of the
 * customer's last message (message tags such as HUMAN_AGENT are not for automated messages).
 * Chats silent for 18 to 22 hours are picked: hourly runs give each one a few chances, and the
 * 2 hours left cover the workflow and the callback.
 */
const SILENCE_MIN_MS = 18 * HOUR_MS;
const SILENCE_MAX_MS = 22 * HOUR_MS;
/** Covers the whole window: a customer message is replayed at most once. */
const SENT_MARKER_TTL_SECONDS = 24 * 60 * 60;
/** Pause after each queued replay, when LEAD_RECOVERY_SEND_GAP_MS is not set. */
const DEFAULT_SEND_GAP_MS = 2_000;
const MAX_SEND_GAP_MS = 60_000;

/**
 * Every hour, replays the latest exchange of unfinished leads whose customer has been silent for
 * 18 to 22 hours, so n8n can send one follow-up inside Meta's 24-hour window.
 */
@Injectable()
export class LeadRecoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LeadRecoveryService.name);
  private readonly sendGapMs: number;
  private firstRun?: NodeJS.Timeout;
  private interval?: NodeJS.Timeout;
  private running = false;
  private stopping = false;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly leads: LeadsService,
    private readonly clients: ClientsService,
    private readonly conversations: ConversationsService,
    private readonly delivery: N8nDeliveryService,
    config: ConfigService,
  ) {
    // a bad value fails at boot, not on the first run
    const raw = config.get<string | number>('LEAD_RECOVERY_SEND_GAP_MS');
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      this.sendGapMs = DEFAULT_SEND_GAP_MS;
    } else {
      const gap = Number(raw);
      if (!Number.isInteger(gap) || gap < 0 || gap > MAX_SEND_GAP_MS) {
        throw new Error(
          `LEAD_RECOVERY_SEND_GAP_MS must be an integer from 0 to ${MAX_SEND_GAP_MS}`,
        );
      }
      this.sendGapMs = gap;
    }
  }

  onModuleInit(): void {
    this.firstRun = setTimeout(() => void this.runOnce(), FIRST_RUN_DELAY_MS);
    this.interval = setInterval(
      () => void this.runOnce(),
      RECOVERY_INTERVAL_MS,
    );
  }

  onModuleDestroy(): void {
    // a run in progress stops before its next replay; the leads it did not reach stay stale
    // and the next run picks them up
    this.stopping = true;
    if (this.firstRun) clearTimeout(this.firstRun);
    if (this.interval) clearInterval(this.interval);
  }

  /** A shared Redis lock prevents duplicate replays when more than one API instance is running. */
  async runOnce(now: Date = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    const lockToken = randomUUID();
    let lockAcquired = false;
    let queued = 0;
    let skipped = 0;

    try {
      lockAcquired =
        (await this.redis.set(
          LEAD_RECOVERY_LOCK,
          lockToken,
          'EX',
          LOCK_TTL_SECONDS,
          'NX',
        )) === 'OK';
      if (!lockAcquired) return;

      const window = {
        oldest: new Date(now.getTime() - SILENCE_MAX_MS),
        newest: new Date(now.getTime() - SILENCE_MIN_MS),
      };
      let cursor: FollowUpCursor | undefined;
      for (;;) {
        if (this.stopping) break;
        const page = await this.leads.findRecoveryCandidates(
          window,
          cursor,
          RECOVERY_PAGE_SIZE,
        );
        if (page.length === 0) break;

        for (const candidate of page) {
          if (this.stopping) break;
          try {
            if (await this.replay(candidate, now)) {
              queued++;
              // send() hands off without waiting for n8n: without a pause every stale lead
              // reaches n8n in the same second and the posts time out
              await this.pause();
            } else skipped++;
          } catch (err) {
            skipped++;
            this.logger.error(
              `Lead recovery failed for lead ${candidate.leadId}: ${(err as Error).message}`,
              (err as Error).stack,
            );
          }
        }

        const last = page[page.length - 1];
        cursor = { leadId: last.leadId, lastMessageAt: last.lastMessageAt };
        if (page.length < RECOVERY_PAGE_SIZE) break;
      }

      this.logger.log(
        `Lead recovery run finished: queued ${queued}, skipped ${skipped} silent leads`,
      );
    } catch (err) {
      this.logger.error(
        `Lead recovery run failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
    } finally {
      if (lockAcquired) {
        try {
          await this.redis.eval(
            `if redis.call('GET', KEYS[1]) == ARGV[1] then
               return redis.call('DEL', KEYS[1])
             end
             return 0`,
            1,
            LEAD_RECOVERY_LOCK,
            lockToken,
          );
        } catch (err) {
          this.logger.error(
            `Could not release lead recovery lock: ${(err as Error).message}`,
            (err as Error).stack,
          );
        }
      }
      this.running = false;
    }
  }

  private pause(): Promise<void> {
    if (this.sendGapMs === 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, this.sendGapMs));
  }

  private async replay(
    candidate: FollowUpCandidate,
    now: Date,
  ): Promise<boolean> {
    const route = await this.clients.findChatRouteById(candidate.clientId);
    if (
      !route?.chatSubscribed ||
      !route.chatWorkflowEndpoint ||
      route.clientId !== candidate.clientId
    ) {
      return false;
    }

    const client = await this.clients.findWorkflowDataFresh(
      candidate.accountId,
    );
    if (
      !client ||
      client.id !== candidate.clientId ||
      !client.chatSubscribed ||
      !client.chatWorkflowEndpoint ||
      !client.leadRecoveryEnabled
    ) {
      return false;
    }

    const exchanges = await this.conversations.findLastMessagesByIdForWorkflow(
      candidate.senderId,
      candidate.accountId,
      toInboxPlatform(candidate.platform),
    );
    const latest = exchanges[exchanges.length - 1];
    // the chat may have changed since the query: the customer wrote again, or a follow-up was sent
    if (
      !latest ||
      latest.id !== candidate.exchangeId ||
      latest.isLeadRecovery ||
      !latest.message.trim()
    ) {
      return false;
    }
    // the latest exchange holds the customer's last message: past the window Meta refuses the send
    if (now.getTime() - latest.createdAt.getTime() > SILENCE_MAX_MS) {
      return false;
    }

    // The recovery row is only stored when n8n calls back, so the next hourly run would see the
    // same silent chat. The marker makes each customer message replayed once, on any instance.
    const marked = await this.redis.set(
      `${LEAD_RECOVERY_SENT}${latest.id}`,
      '1',
      'EX',
      SENT_MARKER_TTL_SECONDS,
      'NX',
    );
    if (marked !== 'OK') return false;

    const requestId = `lead-recovery-${candidate.leadId}-${latest.id}`;
    await this.delivery.send(requestId, {
      kind: 'batch',
      platform: toInboxPlatform(candidate.platform),
      id: requestId,
      accountId: candidate.accountId,
      senderId: candidate.senderId,
      clientId: candidate.clientId,
      client,
      messages: [
        {
          mid: latest.id,
          text: latest.message,
          timestamp: latest.createdAt.getTime(),
        },
      ],
      latestMessages: exchanges.slice(0, -1),
      recovery: true,
    });
    return true;
  }
}

const toInboxPlatform = (platform: DbPlatform): Platform =>
  platform === 'FACEBOOK' ? 'facebook' : 'instagram';
