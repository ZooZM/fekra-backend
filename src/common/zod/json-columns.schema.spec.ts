import {
  BUSINESS_KEYWORDS_MAX,
  CommentReplyConfigSchema,
  ReplyRunActivityDetailsSchema,
} from './json-columns.schema';
import { readReplyRunDetails } from './json-readers';

describe('CommentReplyConfigSchema business_keywords', () => {
  const base = {
    enabled: true,
    likes_enabled: true,
    inquiry_can_dm: [],
    inquiry_can_not_dm: [],
    engagement: [],
  };

  it('accepts a config saved before business keywords existed', () => {
    expect(CommentReplyConfigSchema.parse(base)).toEqual(base);
  });

  it('accepts keywords mapped to a category, trimmed', () => {
    const parsed = CommentReplyConfigSchema.parse({
      ...base,
      business_keywords: [
        { keyword: '  X12 ', category: 'inquiry' },
        { keyword: 'late delivery', category: 'complaint' },
      ],
    });
    expect(parsed.business_keywords).toEqual([
      { keyword: 'X12', category: 'inquiry' },
      { keyword: 'late delivery', category: 'complaint' },
    ]);
  });

  it.each([
    ['an unknown category', [{ keyword: 'x', category: 'unsure' }]],
    ['an empty keyword', [{ keyword: '   ', category: 'spam' }]],
    [
      'a keyword over 100 characters',
      [{ keyword: 'a'.repeat(101), category: 'spam' }],
    ],
    ['an unknown key', [{ keyword: 'x', category: 'spam', extra: 1 }]],
    [
      'the same keyword twice, whatever the case',
      [
        { keyword: 'Promo', category: 'spam' },
        { keyword: 'promo', category: 'inquiry' },
      ],
    ],
    [
      'too many keywords',
      Array.from({ length: BUSINESS_KEYWORDS_MAX + 1 }, (_, i) => ({
        keyword: `k${i}`,
        category: 'inquiry',
      })),
    ],
  ])('rejects %s', (_name, business_keywords) => {
    expect(
      CommentReplyConfigSchema.safeParse({ ...base, business_keywords })
        .success,
    ).toBe(false);
  });
});

const started = {
  runId: '3f0e1c2a-8a43-4c55-9b55-0d7b0c7b1e11',
  platform: 'facebook',
  accountId: '114022207011543',
  postId: '114022207011543_100068101366873',
  toAnswer: 8,
};

describe('ReplyRunActivityDetailsSchema', () => {
  it('accepts the shape of a started run', () => {
    expect(ReplyRunActivityDetailsSchema.parse(started)).toEqual(started);
  });

  it('accepts the shape of a stopped run, which also says how many were handled', () => {
    const stopped = { ...started, platform: 'instagram', handled: 3 };
    expect(ReplyRunActivityDetailsSchema.parse(stopped)).toEqual(stopped);
  });

  it.each([
    ['an unknown key', { ...started, token: 'secret' }],
    ['a negative count', { ...started, toAnswer: -1 }],
    ['a negative handled count', { ...started, handled: -1 }],
    ['an unknown platform', { ...started, platform: 'twitter' }],
    ['a run id that is not a UUID', { ...started, runId: 'abc' }],
    ['a post id that is not a Meta id', { ...started, postId: 'abc' }],
    ['an account id that is not a Meta id', { ...started, accountId: 'abc' }],
    ['a missing field', { ...started, postId: undefined }],
  ])('rejects %s', (_name, value) => {
    expect(ReplyRunActivityDetailsSchema.safeParse(value).success).toBe(false);
  });
});

describe('readReplyRunDetails', () => {
  it('returns valid stored details, and null for no details', () => {
    expect(readReplyRunDetails(started)).toEqual(started);
    expect(readReplyRunDetails(null)).toBeNull();
  });

  it('falls back to null instead of trusting stored JSON that does not match', () => {
    expect(readReplyRunDetails({ runId: 'x' })).toBeNull();
    expect(readReplyRunDetails('not an object')).toBeNull();
  });
});
