-- Changing a transaction's category, for one transaction or a whole merchant.
-- categoryPrimary stays the category in use. The bank's own is kept beside it only while it's overruled.
ALTER TABLE "PlaidTransaction"
  ADD COLUMN "categorySource" TEXT NOT NULL DEFAULT 'bank',
  ADD COLUMN "bankCategoryPrimary" TEXT,
  ADD COLUMN "bankCategoryDetailed" TEXT;

CREATE TABLE "CustomCategory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CategoryRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoryRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomCategory_tenantId_name_key" ON "CustomCategory"("tenantId", "name");
CREATE UNIQUE INDEX "CategoryRule_tenantId_merchant_direction_key" ON "CategoryRule"("tenantId", "merchant", "direction");

ALTER TABLE "CustomCategory" ADD CONSTRAINT "CustomCategory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CategoryRule" ADD CONSTRAINT "CategoryRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
