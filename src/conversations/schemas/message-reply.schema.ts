import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { listQuery } from '@common/zod/list-query.schema';
import {
  dateRangeFields,
  RANGE_ERROR,
  rangeIsOrdered,
  storableText,
} from '@common/zod/storage-fields';

export const MAX_MESSAGE_LENGTH = 40_000; // a batch of up to 20 buffered messages x 2,000 characters
export const MAX_REPLY_LENGTH = 10_000;

// ── Write: a customer message (or batch) and the reply that was sent ──
export const CreateMessageReplySchema = z.strictObject({
  chatId: z.uuid(),
  message: storableText(MAX_MESSAGE_LENGTH),
  reply: storableText(MAX_REPLY_LENGTH),
});

// ── Write: a customer message the assistant did not answer (the conversation is paused) ──
// Stored with an empty reply and answered = false.
export const CreateUnansweredMessageSchema = z.strictObject({
  chatId: z.uuid(),
  message: storableText(MAX_MESSAGE_LENGTH),
});

// ── Write: a lead recovery follow-up that was sent ──
// Stored with an empty message (the customer's text is already in an earlier exchange) and
// isLeadRecovery = true.
export const CreateLeadRecoveryReplySchema = z.strictObject({
  chatId: z.uuid(),
  reply: storableText(MAX_REPLY_LENGTH),
});

// ── Read: GET /chats/:chatId/messages (chatId comes from the route) ──
// Newest first by default. Pass orderDir=asc to read a conversation top to bottom.
export const QueryMessageReplySchema = listQuery(['createdAt'], 'createdAt')
  .extend({ ...dateRangeFields })
  .refine(rangeIsOrdered, RANGE_ERROR);

// ── Response shapes (OpenAPI only) ──
export const ExchangeRecordSchema = z.object({
  id: z.uuid(),
  chatId: z.uuid(),
  message: z.string(),
  reply: z.string(),
  answered: z.boolean(),
  /** A lead recovery follow-up: message is empty. */
  isLeadRecovery: z.boolean(),
  createdAt: z.iso.datetime(),
});

export const ExchangePageSchema = z.object({
  data: z.array(ExchangeRecordSchema),
  meta: z.object({
    total: z.number().int(),
    page: z.number().int(),
    limit: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export class QueryMessageReplyDto extends createZodDto(
  QueryMessageReplySchema,
) {}
export class ExchangePageDto extends createZodDto(ExchangePageSchema) {}
export class ExchangeRecordDto extends createZodDto(ExchangeRecordSchema) {}

export type CreateMessageReplyInput = z.infer<typeof CreateMessageReplySchema>;
export type CreateUnansweredMessageInput = z.infer<
  typeof CreateUnansweredMessageSchema
>;
export type CreateLeadRecoveryReplyInput = z.infer<
  typeof CreateLeadRecoveryReplySchema
>;
export type QueryMessageReplyInput = z.infer<typeof QueryMessageReplySchema>;
