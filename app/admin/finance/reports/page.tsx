'use client'
import { useCallback, useEffect, useState } from 'react'
import { Download, Printer, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import {
  downloadAuthenticatedFile,
  financeFetch,
  formatCurrencyIDR,
} from '@/lib/finance/client'
import {
  FinanceSkeleton,
  PeriodFilterBar,
  ToastBanner,
  type PeriodFilterState,
  type ToastState,
} from '@/components/admin/finance/FinanceShared'

type ReportType = 'income' | 'expense' | 'profit_loss' | 'cashflow' | 'transactions' | 'unpaid'

const REPORT_TABS: Array<{ key: ReportType; label: string }> = [
  { key: 'income', label: 'Pemasukan' },
  { key: 'expense', label: 'Pengeluaran' },
  { key: 'profit_loss', label: 'Laba/Rugi Sederhana' },
  { key: 'cashflow', label: 'Arus Kas' },
  { key: 'transactions', label: 'Rekap Transaksi' },
  { key: 'unpaid', label: 'Tagihan Belum Lunas' },
]

interface ReportColumn {
  key: string
  header: string
  type?: 'text' | 'number' | 'currency'
  align?: 'left' | 'right'
}

interface ReportResponse {
  reportType: ReportType
  period: { from: string | null; to: string | null; label: string }
  dataset: {
    title: string
    subtitle?: string
    periodLabel: string
    columns: ReportColumn[]
    rows: Array<Record<string, string | number | null | undefined>>
    totalsRow?: Record<string, string | number | null | undefined>
    summary?: Array<{ label: string; value: string | number; isCurrency?: boolean }>
    notes?: string[]
  }
}

export default function FinanceReportsPage() {
  const [reportType, setReportType] = useState<ReportType>('profit_loss')
  const [filter, setFilter] = useState<PeriodFilterState>({ period: 'month', from: '', to: '' })
  const [report, setReport] = useState<ReportResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | 'pdf' | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message })
    setTimeout(() => setToast(null), 4000)
  }

  const buildQuery = useCallback(
    (extra?: Record<string, string>) => {
      const params = new URLSearchParams({
        type: reportType,
        period: filter.period,
        ...extra,
      })
      if (filter.period === 'custom') {
        if (filter.from) params.set('from', filter.from)
        if (filter.to) params.set('to', filter.to)
      }
      return params.toString()
    },
    [reportType, filter]
  )

  const loadReport = useCallback(async () => {
    if (filter.period === 'custom' && (!filter.from || !filter.to)) return
    setLoading(true)
    try {
      const res = await financeFetch<ReportResponse>(`/api/admin/finance/reports?${buildQuery()}`)
      setReport(res)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal memuat laporan keuangan')
    } finally {
      setLoading(false)
    }
  }, [buildQuery, filter])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadReport()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadReport])

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setExporting(format)
    try {
      const url = `/api/admin/finance/export?${buildQuery({ format })}`
      await downloadAuthenticatedFile(url, `nyuciin-aja-${reportType}.${format}`)
      showToast('success', `Laporan berhasil diekspor ke format ${format.toUpperCase()}`)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal mengekspor laporan')
    } finally {
      setExporting(null)
    }
  }

  const printedTimestamp = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(new Date())

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          @page { size: A4; margin: 12mm; }
          body { background: #ffffff !important; }
        }
      `}</style>

      <ToastBanner toast={toast} onClose={() => setToast(null)} />

      {/* Header + Export Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laporan Keuangan</h1>
          <p className="text-sm text-slate-500 mt-1">
            Rekapitulasi keuangan manajerial berbasis kas, cetak A4, dan export CSV / Excel (.xlsx) / PDF
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            {exporting === 'csv' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            CSV
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50"
          >
            {exporting === 'xlsx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
            Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 disabled:opacity-50"
          >
            {exporting === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak A4
          </button>
        </div>
      </div>

      {/* Report Type Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-2 flex flex-wrap gap-1.5 print:hidden">
        {REPORT_TABS.map((tab) => {
          const active = reportType === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setReportType(tab.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                active ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      <PeriodFilterBar value={filter} onChange={setFilter} activeLabel={report?.period.label} />

      {loading || !report ? (
        <FinanceSkeleton />
      ) : (
        /* Printable A4 Sheet */
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden print:border-0 print:shadow-none print:rounded-none">
          {/* Formal NYUCIIN AJA Report Header */}
          <div className="bg-emerald-600 text-white px-6 py-5 flex flex-wrap items-start justify-between gap-4 print:px-4 print:py-4">
            <div>
              <p className="text-xs font-bold tracking-wider uppercase text-emerald-100">
                NYUCIIN AJA — Platform Laundry Sepatu Online
              </p>
              <h2 className="text-xl font-bold mt-1">{report.dataset.title}</h2>
              {report.dataset.subtitle && (
                <p className="text-xs text-emerald-100 mt-0.5">{report.dataset.subtitle}</p>
              )}
            </div>
            <div className="text-left sm:text-right text-xs text-emerald-50 space-y-0.5">
              <p>
                <strong>Periode:</strong> {report.dataset.periodLabel}
              </p>
              <p>
                <strong>Tanggal Cetak:</strong> {printedTimestamp} WIB
              </p>
              <p>
                <strong>Total Baris:</strong> {report.dataset.rows.length} data
              </p>
            </div>
          </div>

          <div className="p-6 space-y-6 print:p-4">
            {/* Summary Grid */}
            {report.dataset.summary && report.dataset.summary.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {report.dataset.summary.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3"
                  >
                    <span className="text-[11px] font-medium text-slate-500 block">{item.label}</span>
                    <span className="text-base font-bold text-slate-900 mt-0.5 block">
                      {typeof item.value === 'number' && item.isCurrency
                        ? formatCurrencyIDR(item.value)
                        : String(item.value)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Full Filtered Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-emerald-50 text-emerald-900 border-b border-emerald-200">
                  <tr>
                    {report.dataset.columns.map((col) => (
                      <th
                        key={col.key}
                        className={`px-3.5 py-2.5 font-bold ${
                          col.align === 'right' || col.type === 'currency' ? 'text-right' : 'text-left'
                        }`}
                      >
                        {col.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.dataset.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={report.dataset.columns.length}
                        className="px-4 py-10 text-center text-slate-400"
                      >
                        Tidak ada data pada periode yang dipilih
                      </td>
                    </tr>
                  ) : (
                    report.dataset.rows.map((row, idx) => (
                      <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                        {report.dataset.columns.map((col) => {
                          const val = row[col.key]
                          const isCurrency = col.type === 'currency' && typeof val === 'number'
                          const display = isCurrency
                            ? formatCurrencyIDR(val)
                            : val === null || val === undefined
                              ? '-'
                              : String(val)
                          const isNeg = isCurrency && val < 0
                          return (
                            <td
                              key={col.key}
                              className={`px-3.5 py-2.5 ${
                                col.align === 'right' || col.type === 'currency'
                                  ? 'text-right font-semibold whitespace-nowrap'
                                  : 'text-left text-slate-700'
                              } ${isNeg ? 'text-rose-600' : ''}`}
                            >
                              {display}
                            </td>
                          )
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
                {report.dataset.totalsRow && (
                  <tfoot className="bg-emerald-50 border-t-2 border-emerald-500 font-bold text-emerald-950">
                    <tr>
                      {report.dataset.columns.map((col) => {
                        const val = report.dataset.totalsRow?.[col.key]
                        const display =
                          col.type === 'currency' && typeof val === 'number'
                            ? formatCurrencyIDR(val)
                            : val === null || val === undefined
                              ? ''
                              : String(val)
                        return (
                          <td
                            key={col.key}
                            className={`px-3.5 py-3 ${
                              col.align === 'right' || col.type === 'currency'
                                ? 'text-right whitespace-nowrap'
                                : 'text-left'
                            }`}
                          >
                            {display}
                          </td>
                        )
                      })}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {/* Notes */}
            {report.dataset.notes && report.dataset.notes.length > 0 && (
              <div className="border-t border-slate-200 pt-4 text-[11px] text-slate-500 space-y-1">
                {report.dataset.notes.map((n, i) => (
                  <p key={i}>• {n}</p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
