import type { Prisma, PrismaClient } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  buildCashflowLedger,
  computeFinanceSummary,
  type CashflowEntry,
  type FinanceSummaryMetrics,
  type NormalizedManualEntry,
  type NormalizedPaymentRecord,
  type NormalizedRefundRecord,
  type UnpaidOrderRecord,
} from './calculations'
import type { ExportDataset } from './exporters'
import {
  formatDateID,
  formatDateTimeID,
  formatWibDateStr,
  formatWibMonthKey,
  resolveWibPeriodRange,
  WIB_TIMEZONE,
  type DateRange,
} from './timezone'
import { formatPaymentMethodLabel, toSafeNumber } from './validation'

type DbClient = PrismaClient | Prisma.TransactionClient

export interface AuditLogInput {
  action: string
  entityType: string
  entityId: string
  actorId?: string | null
  actorType: 'ADMIN' | 'SYSTEM'
  actorName?: string | null
  reason?: string | null
  previousData?: unknown
  newData?: unknown
}

export async function writeFinanceAuditLog(db: DbClient, input: AuditLogInput) {
  return db.financeAuditLog.create({
    data: {
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      actorId: input.actorId ?? null,
      actorType: input.actorType,
      actorName: input.actorName ?? null,
      reason: input.reason ?? null,
      previousData: input.previousData ? JSON.parse(JSON.stringify(input.previousData)) : undefined,
      newData: input.newData ? JSON.parse(JSON.stringify(input.newData)) : undefined,
    },
  })
}

export interface ReconciliationItem {
  paymentId: string
  orderId: string
  orderNumber: string
  customerName: string
  paymentStatus: string
  amount: number
  paidAt: string | null
  issue: 'PAID_MISSING_PAID_AT' | 'REFUNDED_MISSING_DETAIL'
  message: string
}

