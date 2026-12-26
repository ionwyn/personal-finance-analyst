-- One switch for a whole workspace, on by default. Each person has had their own, off by
-- default, since 20261225180000_telemetry_consent, and nothing has read this one since.
ALTER TABLE "UserSettings" DROP COLUMN "usageAnalytics";
