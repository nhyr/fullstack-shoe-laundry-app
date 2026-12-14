'use client'
import { useCallback, useEffect, useState } from 'react'
import {
  Search,
  Settings,
  RotateCcw,
  AlertTriangle,
  Info,
  X,
  Loader2,
  CheckCircle2,
} from 'lucide-react'
import {
  financeFetch,
  formatCurrencyIDR,
  formatDateWib,
  todayWibInputStr,
} from '@/lib/finance/client'
import { formatPaymentMethodLabel, PAYMENT_METHOD_OPTIONS } from '@/lib/finance/validation'
import {
  FinanceSkeleton,
  PeriodFilterBar,
  ToastBanner,
  type PeriodFilterState,
  type ToastState,
} from '@/components/admin/finance/FinanceShared'

interface CashflowEntry {
  id: string
  date: string
  referenceNumber: string
  source: string
  sourceLabel: string
  category: string
  classification: string
  description: string
  paymentMethod: string
  cashIn: number
  cashOut: number
  runningBalance: number
}

interface ReconciliationItem {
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

interface CashflowResponse {
  period: { from: string | null; to: string | null; label: string }
  openingBalanceConfig: {
    id: string
    amount: number
    effectiveDate: string
    notes: string | null
    updatedAt: string
    createdByName: string
    updatedByName: string | null
  } | null
  summary: {
    openingBalance: number
    cashInflow: number
    cashOutflow: number
    netCashflow: number
    closingBalance: number
  }
  entries: CashflowEntry[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
  reconciliationItems: ReconciliationItem[]
}

interface RefundablePayment {
  paymentId: string
  orderNumber: string
  customerName: string
  paidAmount: number
  refundedTotal: number
  remainingRefundable: number
  status: string
  paidAt: string | null
  paymentMethod: string | null
}

export default function FinanceCashflowPage() {
  const [filter, setFilter] = useState<PeriodFilterState>({ period: 'month', from: '', to: '' })
  const [sourceFilter, setSourceFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [data, setData] = useState<CashflowResponse | null>(null)
  const [refundablePayments, setRefundablePayments] = useState<RefundablePayment[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<ToastState | null>(null)

  // Modal Saldo Awal
  const [obModalOpen, setObModalOpen] = useState(false)
  const [obForm, setObForm] = useState({
    amount: '0',
    effectiveDate: todayWibInputStr(),
    notes: '',
    reason: '',
  })
  const [obSaving, setObSaving] = useState(false)

  // Modal Refund
  const [refundModalOpen, setRefundModalOpen] = useState(false)
  const [refundForm, setRefundForm] = useState({
    paymentId: '',
    amount: '',
    refundedAt: todayWibInputStr(),
    paymentMethod: 'BANK_TRANSFER',
    externalReference: '',
    reason: '',
  })
  const [refundSaving, setRefundSaving] = useState(false)

  // Modal Rekonsiliasi paidAt
  const [reconcileTarget, setReconcileTarget] = useState<ReconciliationItem | null>(null)
  const [reconcileForm, setReconcileForm] = useState({ paidAt: todayWibInputStr(), reason: '' })
  const [reconcileSaving, setReconcileSaving] = useState(false)

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message })
    setTimeout(() => setToast(null), 4000)
  }

