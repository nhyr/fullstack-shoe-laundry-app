-- CreateEnum
CREATE TYPE "FinanceCategoryType" AS ENUM ('INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "FinanceClassification" AS ENUM ('OPERATIONAL', 'CAPITAL', 'NON_OPERATIONAL');

-- CreateEnum
CREATE TYPE "FinanceRecordStatus" AS ENUM ('ACTIVE', 'VOID');

-- CreateEnum
CREATE TYPE "RefundSource" AS ENUM ('MIDTRANS_WEBHOOK', 'ADMIN_MANUAL');

-- CreateEnum
CREATE TYPE "RefundVerificationStatus" AS ENUM ('VERIFIED', 'NEEDS_RECONCILIATION');

-- CreateTable
CREATE TABLE "finance_categories" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "type" "FinanceCategoryType" NOT NULL,
    "classification" "FinanceClassification" NOT NULL DEFAULT 'OPERATIONAL',
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_incomes" (
    "id" TEXT NOT NULL,
    "referenceNumber" VARCHAR(40) NOT NULL,
    "categoryId" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL,
    "paymentMethod" VARCHAR(50) NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "reference" VARCHAR(100),
    "proofUrl" TEXT,
    "proofPublicId" VARCHAR(255),
    "proofResourceType" VARCHAR(30),
    "proofMimeType" VARCHAR(100),
    "status" "FinanceRecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_incomes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_expenses" (
    "id" TEXT NOT NULL,
    "referenceNumber" VARCHAR(40) NOT NULL,
    "categoryId" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL,
    "paymentMethod" VARCHAR(50) NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "reference" VARCHAR(100),
    "proofUrl" TEXT,
    "proofPublicId" VARCHAR(255),
    "proofResourceType" VARCHAR(30),
    "proofMimeType" VARCHAR(100),
    "status" "FinanceRecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_refunds" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "refundNumber" VARCHAR(40) NOT NULL,
    "externalReference" VARCHAR(120),
    "amount" BIGINT NOT NULL,
    "refundedAt" TIMESTAMP(3) NOT NULL,
    "paymentMethod" VARCHAR(50),
    "reason" TEXT,
    "source" "RefundSource" NOT NULL DEFAULT 'ADMIN_MANUAL',
    "verificationStatus" "RefundVerificationStatus" NOT NULL DEFAULT 'VERIFIED',
    "status" "FinanceRecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_opening_balances" (
    "id" TEXT NOT NULL,
    "singletonKey" VARCHAR(20) NOT NULL DEFAULT 'PRIMARY',
    "amount" BIGINT NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_opening_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_audit_logs" (
    "id" TEXT NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "entityType" VARCHAR(50) NOT NULL,
    "entityId" VARCHAR(100) NOT NULL,
    "actorId" TEXT,
    "actorType" VARCHAR(20) NOT NULL,
    "actorName" VARCHAR(100),
    "reason" TEXT,
    "previousData" JSONB,
    "newData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "finance_categories_type_isActive_idx" ON "finance_categories"("type", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "finance_categories_name_type_key" ON "finance_categories"("name", "type");

-- CreateIndex
CREATE UNIQUE INDEX "finance_incomes_referenceNumber_key" ON "finance_incomes"("referenceNumber");

-- CreateIndex
CREATE INDEX "finance_incomes_transactionDate_status_idx" ON "finance_incomes"("transactionDate", "status");

-- CreateIndex
CREATE INDEX "finance_incomes_categoryId_idx" ON "finance_incomes"("categoryId");

-- CreateIndex
CREATE INDEX "finance_incomes_createdById_idx" ON "finance_incomes"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "finance_expenses_referenceNumber_key" ON "finance_expenses"("referenceNumber");

-- CreateIndex
CREATE INDEX "finance_expenses_transactionDate_status_idx" ON "finance_expenses"("transactionDate", "status");

-- CreateIndex
CREATE INDEX "finance_expenses_categoryId_idx" ON "finance_expenses"("categoryId");

-- CreateIndex
CREATE INDEX "finance_expenses_createdById_idx" ON "finance_expenses"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "payment_refunds_refundNumber_key" ON "payment_refunds"("refundNumber");

-- CreateIndex
CREATE UNIQUE INDEX "payment_refunds_externalReference_key" ON "payment_refunds"("externalReference");

-- CreateIndex
CREATE INDEX "payment_refunds_paymentId_status_idx" ON "payment_refunds"("paymentId", "status");

-- CreateIndex
CREATE INDEX "payment_refunds_refundedAt_status_idx" ON "payment_refunds"("refundedAt", "status");

-- CreateIndex
CREATE UNIQUE INDEX "finance_opening_balances_singletonKey_key" ON "finance_opening_balances"("singletonKey");

-- CreateIndex
CREATE INDEX "finance_audit_logs_entityType_entityId_idx" ON "finance_audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "finance_audit_logs_createdAt_idx" ON "finance_audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "finance_audit_logs_actorId_idx" ON "finance_audit_logs"("actorId");

-- CreateIndex
CREATE INDEX "payments_status_paidAt_idx" ON "payments"("status", "paidAt");

-- AddForeignKey
ALTER TABLE "finance_incomes" ADD CONSTRAINT "finance_incomes_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "finance_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_incomes" ADD CONSTRAINT "finance_incomes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_incomes" ADD CONSTRAINT "finance_incomes_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_incomes" ADD CONSTRAINT "finance_incomes_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_expenses" ADD CONSTRAINT "finance_expenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "finance_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_expenses" ADD CONSTRAINT "finance_expenses_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_expenses" ADD CONSTRAINT "finance_expenses_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_expenses" ADD CONSTRAINT "finance_expenses_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_opening_balances" ADD CONSTRAINT "finance_opening_balances_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_opening_balances" ADD CONSTRAINT "finance_opening_balances_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_audit_logs" ADD CONSTRAINT "finance_audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
