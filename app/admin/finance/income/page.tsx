'use client'
import { useCallback, useEffect, useState } from 'react'
import {
  Plus,
  Search,
  Lock,
  Banknote,
  Pencil,
  Ban,
  Eye,
  X,
  Loader2,
  ShieldCheck,
} from 'lucide-react'
import {
  financeFetch,
  formatCurrencyIDR,
  formatDateWib,
  openAuthenticatedProof,
  todayWibInputStr,
} from '@/lib/finance/client'
import { formatPaymentMethodLabel, PAYMENT_METHOD_OPTIONS } from '@/lib/finance/validation'
import {
  FinanceProofUploader,
  FinanceSkeleton,
  PeriodFilterBar,
  ToastBanner,
  VoidConfirmModal,
  type PeriodFilterState,
  type ToastState,
} from '@/components/admin/finance/FinanceShared'

interface Category {
  id: string
  name: string
  type: 'INCOME' | 'EXPENSE'
  classification: 'OPERATIONAL' | 'CAPITAL' | 'NON_OPERATIONAL'
  isActive: boolean
}

interface OrderPaymentItem {
  id: string
  orderId: string
  orderNumber: string
  orderStatus: string
  customerName: string
  serviceName: string
  amount: number
  refundedAmount: number
  netAmount: number
  paymentMethod: string
  transactionId: string | null
  status: string
  paidAt: string | null
}

interface ManualIncomeItem {
  id: string
  referenceNumber: string
  categoryId: string
  categoryName: string
  classification: 'OPERATIONAL' | 'CAPITAL' | 'NON_OPERATIONAL'
  amount: number
  transactionDate: string
  paymentMethod: string
  title: string
  description: string | null
  reference: string | null
  proofUrl: string | null
  proofPublicId: string | null
  proofResourceType: string | null
  proofMimeType: string | null
  status: 'ACTIVE' | 'VOID'
  voidReason: string | null
  createdByName: string
}

interface UnpaidOrderItem {
  id: string
  orderNumber: string
  customerName: string
  serviceName: string
  orderStatus: string
  paymentStatus: string
  payableAmount: number
}

interface IncomeApiResponse {
  manualIncomes: ManualIncomeItem[]
  manualTotalActive: number
  pagination: { page: number; limit: number; total: number; totalPages: number }
  period: { from: string | null; to: string | null; label: string }
  orderPayments: OrderPaymentItem[]
  orderPaymentsTotalGross: number
  orderPaymentsTotalRefunded: number
  unpaidOrders: UnpaidOrderItem[]
}

const emptyForm = {
  categoryId: '',
  title: '',
  amount: '',
  transactionDate: todayWibInputStr(),
  paymentMethod: 'BANK_TRANSFER',
  reference: '',
  description: '',
  proofUrl: null as string | null,
  proofPublicId: null as string | null,
  proofResourceType: null as string | null,
  proofMimeType: null as string | null,
}

