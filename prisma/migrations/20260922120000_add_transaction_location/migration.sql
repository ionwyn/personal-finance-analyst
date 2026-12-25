-- Normalize Plaid's per-transaction `location` object (previously only inside
-- the `raw` JSONB blob) onto real columns, for the upcoming spending map.

-- AlterTable: add the new columns
ALTER TABLE "PlaidTransaction" ADD COLUMN "latitude" DOUBLE PRECISION;
ALTER TABLE "PlaidTransaction" ADD COLUMN "longitude" DOUBLE PRECISION;
ALTER TABLE "PlaidTransaction" ADD COLUMN "address" TEXT;
ALTER TABLE "PlaidTransaction" ADD COLUMN "city" TEXT;
ALTER TABLE "PlaidTransaction" ADD COLUMN "region" TEXT;
ALTER TABLE "PlaidTransaction" ADD COLUMN "postalCode" TEXT;
ALTER TABLE "PlaidTransaction" ADD COLUMN "country" TEXT;

-- Backfill from the existing raw Plaid response. Plaid always returns a
-- `location` object (fields individually null when unknown), so most rows
-- have the key; transactions with no location data at all (e.g. some ACH/
-- online payments) simply backfill to all-null columns, same as new syncs.
UPDATE "PlaidTransaction"
SET
  "latitude" = (raw -> 'location' ->> 'lat')::DOUBLE PRECISION,
  "longitude" = (raw -> 'location' ->> 'lon')::DOUBLE PRECISION,
  "address" = raw -> 'location' ->> 'address',
  "city" = raw -> 'location' ->> 'city',
  "region" = raw -> 'location' ->> 'region',
  "postalCode" = raw -> 'location' ->> 'postal_code',
  "country" = raw -> 'location' ->> 'country'
WHERE raw ? 'location';
