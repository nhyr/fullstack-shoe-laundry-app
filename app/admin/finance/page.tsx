'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  RotateCcw,
  Receipt,
  AlertTriangle,
  ArrowRight,
  Landmark,
  Info,
} from 'lucide-react'
import { financeFetch, formatCurrencyIDR, formatDateWib } from '@/lib/finance/client'
import {
  FinanceSkeleton,
  PeriodFilterBar,
  type PeriodFilterState,
} from '@/components/admin/finance/FinanceShared'
import {
  HorizontalBreakdownList,
  IncomeVsExpenseChart,
  PaymentMethodComposition,
  SurplusTrendChart,
  type ExpenseCatBreakdown,
  type MethodBreakdown,
  type ServiceBreakdown,
  type TrendPoint,
} from '@/components/admin/finance/FinanceCharts'

interface SummaryData {
  period: { from: string | null; to: string | null; label: string }
  summary: {
    grossLaundryIncome: number
    actualRefunds: number
    netLaundryIncome: number
    otherOperationalIncome: number
    capitalInflow: number
    totalRevenue: number
    totalOperationalExpense: number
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
  charts: {
    trend: TrendPoint[]
    byService: ServiceBreakdown[]
    byPaymentMethod: MethodBreakdown[]
    expenseByCategory: ExpenseCatBreakdown[]
  }
  recentTransactions: Array<{
    id: string
    date: string
    referenceNumber: string
    sourceLabel: string
    category: string
    description: string
    paymentMethod: string
    cashIn: number
    cashOut: number
    runningBalance: number
  }>
  reconciliationItems: Array<{
    paymentId: string
    orderNumber: string
    issue: string
    message: string
  }>
}

export default function FinanceDashboardPage() {
  const [filter, setFilter] = useState<PeriodFilterState>({
    period: 'month',
    from: '',
    to: '',
  })
  const [data, setData] = useState<SummaryData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadData = useCallback(async (f: PeriodFilterState) => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ period: f.period })
      if (f.period === 'custom') {
        if (f.from) params.set('from', f.from)
        if (f.to) params.set('to', f.to)
      }
      const res = await financeFetch<SummaryData>(`/api/admin/finance/summary?${params.toString()}`)
      setData(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard keuangan')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (filter.period === 'custom' && (!filter.from || !filter.to)) return
    const timer = setTimeout(() => {
      void loadData(filter)
    }, 0)
    return () => clearTimeout(timer)
  }, [filter, loadData])

  const s = data?.summary

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard Keuangan</h1>
          <p className="text-sm text-slate-500 mt-1">
            Ringkasan arus kas, pendapatan terkonfirmasi, dan pengeluaran operasional NYUCIIN AJA
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/finance/income"
            className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
          >
            + Catat Pemasukan
          </Link>
          <Link
            href="/admin/finance/expenses"
            className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition"
          >
            + Catat Pengeluaran
          </Link>
          <Link
            href="/admin/finance/reports"
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition"
          >
            Buka Laporan
          </Link>
        </div>
      </div>

      <PeriodFilterBar value={filter} onChange={setFilter} activeLabel={data?.period.label} />

      {/* Bookkeeping Basis Banner */}
      <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl px-4 py-3 flex items-start gap-3 text-xs text-emerald-900">
        <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">Basis Kas &amp; Konfirmasi Pembayaran:</span> Pendapatan dihitung dari{' '}
          <code className="bg-white/80 px-1 py-0.5 rounded">Payment.amount</code> berstatus terkonfirmasi (berdasarkan{' '}
          <code className="bg-white/80 px-1 py-0.5 rounded">paidAt</code> WIB), dikurangi refund aktual. Saldo buku kas
          adalah saldo pembukuan sistem (bukan saldo rekening bank aktual sebelum settlement Midtrans cair).
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {data && data.reconciliationItems.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                {data.reconciliationItems.length} transaksi lama membutuhkan rekonsiliasi data
              </p>
              <p className="mt-0.5 text-amber-800">
                Terdapat pembayaran PAID tanpa paidAt atau REFUNDED tanpa detail refund aktual. Data tidak dikarang otomatis.
              </p>
            </div>
          </div>
          <Link
            href="/admin/finance/cashflow"
            className="text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 px-3 py-1.5 rounded-xl transition"
          >
            Rekonsiliasi di Buku Kas →
          </Link>
        </div>
      )}

      {loading || !s ? (
        <FinanceSkeleton />
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Penerimaan Laundry Bruto</span>
                <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                  <TrendingUp className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-bold text-emerald-700 mt-2">
                {formatCurrencyIDR(s.grossLaundryIncome)}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {s.confirmedOrderPaymentsCount} pembayaran order terkonfirmasi
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Total Refund Aktual</span>
                <span className="p-2 rounded-xl bg-amber-50 text-amber-600">
                  <RotateCcw className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-bold text-amber-700 mt-2">
                {formatCurrencyIDR(s.actualRefunds)}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {s.refundsCount} transaksi refund terverifikasi (pengurang pendapatan)
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Total Pendapatan Bersih</span>
                <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                  <Wallet className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2">
                {formatCurrencyIDR(s.totalRevenue)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Laundry bersih {formatCurrencyIDR(s.netLaundryIncome)} + Lain {formatCurrencyIDR(s.otherOperationalIncome)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Pengeluaran Operasional</span>
                <span className="p-2 rounded-xl bg-rose-50 text-rose-600">
                  <TrendingDown className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-bold text-rose-600 mt-2">
                {formatCurrencyIDR(s.totalOperationalExpense)}
              </p>
              <p className="text-xs text-slate-400 mt-1">Biaya operasional valid pada periode aktif</p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">
                  {s.operatingSurplus >= 0 ? 'Surplus Operasional' : 'Defisit Operasional'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    s.operatingSurplus >= 0
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  Margin {s.operatingMarginPercent}%
                </span>
              </div>
              <p
                className={`text-2xl font-bold mt-2 ${
                  s.operatingSurplus >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {formatCurrencyIDR(s.operatingSurplus)}
              </p>
              <p className="text-xs text-slate-400 mt-1">Estimasi laba/rugi berbasis kas (tanpa modal)</p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Arus Kas Bersih</span>
                <span className="p-2 rounded-xl bg-slate-100 text-slate-700">
                  <Landmark className="w-4 h-4" />
                </span>
              </div>
              <p
                className={`text-2xl font-bold mt-2 ${
                  s.netCashflow >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {formatCurrencyIDR(s.netCashflow)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Masuk {formatCurrencyIDR(s.cashInflow)} · Keluar {formatCurrencyIDR(s.cashOutflow)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Saldo Buku Kas (Sistem)</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                  Pembukuan
                </span>
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2">
                {formatCurrencyIDR(s.closingBalance)}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Saldo awal periode: {formatCurrencyIDR(s.openingBalance)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-amber-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-800">Tagihan Belum Lunas</span>
                <span className="p-2 rounded-xl bg-amber-50 text-amber-600">
                  <Receipt className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-bold text-amber-700 mt-2">
                {formatCurrencyIDR(s.unpaidOrdersTotal)}
              </p>
              <p className="text-xs text-amber-700/80 mt-1">
                {s.unpaidOrdersCount} order aktif/selesai belum lunas (bukan pendapatan)
              </p>
            </div>
          </div>

          {/* Charts Row 1 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h2 className="font-bold text-slate-900 text-base">Pemasukan vs Pengeluaran Operasional</h2>
              <p className="text-xs text-slate-400 mt-0.5 mb-4">
                Perbandingan pendapatan bersih dan pengeluaran per periode
              </p>
              <IncomeVsExpenseChart data={data.charts.trend} />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h2 className="font-bold text-slate-900 text-base">Tren Surplus / Defisit Operasional</h2>
              <p className="text-xs text-slate-400 mt-0.5 mb-4">
                Pergerakan estimasi laba/rugi operasional berbasis kas
              </p>
              <SurplusTrendChart data={data.charts.trend} />
            </div>
          </div>

          {/* Charts Row 2 */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h2 className="font-bold text-slate-900 text-base">Pendapatan per Jenis Layanan</h2>
              <p className="text-xs text-slate-400 mt-0.5 mb-4">Berdasarkan pembayaran order terkonfirmasi</p>
              <HorizontalBreakdownList
                items={data.charts.byService.map((svc) => ({
                  label: svc.name,
                  subLabel: `${svc.count} order`,
                  amount: svc.revenue,
                }))}
                emptyText="Belum ada pendapatan layanan pada periode ini"
                barColorClass="bg-emerald-500"
              />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h2 className="font-bold text-slate-900 text-base">Komposisi Metode Pembayaran</h2>
              <p className="text-xs text-slate-400 mt-0.5 mb-4">Order terkonfirmasi &amp; pemasukan operasional</p>
              <PaymentMethodComposition items={data.charts.byPaymentMethod} />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h2 className="font-bold text-slate-900 text-base">Pengeluaran per Kategori</h2>
              <p className="text-xs text-slate-400 mt-0.5 mb-4">Biaya operasional tervalidasi</p>
              <HorizontalBreakdownList
                items={data.charts.expenseByCategory.map((cat) => ({
                  label: cat.category,
                  subLabel: `${cat.count} trx`,
                  amount: cat.amount,
                }))}
                emptyText="Belum ada pengeluaran operasional pada periode ini"
                barColorClass="bg-rose-500"
              />
            </div>
          </div>

          {/* Recent Transactions */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-slate-900">Transaksi Keuangan Terbaru</h2>
                <p className="text-xs text-slate-400 mt-0.5">10 mutasi terakhir pada periode aktif</p>
              </div>
              <Link
                href="/admin/finance/cashflow"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Lihat Buku Kas <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {data.recentTransactions.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Belum ada transaksi keuangan pada periode yang dipilih
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                    <tr>
                      <th className="px-5 py-3 text-left font-semibold">Tanggal</th>
                      <th className="px-5 py-3 text-left font-semibold">Referensi</th>
                      <th className="px-5 py-3 text-left font-semibold">Sumber &amp; Kategori</th>
                      <th className="px-5 py-3 text-left font-semibold">Keterangan</th>
                      <th className="px-5 py-3 text-right font-semibold">Kas Masuk</th>
                      <th className="px-5 py-3 text-right font-semibold">Kas Keluar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recentTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateWib(tx.date, true)}
                        </td>
                        <td className="px-5 py-3 text-xs font-mono text-slate-700 whitespace-nowrap">
                          {tx.referenceNumber}
                        </td>
                        <td className="px-5 py-3 text-xs">
                          <span className="font-semibold text-slate-800 block">{tx.sourceLabel}</span>
                          <span className="text-slate-400">{tx.category}</span>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-700 max-w-xs truncate">
                          {tx.description}
                        </td>
                        <td className="px-5 py-3 text-xs text-right font-semibold text-emerald-700 whitespace-nowrap">
                          {tx.cashIn > 0 ? `+ ${formatCurrencyIDR(tx.cashIn)}` : '-'}
                        </td>
                        <td className="px-5 py-3 text-xs text-right font-semibold text-rose-600 whitespace-nowrap">
                          {tx.cashOut > 0 ? `- ${formatCurrencyIDR(tx.cashOut)}` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
