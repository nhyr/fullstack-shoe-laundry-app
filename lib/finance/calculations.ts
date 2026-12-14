export type CashflowSourceType =
  | 'ORDER_PAYMENT'
  | 'MANUAL_INCOME'
  | 'CAPITAL_INFLOW'
  | 'EXPENSE'
  | 'CAPITAL_OUTFLOW'
  | 'REFUND'

export interface NormalizedPaymentRecord {
  id: string
  orderId: string
  orderNumber: string
  customerName: string
  shoeTypeName: string
  amount: number
  status: string
  paymentMethod: string | null
  paidAt: Date | null
  transactionId: string | null
}

export interface NormalizedRefundRecord {
  id: string
  paymentId: string
  refundNumber: string
  orderNumber: string
  customerName: string
  amount: number
  refundedAt: Date
  paymentMethod: string | null
  reason: string | null
  source: string
  verificationStatus: string
}

export interface NormalizedManualEntry {
  id: string
  referenceNumber: string
  title: string
  description: string | null
  categoryId: string
  categoryName: string
  classification: 'OPERATIONAL' | 'CAPITAL' | 'NON_OPERATIONAL'
  amount: number
  transactionDate: Date
  paymentMethod: string
  reference: string | null
}

export interface UnpaidOrderRecord {
  id: string
  orderNumber: string
  customerName: string
  shoeTypeName: string
  orderStatus: string
  paymentStatus: string | null
  payableAmount: number
  createdAt: Date
}

export interface FinanceSummaryMetrics {
  grossLaundryIncome: number
  actualRefunds: number
  netLaundryIncome: number
  otherOperationalIncome: number
  nonOperationalIncome: number
  capitalInflow: number
  totalRevenue: number
  totalOperationalExpense: number
  nonOperationalExpense: number
  capitalOutflow: number
  operatingSurplus: number
  operatingMarginPercent: number
  cashInflow: number
  cashOutflow: number
  netCashflow: number
  openingBalance: number
  closingBalance: number
  unpaidOrdersCount: number
  unpaidOrdersTotal: number
  confirmedOrderPaymentsCount: number
  refundsCount: number
}

export interface CashflowEntry {
  id: string
  date: string
  referenceNumber: string
  source: CashflowSourceType
  sourceLabel: string
  category: string
  classification: 'OPERATIONAL' | 'CAPITAL' | 'NON_OPERATIONAL'
  description: string
  paymentMethod: string
  cashIn: number
  cashOut: number
  runningBalance: number
  entityId: string
  entityType: string
}

export interface ComputeSummaryInput {
  payments: NormalizedPaymentRecord[]
  refunds: NormalizedRefundRecord[]
  incomes: NormalizedManualEntry[]
  expenses: NormalizedManualEntry[]
  openingBalance: number
  unpaidOrders: UnpaidOrderRecord[]
}

export function computeFinanceSummary(input: ComputeSummaryInput): FinanceSummaryMetrics {
  const grossLaundryIncome = input.payments.reduce((sum, p) => sum + p.amount, 0)
  const actualRefunds = input.refunds.reduce((sum, r) => sum + r.amount, 0)
  const netLaundryIncome = grossLaundryIncome - actualRefunds

  let otherOperationalIncome = 0
  let capitalInflow = 0
  let nonOperationalIncome = 0
  for (const inc of input.incomes) {
    if (inc.classification === 'OPERATIONAL') otherOperationalIncome += inc.amount
    else if (inc.classification === 'CAPITAL') capitalInflow += inc.amount
    else nonOperationalIncome += inc.amount
  }

  let totalOperationalExpense = 0
  let capitalOutflow = 0
  let nonOperationalExpense = 0
  for (const exp of input.expenses) {
    if (exp.classification === 'OPERATIONAL') totalOperationalExpense += exp.amount
    else if (exp.classification === 'CAPITAL') capitalOutflow += exp.amount
    else nonOperationalExpense += exp.amount
  }

  const totalRevenue = netLaundryIncome + otherOperationalIncome
  const operatingSurplus = totalRevenue - totalOperationalExpense
  const operatingMarginPercent =
    totalRevenue > 0 ? Number(((operatingSurplus / totalRevenue) * 100).toFixed(2)) : 0

  const cashInflow =
    grossLaundryIncome + otherOperationalIncome + capitalInflow + nonOperationalIncome
  const cashOutflow =
    totalOperationalExpense + actualRefunds + capitalOutflow + nonOperationalExpense
  const netCashflow = cashInflow - cashOutflow
  const closingBalance = input.openingBalance + netCashflow

  const unpaidOrdersCount = input.unpaidOrders.length
  const unpaidOrdersTotal = input.unpaidOrders.reduce((sum, o) => sum + o.payableAmount, 0)

  return {
    grossLaundryIncome,
    actualRefunds,
    netLaundryIncome,
    otherOperationalIncome,
    nonOperationalIncome,
    capitalInflow,
    totalRevenue,
    totalOperationalExpense,
    nonOperationalExpense,
    capitalOutflow,
    operatingSurplus,
    operatingMarginPercent,
    cashInflow,
    cashOutflow,
    netCashflow,
    openingBalance: input.openingBalance,
    closingBalance,
    unpaidOrdersCount,
    unpaidOrdersTotal,
    confirmedOrderPaymentsCount: input.payments.length,
    refundsCount: input.refunds.length,
  }
}