export default function FinanceIncomePage() {
  const [filter, setFilter] = useState<PeriodFilterState>({ period: 'month', from: '', to: '' })
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'VOID' | 'ALL'>('ACTIVE')
  const [page, setPage] = useState(1)
  const [activeTab, setActiveTab] = useState<'orders' | 'manual'>('orders')

  const [data, setData] = useState<IncomeApiResponse | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<ToastState | null>(null)

  // Modal Tambah/Edit Pemasukan Manual
  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<ManualIncomeItem | null>(null)
  const [form, setForm] = useState({ ...emptyForm })
  const [saving, setSaving] = useState(false)

  // Modal Void
  const [voidTarget, setVoidTarget] = useState<ManualIncomeItem | null>(null)
  const [voidLoading, setVoidLoading] = useState(false)

  // Modal Konfirmasi Tunai/COD
  const [cashModalOpen, setCashModalOpen] = useState(false)
  const [cashForm, setCashForm] = useState({
    orderId: '',
    amount: '',
    paidAt: todayWibInputStr(),
    reference: '',
    notes: '',
  })
  const [cashSaving, setCashSaving] = useState(false)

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
        limit: '15',
        status: statusFilter,
      })
      if (search.trim()) params.set('search', search.trim())
      if (filter.period === 'custom') {
        params.set('from', filter.from)
        params.set('to', filter.to)
      }

      const [incRes, catRes] = await Promise.all([
        financeFetch<IncomeApiResponse>(`/api/admin/finance/income?${params.toString()}`),
        financeFetch<{ categories: Category[] }>('/api/admin/finance/categories?type=INCOME&activeOnly=true'),
      ])
      setData(incRes)
      setCategories(catRes.categories)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal memuat pemasukan')
    } finally {
      setLoading(false)
    }
  }, [filter, page, search, statusFilter])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadData])

  const openCreateModal = () => {
    setEditingItem(null)
    setForm({
      ...emptyForm,
      categoryId: categories[0]?.id ?? '',
      transactionDate: todayWibInputStr(),
    })
    setModalOpen(true)
  }

  const openEditModal = (item: ManualIncomeItem) => {
    setEditingItem(item)
    setForm({
      categoryId: item.categoryId,
      title: item.title,
      amount: String(item.amount),
      transactionDate: item.transactionDate.slice(0, 10),
      paymentMethod: item.paymentMethod,
      reference: item.reference ?? '',
      description: item.description ?? '',
      proofUrl: item.proofUrl,
      proofPublicId: item.proofPublicId,
      proofResourceType: item.proofResourceType,
      proofMimeType: item.proofMimeType,
    })
    setModalOpen(true)
  }

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = {
        categoryId: form.categoryId,
        title: form.title,
        amount: Number(form.amount),
        transactionDate: form.transactionDate,
        paymentMethod: form.paymentMethod,
        reference: form.reference || null,
        description: form.description || null,
        proofUrl: form.proofUrl,
        proofPublicId: form.proofPublicId,
        proofResourceType: form.proofResourceType,
        proofMimeType: form.proofMimeType,
      }
      if (editingItem) {
        await financeFetch(`/api/admin/finance/income/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        showToast('success', 'Data pemasukan manual berhasil diperbarui')
      } else {
        await financeFetch('/api/admin/finance/income', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        showToast('success', 'Pemasukan manual berhasil dicatat')
      }
      setModalOpen(false)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pemasukan')
    } finally {
      setSaving(false)
    }
  }

  const handleVoid = async (reason: string) => {
    if (!voidTarget) return
    setVoidLoading(true)
    try {
      await financeFetch(`/api/admin/finance/income/${voidTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason }),
      })
      showToast('success', `Pemasukan ${voidTarget.referenceNumber} dibatalkan (VOID)`)
      setVoidTarget(null)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal membatalkan pemasukan')
    } finally {
      setVoidLoading(false)
    }
  }

  const handleSelectUnpaidOrder = (orderId: string) => {
    const found = data?.unpaidOrders.find((o) => o.id === orderId)
    setCashForm((prev) => ({
      ...prev,
      orderId,
      amount: found ? String(found.payableAmount) : '',
    }))
  }

  const handleConfirmCash = async (e: React.FormEvent) => {
    e.preventDefault()
    setCashSaving(true)
    try {
      await financeFetch('/api/admin/finance/cash-payment', {
        method: 'POST',
        body: JSON.stringify({
          orderId: cashForm.orderId,
          amount: Number(cashForm.amount),
          paidAt: cashForm.paidAt,
          reference: cashForm.reference,
          notes: cashForm.notes || null,
        }),
      })
      showToast('success', 'Pembayaran tunai/COD order berhasil dikonfirmasi')
      setCashModalOpen(false)
      setCashForm({ orderId: '', amount: '', paidAt: todayWibInputStr(), reference: '', notes: '' })
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal konfirmasi pembayaran tunai')
    } finally {
      setCashSaving(false)
    }
  }

  const selectedCat = categories.find((c) => c.id === form.categoryId)

  return (
    <div className="space-y-6">
      <ToastBanner toast={toast} onClose={() => setToast(null)} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manajemen Pemasukan</h1>
          <p className="text-sm text-slate-500 mt-1">
            Pembayaran order terkonfirmasi otomatis (read-only) &amp; pencatatan pemasukan non-order / modal
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setCashForm({ orderId: '', amount: '', paidAt: todayWibInputStr(), reference: '', notes: '' })
              setCashModalOpen(true)
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition"
          >
            <Banknote className="w-4 h-4" /> Konfirmasi Tunai/COD Order
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
          >
            <Plus className="w-4 h-4" /> Catat Pemasukan / Modal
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

      {/* Ringkasan */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <span className="text-xs font-semibold text-slate-500">Pembayaran Order Terkonfirmasi (Bruto)</span>
            <p className="text-2xl font-bold text-emerald-700 mt-1.5">
              {formatCurrencyIDR(data.orderPaymentsTotalGross)}
            </p>
            <p className="text-xs text-slate-400 mt-1">{data.orderPayments.length} transaksi order</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <span className="text-xs font-semibold text-slate-500">Total Refund Terkait Order</span>
            <p className="text-2xl font-bold text-amber-700 mt-1.5">
              {formatCurrencyIDR(data.orderPaymentsTotalRefunded)}
            </p>
            <p className="text-xs text-slate-400 mt-1">Dicatat sebagai pengurang pendapatan laundry</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <span className="text-xs font-semibold text-slate-500">Total Pemasukan Manual &amp; Modal Aktif</span>
            <p className="text-2xl font-bold text-slate-900 mt-1.5">
              {formatCurrencyIDR(data.manualTotalActive)}
            </p>
            <p className="text-xs text-slate-400 mt-1">Setoran modal dipisah dari pendapatan operasional</p>
          </div>
        </div>
      )}

      {/* Tab & Search */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === 'orders' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Pembayaran Order ({data?.orderPayments.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === 'manual' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Pemasukan Lain &amp; Modal ({data?.pagination.total ?? 0})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => {
                setPage(1)
                setSearch(e.target.value)
              }}
              placeholder="Cari no. order, referensi, keterangan..."
              className="pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-xs w-60 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          {activeTab === 'manual' && (
            <select
              value={statusFilter}
              onChange={(e) => {
                setPage(1)
                setStatusFilter(e.target.value as 'ACTIVE' | 'VOID' | 'ALL')
              }}
              className="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ACTIVE">Status: Aktif</option>
              <option value="VOID">Status: Dibatalkan (VOID)</option>
              <option value="ALL">Semua Status</option>
            </select>
          )}
        </div>
      </div>

      {loading || !data ? (
        <FinanceSkeleton />
      ) : activeTab === 'orders' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 text-xs text-slate-600">
            <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Pembayaran order bersifat <strong>read-only</strong> dan otomatis bersumber dari verifikasi Midtrans / konfirmasi tunai resmi.
            </span>
          </div>
          {data.orderPayments.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Belum ada pembayaran order terkonfirmasi pada periode ini
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold">Tgl Bayar</th>
                    <th className="px-5 py-3 text-left font-semibold">No. Order</th>
                    <th className="px-5 py-3 text-left font-semibold">Pelanggan &amp; Layanan</th>
                    <th className="px-5 py-3 text-left font-semibold">Metode</th>
                    <th className="px-5 py-3 text-left font-semibold">Status</th>
                    <th className="px-5 py-3 text-right font-semibold">Nominal Aktual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.orderPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateWib(p.paidAt, true)}
                      </td>
                      <td className="px-5 py-3 text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {p.orderNumber}
                        {p.transactionId && (
                          <span className="block text-[11px] font-mono font-normal text-slate-400">
                            {p.transactionId}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs">
                        <span className="font-medium text-slate-800 block">{p.customerName}</span>
                        <span className="text-slate-400">{p.serviceName}</span>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-700">
                        {formatPaymentMethodLabel(p.paymentMethod)}
                      </td>
                      <td className="px-5 py-3 text-xs">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            p.status === 'PAID'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-right font-bold text-emerald-700 whitespace-nowrap">
                        {formatCurrencyIDR(p.amount)}
                        {p.refundedAmount > 0 && (
                          <span className="block text-[11px] font-normal text-amber-700">
                            Refund: -{formatCurrencyIDR(p.refundedAmount)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          {data.manualIncomes.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Belum ada pemasukan manual atau setoran modal pada filter ini
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold">Tanggal</th>
                    <th className="px-5 py-3 text-left font-semibold">Referensi</th>
                    <th className="px-5 py-3 text-left font-semibold">Kategori &amp; Klasifikasi</th>
                    <th className="px-5 py-3 text-left font-semibold">Keterangan</th>
                    <th className="px-5 py-3 text-left font-semibold">Metode</th>
                    <th className="px-5 py-3 text-right font-semibold">Nominal</th>
                    <th className="px-5 py-3 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.manualIncomes.map((item) => (
                    <tr key={item.id} className={item.status === 'VOID' ? 'opacity-50 bg-slate-50' : 'hover:bg-slate-50/60'}>
                      <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateWib(item.transactionDate)}
                      </td>
                      <td className="px-5 py-3 text-xs font-mono text-slate-700 whitespace-nowrap">
                        {item.referenceNumber}
                      </td>
                      <td className="px-5 py-3 text-xs">
                        <span className="font-semibold text-slate-800 block">{item.categoryName}</span>
                        <span
                          className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            item.classification === 'OPERATIONAL'
                              ? 'bg-emerald-100 text-emerald-700'
                              : item.classification === 'CAPITAL'
                                ? 'bg-indigo-100 text-indigo-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.classification === 'OPERATIONAL'
                            ? 'Pendapatan Operasional'
                            : item.classification === 'CAPITAL'
                              ? 'Modal (Non-Pendapatan)'
                              : 'Non-Operasional'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-700 max-w-xs">
                        <div className="font-medium truncate">{item.title}</div>
                        {item.voidReason && (
                          <div className="text-[11px] text-rose-600">Void: {item.voidReason}</div>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600">
                        {formatPaymentMethodLabel(item.paymentMethod)}
                      </td>
                      <td className="px-5 py-3 text-xs text-right font-bold text-emerald-700 whitespace-nowrap">
                        {formatCurrencyIDR(item.amount)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {item.proofUrl && (
                            <button
                              type="button"
                              title="Lihat Bukti"
                              onClick={() =>
                                openAuthenticatedProof(item.proofUrl!).catch((err) =>
                                  showToast('error', err instanceof Error ? err.message : 'Gagal membuka bukti')
                                )
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-emerald-600"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          )}
                          {item.status === 'ACTIVE' && (
                            <>
                              <button
                                type="button"
                                title="Edit"
                                onClick={() => openEditModal(item)}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-emerald-600"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title="Batalkan (VOID)"
                                onClick={() => setVoidTarget(item)}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Ban className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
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
                Halaman {data.pagination.page} dari {data.pagination.totalPages} ({data.pagination.total} data)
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

      {/* Modal Tambah/Edit Pemasukan Manual */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h2 className="font-bold text-slate-900">
                {editingItem ? 'Edit Pemasukan Manual' : 'Catat Pemasukan / Modal Baru'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveManual} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Kategori *</label>
                <select
                  required
                  value={form.categoryId}
                  onChange={(e) => setForm((prev) => ({ ...prev, categoryId: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">-- Pilih Kategori --</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.classification === 'OPERATIONAL' ? 'Operasional' : c.classification === 'CAPITAL' ? 'Setoran Modal' : 'Non-Operasional'})
                    </option>
                  ))}
                </select>
                {selectedCat?.classification === 'CAPITAL' && (
                  <p className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5 mt-1.5">
                    Kategori ini dicatat sebagai <strong>Setoran Modal</strong>: menambah saldo kas, namun tidak dihitung sebagai pendapatan atau laba operasional.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nama / Keterangan Singkat *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Contoh: Penjualan 3 botol shoe cleaner / Setoran modal awal"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nominal (Rp) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    step={1}
                    value={form.amount}
                    onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="50000"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tanggal Transaksi *</label>
                  <input
                    required
                    type="date"
                    value={form.transactionDate}
                    onChange={(e) => setForm((prev) => ({ ...prev, transactionDate: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Metode Pembayaran *</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm((prev) => ({ ...prev, paymentMethod: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {PAYMENT_METHOD_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">No. Referensi / Kwitansi</label>
                  <input
                    value={form.reference}
                    onChange={(e) => setForm((prev) => ({ ...prev, reference: e.target.value }))}
                    placeholder="Opsional"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Catatan Tambahan</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Detail tambahan..."
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Bukti Transaksi (Opsional)</label>
                <FinanceProofUploader
                  proofUrl={form.proofUrl}
                  proofMimeType={form.proofMimeType}
                  onUploaded={(meta) => setForm((prev) => ({ ...prev, ...meta }))}
                  onClear={() =>
                    setForm((prev) => ({
                      ...prev,
                      proofUrl: null,
                      proofPublicId: null,
                      proofResourceType: null,
                      proofMimeType: null,
                    }))
                  }
                  onError={(msg) => showToast('error', msg)}
                />
              </div>

              <div className="flex gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 bg-emerald-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Pembayaran Tunai/COD */}
      {cashModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <h2 className="font-bold text-slate-900">Konfirmasi Pembayaran Tunai / COD</h2>
              </div>
              <button type="button" onClick={() => setCashModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmCash} className="p-6 space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-900">
                Sistem otomatis memvalidasi status order, mencocokkan nominal tagihan, mengecek status Midtrans agar tidak terjadi pembayaran ganda, dan mencatat jejak audit.
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Pilih Order Belum Lunas *</label>
                <select
                  required
                  value={cashForm.orderId}
                  onChange={(e) => handleSelectUnpaidOrder(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">-- Pilih Order --</option>
                  {(data?.unpaidOrders ?? []).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} — {o.customerName} ({formatCurrencyIDR(o.payableAmount)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nominal Diterima (Rp) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={cashForm.amount}
                    onChange={(e) => setCashForm((prev) => ({ ...prev, amount: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tanggal Diterima *</label>
                  <input
                    required
                    type="date"
                    value={cashForm.paidAt}
                    onChange={(e) => setCashForm((prev) => ({ ...prev, paidAt: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">No. Referensi / Kwitansi Tunai *</label>
                <input
                  required
                  value={cashForm.reference}
                  onChange={(e) => setCashForm((prev) => ({ ...prev, reference: e.target.value }))}
                  placeholder="Contoh: KWT-202612-001"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Catatan</label>
                <input
                  value={cashForm.notes}
                  onChange={(e) => setCashForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Diterima oleh kurir / kasir workshop"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCashModalOpen(false)}
                  className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={cashSaving}
                  className="flex-1 bg-emerald-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {cashSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Konfirmasi Lunas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {voidTarget && (
        <VoidConfirmModal
          title="Batalkan Pemasukan Manual"
          itemLabel={`${voidTarget.referenceNumber} (${voidTarget.title})`}
          loading={voidLoading}
          onClose={() => setVoidTarget(null)}
          onConfirm={handleVoid}
        />
      )}
    </div>
  )
}