export async function getReconciliationItems(db: DbClient = prisma): Promise<ReconciliationItem[]> {
  const [missingPaidAt, refundedPayments] = await Promise.all([
    db.payment.findMany({
      where: {
        status: { in: ['PAID', 'REFUNDED'] },
        paidAt: null,
      },
      include: {
        order: { include: { user: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    db.payment.findMany({
      where: { status: 'REFUNDED' },
      include: {
        order: { include: { user: { select: { name: true } } } },
        refunds: { where: { status: 'ACTIVE', verificationStatus: 'VERIFIED' } },
      },
      orderBy: { updatedAt: 'desc' },
    }),
  ])

  const items: ReconciliationItem[] = []
  for (const p of missingPaidAt) {
    items.push({
      paymentId: p.id,
      orderId: p.orderId,
      orderNumber: p.order.orderNumber,
      customerName: p.order.user.name,
      paymentStatus: p.status,
      amount: p.amount,
      paidAt: null,
      issue: 'PAID_MISSING_PAID_AT',
      message: `Pembayaran berstatus ${p.status} belum memiliki tanggal paidAt. Perlu rekonsiliasi sebelum masuk laporan periode.`,
    })
  }

  for (const p of refundedPayments) {
    if (p.refunds.length === 0) {
      items.push({
        paymentId: p.id,
        orderId: p.orderId,
        orderNumber: p.order.orderNumber,
        customerName: p.order.user.name,
        paymentStatus: p.status,
        amount: p.amount,
        paidAt: p.paidAt ? p.paidAt.toISOString() : null,
        issue: 'REFUNDED_MISSING_DETAIL',
        message: 'Pembayaran berstatus REFUNDED belum memiliki catatan detail nominal & tanggal refund aktual.',
      })
    }
  }

  return items
}

async function fetchPeriodDatasets(range: DateRange, db: DbClient = prisma) {
  const paidAtWhere: Prisma.DateTimeNullableFilter<'Payment'> = { not: null }
  if (range.from) paidAtWhere.gte = range.from
  if (range.toExclusive) paidAtWhere.lt = range.toExclusive

  const refundAtWhere: Prisma.DateTimeFilter<'PaymentRefund'> = {}
  if (range.from) refundAtWhere.gte = range.from
  if (range.toExclusive) refundAtWhere.lt = range.toExclusive

  const incomeDateWhere: Prisma.DateTimeFilter<'FinanceIncome'> = {}
  if (range.from) incomeDateWhere.gte = range.from
  if (range.toExclusive) incomeDateWhere.lt = range.toExclusive

  const expenseDateWhere: Prisma.DateTimeFilter<'FinanceExpense'> = {}
  if (range.from) expenseDateWhere.gte = range.from
  if (range.toExclusive) expenseDateWhere.lt = range.toExclusive

  const [
    openingBalanceRow,
    rawPayments,
    rawRefunds,
    rawIncomes,
    rawExpenses,
    rawUnpaidOrders,
    reconciliationItems,
  ] = await Promise.all([
    db.financeOpeningBalance.findUnique({
      where: { singletonKey: 'PRIMARY' },
      include: { createdBy: { select: { name: true } }, updatedBy: { select: { name: true } } },
    }),
    db.payment.findMany({
      where: {
        status: { in: ['PAID', 'REFUNDED'] },
        paidAt: paidAtWhere,
      },
      include: {
        order: {
          include: {
            user: { select: { name: true } },
            shoeType: { select: { name: true } },
          },
        },
      },
      orderBy: { paidAt: 'desc' },
    }),
    db.paymentRefund.findMany({
      where: {
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        ...(range.from || range.toExclusive ? { refundedAt: refundAtWhere } : {}),
      },
      include: {
        payment: {
          include: {
            order: { include: { user: { select: { name: true } } } },
          },
        },
      },
      orderBy: { refundedAt: 'desc' },
    }),
    db.financeIncome.findMany({
      where: {
        status: 'ACTIVE',
        ...(range.from || range.toExclusive ? { transactionDate: incomeDateWhere } : {}),
      },
      include: { category: true },
      orderBy: { transactionDate: 'desc' },
    }),
    db.financeExpense.findMany({
      where: {
        status: 'ACTIVE',
        ...(range.from || range.toExclusive ? { transactionDate: expenseDateWhere } : {}),
      },
      include: { category: true },
      orderBy: { transactionDate: 'desc' },
    }),
    db.order.findMany({
      where: {
        status: { not: 'CANCELLED' },
        OR: [
          { payment: { is: null } },
          { payment: { is: { status: { in: ['PENDING', 'FAILED'] } } } },
        ],
      },
      include: {
        user: { select: { name: true } },
        shoeType: { select: { name: true } },
        payment: { select: { status: true, amount: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    getReconciliationItems(db),
  ])

  // Compute opening balance for the requested period start
  let openingBalance = openingBalanceRow ? toSafeNumber(openingBalanceRow.amount) : 0
  if (range.from) {
    const historyStart = openingBalanceRow?.effectiveDate ?? null
    if (!historyStart || range.from > historyStart) {
      const priorPaidWhere: Prisma.DateTimeNullableFilter<'Payment'> = {
        not: null,
        lt: range.from,
        ...(historyStart ? { gte: historyStart } : {}),
      }
      const priorRefundWhere: Prisma.DateTimeFilter<'PaymentRefund'> = {
        lt: range.from,
        ...(historyStart ? { gte: historyStart } : {}),
      }
      const priorIncomeWhere: Prisma.DateTimeFilter<'FinanceIncome'> = {
        lt: range.from,
        ...(historyStart ? { gte: historyStart } : {}),
      }
      const priorExpenseWhere: Prisma.DateTimeFilter<'FinanceExpense'> = {
        lt: range.from,
        ...(historyStart ? { gte: historyStart } : {}),
      }

      const [priorPayments, priorRefunds, priorIncomes, priorExpenses] = await Promise.all([
        db.payment.aggregate({
          where: { status: { in: ['PAID', 'REFUNDED'] }, paidAt: priorPaidWhere },
          _sum: { amount: true },
        }),
        db.paymentRefund.aggregate({
          where: { status: 'ACTIVE', verificationStatus: 'VERIFIED', refundedAt: priorRefundWhere },
          _sum: { amount: true },
        }),
        db.financeIncome.aggregate({
          where: { status: 'ACTIVE', transactionDate: priorIncomeWhere },
          _sum: { amount: true },
        }),
        db.financeExpense.aggregate({
          where: { status: 'ACTIVE', transactionDate: priorExpenseWhere },
          _sum: { amount: true },
        }),
      ])

      const priorIn =
        toSafeNumber(priorPayments._sum.amount) + toSafeNumber(priorIncomes._sum.amount)
      const priorOut =
        toSafeNumber(priorRefunds._sum.amount) + toSafeNumber(priorExpenses._sum.amount)
      openingBalance = openingBalance + priorIn - priorOut
    }
  }

  const payments: NormalizedPaymentRecord[] = rawPayments.map((p) => ({
    id: p.id,
    orderId: p.orderId,
    orderNumber: p.order.orderNumber,
    customerName: p.order.user.name,
    shoeTypeName: p.order.shoeType.name,
    amount: p.amount,
    status: p.status,
    paymentMethod: p.paymentMethod,
    paidAt: p.paidAt,
    transactionId: p.transactionId,
  }))

  const refunds: NormalizedRefundRecord[] = rawRefunds.map((r) => ({
    id: r.id,
    paymentId: r.paymentId,
    refundNumber: r.refundNumber,
    orderNumber: r.payment.order.orderNumber,
    customerName: r.payment.order.user.name,
    amount: toSafeNumber(r.amount),
    refundedAt: r.refundedAt,
    paymentMethod: r.paymentMethod,
    reason: r.reason,
    source: r.source,
    verificationStatus: r.verificationStatus,
  }))

  const incomes: NormalizedManualEntry[] = rawIncomes.map((i) => ({
    id: i.id,
    referenceNumber: i.referenceNumber,
    title: i.title,
    description: i.description,
    categoryId: i.categoryId,
    categoryName: i.category.name,
    classification: i.category.classification,
    amount: toSafeNumber(i.amount),
    transactionDate: i.transactionDate,
    paymentMethod: i.paymentMethod,
    reference: i.reference,
  }))

  const expenses: NormalizedManualEntry[] = rawExpenses.map((e) => ({
    id: e.id,
    referenceNumber: e.referenceNumber,
    title: e.title,
    description: e.description,
    categoryId: e.categoryId,
    categoryName: e.category.name,
    classification: e.category.classification,
    amount: toSafeNumber(e.amount),
    transactionDate: e.transactionDate,
    paymentMethod: e.paymentMethod,
    reference: e.reference,
  }))

  const unpaidOrders: UnpaidOrderRecord[] = rawUnpaidOrders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    customerName: o.user.name,
    shoeTypeName: o.shoeType.name,
    orderStatus: o.status,
    paymentStatus: o.payment?.status ?? null,
    payableAmount: o.payment?.amount ?? o.totalPrice,
    createdAt: o.createdAt,
  }))

  const summary = computeFinanceSummary({
    payments,
    refunds,
    incomes,
    expenses,
    openingBalance,
    unpaidOrders,
  })

  return {
    openingBalanceConfig: openingBalanceRow
      ? {
          id: openingBalanceRow.id,
          amount: toSafeNumber(openingBalanceRow.amount),
          effectiveDate: openingBalanceRow.effectiveDate.toISOString(),
          notes: openingBalanceRow.notes,
          updatedAt: openingBalanceRow.updatedAt.toISOString(),
          createdByName: openingBalanceRow.createdBy.name,
          updatedByName: openingBalanceRow.updatedBy?.name ?? null,
        }
      : null,
    summary,
    payments,
    refunds,
    incomes,
    expenses,
    unpaidOrders,
    reconciliationItems,
  }
}

export async function getFinanceDashboardData(params: {
  period?: string | null
  from?: string | null
  to?: string | null
}) {
  const range = resolveWibPeriodRange(params.period, params.from, params.to)
  const data = await fetchPeriodDatasets(range)

  // Trend chart: group by day (if <= 45 days) or month (if > 45 days or all/year)
  const useMonthly =
    params.period === 'year' ||
    params.period === 'yearly' ||
    params.period === 'all' ||
    (range.from && range.toExclusive && range.toExclusive.getTime() - range.from.getTime() > 45 * 24 * 60 * 60 * 1000)

  const bucketMap = new Map<string, { label: string; income: number; expense: number; surplus: number }>()
  const addBucket = (key: string, label: string, incomeDelta: number, expenseDelta: number) => {
    const existing = bucketMap.get(key) ?? { label, income: 0, expense: 0, surplus: 0 }
    existing.income += incomeDelta
    existing.expense += expenseDelta
    existing.surplus = existing.income - existing.expense
    bucketMap.set(key, existing)
  }

  const keyFor = (d: Date) => (useMonthly ? formatWibMonthKey(d) : formatWibDateStr(d))
  const labelFor = (d: Date) =>
    useMonthly
      ? new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: WIB_TIMEZONE }).format(d)
      : new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', timeZone: WIB_TIMEZONE }).format(d)

  // Pre-seed buckets for year or month so empty buckets appear chronologically
  if (params.period === 'year' || params.period === 'yearly') {
    const yearStr = range.fromDateStr?.slice(0, 4) ?? formatWibDateStr(new Date()).slice(0, 4)
    for (let m = 0; m < 12; m++) {
      const d = new Date(Date.UTC(Number(yearStr), m, 15))
      addBucket(`${yearStr}-${String(m + 1).padStart(2, '0')}`, labelFor(d), 0, 0)
    }
  } else if (range.from && range.toExclusive && !useMonthly) {
    let cursor = range.from.getTime() + 12 * 60 * 60 * 1000
    const end = range.toExclusive.getTime()
    while (cursor < end) {
      const d = new Date(cursor)
      addBucket(formatWibDateStr(d), labelFor(d), 0, 0)
      cursor += 24 * 60 * 60 * 1000
    }
  }

  for (const p of data.payments) {
    if (!p.paidAt) continue
    addBucket(keyFor(p.paidAt), labelFor(p.paidAt), p.amount, 0)
  }
  for (const r of data.refunds) {
    addBucket(keyFor(r.refundedAt), labelFor(r.refundedAt), -r.amount, 0)
  }
  for (const inc of data.incomes) {
    if (inc.classification === 'OPERATIONAL') {
      addBucket(keyFor(inc.transactionDate), labelFor(inc.transactionDate), inc.amount, 0)
    }
  }
  for (const exp of data.expenses) {
    if (exp.classification === 'OPERATIONAL') {
      addBucket(keyFor(exp.transactionDate), labelFor(exp.transactionDate), 0, exp.amount)
    }
  }

  const trend = Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, val]) => ({ key, ...val }))

  // Revenue by Service
  const serviceMap = new Map<string, { name: string; revenue: number; count: number }>()
  for (const p of data.payments) {
    const cur = serviceMap.get(p.shoeTypeName) ?? { name: p.shoeTypeName, revenue: 0, count: 0 }
    cur.revenue += p.amount
    cur.count += 1
    serviceMap.set(p.shoeTypeName, cur)
  }
  const byService = Array.from(serviceMap.values()).sort((a, b) => b.revenue - a.revenue)

  // Composition by Payment Method (Order Payments + Operational Incomes)
  const methodMap = new Map<string, { method: string; label: string; amount: number; count: number }>()
  for (const p of data.payments) {
    const code = p.paymentMethod || 'OTHER'
    const cur = methodMap.get(code) ?? {
      method: code,
      label: formatPaymentMethodLabel(code),
      amount: 0,
      count: 0,
    }
    cur.amount += p.amount
    cur.count += 1
    methodMap.set(code, cur)
  }
  for (const inc of data.incomes) {
    if (inc.classification !== 'OPERATIONAL') continue
    const code = inc.paymentMethod || 'OTHER'
    const cur = methodMap.get(code) ?? {
      method: code,
      label: formatPaymentMethodLabel(code),
      amount: 0,
      count: 0,
    }
    cur.amount += inc.amount
    cur.count += 1
    methodMap.set(code, cur)
  }
  const byPaymentMethod = Array.from(methodMap.values()).sort((a, b) => b.amount - a.amount)

  // Expense by Category (Operational)
  const expCatMap = new Map<string, { category: string; amount: number; count: number }>()
  for (const exp of data.expenses) {
    if (exp.classification !== 'OPERATIONAL') continue
    const cur = expCatMap.get(exp.categoryName) ?? { category: exp.categoryName, amount: 0, count: 0 }
    cur.amount += exp.amount
    cur.count += 1
    expCatMap.set(exp.categoryName, cur)
  }
  const expenseByCategory = Array.from(expCatMap.values()).sort((a, b) => b.amount - a.amount)

  // Recent Transactions (newest 10 from ledger)
  const ledger = buildCashflowLedger({
    openingBalance: data.summary.openingBalance,
    payments: data.payments,
    refunds: data.refunds,
    incomes: data.incomes,
    expenses: data.expenses,
  })
  const recentTransactions = [...ledger].reverse().slice(0, 10)

  return {
    period: {
      from: range.fromDateStr,
      to: range.toDateStr,
      label: range.label,
    },
    openingBalanceConfig: data.openingBalanceConfig,
    summary: data.summary,
    charts: {
      trend,
      byService,
      byPaymentMethod,
      expenseByCategory,
    },
    recentTransactions,
    reconciliationItems: data.reconciliationItems,
  }
}

export async function getCashflowBookData(params: {
  period?: string | null
  from?: string | null
  to?: string | null
  source?: string | null
  search?: string | null
  page?: number
  limit?: number
}) {
  const range = resolveWibPeriodRange(params.period, params.from, params.to)
  const data = await fetchPeriodDatasets(range)

  const ledger = buildCashflowLedger({
    openingBalance: data.summary.openingBalance,
    payments: data.payments,
    refunds: data.refunds,
    incomes: data.incomes,
    expenses: data.expenses,
  })

  const searchLower = (params.search ?? '').trim().toLowerCase()
  const sourceFilter = (params.source ?? '').trim()

  const filtered = ledger.filter((entry) => {
    const matchSource = !sourceFilter || sourceFilter === 'ALL' || entry.source === sourceFilter
    const matchSearch =
      !searchLower ||
      entry.referenceNumber.toLowerCase().includes(searchLower) ||
      entry.description.toLowerCase().includes(searchLower) ||
      entry.category.toLowerCase().includes(searchLower)
    return matchSource && matchSearch
  })

  const page = Math.max(1, params.page ?? 1)
  const limit = Math.min(100, Math.max(1, params.limit ?? 25))
  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const orderedDesc = [...filtered].reverse()
  const entries = orderedDesc.slice((page - 1) * limit, page * limit)

  return {
    period: {
      from: range.fromDateStr,
      to: range.toDateStr,
      label: range.label,
    },
    openingBalanceConfig: data.openingBalanceConfig,
    summary: data.summary,
    entries,
    allEntriesChronological: filtered,
    pagination: { page, limit, total, totalPages },
    reconciliationItems: data.reconciliationItems,
  }
}

export type ReportType = 'income' | 'expense' | 'profit_loss' | 'cashflow' | 'transactions' | 'unpaid'

export async function getFinanceReportData(
  reportType: ReportType,
  params: {
    period?: string | null
    from?: string | null
    to?: string | null
  }
): Promise<{
  reportType: ReportType
  period: { from: string | null; to: string | null; label: string }
  summary: FinanceSummaryMetrics
  dataset: ExportDataset
  reconciliationItems: ReconciliationItem[]
}> {
  const range = resolveWibPeriodRange(params.period, params.from, params.to)
  const data = await fetchPeriodDatasets(range)
  const s = data.summary

  const baseNotes = [
    'Catatan Pembukuan: Laporan manajerial disusun berbasis kas/konfirmasi pembayaran (Asia/Jakarta WIB).',
    'Saldo buku kas merupakan saldo pembukuan sistem (termasuk transaksi Midtrans terkonfirmasi yang pencairannya ke rekening bank mengikuti jadwal settlement gateway), bukan saldo rekening bank aktual.',
  ]

  let dataset: ExportDataset

  if (reportType === 'income') {
    const rows: ExportDataset['rows'] = []
    for (const p of data.payments) {
      rows.push({
        tanggal: p.paidAt ? formatDateTimeID(p.paidAt) : '-',
        referensi: p.transactionId || p.orderNumber,
        sumber: 'Order Laundry',
        kategori: p.shoeTypeName,
        keterangan: `${p.orderNumber} — ${p.customerName}`,
        metode: formatPaymentMethodLabel(p.paymentMethod),
        nominal: p.amount,
      })
    }
    for (const r of data.refunds) {
      rows.push({
        tanggal: formatDateTimeID(r.refundedAt),
        referensi: r.refundNumber,
        sumber: 'Refund Order (-)',
        kategori: 'Pengembalian Dana',
        keterangan: `Refund ${r.orderNumber} — ${r.customerName}`,
        metode: formatPaymentMethodLabel(r.paymentMethod),
        nominal: -r.amount,
      })
    }
    for (const inc of data.incomes) {
      rows.push({
        tanggal: formatDateID(inc.transactionDate),
        referensi: inc.referenceNumber,
        sumber: inc.classification === 'CAPITAL' ? 'Setoran Modal (Non-Pendapatan)' : 'Pemasukan Manual',
        kategori: inc.categoryName,
        keterangan: inc.title,
        metode: formatPaymentMethodLabel(inc.paymentMethod),
        nominal: inc.amount,
      })
    }

    dataset = {
      title: 'Laporan Pemasukan & Pendapatan',
      subtitle: 'Rincian pembayaran order terkonfirmasi, refund aktual, dan pemasukan lain',
      periodLabel: range.label,
      columns: [
        { key: 'tanggal', header: 'Tanggal', type: 'text', width: 20 },
        { key: 'referensi', header: 'No. Referensi', type: 'text', width: 20 },
        { key: 'sumber', header: 'Sumber', type: 'text', width: 22 },
        { key: 'kategori', header: 'Kategori/Layanan', type: 'text', width: 22 },
        { key: 'keterangan', header: 'Keterangan', type: 'text', width: 28 },
        { key: 'metode', header: 'Metode', type: 'text', width: 16 },
        { key: 'nominal', header: 'Nominal (Rp)', type: 'currency', width: 18, align: 'right' },
      ],
      rows,
      totalsRow: {
        tanggal: 'TOTAL PENDAPATAN OPERASIONAL',
        referensi: '',
        sumber: '',
        kategori: '',
        keterangan: '',
        metode: '',
        nominal: s.totalRevenue,
      },
      summary: [
        { label: 'Penerimaan Laundry Bruto', value: s.grossLaundryIncome, isCurrency: true },
        { label: 'Total Refund Aktual', value: s.actualRefunds, isCurrency: true },
        { label: 'Pendapatan Laundry Bersih', value: s.netLaundryIncome, isCurrency: true },
        { label: 'Pemasukan Operasional Lain', value: s.otherOperationalIncome, isCurrency: true },
        { label: 'Total Pendapatan Operasional', value: s.totalRevenue, isCurrency: true },
        { label: 'Setoran Modal (Non-Pendapatan)', value: s.capitalInflow, isCurrency: true },
      ],
      notes: baseNotes,
    }
  } else if (reportType === 'expense') {
    const rows = data.expenses.map((exp) => ({
      tanggal: formatDateID(exp.transactionDate),
      referensi: exp.referenceNumber,
      klasifikasi:
        exp.classification === 'OPERATIONAL'
          ? 'Operasional'
          : exp.classification === 'CAPITAL'
            ? 'Penarikan Modal'
            : 'Non-Operasional',
      kategori: exp.categoryName,
      keterangan: exp.title,
      metode: formatPaymentMethodLabel(exp.paymentMethod),
      nominal: exp.amount,
    }))

    dataset = {
      title: 'Laporan Pengeluaran',
      subtitle: 'Rincian biaya operasional dan arus keluar lainnya per kategori dan metode',
      periodLabel: range.label,
      columns: [
        { key: 'tanggal', header: 'Tanggal', type: 'text', width: 16 },
        { key: 'referensi', header: 'No. Referensi', type: 'text', width: 20 },
        { key: 'klasifikasi', header: 'Klasifikasi', type: 'text', width: 16 },
        { key: 'kategori', header: 'Kategori', type: 'text', width: 22 },
        { key: 'keterangan', header: 'Keterangan', type: 'text', width: 30 },
        { key: 'metode', header: 'Metode', type: 'text', width: 16 },
        { key: 'nominal', header: 'Nominal (Rp)', type: 'currency', width: 18, align: 'right' },
      ],
      rows,
      totalsRow: {
        tanggal: 'TOTAL BIAYA OPERASIONAL',
        referensi: '',
        klasifikasi: '',
        kategori: '',
        keterangan: '',
        metode: '',
        nominal: s.totalOperationalExpense,
      },
      summary: [
        { label: 'Total Pengeluaran Operasional', value: s.totalOperationalExpense, isCurrency: true },
        { label: 'Penarikan Modal / Prive', value: s.capitalOutflow, isCurrency: true },
        { label: 'Pengeluaran Non-Operasional', value: s.nonOperationalExpense, isCurrency: true },
      ],
      notes: baseNotes,
    }
  } else if (reportType === 'profit_loss') {
    const expCatMap = new Map<string, number>()
    for (const exp of data.expenses) {
      if (exp.classification !== 'OPERATIONAL') continue
      expCatMap.set(exp.categoryName, (expCatMap.get(exp.categoryName) ?? 0) + exp.amount)
    }

    const rows: ExportDataset['rows'] = [
      { pos: 'PENDAPATAN OPERASIONAL', uraian: 'Penerimaan Pembayaran Laundry Bruto', nominal: s.grossLaundryIncome },
      { pos: 'PENDAPATAN OPERASIONAL', uraian: 'Dikurangi: Refund Aktual Pelanggan', nominal: -s.actualRefunds },
      { pos: 'PENDAPATAN OPERASIONAL', uraian: 'Pendapatan Laundry Bersih', nominal: s.netLaundryIncome },
      { pos: 'PENDAPATAN OPERASIONAL', uraian: 'Pemasukan Operasional Lain', nominal: s.otherOperationalIncome },
      { pos: 'TOTAL PENDAPATAN', uraian: 'Total Pendapatan Operasional Bersih', nominal: s.totalRevenue },
      ...Array.from(expCatMap.entries()).map(([cat, amount]) => ({
        pos: 'BIAYA OPERASIONAL',
        uraian: cat,
        nominal: amount,
      })),
      { pos: 'TOTAL BIAYA', uraian: 'Total Biaya Operasional', nominal: s.totalOperationalExpense },
      {
        pos: s.operatingSurplus >= 0 ? 'SURPLUS OPERASIONAL' : 'DEFISIT OPERASIONAL',
        uraian: `Estimasi Surplus/Defisit Berbasis Kas (Margin ${s.operatingMarginPercent}%)`,
        nominal: s.operatingSurplus,
      },
    ]

    dataset = {
      title: 'Laporan Laba / Rugi Sederhana (Berbasis Kas)',
      subtitle: 'Estimasi kinerja operasional: Pendapatan Bersih dikurangi Biaya Operasional',
      periodLabel: range.label,
      columns: [
        { key: 'pos', header: 'Kelompok Pos', type: 'text', width: 26 },
        { key: 'uraian', header: 'Uraian', type: 'text', width: 44 },
        { key: 'nominal', header: 'Nominal (Rp)', type: 'currency', width: 22, align: 'right' },
      ],
      rows,
      totalsRow: {
        pos: 'SURPLUS / DEFISIT',
        uraian: `Margin Operasional: ${s.operatingMarginPercent}%`,
        nominal: s.operatingSurplus,
      },
      summary: [
        { label: 'Total Pendapatan Operasional', value: s.totalRevenue, isCurrency: true },
        { label: 'Total Biaya Operasional', value: s.totalOperationalExpense, isCurrency: true },
        { label: 'Surplus / Defisit Operasional', value: s.operatingSurplus, isCurrency: true },
        { label: 'Margin Operasional', value: `${s.operatingMarginPercent}%` },
      ],
      notes: [
        ...baseNotes,
        'Setoran modal dan penarikan modal tidak dimasukkan ke perhitungan Laba/Rugi Operasional.',
      ],
    }
  } else if (reportType === 'cashflow') {
    const ledger = buildCashflowLedger({
      openingBalance: s.openingBalance,
      payments: data.payments,
      refunds: data.refunds,
      incomes: data.incomes,
      expenses: data.expenses,
    })

    const rows = ledger.map((e: CashflowEntry) => ({
      tanggal: formatDateTimeID(e.date),
      referensi: e.referenceNumber,
      sumber: e.sourceLabel,
      kategori: e.category,
      keterangan: e.description,
      metode: formatPaymentMethodLabel(e.paymentMethod),
      masuk: e.cashIn,
      keluar: e.cashOut,
      saldo: e.runningBalance,
    }))

    dataset = {
      title: 'Laporan Buku Kas / Arus Kas',
      subtitle: 'Mutasi kronologis kas masuk, kas keluar, dan saldo berjalan pembukuan',
      periodLabel: range.label,
      columns: [
        { key: 'tanggal', header: 'Tanggal', type: 'text', width: 19 },
        { key: 'referensi', header: 'Referensi', type: 'text', width: 18 },
        { key: 'sumber', header: 'Sumber', type: 'text', width: 16 },
        { key: 'kategori', header: 'Kategori', type: 'text', width: 18 },
        { key: 'keterangan', header: 'Keterangan', type: 'text', width: 26 },
        { key: 'metode', header: 'Metode', type: 'text', width: 14 },
        { key: 'masuk', header: 'Kas Masuk (Rp)', type: 'currency', width: 15, align: 'right' },
        { key: 'keluar', header: 'Kas Keluar (Rp)', type: 'currency', width: 15, align: 'right' },
        { key: 'saldo', header: 'Saldo (Rp)', type: 'currency', width: 16, align: 'right' },
      ],
      rows,
      totalsRow: {
        tanggal: 'RINGKASAN MUTASI',
        referensi: '',
        sumber: '',
        kategori: '',
        keterangan: `Saldo Awal: ${s.openingBalance.toLocaleString('id-ID')}`,
        metode: '',
        masuk: s.cashInflow,
        keluar: s.cashOutflow,
        saldo: s.closingBalance,
      },
      summary: [
        { label: 'Saldo Awal Periode', value: s.openingBalance, isCurrency: true },
        { label: 'Total Kas Masuk', value: s.cashInflow, isCurrency: true },
        { label: 'Total Kas Keluar', value: s.cashOutflow, isCurrency: true },
        { label: 'Arus Kas Bersih', value: s.netCashflow, isCurrency: true },
        { label: 'Saldo Akhir Pembukuan', value: s.closingBalance, isCurrency: true },
      ],
      notes: baseNotes,
    }
  } else if (reportType === 'transactions') {
    const orderWhere: Prisma.OrderWhereInput = {}
    if (range.from || range.toExclusive) {
      orderWhere.createdAt = {
        ...(range.from ? { gte: range.from } : {}),
        ...(range.toExclusive ? { lt: range.toExclusive } : {}),
      }
    }
    const orders = await prisma.order.findMany({
      where: orderWhere,
      include: {
        user: { select: { name: true } },
        shoeType: { select: { name: true } },
        payment: {
          select: {
            status: true,
            amount: true,
            paymentMethod: true,
            paidAt: true,
            transactionId: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    const rows = orders.map((o) => ({
      orderNumber: o.orderNumber,
      pelanggan: o.user.name,
      layanan: `${o.shoeType.name} (${o.quantity} psg)`,
      statusOrder: o.status,
      statusBayar: o.payment?.status ?? 'BELUM_BAYAR',
      metode: formatPaymentMethodLabel(o.payment?.paymentMethod),
      nominalTagihan: o.payment?.amount ?? o.totalPrice,
      tanggalBayar: o.payment?.paidAt ? formatDateTimeID(o.payment.paidAt) : '-',
    }))

    dataset = {
      title: 'Laporan Rekap Transaksi Order',
      subtitle: 'Daftar pesanan beserta status order, status pembayaran, metode, dan tanggal bayar',
      periodLabel: range.label,
      columns: [
        { key: 'orderNumber', header: 'No. Order', type: 'text', width: 18 },
        { key: 'pelanggan', header: 'Pelanggan', type: 'text', width: 20 },
        { key: 'layanan', header: 'Layanan', type: 'text', width: 22 },
        { key: 'statusOrder', header: 'Status Order', type: 'text', width: 14 },
        { key: 'statusBayar', header: 'Status Bayar', type: 'text', width: 14 },
        { key: 'metode', header: 'Metode', type: 'text', width: 15 },
        { key: 'nominalTagihan', header: 'Nominal (Rp)', type: 'currency', width: 16, align: 'right' },
        { key: 'tanggalBayar', header: 'Tanggal Bayar', type: 'text', width: 19 },
      ],
      rows,
      totalsRow: {
        orderNumber: 'TOTAL ORDER',
        pelanggan: `${orders.length} order`,
        layanan: '',
        statusOrder: '',
        statusBayar: '',
        metode: '',
        nominalTagihan: rows.reduce((sum, r) => sum + Number(r.nominalTagihan || 0), 0),
        tanggalBayar: '',
      },
      summary: [
        { label: 'Total Order Pada Periode', value: orders.length },
        { label: 'Order Lunas (PAID)', value: orders.filter((o) => o.payment?.status === 'PAID').length },
        { label: 'Order Belum Lunas (Aktif/Selesai)', value: orders.filter((o) => o.status !== 'CANCELLED' && (!o.payment || ['PENDING', 'FAILED'].includes(o.payment.status))).length },
      ],
      notes: baseNotes,
    }
  } else {
    // 'unpaid'
    const rows = data.unpaidOrders.map((o) => ({
      orderNumber: o.orderNumber,
      tanggalOrder: formatDateTimeID(o.createdAt),
      pelanggan: o.customerName,
      layanan: o.shoeTypeName,
      statusOrder: o.orderStatus,
      statusBayar: o.paymentStatus ?? 'BELUM_ADA_PAYMENT',
      nominalTagihan: o.payableAmount,
    }))

    dataset = {
      title: 'Laporan Tagihan Belum Lunas',
      subtitle: 'Order aktif/selesai (selain dibatalkan) yang belum memiliki pembayaran terkonfirmasi',
      periodLabel: 'Posisi Terkini (Semua Order Aktif/Selesai Belum Lunas)',
      columns: [
        { key: 'orderNumber', header: 'No. Order', type: 'text', width: 18 },
        { key: 'tanggalOrder', header: 'Tanggal Order', type: 'text', width: 20 },
        { key: 'pelanggan', header: 'Pelanggan', type: 'text', width: 22 },
        { key: 'layanan', header: 'Layanan', type: 'text', width: 22 },
        { key: 'statusOrder', header: 'Status Order', type: 'text', width: 14 },
        { key: 'statusBayar', header: 'Status Pembayaran', type: 'text', width: 18 },
        { key: 'nominalTagihan', header: 'Nilai Tagihan (Rp)', type: 'currency', width: 18, align: 'right' },
      ],
      rows,
      totalsRow: {
        orderNumber: 'TOTAL TAGIHAN BELUM LUNAS',
        tanggalOrder: `${rows.length} order`,
        pelanggan: '',
        layanan: '',
        statusOrder: '',
        statusBayar: '',
        nominalTagihan: s.unpaidOrdersTotal,
      },
      summary: [
        { label: 'Jumlah Order Belum Lunas', value: s.unpaidOrdersCount },
        { label: 'Total Nilai Tagihan Belum Lunas', value: s.unpaidOrdersTotal, isCurrency: true },
      ],
      notes: [
        'Tagihan belum lunas bukan merupakan pendapatan pada laporan berbasis kas.',
        'Order berstatus CANCELLED dikecualikan dari daftar tagihan belum lunas.',
      ],
    }
  }

  return {
    reportType,
    period: {
      from: range.fromDateStr,
      to: range.toDateStr,
      label: range.label,
    },
    summary: s,
    dataset,
    reconciliationItems: data.reconciliationItems,
  }
}

/**
 * Unified revenue stats for legacy endpoints (/api/admin/stats, /api/admin/revenue)
 * Uses confirmed Payment (paidAt) minus actual PaymentRefund (refundedAt) instead of Order.totalPrice!
 */
export async function getUnifiedRevenueStats() {
  const [totalOrders, activeOrders, completedOrders, cancelledOrders, totalUsers, paymentAgg, refundAgg] =
    await Promise.all([
      prisma.order.count(),
      prisma.order.count({
        where: { status: { in: ['BOOKED', 'PICKUP', 'WASHING', 'DRYING', 'DELIVERY'] } },
      }),
      prisma.order.count({ where: { status: 'DONE' } }),
      prisma.order.count({ where: { status: 'CANCELLED' } }),
      prisma.user.count({ where: { role: 'USER' } }),
      prisma.payment.aggregate({
        where: { status: { in: ['PAID', 'REFUNDED'] }, paidAt: { not: null } },
        _sum: { amount: true },
      }),
      prisma.paymentRefund.aggregate({
        where: { status: 'ACTIVE', verificationStatus: 'VERIFIED' },
        _sum: { amount: true },
      }),
    ])

  const grossLaundryRevenue = toSafeNumber(paymentAgg._sum.amount)
  const totalRefunds = toSafeNumber(refundAgg._sum.amount)
  const netLaundryRevenue = grossLaundryRevenue - totalRefunds

  return {
    totalOrders,
    activeOrders,
    completedOrders,
    cancelledOrders,
    totalUsers,
    grossLaundryRevenue,
    totalRefunds,
    totalRevenue: netLaundryRevenue,
  }
}

export async function getUnifiedSixMonthRevenueBreakdown() {
  const now = new Date()
  const wibStr = formatWibDateStr(now)
  const [y, m] = wibStr.split('-').map(Number)
  const startMonthDate = new Date(Date.UTC(y, m - 6, 1) - 7 * 60 * 60 * 1000)

  const [payments, refunds, orderStatusGroups] = await Promise.all([
    prisma.payment.findMany({
      where: {
        status: { in: ['PAID', 'REFUNDED'] },
        paidAt: { not: null, gte: startMonthDate },
      },
      include: {
        order: { include: { shoeType: { select: { name: true } } } },
      },
    }),
    prisma.paymentRefund.findMany({
      where: {
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        refundedAt: { gte: startMonthDate },
      },
      include: {
        payment: { include: { order: { include: { shoeType: { select: { name: true } } } } } },
      },
    }),
    prisma.order.groupBy({
      by: ['status'],
      _count: { status: true },
    }),
  ])

  const monthlyMap = new Map<string, number>()
  for (const p of payments) {
    if (!p.paidAt) continue
    const key = formatWibMonthKey(p.paidAt)
    monthlyMap.set(key, (monthlyMap.get(key) ?? 0) + p.amount)
  }
  for (const r of refunds) {
    const key = formatWibMonthKey(r.refundedAt)
    monthlyMap.set(key, (monthlyMap.get(key) ?? 0) - toSafeNumber(r.amount))
  }

  const monthly: Array<{ month: string; revenue: number }> = []
  for (let i = 5; i >= 0; i--) {
    const target = new Date(Date.UTC(y, m - 1 - i, 15))
    const key = formatWibMonthKey(target)
    const label = new Intl.DateTimeFormat('id-ID', {
      month: 'short',
      year: 'numeric',
      timeZone: WIB_TIMEZONE,
    }).format(target)
    monthly.push({ month: label, revenue: monthlyMap.get(key) ?? 0 })
  }

  const serviceMap = new Map<string, { name: string; revenue: number; count: number }>()
  for (const p of payments) {
    const name = p.order.shoeType.name
    const cur = serviceMap.get(name) ?? { name, revenue: 0, count: 0 }
    cur.revenue += p.amount
    cur.count += 1
    serviceMap.set(name, cur)
  }
  for (const r of refunds) {
    const name = r.payment.order.shoeType.name
    const cur = serviceMap.get(name) ?? { name, revenue: 0, count: 0 }
    cur.revenue -= toSafeNumber(r.amount)
    serviceMap.set(name, cur)
  }

  const byService = Array.from(serviceMap.values()).sort((a, b) => b.revenue - a.revenue)
  const statusMap: Record<string, number> = {}
  for (const s of orderStatusGroups) {
    statusMap[s.status] = s._count.status
  }

  return { monthly, byService, statusMap }
}
