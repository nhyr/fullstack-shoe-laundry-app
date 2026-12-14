import { z } from 'zod'
import { isValidDateStr } from './timezone'

export const PAYMENT_METHOD_OPTIONS = [
  { value: 'CASH', label: 'Tunai' },
  { value: 'BANK_TRANSFER', label: 'Transfer Bank' },
  { value: 'QRIS', label: 'QRIS' },
  { value: 'EWALLET', label: 'E-Wallet' },
  { value: 'DEBIT_CREDIT', label: 'Kartu Debit/Kredit' },
  { value: 'OTHER', label: 'Lainnya' },
] as const

export function formatPaymentMethodLabel(method: string | null | undefined): string {
  if (!method) return '-'
  const map: Record<string, string> = {
    CASH: 'Tunai',
    cash_cod: 'Tunai / COD',
    BANK_TRANSFER: 'Transfer Bank',
    bank_transfer: 'Transfer Bank',
    bca_va: 'BCA Virtual Account',
    bni_va: 'BNI Virtual Account',
    bri_va: 'BRI Virtual Account',
    permata_va: 'Permata Virtual Account',
    echannel: 'Mandiri Bill',
    QRIS: 'QRIS',
    qris: 'QRIS',
    gopay: 'GoPay',
    shopeepay: 'ShopeePay',
    EWALLET: 'E-Wallet',
    credit_card: 'Kartu Kredit',
    DEBIT_CREDIT: 'Kartu Debit/Kredit',
    cstore: 'Minimarket',
    OTHER: 'Lainnya',
  }
  return map[method] ?? method.replace(/_/g, ' ').toUpperCase()
}

export function toSafeNumber(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  if (typeof value === 'bigint') {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new Error('Nominal melebihi batas aman presisi integer')
    }
    return Number(value)
  }
  return Math.trunc(value)
}

export function generateFinanceRef(prefix: 'INC' | 'EXP' | 'RFD' | 'CASH'): string {
  const now = new Date()
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000)
  const datePart = wib.toISOString().slice(0, 10).replace(/-/g, '')
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
  const ms = String(now.getUTCMilliseconds()).padStart(3, '0')
  return `${prefix}-${datePart}-${ms}${rand}`
}

const dateInputSchema = z.string().trim().refine(
  (val) => {
    if (isValidDateStr(val)) return true
    const parsed = new Date(val)
    return !Number.isNaN(parsed.getTime())
  },
  { message: 'Tanggal transaksi tidak valid' }
)

export const financeFilterQuerySchema = z.object({
  period: z.enum(['today', 'week', 'month', 'year', 'custom', 'all', 'daily', 'weekly', 'monthly', 'yearly']).optional().default('month'),
  from: z.string().trim().optional().refine((v) => !v || isValidDateStr(v), { message: 'Format tanggal from harus YYYY-MM-DD' }),
  to: z.string().trim().optional().refine((v) => !v || isValidDateStr(v), { message: 'Format tanggal to harus YYYY-MM-DD' }),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  search: z.string().trim().max(100).optional().default(''),
  categoryId: z.string().uuid().optional().or(z.literal('')).default(''),
  paymentMethod: z.string().trim().max(50).optional().default(''),
  status: z.enum(['ALL', 'ACTIVE', 'VOID']).optional().default('ACTIVE'),
  classification: z.enum(['ALL', 'OPERATIONAL', 'CAPITAL', 'NON_OPERATIONAL']).optional().default('ALL'),
  sortBy: z.enum(['date', 'amount', 'createdAt']).optional().default('date'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
})

export const createFinanceEntrySchema = z.object({
  categoryId: z.string().uuid('Kategori wajib dipilih'),
  title: z.string().trim().min(2, 'Keterangan minimal 2 karakter').max(150, 'Keterangan maksimal 150 karakter'),
  amount: z.coerce.number().int('Nominal harus bilangan bulat Rupiah').positive('Nominal harus lebih dari 0').max(10_000_000_000, 'Nominal terlalu besar'),
  transactionDate: dateInputSchema,
  paymentMethod: z.string().trim().min(1, 'Metode pembayaran wajib diisi').max(50),
  description: z.string().trim().max(1000).optional().nullable(),
  reference: z.string().trim().max(100).optional().nullable(),
  proofUrl: z.string().trim().max(500).optional().nullable(),
  proofPublicId: z.string().trim().max(255).optional().nullable(),
  proofResourceType: z.string().trim().max(30).optional().nullable(),
  proofMimeType: z.string().trim().max(100).optional().nullable(),
})

export const updateFinanceEntrySchema = createFinanceEntrySchema.partial().extend({
  reason: z.string().trim().max(500).optional(),
})

export const voidFinanceEntrySchema = z.object({
  reason: z.string().trim().min(3, 'Alasan pembatalan wajib diisi minimal 3 karakter').max(500),
})

export const createCategorySchema = z.object({
  name: z.string().trim().min(2, 'Nama kategori minimal 2 karakter').max(100),
  type: z.enum(['INCOME', 'EXPENSE']),
  classification: z.enum(['OPERATIONAL', 'CAPITAL', 'NON_OPERATIONAL']).default('OPERATIONAL'),
  description: z.string().trim().max(500).optional().nullable(),
})

export const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  classification: z.enum(['OPERATIONAL', 'CAPITAL', 'NON_OPERATIONAL']).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
})

export const createRefundSchema = z.object({
  paymentId: z.string().uuid('Payment ID tidak valid'),
  amount: z.coerce.number().int('Nominal refund harus bilangan bulat').positive('Nominal refund harus lebih dari 0'),
  refundedAt: dateInputSchema,
  paymentMethod: z.string().trim().min(1).max(50).optional().nullable(),
  reason: z.string().trim().min(3, 'Alasan refund wajib diisi').max(500),
  externalReference: z.string().trim().max(120).optional().nullable(),
})

export const upsertOpeningBalanceSchema = z.object({
  amount: z.coerce.number().int('Saldo awal harus bilangan bulat Rupiah').min(0, 'Saldo awal tidak boleh negatif').max(100_000_000_000),
  effectiveDate: dateInputSchema,
  notes: z.string().trim().max(500).optional().nullable(),
  reason: z.string().trim().max(500).optional(),
})

export const confirmCashPaymentSchema = z.object({
  orderId: z.string().uuid('Order ID tidak valid'),
  amount: z.coerce.number().int('Nominal harus bilangan bulat').positive('Nominal harus lebih dari 0'),
  paidAt: dateInputSchema.optional(),
  reference: z.string().trim().min(3, 'Nomor referensi/kwitansi tunai wajib diisi').max(100),
  notes: z.string().trim().max(500).optional().nullable(),
})

export const reportTypeSchema = z.enum([
  'income',
  'expense',
  'profit_loss',
  'cashflow',
  'transactions',
  'unpaid',
])

export const exportFormatSchema = z.enum(['csv', 'xlsx', 'pdf'])
