'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { getToken, getUser } from '@/lib/auth-client'
import { TrendingUp, Package, CheckCircle, XCircle, Users, ArrowRight } from 'lucide-react'
import { formatCurrencyIDR } from '@/lib/finance/client'

interface Stats {
  totalOrders: number
  activeOrders: number
  completedOrders: number
  cancelledOrders: number
  totalUsers: number
  totalRevenue: number
  grossLaundryRevenue?: number
  totalRefunds?: number
}

interface MonthlyRevenue {
  month: string
  revenue: number
}
interface ServiceRevenue {
  name: string
  revenue: number
  count: number
}

export default function AdminRevenuePage() {
  const router = useRouter()
  const [stats, setStats] = useState<Stats | null>(null)
  const [monthly, setMonthly] = useState<MonthlyRevenue[]>([])
  const [byService, setByService] = useState<ServiceRevenue[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const token = getToken()
    const user = getUser()
    if (!token || user?.role !== 'ADMIN') {
      router.push('/auth/login')
      return
    }
    const load = async () => {
      try {
        const headers = { Authorization: `Bearer ${token}` }
        const [s, r] = await Promise.all([
          fetch('/api/admin/stats', { headers }).then((res) => res.json()),
          fetch('/api/admin/revenue', { headers }).then((res) => res.json()),
        ])
        setStats(s)
        setMonthly(r.monthly ?? [])
        setByService(r.byService ?? [])
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [router])

  const maxRevenue = Math.max(...monthly.map((m) => Math.max(0, m.revenue)), 1)

  if (loading) {
    return (
      <div className="py-16 text-center text-slate-400">
        <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        Memuat data...
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Revenue &amp; Statistik</h1>
          <p className="text-slate-500 text-sm mt-1">
            Ringkasan performa order NYUCIIN AJA (berbasis pembayaran terkonfirmasi bersih setelah refund)
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/admin/finance"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
          >
            Buka Modul Keuangan Lengkap <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        {[
          {
            label: 'Pendapatan Laundry Bersih (PAID - Refund)',
            value: formatCurrencyIDR(stats?.totalRevenue ?? 0),
            icon: <TrendingUp className="w-5 h-5" />,
            color: 'text-emerald-600',
            bg: 'bg-emerald-50',
          },
          {
            label: 'Total Order',
            value: stats?.totalOrders ?? 0,
            icon: <Package className="w-5 h-5" />,
            color: 'text-blue-600',
            bg: 'bg-blue-50',
          },
          {
            label: 'Order Selesai',
            value: stats?.completedOrders ?? 0,
            icon: <CheckCircle className="w-5 h-5" />,
            color: 'text-emerald-600',
            bg: 'bg-emerald-50',
          },
          {
            label: 'Order Aktif',
            value: stats?.activeOrders ?? 0,
            icon: <Package className="w-5 h-5" />,
            color: 'text-orange-500',
            bg: 'bg-orange-50',
          },
          {
            label: 'Dibatalkan',
            value: stats?.cancelledOrders ?? 0,
            icon: <XCircle className="w-5 h-5" />,
            color: 'text-rose-500',
            bg: 'bg-rose-50',
          },
          {
            label: 'Total Pelanggan',
            value: stats?.totalUsers ?? 0,
            icon: <Users className="w-5 h-5" />,
            color: 'text-purple-600',
            bg: 'bg-purple-50',
          },
        ].map((s, i) => (
          <div key={i} className="bg-white rounded-2xl shadow-xs border border-slate-200/80 p-5">
            <div className={`${s.bg} ${s.color} w-9 h-9 rounded-xl flex items-center justify-center mb-3`}>
              {s.icon}
            </div>
            <div className={`text-2xl font-bold ${s.color}`}>{s.value}</div>
            <div className="text-slate-500 text-xs mt-1">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="font-bold text-slate-900">Pendapatan Laundry per Bulan</h2>
            <p className="text-xs text-slate-400 mt-0.5">6 bulan terakhir (berdasarkan tanggal konfirmasi bayar &amp; refund)</p>
          </div>
          <div className="px-6 py-5">
            {monthly.every((m) => m.revenue === 0) ? (
              <p className="text-sm text-slate-400 italic text-center py-8">Belum ada data pendapatan terkonfirmasi</p>
            ) : (
              <div className="space-y-3">
                {monthly.map((m) => (
                  <div key={m.month}>
                    <div className="flex justify-between text-xs text-slate-500 mb-1">
                      <span>{m.month}</span>
                      <span className="font-semibold text-slate-900">{formatCurrencyIDR(m.revenue)}</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                        style={{ width: `${Math.max(0, (m.revenue / maxRevenue) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="font-bold text-slate-900">Pendapatan per Layanan</h2>
            <p className="text-xs text-slate-400 mt-0.5">Berdasarkan pembayaran order terkonfirmasi (6 bulan terakhir)</p>
          </div>
          <div className="px-6 py-5">
            {byService.length === 0 ? (
              <p className="text-sm text-slate-400 italic text-center py-8">Belum ada data</p>
            ) : (
              <div className="space-y-4">
                {byService.map((s, i) => {
                  const maxSvc = Math.max(...byService.map((b) => Math.max(0, b.revenue)), 1)
                  const colors = ['bg-emerald-500', 'bg-blue-500', 'bg-purple-500', 'bg-orange-500', 'bg-cyan-500']
                  return (
                    <div key={s.name}>
                      <div className="flex justify-between text-xs text-slate-500 mb-1">
                        <span className="font-medium text-slate-700">{s.name}</span>
                        <span className="text-slate-400">
                          {s.count} pembayaran ·{' '}
                          <span className="font-semibold text-slate-900">{formatCurrencyIDR(s.revenue)}</span>
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${colors[i % colors.length]} rounded-full transition-all duration-500`}
                          style={{ width: `${Math.max(0, (s.revenue / maxSvc) * 100)}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