  const loadData = useCallback(async () => {
    if (filter.period === 'custom' && (!filter.from || !filter.to)) return
    setLoading(true)
    try {
      const params = new URLSearchParams({
        period: filter.period,
        page: String(page),
        limit: '25',
        source: sourceFilter,
      })
      if (search.trim()) params.set('search', search.trim())
      if (filter.period === 'custom') {
        params.set('from', filter.from)
        params.set('to', filter.to)
      }

      const [cfRes, rfRes] = await Promise.all([
        financeFetch<CashflowResponse>(`/api/admin/finance/cashflow?${params.toString()}`),
        financeFetch<{ refundablePayments: RefundablePayment[] }>('/api/admin/finance/refunds'),
      ])
      setData(cfRes)
      setRefundablePayments(rfRes.refundablePayments)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal memuat buku kas')
    } finally {
      setLoading(false)
    }
  }, [filter, page, sourceFilter, search])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadData])

  const openOpeningBalanceModal = () => {
    const cfg = data?.openingBalanceConfig
    setObForm({
      amount: cfg ? String(cfg.amount) : '0',
      effectiveDate: cfg ? cfg.effectiveDate.slice(0, 10) : todayWibInputStr(),
      notes: cfg?.notes ?? '',
      reason: '',
    })
    setObModalOpen(true)
  }

  const handleSaveOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault()
    setObSaving(true)
    try {
      await financeFetch('/api/admin/finance/opening-balance', {
        method: 'PUT',
        body: JSON.stringify({
          amount: Number(obForm.amount),
          effectiveDate: obForm.effectiveDate,
          notes: obForm.notes || null,
          reason: obForm.reason || 'Pengaturan saldo awal pembukuan',
        }),
      })
      showToast('success', 'Saldo awal pembukuan berhasil disimpan')
      setObModalOpen(false)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal menyimpan saldo awal')
    } finally {
      setObSaving(false)
    }
  }

  const openRefundModalFor = (paymentId?: string) => {
    const target = refundablePayments.find((p) => p.paymentId === paymentId)
    setRefundForm({
      paymentId: paymentId ?? '',
      amount: target ? String(target.remainingRefundable) : '',
      refundedAt: todayWibInputStr(),
      paymentMethod: target?.paymentMethod || 'BANK_TRANSFER',
      externalReference: '',
      reason: '',
    })
    setRefundModalOpen(true)
  }

  const handleSaveRefund = async (e: React.FormEvent) => {
    e.preventDefault()
    setRefundSaving(true)
    try {
      await financeFetch('/api/admin/finance/refunds', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: refundForm.paymentId,
          amount: Number(refundForm.amount),
          refundedAt: refundForm.refundedAt,
          paymentMethod: refundForm.paymentMethod,
          externalReference: refundForm.externalReference || null,
          reason: refundForm.reason,
        }),
      })
      showToast('success', 'Refund aktual berhasil dicatat & masuk buku kas')
      setRefundModalOpen(false)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal mencatat refund')
    } finally {
      setRefundSaving(false)
    }
  }

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reconcileTarget) return
    setReconcileSaving(true)
    try {
      await financeFetch('/api/admin/finance/reconcile', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: reconcileTarget.paymentId,
          paidAt: reconcileForm.paidAt,
          reason: reconcileForm.reason,
        }),
      })
      showToast('success', `paidAt untuk ${reconcileTarget.orderNumber} berhasil direkonsiliasi`)
      setReconcileTarget(null)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal rekonsiliasi data')
    } finally {
      setReconcileSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <ToastBanner toast={toast} onClose={() => setToast(null)} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Buku Kas &amp; Refund</h1>
          <p className="text-sm text-slate-500 mt-1">
            Daftar arus masuk, arus keluar, saldo berjalan pembukuan, saldo awal, dan pencatatan refund aktual
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openOpeningBalanceModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition"
          >
            <Settings className="w-4 h-4" /> Atur Saldo Awal
          </button>
          <button
            type="button"
            onClick={() => openRefundModalFor()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition"
          >
            <RotateCcw className="w-4 h-4" /> Catat Refund Aktual
          </button>
        </div>
      </div>

      <PeriodFilterBar
        value={filter}
        onChange={(next) => {
          setPage(1)
          setFilter(next)
        }}
        activeLabel={data?.period.label}
      />

      <div className="bg-slate-900 text-slate-100 rounded-2xl px-4 py-3 flex items-start gap-3 text-xs">
        <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-white">Keterangan Saldo Pembukuan:</span> Saldo buku kas ini merupakan{' '}
          <strong>saldo menurut pembukuan sistem</strong>, bukan saldo rekening bank aktual. Pembayaran Midtrans
          terkonfirmasi tercatat pada tanggal konfirmasi (<code className="text-emerald-300">paidAt</code>), meskipun
          pencairan dana ke rekening merchant mengikuti jadwal settlement.
        </div>
      </div>

      {/* Reconciliation Warning */}
      {data && data.reconciliationItems.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            Data Lama Membutuhkan Rekonsiliasi ({data.reconciliationItems.length})
          </div>
          <div className="space-y-2">
            {data.reconciliationItems.map((item) => (
              <div
                key={`${item.paymentId}-${item.issue}`}
                className="bg-white border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900">{item.orderNumber}</span> · {item.customerName} ·{' '}
                  <span className="font-semibold text-slate-700">{formatCurrencyIDR(item.amount)}</span>
                  <p className="text-amber-800 mt-0.5">{item.message}</p>
                </div>
                {item.issue === 'PAID_MISSING_PAID_AT' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setReconcileTarget(item)
                      setReconcileForm({ paidAt: todayWibInputStr(), reason: '' })
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700"
                  >
                    Rekonsiliasi Tanggal Bayar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openRefundModalFor(item.paymentId)}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700"
                  >
                    Lengkapi Detail Refund
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <span className="text-[11px] font-semibold text-slate-500">Saldo Awal Periode</span>
            <p className="text-lg font-bold text-slate-900 mt-1">{formatCurrencyIDR(data.summary.openingBalance)}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {data.openingBalanceConfig
                ? `Mulai pembukuan: ${formatDateWib(data.openingBalanceConfig.effectiveDate)}`
                : 'Saldo awal belum diatur (0)'}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <span className="text-[11px] font-semibold text-slate-500">Total Kas Masuk</span>
            <p className="text-lg font-bold text-emerald-700 mt-1">{formatCurrencyIDR(data.summary.cashInflow)}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Order + Pemasukan Lain + Modal</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <span className="text-[11px] font-semibold text-slate-500">Total Kas Keluar</span>
            <p className="text-lg font-bold text-rose-600 mt-1">{formatCurrencyIDR(data.summary.cashOutflow)}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Beban + Refund + Prive</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <span className="text-[11px] font-semibold text-slate-500">Arus Kas Bersih</span>
            <p
              className={`text-lg font-bold mt-1 ${
                data.summary.netCashflow >= 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {formatCurrencyIDR(data.summary.netCashflow)}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">Kas Masuk - Kas Keluar</p>
          </div>
          <div className="bg-emerald-600 text-white rounded-2xl p-4">
            <span className="text-[11px] font-semibold text-emerald-100">Saldo Akhir Pembukuan</span>
            <p className="text-lg font-bold mt-1">{formatCurrencyIDR(data.summary.closingBalance)}</p>
            <p className="text-[11px] text-emerald-100/90 mt-0.5">Saldo Awal + Arus Kas Bersih</p>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => {
                setPage(1)
                setSearch(e.target.value)
              }}
              placeholder="Cari referensi, keterangan, kategori..."
              className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => {
              setPage(1)
              setSourceFilter(e.target.value)
            }}
            className="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="ALL">Semua Sumber Mutasi</option>
            <option value="ORDER_PAYMENT">Pembayaran Order</option>
            <option value="MANUAL_INCOME">Pemasukan Lain</option>
            <option value="CAPITAL_INFLOW">Setoran Modal</option>
            <option value="EXPENSE">Pengeluaran Operasional</option>
            <option value="CAPITAL_OUTFLOW">Penarikan Modal</option>
            <option value="REFUND">Refund Pelanggan</option>
          </select>
        </div>
      </div>

      {loading || !data ? (
        <FinanceSkeleton />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          {data.entries.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Belum ada mutasi buku kas pada periode dan filter ini
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">Tanggal</th>
                    <th className="px-4 py-3 text-left font-semibold">No. Referensi</th>
                    <th className="px-4 py-3 text-left font-semibold">Sumber</th>
                    <th className="px-4 py-3 text-left font-semibold">Kategori</th>
                    <th className="px-4 py-3 text-left font-semibold">Keterangan</th>
                    <th className="px-4 py-3 text-left font-semibold">Metode</th>
                    <th className="px-4 py-3 text-right font-semibold">Kas Masuk</th>
                    <th className="px-4 py-3 text-right font-semibold">Kas Keluar</th>
                    <th className="px-4 py-3 text-right font-semibold">Saldo Berjalan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.entries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateWib(entry.date, true)}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-700 whitespace-nowrap">
                        {entry.referenceNumber}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            entry.cashIn > 0
                              ? entry.source === 'CAPITAL_INFLOW'
                                ? 'bg-indigo-100 text-indigo-700'
                                : 'bg-emerald-100 text-emerald-700'
                              : entry.source === 'REFUND'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {entry.sourceLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{entry.category}</td>
                      <td className="px-4 py-3 text-xs text-slate-700 max-w-xs truncate">
                        {entry.description}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {formatPaymentMethodLabel(entry.paymentMethod)}
                      </td>
                      <td className="px-4 py-3 text-xs text-right font-semibold text-emerald-700 whitespace-nowrap">
                        {entry.cashIn > 0 ? formatCurrencyIDR(entry.cashIn) : '-'}
                      </td>
                      <td className="px-4 py-3 text-xs text-right font-semibold text-rose-600 whitespace-nowrap">
                        {entry.cashOut > 0 ? formatCurrencyIDR(entry.cashOut) : '-'}
                      </td>
                      <td className="px-4 py-3 text-xs text-right font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrencyIDR(entry.runningBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.pagination.totalPages > 1 && (
            <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                Halaman {data.pagination.page} dari {data.pagination.totalPages} ({data.pagination.total} mutasi)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Pengaturan Saldo Awal */}
      {obModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-bold text-slate-900">Pengaturan Saldo Awal Pembukuan</h2>
              <button type="button" onClick={() => setObModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveOpeningBalance} className="p-6 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600">
                Hanya satu saldo awal aktif yang disimpan untuk mencegah duplikasi atau tumpang tindih. Perubahan tercatat dalam audit log.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nominal Saldo Awal (Rp) *</label>
                <input
                  required
                  type="number"
                  min={0}
                  step={1}
                  value={obForm.amount}
                  onChange={(e) => setObForm((p) => ({ ...p, amount: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tanggal Mulai Pembukuan *</label>
                <input
                  required
                  type="date"
                  value={obForm.effectiveDate}
                  onChange={(e) => setObForm((p) => ({ ...p, effectiveDate: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Catatan</label>
                <input
                  value={obForm.notes}
                  onChange={(e) => setObForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Misal: Saldo kas awal periode pembukuan"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Alasan Perubahan (Audit)</label>
                <input
                  value={obForm.reason}
                  onChange={(e) => setObForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Contoh: Inisialisasi pembukuan awal"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="flex gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setObModalOpen(false)}
                  className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={obSaving}
                  className="flex-1 bg-emerald-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {obSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan Saldo Awal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Catat Refund */}
      {refundModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-bold text-slate-900">Catat Refund Aktual Pelanggan</h2>
              <button type="button" onClick={() => setRefundModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRefund} className="p-6 space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
                Refund mengurangi pendapatan laundry pada tanggal refund aktual dan dicatat sebagai kas keluar (bukan beban operasional). Total refund tidak dapat melebihi nominal pembayaran asal.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Pembayaran Order Asal *</label>
                <select
                  required
                  value={refundForm.paymentId}
                  onChange={(e) => {
                    const found = refundablePayments.find((p) => p.paymentId === e.target.value)
                    setRefundForm((p) => ({
                      ...p,
                      paymentId: e.target.value,
                      amount: found ? String(found.remainingRefundable) : '',
                      paymentMethod: found?.paymentMethod || 'BANK_TRANSFER',
                    }))
                  }}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="">-- Pilih Pembayaran Terkonfirmasi --</option>
                  {refundablePayments.map((p) => (
                    <option key={p.paymentId} value={p.paymentId}>
                      {p.orderNumber} — {p.customerName} (Sisa dapat direfund: {formatCurrencyIDR(p.remainingRefundable)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nominal Refund (Rp) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={refundForm.amount}
                    onChange={(e) => setRefundForm((p) => ({ ...p, amount: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tanggal Refund Aktual *</label>
                  <input
                    required
                    type="date"
                    value={refundForm.refundedAt}
                    onChange={(e) => setRefundForm((p) => ({ ...p, refundedAt: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Metode Pengembalian</label>
                  <select
                    value={refundForm.paymentMethod}
                    onChange={(e) => setRefundForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {PAYMENT_METHOD_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Referensi Refund</label>
                  <input
                    value={refundForm.externalReference}
                    onChange={(e) => setRefundForm((p) => ({ ...p, externalReference: e.target.value }))}
                    placeholder="No. bukti transfer / Midtrans ID"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Alasan Refund *</label>
                <textarea
                  required
                  rows={2}
                  value={refundForm.reason}
                  onChange={(e) => setRefundForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Contoh: Order dibatalkan pelanggan sebelum proses cuci"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                />
              </div>
              <div className="flex gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRefundModalOpen(false)}
                  className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={refundSaving}
                  className="flex-1 bg-amber-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-amber-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {refundSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan Refund
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Rekonsiliasi paidAt */}
      {reconcileTarget && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-amber-600" />
                <h2 className="font-bold text-slate-900">Rekonsiliasi Tanggal Bayar</h2>
              </div>
              <button type="button" onClick={() => setReconcileTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleReconcileSubmit} className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Order <strong>{reconcileTarget.orderNumber}</strong> ({formatCurrencyIDR(reconcileTarget.amount)}) berstatus{' '}
                <strong>{reconcileTarget.paymentStatus}</strong> tanpa <code className="bg-slate-100 px-1 rounded">paidAt</code>.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tanggal Pembayaran Aktual *</label>
                <input
                  required
                  type="date"
                  value={reconcileForm.paidAt}
                  onChange={(e) => setReconcileForm((p) => ({ ...p, paidAt: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Alasan / Bukti Rekonsiliasi *</label>
                <input
                  required
                  value={reconcileForm.reason}
                  onChange={(e) => setReconcileForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Contoh: Sesuai mutasi settlement Midtrans"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setReconcileTarget(null)}
                  className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={reconcileSaving}
                  className="flex-1 bg-amber-600 text-white py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2"
                >
                  {reconcileSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan Rekonsiliasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