export function buildCashflowLedger(params: {
  openingBalance: number
  payments: NormalizedPaymentRecord[]
  refunds: NormalizedRefundRecord[]
  incomes: NormalizedManualEntry[]
  expenses: NormalizedManualEntry[]
}): CashflowEntry[] {
  type RawItem = Omit<CashflowEntry, 'runningBalance'> & { sortTime: number }
  const raw: RawItem[] = []

  for (const p of params.payments) {
    if (!p.paidAt) continue
    raw.push({
      id: `PAY-${p.id}`,
      date: p.paidAt.toISOString(),
      sortTime: p.paidAt.getTime(),
      referenceNumber: p.transactionId || p.orderNumber,
      source: 'ORDER_PAYMENT',
      sourceLabel: 'Pembayaran Order',
      category: p.shoeTypeName || 'Layanan Laundry',
      classification: 'OPERATIONAL',
      description: `Order ${p.orderNumber} — ${p.customerName} (${p.shoeTypeName})`,
      paymentMethod: p.paymentMethod || 'MIDTRANS',
      cashIn: p.amount,
      cashOut: 0,
      entityId: p.id,
      entityType: 'PAYMENT',
    })
  }

  for (const r of params.refunds) {
    raw.push({
      id: `RFD-${r.id}`,
      date: r.refundedAt.toISOString(),
      sortTime: r.refundedAt.getTime(),
      referenceNumber: r.refundNumber,
      source: 'REFUND',
      sourceLabel: 'Refund Pelanggan',
      category: 'Pengembalian Dana Order',
      classification: 'OPERATIONAL',
      description: `Refund ${r.orderNumber} — ${r.customerName}${r.reason ? ` (${r.reason})` : ''}`,
      paymentMethod: r.paymentMethod || 'OTHER',
      cashIn: 0,
      cashOut: r.amount,
      entityId: r.id,
      entityType: 'PAYMENT_REFUND',
    })
  }

  for (const inc of params.incomes) {
    const isCapital = inc.classification === 'CAPITAL'
    raw.push({
      id: `INC-${inc.id}`,
      date: inc.transactionDate.toISOString(),
      sortTime: inc.transactionDate.getTime(),
      referenceNumber: inc.referenceNumber,
      source: isCapital ? 'CAPITAL_INFLOW' : 'MANUAL_INCOME',
      sourceLabel: isCapital ? 'Setoran Modal' : 'Pemasukan Lain',
      category: inc.categoryName,
      classification: inc.classification,
      description: inc.title + (inc.reference ? ` [Ref: ${inc.reference}]` : ''),
      paymentMethod: inc.paymentMethod,
      cashIn: inc.amount,
      cashOut: 0,
      entityId: inc.id,
      entityType: 'FINANCE_INCOME',
    })
  }

  for (const exp of params.expenses) {
    const isCapital = exp.classification === 'CAPITAL'
    raw.push({
      id: `EXP-${exp.id}`,
      date: exp.transactionDate.toISOString(),
      sortTime: exp.transactionDate.getTime(),
      referenceNumber: exp.referenceNumber,
      source: isCapital ? 'CAPITAL_OUTFLOW' : 'EXPENSE',
      sourceLabel: isCapital ? 'Penarikan Modal' : 'Pengeluaran',
      category: exp.categoryName,
      classification: exp.classification,
      description: exp.title + (exp.reference ? ` [Ref: ${exp.reference}]` : ''),
      paymentMethod: exp.paymentMethod,
      cashIn: 0,
      cashOut: exp.amount,
      entityId: exp.id,
      entityType: 'FINANCE_EXPENSE',
    })
  }

  // Chronological ascending for running balance
  raw.sort((a, b) => {
    if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime
    return a.referenceNumber.localeCompare(b.referenceNumber)
  })

  let balance = params.openingBalance
  return raw.map((item) => {
    balance = balance + item.cashIn - item.cashOut
    const { sortTime: _ignore, ...entry } = item
    void _ignore
    return {
      ...entry,
      runningBalance: balance,
    }
  })
}

const FORMULA_PREFIX_RE = /^[\t\r\n ]*[=+\-@]/

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel) on user-supplied strings.
 */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  const str = String(value)
  if (typeof value === 'number') return str
  if (FORMULA_PREFIX_RE.test(str)) {
    return `'${str}`
  }
  return str
}
