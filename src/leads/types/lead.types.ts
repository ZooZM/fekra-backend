import { Lead } from '@app/generated/prisma/client';
import { LeadFields } from '@common/zod/json-columns.schema';
import { ExchangeSummary } from '@app/conversations/types/chat.types';

/** A lead as the API returns it: the row with `fields` parsed. */
export type LeadRecord = Omit<Lead, 'fields'> & { fields: LeadFields };

/** GET /n8n/leads/context. */
export interface LeadContext {
  /** null when this client has no lead for the customer yet. */
  lead: LeadRecord | null;
  /** The latest exchanges, oldest first. */
  history: ExchangeSummary[];
}

/** POST /n8n/leads. */
export interface UpsertLeadResult {
  lead: LeadRecord;
  /** true only for the save that set notifiedAt. */
  notifiedNow: boolean;
}

/**
 * An unfinished lead (one of phone, country, lastIntent, summary, notifiedAt is null) whose chat's
 * latest exchange is a customer message, not a follow-up. Identifiers only.
 */
export interface FollowUpCandidate {
  leadId: string;
  clientId: string;
  platform: Lead['platform'];
  accountId: string;
  senderId: string;
  chatId: string;
  /** The chat's latest exchange: the customer's last message. */
  exchangeId: string;
  lastMessageAt: Date;
}

/** Keyset position: candidates are ordered by (lastMessageAt, leadId). */
export interface FollowUpCursor {
  leadId: string;
  lastMessageAt: Date;
}

/** Candidates whose latest exchange was created in (oldest, newest]. */
export interface FollowUpWindow {
  oldest: Date;
  newest: Date;
}

/** One page of the dashboard list. `clientId` limits it to one client. */
export interface FollowUpPageQuery {
  clientId?: string;
  skip: number;
  take: number;
  /** By the customer's last message; ties by lead id. */
  orderDir: 'asc' | 'desc';
}

export interface FollowUpPage {
  rows: FollowUpCandidate[];
  total: number;
}
