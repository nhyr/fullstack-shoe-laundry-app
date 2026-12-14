'use client'
import { useRef, useState } from 'react'
import { Calendar, CheckCircle2, AlertTriangle, X, Upload, FileText, Loader2, Eye } from 'lucide-react'
import { financeFetch, openAuthenticatedProof } from '@/lib/finance/client'

export type PeriodOption = 'today' | 'week' | 'month' | 'year' | 'custom' | 'all'

export interface PeriodFilterState {
  period: PeriodOption
  from: string
  to: string
}

export function PeriodFilterBar({
  value,
  onChange,
  activeLabel,
}: {
  value: PeriodFilterState
  onChange: (next: PeriodFilterState) => void
  activeLabel?: string
}) {
  const presets: Array<{ key: PeriodOption; label: string }> = [
    { key: 'today', label: 'Hari Ini' },
    { key: 'week', label: 'Minggu Ini' },
    { key: 'month', label: 'Bulan Ini' },
    { key: 'year', label: 'Tahun Ini' },
    { key: 'all', label: 'Semua' },
    { key: 'custom', label: 'Kustom' },
  ]

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 mr-1">
            <Calendar className="w-3.5 h-3.5 text-emerald-600" />
            Periode:
          </span>
          {presets.map((p) => {
            const active = value.period === p.key
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => onChange({ ...value, period: p.key })}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                {p.label}
              </button>
            )
          })}
        </div>

        {activeLabel && (
          <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
            Aktif: {activeLabel}
          </span>
        )}
      </div>

      {value.period === 'custom' && (
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Dari</label>
            <input
              type="date"
              value={value.from}
              onChange={(e) => onChange({ ...value, period: 'custom', from: e.target.value })}
              className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Sampai</label>
            <input
              type="date"
              value={value.to}
              onChange={(e) => onChange({ ...value, period: 'custom', to: e.target.value })}
              className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>
      )}
    </div>
  )
}

export interface ToastState {
  type: 'success' | 'error'
  message: string
}

export function ToastBanner({
  toast,
  onClose,
}: {
  toast: ToastState | null
  onClose: () => void
}) {
  if (!toast) return null
  const isOk = toast.type === 'success'
  return (
    <div
      role="status"
      className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl shadow-lg border max-w-md ${
        isOk
          ? 'bg-emerald-600 text-white border-emerald-500'
          : 'bg-rose-600 text-white border-rose-500'
      }`}
    >
      {isOk ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
      <span className="text-sm font-medium">{toast.message}</span>
      <button type="button" onClick={onClose} className="ml-1 opacity-80 hover:opacity-100">
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}

export function FinanceProofUploader({
  proofUrl,
  proofMimeType,
  onUploaded,
  onClear,
  onError,
}: {
  proofUrl: string | null
  proofMimeType: string | null
  onUploaded: (meta: {
    proofUrl: string
    proofPublicId: string
    proofResourceType: string
    proofMimeType: string
  }) => void
  onClear: () => void
  onError: (msg: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const data = await financeFetch<{
        proofUrl: string
        proofPublicId: string
        proofResourceType: string
        proofMimeType: string
      }>('/api/admin/finance/upload', {
        method: 'POST',
        body: form,
      })
      onUploaded(data)
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal upload bukti transaksi')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50"
        >
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          {uploading ? 'Mengunggah...' : proofUrl ? 'Ganti Bukti' : 'Upload Bukti (JPG/PNG/WebP/PDF)'}
        </button>

        {proofUrl && (
          <>
            <button
              type="button"
              onClick={() =>
                openAuthenticatedProof(proofUrl).catch((err) =>
                  onError(err instanceof Error ? err.message : 'Gagal membuka bukti')
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100 transition"
            >
              {proofMimeType === 'application/pdf' ? <FileText className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              Lihat Bukti Terlampir
            </button>
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50"
            >
              <X className="w-3.5 h-3.5" /> Hapus
            </button>
          </>
        )}
      </div>
      <p className="text-[11px] text-slate-400">
        File disimpan privat (maks. 5MB) dan hanya dapat diakses oleh admin terautentikasi.
      </p>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  )
}

export function FinanceSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-16 bg-white rounded-2xl border border-slate-200/80" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="h-28 bg-white rounded-2xl border border-slate-200/80" />
        ))}
      </div>
      <div className="h-72 bg-white rounded-2xl border border-slate-200/80" />
    </div>
  )
}

export function VoidConfirmModal({
  title,
  itemLabel,
  loading,
  onClose,
  onConfirm,
}: {
  title: string
  itemLabel: string
  loading: boolean
  onClose: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (reason.trim().length < 3) {
      setError('Alasan pembatalan minimal 3 karakter')
      return
    }
    onConfirm(reason.trim())
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800">
            Transaksi <strong>{itemLabel}</strong> akan ditandai sebagai <strong>VOID (Dibatalkan)</strong> dan tidak lagi dihitung dalam laporan, namun jejak audit tetap tersimpan.
          </div>
          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Alasan Pembatalan *
            </label>
            <textarea
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                setError('')
              }}
              rows={3}
              placeholder="Contoh: Salah input nominal atau transaksi duplikat"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none"
            />
          </div>
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 bg-rose-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              Batalkan Transaksi
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
