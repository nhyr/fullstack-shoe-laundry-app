'use client'
import { useState } from 'react'
import { formatCurrencyIDR } from '@/lib/finance/client'

export interface TrendPoint {
  key: string
  label: string
  income: number
  expense: number
  surplus: number
}

export interface ServiceBreakdown {
  name: string
  revenue: number
  count: number
}

export interface MethodBreakdown {
  method: string
  label: string
  amount: number
  count: number
}

export interface ExpenseCatBreakdown {
  category: string
  amount: number
  count: number
}

export function IncomeVsExpenseChart({ data }: { data: TrendPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  if (data.length === 0) {
    return (
      <div className="py-14 text-center text-sm text-slate-400">
        Belum ada data tren pemasukan dan pengeluaran pada periode ini
      </div>
    )
  }

  const maxVal = Math.max(
    ...data.map((d) => Math.max(Math.abs(d.income), d.expense)),
    1
  )
  const visible = data.length > 16 ? data.slice(-16) : data
  const hovered = hoveredIdx !== null ? visible[hoveredIdx] : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />
            Pendapatan
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <span className="w-3 h-3 rounded-sm bg-rose-500 inline-block" />
            Pengeluaran
          </span>
        </div>
        {hovered ? (
          <div className="bg-slate-900 text-white px-3 py-1 rounded-lg text-[11px] flex items-center gap-3">
            <span className="font-semibold">{hovered.label}</span>
            <span className="text-emerald-300">Masuk: {formatCurrencyIDR(hovered.income)}</span>
            <span className="text-rose-300">Keluar: {formatCurrencyIDR(hovered.expense)}</span>
            <span className={hovered.surplus >= 0 ? 'text-emerald-200' : 'text-rose-200'}>
              Surplus: {formatCurrencyIDR(hovered.surplus)}
            </span>
          </div>
        ) : (
          <span className="text-slate-400">Arahkan kursor ke batang untuk detail</span>
        )}
      </div>

      <div className="h-56 flex items-end gap-2 pt-4 pb-1 border-b border-slate-100 overflow-x-auto">
        {visible.map((point, idx) => {
          const incomeH = Math.max(2, Math.round((Math.max(0, point.income) / maxVal) * 165))
          const expenseH = Math.max(2, Math.round((Math.max(0, point.expense) / maxVal) * 165))
          return (
            <div
              key={point.key}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="flex-1 min-w-[34px] flex flex-col items-center gap-1.5 group cursor-default"
            >
              <div className="w-full flex items-end justify-center gap-1 h-[170px]">
                <div
                  className="w-3 sm:w-3.5 bg-emerald-500 group-hover:bg-emerald-600 rounded-t-md transition-all"
                  style={{ height: point.income > 0 ? `${incomeH}px` : '2px' }}
                  title={`${point.label} Pendapatan: ${formatCurrencyIDR(point.income)}`}
                />
                <div
                  className="w-3 sm:w-3.5 bg-rose-500 group-hover:bg-rose-600 rounded-t-md transition-all"
                  style={{ height: point.expense > 0 ? `${expenseH}px` : '2px' }}
                  title={`${point.label} Pengeluaran: ${formatCurrencyIDR(point.expense)}`}
                />
              </div>
              <span className="text-[10px] text-slate-400 truncate max-w-full text-center">
                {point.label}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function SurplusTrendChart({ data }: { data: TrendPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-slate-400">
        Belum ada data tren surplus/defisit pada periode ini
      </div>
    )
  }

  const visible = data.length > 16 ? data.slice(-16) : data
  const maxAbs = Math.max(...visible.map((d) => Math.abs(d.surplus)), 1)

  const width = 560
  const height = 170
  const midY = height / 2
  const paddingX = 24
  const usableW = width - paddingX * 2
  const stepX = visible.length > 1 ? usableW / (visible.length - 1) : 0

  const coords = visible.map((d, i) => {
    const x = visible.length === 1 ? width / 2 : paddingX + i * stepX
    const y = midY - (d.surplus / maxAbs) * (midY - 22)
    return { x, y, point: d }
  })

  const pathD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')

  return (
    <div className="space-y-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <line x1={paddingX} y1={midY} x2={width - paddingX} y2={midY} stroke="#cbd5e1" strokeDasharray="4 4" />
        <text x={4} y={midY + 3} fontSize="10" fill="#94a3b8">
          0
        </text>
        {coords.length > 1 && (
          <path d={pathD} fill="none" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {coords.map((c) => {
          const isPositive = c.point.surplus >= 0
          return (
            <g key={c.point.key}>
              <circle
                cx={c.x}
                cy={c.y}
                r="4.5"
                fill={isPositive ? '#16a34a' : '#e11d48'}
                stroke="#ffffff"
                strokeWidth="1.5"
              >
                <title>{`${c.point.label}: ${formatCurrencyIDR(c.point.surplus)}`}</title>
              </circle>
            </g>
          )
        })}
      </svg>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        {visible.slice(-4).map((p) => (
          <div key={p.key} className="bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
            <p className="text-[11px] text-slate-400">{p.label}</p>
            <p className={`font-bold mt-0.5 ${p.surplus >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
              {formatCurrencyIDR(p.surplus)}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

export function HorizontalBreakdownList({
  items,
  emptyText,
  barColorClass,
}: {
  items: Array<{ label: string; subLabel: string; amount: number }>
  emptyText: string
  barColorClass: string
}) {
  if (items.length === 0) {
    return <p className="text-sm text-slate-400 text-center py-8">{emptyText}</p>
  }
  const maxAmount = Math.max(...items.map((i) => i.amount), 1)
  return (
    <div className="space-y-3.5">
      {items.map((item) => {
        const pct = Math.max(4, Math.round((item.amount / maxAmount) * 100))
        return (
          <div key={item.label}>
            <div className="flex items-center justify-between text-xs mb-1 gap-2">
              <span className="font-semibold text-slate-700 truncate">{item.label}</span>
              <span className="text-slate-500 shrink-0">
                {item.subLabel} · <strong className="text-slate-900">{formatCurrencyIDR(item.amount)}</strong>
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${barColorClass}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

const METHOD_COLORS = ['#16a34a', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ec4899', '#64748b']

export function PaymentMethodComposition({ items }: { items: MethodBreakdown[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-slate-400 text-center py-8">Belum ada pembayaran terkonfirmasi</p>
  }

  const total = items.reduce((sum, i) => sum + i.amount, 0) || 1
  const gradientParts = items.reduce<{ parts: string[]; acc: number }>(
    (state, item, idx) => {
      const start = state.acc
      const pct = (item.amount / total) * 100
      const end = start + pct
      const color = METHOD_COLORS[idx % METHOD_COLORS.length]
      return {
        acc: end,
        parts: [...state.parts, `${color} ${start.toFixed(1)}% ${end.toFixed(1)}%`],
      }
    },
    { parts: [], acc: 0 }
  ).parts

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div
        className="w-32 h-32 rounded-full shrink-0 relative flex items-center justify-center"
        style={{ background: `conic-gradient(${gradientParts.join(', ')})` }}
      >
        <div className="w-20 h-20 rounded-full bg-white flex flex-col items-center justify-center text-center px-1">
          <span className="text-[10px] text-slate-400">Total</span>
          <span className="text-[11px] font-bold text-slate-900 leading-tight">
            {items.reduce((s, i) => s + i.count, 0)} trx
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {items.map((item, idx) => {
          const share = Math.round((item.amount / total) * 100)
          const color = METHOD_COLORS[idx % METHOD_COLORS.length]
          return (
            <div key={item.method} className="flex items-center justify-between text-xs gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
                <span className="font-medium text-slate-700 truncate">{item.label}</span>
                <span className="text-slate-400">({item.count}x)</span>
              </div>
              <div className="text-right shrink-0">
                <span className="font-semibold text-slate-900">{formatCurrencyIDR(item.amount)}</span>
                <span className="text-slate-400 ml-1.5">{share}%</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
