-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "lead_recovery_enabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "message_replies" ADD COLUMN     "is_lead_recovery" BOOLEAN NOT NULL DEFAULT false;
