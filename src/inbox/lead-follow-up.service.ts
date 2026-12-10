// inbox/lead-follow-up.service.ts
import {
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MessageReply, UserRole } from '@app/generated/prisma/client';
import { ClientsService } from '@app/clients/clients.service';
import { ConversationsService } from '@app/conversations/conversations.service';
import { LeadsService } from '@app/leads/leads.service';
import { FollowUpCandidate } from '@app/leads/types/lead.types';
import { SafeUser } from '@app/users/types/safe-user.type';
import {
  PaginatedResult,
  paginate,
} from '@app/common/helpers/pagination.helper';
import { GraphApiService, GraphError } from './graph-api.service';
import { Platform } from './inbox.types';
import {
  FOLLOW_UP_AFTER_MS,
  FOLLOW_UP_MESSAGES,
  HUMAN_AGENT_WINDOW_MS,
} from './lead-follow-up.constants';
import { QueryLeadFollowUpInput } from './schemas/lead-follow-up.schema';

/** One chat the dashboard can follow up on. */
export interface LeadFollowUpRecord {
  chatId: string;
  leadId: string;
  clientId: string;
  platform: FollowUpCandidate['platform'];
  accountId: string;
  senderId: string;
  lastMessageAt: Date;
  sendableUntil: Date;
  suggestedMessage: string;
}

/**
 * Follow-ups a person sends from the dashboard, after the 24-hour window the n8n job works in.
 * They go out with Meta's HUMAN_AGENT tag, which is only for messages a person sends: so one chat
 * per request, never a bulk send, and never on a timer.
 */
@Injectable()
export class LeadFollowUpService {
  private readonly logger = new Logger(LeadFollowUpService.name);

  constructor(
    private readonly leads: LeadsService,
    private readonly conversations: ConversationsService,
    @Inject(forwardRef(() => ClientsService))
    private readonly clients: ClientsService,
    private readonly graph: GraphApiService,
  ) {}

  /** Unfinished leads whose customer has been silent for 24 hours to 7 days, with no follow-up. */
  async list(
    query: QueryLeadFollowUpInput,
    user: SafeUser,
    now: Date = new Date(),
  ): Promise<PaginatedResult<LeadFollowUpRecord>> {
    const { rows, total } = await this.leads.findFollowUpCandidates(
      {
        oldest: new Date(now.getTime() - HUMAN_AGENT_WINDOW_MS),
        newest: new Date(now.getTime() - FOLLOW_UP_AFTER_MS),
      },
      {
        clientId: this.scopeClientId(query.clientId, user),
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderDir: query.orderDir,
      },
    );
    const data = rows.map((row) => ({
      chatId: row.chatId,
      leadId: row.leadId,
      clientId: row.clientId,
      platform: row.platform,
      accountId: row.accountId,
      senderId: row.senderId,
      lastMessageAt: row.lastMessageAt,
      sendableUntil: new Date(
        row.lastMessageAt.getTime() + HUMAN_AGENT_WINDOW_MS,
      ),
      suggestedMessage: pickSuggestion(),
    }));
    return paginate(data, total, query.page, query.limit);
  }

  /** Sends one follow-up the agent confirmed, and stores it as a follow-up (isLeadRecovery). */
  async send(
    chatId: string,
    text: string,
    user: SafeUser,
    now: Date = new Date(),
  ): Promise<MessageReply> {
    // 404 for an unknown chat or another client's chat, 403 for a user with no client
    const chat = await this.conversations.findOne(chatId, user);
    const platform = toInboxPlatform(chat.platform);

    const history = await this.conversations.findLastMessagesByIdForWorkflow(
      chat.senderId,
      chat.receiverId,
      platform,
    );
    const latest = history[history.length - 1];
    if (latest?.isLeadRecovery) {
      throw new ConflictException({
        message: 'A follow-up was already sent. Wait for the customer to reply',
        errorCode: 'FOLLOW_UP_ALREADY_SENT',
      });
    }
    if (
      !latest ||
      now.getTime() - latest.createdAt.getTime() > HUMAN_AGENT_WINDOW_MS
    ) {
      throw new ConflictException({
        message:
          'The customer last wrote more than 7 days ago, so a follow-up cannot be sent',
        errorCode: 'FOLLOW_UP_WINDOW_CLOSED',
      });
    }

    const token = await this.clients.getGraphToken(chat.clientId, platform);
    if (!token) {
      throw new ConflictException({
        message: 'No access token is stored for this client',
        errorCode: 'CLIENT_TOKEN_MISSING',
      });
    }

    try {
      await this.graph.post(
        `${this.graph.host(token.api)}/${chat.receiverId}/messages`,
        {
          recipient: { id: chat.senderId },
          messaging_type: 'MESSAGE_TAG',
          tag: 'HUMAN_AGENT',
          message: { text },
        },
        token.token,
      );
    } catch (err) {
      if (!(err instanceof GraphError)) throw err;
      // Meta's message stays in the log: it can name the token or the page
      this.logger.error(`Follow-up on chat ${chat.id} failed: ${err.message}`);
      throw new ServiceUnavailableException({
        message: 'The follow-up could not be sent. Try again later',
        errorCode: 'FOLLOW_UP_SEND_FAILED',
      });
    }

    const stored = await this.conversations.createLeadRecoveryReply({
      chatId: chat.id,
      reply: text,
    });
    this.logger.log(`Follow-up sent on chat ${chat.id} by user ${user.id}`);
    return stored;
  }

  /** The same rule as the conversation endpoints: CLIENT users see their own client only. */
  private scopeClientId(
    requestedClientId: string | undefined,
    user: SafeUser,
  ): string | undefined {
    if (user.roles.includes(UserRole.ADMIN)) return requestedClientId;
    if (user.roles.includes(UserRole.CLIENT) && user.clientId) {
      return user.clientId;
    }
    throw new ForbiddenException('User is not assigned to a client');
  }
}

const pickSuggestion = (): string =>
  FOLLOW_UP_MESSAGES[Math.floor(Math.random() * FOLLOW_UP_MESSAGES.length)];

const toInboxPlatform = (platform: FollowUpCandidate['platform']): Platform =>
  platform === 'FACEBOOK' ? 'facebook' : 'instagram';
