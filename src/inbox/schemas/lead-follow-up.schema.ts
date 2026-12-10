// inbox/schemas/lead-follow-up.schema.ts
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { listQuery } from '@common/zod/list-query.schema';
import { storableText } from '@common/zod/storage-fields';
import { DM_LIMIT } from '../inbox.constants';

// ── Read: GET /lead-follow-ups ──
// Oldest message first by default: those chats leave the HUMAN_AGENT window first.
export const QueryLeadFollowUpSchema = listQuery(
  ['lastMessageAt'],
  'lastMessageAt',
).extend({
  orderDir: z.enum(['asc', 'desc']).default('asc'),
  clientId: z.uuid().optional(), // admins only. Scope CLIENT users from their JWT in the service
});

// ── Write: POST /lead-follow-ups/:chatId ──
// One Messenger message: a split follow-up could fail half sent, and a retry would repeat the start.
export const SendFollowUpSchema = z.strictObject({
  text: storableText(DM_LIMIT),
});

// ── Response shapes (OpenAPI only) ──
export const LeadFollowUpRecordSchema = z.object({
  chatId: z.uuid(),
  leadId: z.uuid(),
  clientId: z.uuid(),
  platform: z.enum(['FACEBOOK', 'INSTAGRAM']),
  /** The client's Page or Instagram account. */
  accountId: z.string(),
  /** The customer. */
  senderId: z.string(),
  /** The customer's last message. */
  lastMessageAt: z.iso.datetime(),
  /** After this the follow-up can no longer be sent. */
  sendableUntil: z.iso.datetime(),
  /** A suggestion; the agent may edit it before sending. */
  suggestedMessage: z.string(),
});

export const LeadFollowUpPageSchema = z.object({
  data: z.array(LeadFollowUpRecordSchema),
  meta: z.object({
    total: z.number().int(),
    page: z.number().int(),
    limit: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export class QueryLeadFollowUpDto extends createZodDto(
  QueryLeadFollowUpSchema,
) {}
export class SendFollowUpDto extends createZodDto(SendFollowUpSchema) {}
export class LeadFollowUpPageDto extends createZodDto(LeadFollowUpPageSchema) {}

export type QueryLeadFollowUpInput = z.infer<typeof QueryLeadFollowUpSchema>;
export type SendFollowUpInput = z.infer<typeof SendFollowUpSchema>;
