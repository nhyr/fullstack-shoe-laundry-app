'use client'
import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { getToken, getUser, logout } from '@/lib/auth-client'
import {
  LayoutDashboard,
  ClipboardList,
  Users,
  BarChart3,
  Wallet,
  TrendingUp,
  TrendingDown,
  BookOpen,
  FileSpreadsheet,
  LogOut,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
} from 'lucide-react'

interface AdminUser {
  id: string
  name: string
  email: string
  role: string
}

const mainNavItems = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/orders', label: 'Manajemen Order', icon: ClipboardList },
  { href: '/admin/users', label: 'Pelanggan', icon: Users },
  { href: '/admin/revenue', label: 'Revenue & Statistik', icon: BarChart3 },
]

const financeNavItems = [
  { href: '/admin/finance', label: 'Dashboard Keuangan', icon: Wallet, exact: true },
  { href: '/admin/finance/income', label: 'Pemasukan', icon: TrendingUp, exact: false },
  { href: '/admin/finance/expenses', label: 'Pengeluaran', icon: TrendingDown, exact: false },
  { href: '/admin/finance/cashflow', label: 'Buku Kas & Refund', icon: BookOpen, exact: false },
  { href: '/admin/finance/reports', label: 'Laporan Keuangan', icon: FileSpreadsheet, exact: false },
]

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [user, setUser] = useState<AdminUser | null>(null)
  const [ready, setReady] = useState(false)
  const [financeOpen, setFinanceOpen] = useState(true)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    const token = getToken()
    const u = getUser() as AdminUser | null
    if (!token || u?.role !== 'ADMIN') {
      router.push('/auth/login')
      return
    }
    const id = requestAnimationFrame(() => {
      setUser(u)
      setReady(true)
    })
    return () => cancelAnimationFrame(id)
  }, [router])

  useEffect(() => {
    const id = requestAnimationFrame(() => setMobileOpen(false))
    return () => cancelAnimationFrame(id)
  }, [pathname])

  if (!ready) return null

  const handleLogout = () => {
    logout()
    router.push('/auth/login')
  }

  const isFinanceActive = pathname.startsWith('/admin/finance')

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="mb-6">
        <Link
          href="/"
          className="font-display font-extrabold text-xl tracking-tight text-slate-900 block pl-2"
        >
          Nyuciin<span className="text-emerald-600">Aja</span>
        </Link>
        <p className="text-[11px] text-slate-400 pl-2 mt-0.5 font-medium">Admin Panel</p>
      </div>

      <nav className="flex flex-col gap-1 flex-1 overflow-y-auto pr-1">
        {mainNavItems.map((item) => {
          const Icon = item.icon
          const active = pathname === item.href || pathname.startsWith(item.href + '/')
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13.5px] transition ${
                active
                  ? 'bg-emerald-50 text-emerald-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 font-medium'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          )
        })}

        {/* Grup Menu Keuangan */}
        <div className="mt-3 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setFinanceOpen((prev) => !prev)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[12px] font-bold uppercase tracking-wider transition ${
              isFinanceActive ? 'text-emerald-700 bg-emerald-50/60' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <span>Keuangan & Laporan</span>
            {financeOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>

          {financeOpen && (
            <div className="mt-1 flex flex-col gap-1">
              {financeNavItems.map((item) => {
                const Icon = item.icon
                const active = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname.startsWith(item.href + '/')
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition ${
                      active
                        ? 'bg-emerald-600 text-white font-semibold shadow-xs'
                        : 'text-slate-600 hover:bg-slate-50 font-medium'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      </nav>

      <div className="border-t border-slate-200 pt-4 mt-4">
        <p className="text-[13px] font-semibold text-slate-900 pl-3 truncate">{user?.name ?? 'Admin'}</p>
        <p className="text-[11px] text-slate-400 pl-3 mt-0.5 truncate">{user?.email}</p>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-2 flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] font-medium text-rose-600 hover:bg-rose-50 transition w-full text-left"
        >
          <LogOut className="w-4 h-4" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 font-body">
      {/* Mobile Header */}
      <header className="lg:hidden print:hidden bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between sticky top-0 z-30">
        <Link href="/" className="font-display font-extrabold text-lg text-slate-900">
          Nyuciin<span className="text-emerald-600">Aja</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle Menu Admin"
          className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden print:hidden fixed inset-0 z-40 flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-50 w-64 bg-white h-full p-5 shadow-xl">{sidebarContent}</aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex print:hidden w-64 shrink-0 bg-white border-r border-slate-200 flex-col px-4 py-6 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0 print:p-0 print:bg-white">
        {children}
      </main>
    </div>
  )
}
