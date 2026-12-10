import {
  QueryLeadFollowUpSchema,
  SendFollowUpSchema,
} from './lead-follow-up.schema';

describe('QueryLeadFollowUpSchema', () => {
  it('lists the oldest message first by default', () => {
    expect(QueryLeadFollowUpSchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      orderBy: 'lastMessageAt',
      orderDir: 'asc',
    });
  });

  it('takes a client id and rejects unknown keys or a bad id', () => {
    const clientId = '00000000-0000-4000-8000-000000000000';
    expect(QueryLeadFollowUpSchema.parse({ clientId }).clientId).toBe(clientId);
    expect(QueryLeadFollowUpSchema.safeParse({ clientId: 'x' }).success).toBe(
      false,
    );
    expect(QueryLeadFollowUpSchema.safeParse({ other: '1' }).success).toBe(
      false,
    );
  });
});

describe('SendFollowUpSchema', () => {
  it('trims the text', () => {
    expect(SendFollowUpSchema.parse({ text: '  hi  ' })).toEqual({
      text: 'hi',
    });
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['longer than one message', 'x'.repeat(2001)],
  ])('rejects a %s text', (_label, text) => {
    expect(SendFollowUpSchema.safeParse({ text }).success).toBe(false);
  });

  it('rejects unknown keys', () => {
    expect(SendFollowUpSchema.safeParse({ text: 'hi', tag: 'X' }).success).toBe(
      false,
    );
  });
});
