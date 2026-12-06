// clients/schemas/json-columns.schema.ts
import { z } from 'zod';
import {
  httpUrl,
  metaId,
  metaPostId,
  replies,
  text,
} from '../../common/zod/primitives';

// aiConfig: only `language` is decided. looseObject keeps unknown keys until you add them here,
// then switch to z.strictObject.
export const AiConfigSchema = z
  .object({
    language: z.enum(['ENGLISH', 'ARABIC', 'ENGLISH_ARABIC']),
    brandVoice: z.string().trim().max(400).optional(),
  })
  .catchall(z.json());

export const DmReplyConfigSchema = z.strictObject({
  enabled: z.boolean(),
  likes_enabled: z.boolean(),
  replies,
});

// Mirrors COMMENT_CATEGORIES in inbox/comment-classifier.service.ts (common must not import inbox).
export const COMMENT_KEYWORD_CATEGORIES = [
  'inquiry',
  'engagement',
  'complaint',
  'spam',
  'insult',
] as const;
export const BUSINESS_KEYWORDS_MAX = 200;

/**
 * A client's own words ("موديل X12", "booking"): a comment that contains one is put in that
 * category by the rules, without asking the LLM. Links and built-in insults still win.
 */
export const BusinessKeywordSchema = z.strictObject({
  keyword: text(100),
  category: z.enum(COMMENT_KEYWORD_CATEGORIES),
});

export const BusinessKeywordsSchema = z
  .array(BusinessKeywordSchema)
  .max(BUSINESS_KEYWORDS_MAX)
  .refine(
    (l) => new Set(l.map((k) => k.keyword.toLowerCase())).size === l.length,
    'Each keyword can appear only once',
  );

export const CommentReplyConfigSchema = z.strictObject({
  enabled: z.boolean(),
  likes_enabled: z.boolean(),
  inquiry_can_dm: replies,
  inquiry_can_not_dm: replies,
  engagement: replies,
  // optional: rows saved before business keywords existed have none
  business_keywords: BusinessKeywordsSchema.optional(),
});

export const SocialMediaSchema = z
  .array(z.strictObject({ platform: text(50), url: httpUrl }))
  .max(20)
  .refine(
    (l) => new Set(l.map((s) => s.platform.toLowerCase())).size === l.length,
    'Each platform can appear only once',
  );

export const LocationSchema = z.strictObject({
  city: text(100),
  district: text(100),
  full_address: text(500),
  links: z
    .array(
      z.strictObject({ url: httpUrl, description: z.string().trim().max(255) }),
    )
    .max(10),
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)');
const day = z.strictObject({ startTime: time, endTime: time });

// a missing day means closed
export const WorkHoursSchema = z.strictObject({
  sunday: day.optional(),
  monday: day.optional(),
  tuesday: day.optional(),
  wednesday: day.optional(),
  thursday: day.optional(),
  friday: day.optional(),
  saturday: day.optional(),
});

// Service.variants: shape varies per service, names unique within a service
export const VariantsSchema = z
  .array(
    z.looseObject({
      name: text(255),
      price: z.string().trim().max(255).optional(),
      description: z.string().trim().max(1000).optional(),
    }),
  )
  .max(50)
  .refine(
    (l) => new Set(l.map((v) => v.name.toLowerCase())).size === l.length,
    'Variant names must be unique',
  );

// ClientActivity.details, only for REPLY_RUN_STARTED / REPLY_RUN_STOPPED. Never holds a token
// or any comment text: ids and counts only.
export const ReplyRunActivityDetailsSchema = z.strictObject({
  runId: z.uuid(),
  platform: z.enum(['facebook', 'instagram']),
  accountId: metaId,
  postId: metaPostId,
  toAnswer: z.int().min(0),
  /** REPLY_RUN_STOPPED only: comments the run had handled when it was stopped. */
  handled: z.int().min(0).optional(),
});

// CommentExportRecord.filters: the filters of one comments download, as the database stores them.
// Never holds comment text: ids, enum values and dates only.
export const ExportFiltersSchema = z.strictObject({
  clientId: z.uuid().optional(),
  platform: z.enum(['FACEBOOK', 'INSTAGRAM']).optional(),
  classification: z
    .enum(['ENGAGEMENT', 'INQUIRY', 'UNSURE', 'COMPLAINT', 'SPAM', 'INSULT'])
    .optional(),
  decisionBasis: z
    .enum(['RULES', 'AI_MODEL', 'SAFE_FALLBACK', 'UNKNOWN'])
    .optional(),
  commentId: z.string().max(255).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  /** Rows created after this instant are not in the file (the export's snapshot). */
  snapshotAt: z.iso.datetime(),
});

// Lead.fields: what a chat workflow learned that is specific to one business (feature 004), as a
// flat map of text values. One save sends at most 30 of them (UpsertLeadSchema), but the stored map
// keeps every key ever sent, so its size is not capped here: a cap would make a valid row unreadable.
export const LEAD_FIELD_KEY_MAX = 50;
export const LEAD_FIELD_VALUE_MAX = 500;
export const LeadFieldsSchema = z.record(
  z.string().min(1).max(LEAD_FIELD_KEY_MAX),
  z.string().max(LEAD_FIELD_VALUE_MAX),
);

export type AiConfig = z.infer<typeof AiConfigSchema>;
export type DmReplyConfig = z.infer<typeof DmReplyConfigSchema>;
export type CommentReplyConfig = z.infer<typeof CommentReplyConfigSchema>;
export type BusinessKeyword = z.infer<typeof BusinessKeywordSchema>;
export type SocialMedia = z.infer<typeof SocialMediaSchema>;
export type Location = z.infer<typeof LocationSchema>;
export type WorkHours = z.infer<typeof WorkHoursSchema>;
export type Variants = z.infer<typeof VariantsSchema>;
export type ExportFilters = z.infer<typeof ExportFiltersSchema>;
export type LeadFields = z.infer<typeof LeadFieldsSchema>;
export type ReplyRunActivityDetails = z.infer<
  typeof ReplyRunActivityDetailsSchema
>;
