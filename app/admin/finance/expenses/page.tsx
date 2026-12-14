'use client'
import { useCallback, useEffect, useState } from 'react'
import {
  Plus,
  Search,
  Pencil,
  Ban,
  Eye,
  X,
  Loader2,
  Tags,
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
  description: string | null
  isActive: boolean
}

interface ExpenseItem {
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
  updatedByName: string | null
  updatedAt: string
}

interface ExpenseApiResponse {
  expenses: ExpenseItem[]
  totalActiveAmount: number
  pagination: { page: number; limit: number; total: number; totalPages: number }
  period: { from: string | null; to: string | null; label: string }
}

const emptyExpenseForm = {
  categoryId: '',
  title: '',
  amount: '',
  transactionDate: todayWibInputStr(),
  paymentMethod: 'CASH',
  reference: '',
  description: '',
  proofUrl: null as string | null,
  proofPublicId: null as string | null,
  proofResourceType: null as string | null,
  proofMimeType: null as string | null,
}

export default function FinanceExpensesPage() {
  const [filter, setFilter] = useState<PeriodFilterState>({ period: 'month', from: '', to: '' })
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'VOID' | 'ALL'>('ACTIVE')
  const [page, setPage] = useState(1)

  const [data, setData] = useState<ExpenseApiResponse | null>(null)
  const [allCategories, setAllCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<ToastState | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<ExpenseItem | null>(null)
  const [detailItem, setDetailItem] = useState<ExpenseItem | null>(null)
  const [form, setForm] = useState({ ...emptyExpenseForm })
  const [saving, setSaving] = useState(false)

  const [voidTarget, setVoidTarget] = useState<ExpenseItem | null>(null)
  const [voidLoading, setVoidLoading] = useState(false)

  // Modal Kelola Kategori
  const [catModalOpen, setCatModalOpen] = useState(false)
  const [newCatForm, setNewCatForm] = useState({
    name: '',
    classification: 'OPERATIONAL' as 'OPERATIONAL' | 'CAPITAL' | 'NON_OPERATIONAL',
    description: '',
  })
  const [catSaving, setCatSaving] = useState(false)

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
      if (categoryId) params.set('categoryId', categoryId)
      if (paymentMethod) params.set('paymentMethod', paymentMethod)
      if (filter.period === 'custom') {
        params.set('from', filter.from)
        params.set('to', filter.to)
      }

      const [expRes, catRes] = await Promise.all([
        financeFetch<ExpenseApiResponse>(`/api/admin/finance/expenses?${params.toString()}`),
        financeFetch<{ categories: Category[] }>('/api/admin/finance/categories?type=EXPENSE'),
      ])
      setData(expRes)
      setAllCategories(catRes.categories)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal memuat pengeluaran')
    } finally {
      setLoading(false)
    }
  }, [filter, page, search, categoryId, paymentMethod, statusFilter])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadData])

  const activeCategories = allCategories.filter((c) => c.isActive)

  const openCreateModal = () => {
    setEditingItem(null)
    setForm({
      ...emptyExpenseForm,
      categoryId: activeCategories[0]?.id ?? '',
      transactionDate: todayWibInputStr(),
    })
    setModalOpen(true)
  }

  const openEditModal = (item: ExpenseItem) => {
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

  const handleSave = async (e: React.FormEvent) => {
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
        await financeFetch(`/api/admin/finance/expenses/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        showToast('success', 'Pengeluaran berhasil diperbarui')
      } else {
        await financeFetch('/api/admin/finance/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        showToast('success', 'Pengeluaran berhasil dicatat')
      }
      setModalOpen(false)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran')
    } finally {
      setSaving(false)
    }
  }

  const handleVoid = async (reason: string) => {
    if (!voidTarget) return
    setVoidLoading(true)
    try {
      await financeFetch(`/api/admin/finance/expenses/${voidTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason }),
      })
      showToast('success', `Pengeluaran ${voidTarget.referenceNumber} dibatalkan (VOID)`)
      setVoidTarget(null)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal membatalkan pengeluaran')
    } finally {
      setVoidLoading(false)
    }
  }

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    setCatSaving(true)
    try {
      await financeFetch('/api/admin/finance/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: newCatForm.name,
          type: 'EXPENSE',
          classification: newCatForm.classification,
          description: newCatForm.description || null,
        }),
      })
      showToast('success', 'Kategori pengeluaran baru berhasil ditambahkan')
      setNewCatForm({ name: '', classification: 'OPERATIONAL', description: '' })
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal menambah kategori')
    } finally {
      setCatSaving(false)
    }
  }

  const toggleCategoryActive = async (cat: Category) => {
    try {
      await financeFetch(`/api/admin/finance/categories/${cat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !cat.isActive }),
      })
      showToast('success', `Kategori "${cat.name}" ${!cat.isActive ? 'diaktifkan' : 'dinonaktifkan'}`)
      loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal mengubah status kategori')
    }
  }

  return (
    <div className="space-y-6">
      <ToastBanner toast={toast} onClose={() => setToast(null)} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manajemen Pengeluaran</h1>
          <p className="text-sm text-slate-500 mt-1">
            Pencatatan biaya operasional laundry, penarikan modal, bukti transaksi privat, dan pembatalan teraudit
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCatModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition"
          >
            <Tags className="w-4 h-4" /> Kelola Kategori
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition"
          >
            <Plus className="w-4 h-4" /> Catat Pengeluaran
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

      {/* Search & Filter */}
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
              placeholder="Cari nama, referensi, catatan..."
              className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => {
              setPage(1)
              setCategoryId(e.target.value)
            }}
            className="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">Semua Kategori</option>
            {allCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={paymentMethod}
            onChange={(e) => {
              setPage(1)
              setPaymentMethod(e.target.value)
            }}
            className="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">Semua Metode</option>
            {PAYMENT_METHOD_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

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
        </div>

        {data && (
          <div className="text-right">
            <span className="text-[11px] text-slate-400 block">Total Aktif Terfilter</span>
            <span className="text-base font-bold text-rose-600">
              {formatCurrencyIDR(data.totalActiveAmount)}
            </span>
          </div>
        )}
      </div>

      {loading || !data ? (
        <FinanceSkeleton />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          {data.expenses.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Belum ada data pengeluaran pada filter yang dipilih
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold">Tanggal</th>
                    <th className="px-5 py-3 text-left font-semibold">No. Referensi</th>
                    <th className="px-5 py-3 text-left font-semibold">Kategori</th>
                    <th className="px-5 py-3 text-left font-semibold">Nama / Keterangan</th>
                    <th className="px-5 py-3 text-left font-semibold">Metode</th>
                    <th className="px-5 py-3 text-left font-semibold">Pencatat</th>
                    <th className="px-5 py-3 text-right font-semibold">Nominal</th>
                    <th className="px-5 py-3 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.expenses.map((item) => (
                    <tr
                      key={item.id}
                      className={item.status === 'VOID' ? 'opacity-50 bg-slate-50' : 'hover:bg-slate-50/60'}
                    >
                      <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateWib(item.transactionDate)}
                      </td>
                      <td className="px-5 py-3 text-xs font-mono text-slate-700 whitespace-nowrap">
                        {item.referenceNumber}
                        {item.reference && (
                          <span className="block text-[11px] text-slate-400">Ref: {item.reference}</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs">
                        <span className="font-semibold text-slate-800 block">{item.categoryName}</span>
                        <span
                          className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            item.classification === 'OPERATIONAL'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-indigo-50 text-indigo-700'
                          }`}
                        >
                          {item.classification === 'OPERATIONAL'
                            ? 'Operasional'
                            : item.classification === 'CAPITAL'
                              ? 'Penarikan Modal'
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
                      <td className="px-5 py-3 text-xs text-slate-500">
                        {item.createdByName}
                        <span className="block text-[10px] text-slate-400">
                          {formatDateWib(item.updatedAt, true)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-right font-bold text-rose-600 whitespace-nowrap">
                        {formatCurrencyIDR(item.amount)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Lihat Detail"
                            onClick={() => setDetailItem(item)}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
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

      {/* Modal Tambah/Edit Pengeluaran */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h2 className="font-bold text-slate-900">
                {editingItem ? 'Edit Pengeluaran' : 'Catat Pengeluaran Baru'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Kategori Aktif *</label>
                <select
                  required
                  value={form.categoryId}
                  onChange={(e) => setForm((prev) => ({ ...prev, categoryId: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">-- Pilih Kategori --</option>
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.classification === 'OPERATIONAL' ? 'Operasional' : c.classification === 'CAPITAL' ? 'Penarikan Modal' : 'Non-Operasional'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nama / Keterangan Pengeluaran *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Contoh: Beli 5 liter cairan deep clean & sikat"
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
                    placeholder="75000"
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
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Referensi / No. Nota</label>
                  <input
                    value={form.reference}
                    onChange={(e) => setForm((prev) => ({ ...prev, reference: e.target.value }))}
                    placeholder="Opsional"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Catatan</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Detail toko/vendor atau rincian barang..."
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
                  className="flex-1 bg-rose-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan Pengeluaran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Detail Pengeluaran */}
      {detailItem && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-bold text-slate-900">Detail Pengeluaran</h2>
              <button type="button" onClick={() => setDetailItem(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">No. Referensi</span>
                <span className="font-mono font-semibold text-slate-800">{detailItem.referenceNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Tanggal</span>
                <span className="font-medium text-slate-800">{formatDateWib(detailItem.transactionDate)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Kategori</span>
                <span className="font-medium text-slate-800">{detailItem.categoryName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Nominal</span>
                <span className="font-bold text-rose-600">{formatCurrencyIDR(detailItem.amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Metode</span>
                <span className="font-medium text-slate-800">{formatPaymentMethodLabel(detailItem.paymentMethod)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Referensi Nota</span>
                <span className="font-medium text-slate-800">{detailItem.reference || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Dicatat oleh</span>
                <span className="font-medium text-slate-800">{detailItem.createdByName}</span>
              </div>
              {detailItem.updatedByName && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Terakhir diubah</span>
                  <span className="font-medium text-slate-800">
                    {detailItem.updatedByName} ({formatDateWib(detailItem.updatedAt, true)})
                  </span>
                </div>
              )}
              <div>
                <span className="text-slate-400 block mb-1">Keterangan &amp; Catatan</span>
                <p className="bg-slate-50 rounded-xl p-3 text-slate-700">
                  {detailItem.title}
                  {detailItem.description ? ` — ${detailItem.description}` : ''}
                </p>
              </div>
              {detailItem.proofUrl && (
                <button
                  type="button"
                  onClick={() =>
                    openAuthenticatedProof(detailItem.proofUrl!).catch((err) =>
                      showToast('error', err instanceof Error ? err.message : 'Gagal membuka bukti')
                    )
                  }
                  className="w-full py-2.5 rounded-xl bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100"
                >
                  Buka Bukti Transaksi Privat
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Kelola Kategori */}
      {catModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
              <h2 className="font-bold text-slate-900">Kelola Kategori Pengeluaran</h2>
              <button type="button" onClick={() => setCatModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              <form onSubmit={handleCreateCategory} className="bg-slate-50 rounded-xl p-4 space-y-3 border border-slate-200">
                <p className="text-xs font-bold text-slate-700">Tambah Kategori Baru</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    value={newCatForm.name}
                    onChange={(e) => setNewCatForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Nama kategori baru"
                    className="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white"
                  />
                  <select
                    value={newCatForm.classification}
                    onChange={(e) =>
                      setNewCatForm((p) => ({
                        ...p,
                        classification: e.target.value as 'OPERATIONAL' | 'CAPITAL' | 'NON_OPERATIONAL',
                      }))
                    }
                    className="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    <option value="OPERATIONAL">Operasional</option>
                    <option value="NON_OPERATIONAL">Non-Operasional</option>
                    <option value="CAPITAL">Penarikan Modal</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={catSaving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {catSaving ? 'Menyimpan...' : '+ Tambah Kategori'}
                </button>
              </form>

              <div className="divide-y divide-slate-100">
                {allCategories.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className={`font-semibold ${c.isActive ? 'text-slate-800' : 'text-slate-400 line-through'}`}>
                        {c.name}
                      </span>
                      <span className="block text-[11px] text-slate-400">{c.classification}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleCategoryActive(c)}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        c.isActive
                          ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {c.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {voidTarget && (
        <VoidConfirmModal
          title="Batalkan Pengeluaran"
          itemLabel={`${voidTarget.referenceNumber} (${voidTarget.title})`}
          loading={voidLoading}
          onClose={() => setVoidTarget(null)}
          onConfirm={handleVoid}
        />
      )}
    </div>
  )
}
