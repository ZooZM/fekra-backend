import { Injectable } from '@nestjs/common';
import { Lead, Prisma } from '@app/generated/prisma/client';
import { PrismaService } from '@app/prisma/prisma.service';
import { ILeadsRepository } from './ILeadsRepository.repository';
import { LeadKey, LeadWrite } from '../interfaces/lead-write.interface';
import {
  FollowUpCandidate,
  FollowUpCursor,
  FollowUpPage,
  FollowUpPageQuery,
  FollowUpWindow,
  LeadRecord,
  UpsertLeadResult,
} from '../types/lead.types';
import { toLeadRecord } from '../mappers/lead.mapper';

interface FollowUpCandidateRow {
  lead_id: string;
  client_id: string;
  platform: Lead['platform'];
  account_id: string;
  sender_id: string;
  chat_id: string;
  exchange_id: string;
  last_message_at: Date;
}

const CANDIDATE_COLUMNS = Prisma.sql`
  l.id AS lead_id, l.client_id, l.platform, l.account_id, l.sender_id,
  c.id AS chat_id, m.id AS exchange_id, m.created_at AS last_message_at`;

/**
 * Unfinished leads whose chat's latest exchange is a customer message (not a follow-up) created in
 * (oldest, newest]. It reads the chat tables only to join them, as the conversations repository's
 * raw SQL does; the lateral subquery uses the (chat_id, created_at) index.
 */
const candidatesFrom = (
  window: FollowUpWindow,
  clientId?: string,
) => Prisma.sql`
  FROM leads l
  JOIN chats c ON c.platform = l.platform AND c.receiver_id = l.account_id
              AND c.sender_id = l.sender_id AND c.client_id = l.client_id
  JOIN LATERAL (
    SELECT id, created_at, is_lead_recovery FROM message_replies
    WHERE chat_id = c.id
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  ) m ON true
  WHERE m.is_lead_recovery = false
    AND m.created_at > ${window.oldest} AND m.created_at <= ${window.newest}
    AND (l.phone IS NULL OR l.country IS NULL OR l.last_intent IS NULL
         OR l.summary IS NULL OR l.notified_at IS NULL)
    ${clientId ? Prisma.sql`AND l.client_id = ${clientId}::uuid` : Prisma.empty}`;

const toFollowUpCandidate = (row: FollowUpCandidateRow): FollowUpCandidate => ({
  leadId: row.lead_id,
  clientId: row.client_id,
  platform: row.platform,
  accountId: row.account_id,
  senderId: row.sender_id,
  chatId: row.chat_id,
  exchangeId: row.exchange_id,
  lastMessageAt: row.last_message_at,
});

@Injectable()
export class LeadsRepository implements ILeadsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByKey(key: LeadKey, clientId: string): Promise<LeadRecord | null> {
    const row = await this.prisma.lead.findFirst({
      where: { ...key, clientId },
    });
    return row ? toLeadRecord(row) : null;
  }

  async findRecoveryCandidates(
    window: FollowUpWindow,
    cursor: FollowUpCursor | undefined,
    take: number,
  ): Promise<FollowUpCandidate[]> {
    const after = cursor
      ? Prisma.sql`AND (m.created_at, l.id) > (${cursor.lastMessageAt}, ${cursor.leadId}::uuid)`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<FollowUpCandidateRow[]>`
      SELECT ${CANDIDATE_COLUMNS}
      ${candidatesFrom(window)}
      ${after}
      ORDER BY m.created_at, l.id
      LIMIT ${take}`;
    return rows.map(toFollowUpCandidate);
  }

  async findFollowUpCandidates(
    window: FollowUpWindow,
    page: FollowUpPageQuery,
  ): Promise<FollowUpPage> {
    const from = candidatesFrom(window, page.clientId);
    // a fixed keyword, never request text
    const dir = Prisma.raw(page.orderDir === 'desc' ? 'DESC' : 'ASC');
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<FollowUpCandidateRow[]>`
        SELECT ${CANDIDATE_COLUMNS}
        ${from}
        ORDER BY m.created_at ${dir}, l.id ASC
        OFFSET ${page.skip} LIMIT ${page.take}`,
      this.prisma.$queryRaw<{ total: number }[]>`
        SELECT COUNT(*)::int AS total
        ${from}`,
    ]);
    return { rows: rows.map(toFollowUpCandidate), total };
  }

  upsert(
    key: LeadKey,
    clientId: string,
    build: (current: LeadRecord | null) => LeadWrite,
    claimNotification: boolean,
  ): Promise<UpsertLeadResult> {
    return this.prisma.$transaction(async (tx) => {
      // Make sure the row exists: INSERT … ON CONFLICT DO NOTHING, so a concurrent save that
      // inserted it first is not an error.
      const inserted = await tx.lead.createMany({
        data: [{ ...key, clientId }],
        skipDuplicates: true,
      });
      // Lock it: concurrent saves for the same customer now merge one after the other.
      await tx.$queryRaw`
        SELECT id FROM leads
        WHERE platform = ${key.platform}::"Platform"
          AND account_id = ${key.accountId}
          AND sender_id = ${key.senderId}
        FOR UPDATE`;
      const row = await tx.lead.findUniqueOrThrow({
        where: { platform_accountId_senderId: key },
      });
      // A row this transaction just inserted holds only defaults: it is a new lead.
      const current = inserted.count === 1 ? null : toLeadRecord(row);
      let saved = await tx.lead.update({
        where: { id: row.id },
        data: build(current),
      });

      let notifiedNow = false;
      if (claimNotification) {
        // Conditional update: only the save that still finds notifiedAt empty sets it. It holds
        // even without the lock above, so two requests can never both win.
        const claimed = await tx.lead.updateMany({
          where: { id: row.id, notifiedAt: null },
          data: { notifiedAt: new Date() },
        });
        notifiedNow = claimed.count === 1;
        if (notifiedNow) {
          saved = await tx.lead.findUniqueOrThrow({ where: { id: row.id } });
        }
      }
      return { lead: toLeadRecord(saved), notifiedNow };
    });
  }

  async purgeBefore(cutoff: Date, batch = 5000): Promise<number> {
    // At most `batch` rows per statement, so a backlog never holds a long lock on the table the
    // n8n saves write to.
    let total = 0;
    for (;;) {
      const deleted = await this.prisma.$executeRaw`
        DELETE FROM leads WHERE id IN (
          SELECT id FROM leads WHERE updated_at < ${cutoff} LIMIT ${batch})`;
      total += deleted;
      if (deleted < batch) break;
    }
    return total;
  }
}
