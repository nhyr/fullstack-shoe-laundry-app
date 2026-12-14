import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { getCashflowBookData } from '@/lib/finance/queries'
import { financeFilterQuerySchema } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { searchParams } = new URL(req.url)
    const parsed = financeFilterQuerySchema.safeParse(Object.fromEntries(searchParams.entries()))
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Parameter buku kas tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const source = searchParams.get('source') ?? 'ALL'
    const data = await getCashflowBookData({
      period: parsed.data.period,
      from: parsed.data.from || null,
      to: parsed.data.to || null,
      source,
      search: parsed.data.search,
      page: parsed.data.page,
      limit: parsed.data.limit,
    })

    return NextResponse.json({
      period: data.period,
      openingBalanceConfig: data.openingBalanceConfig,
      summary: data.summary,
      entries: data.entries,
      pagination: data.pagination,
      reconciliationItems: data.reconciliationItems,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memuat buku kas'
    const status = msg.includes('Tanggal') ? 400 : 500
    if (status === 500) console.error('GET /api/admin/finance/cashflow error:', err)
    return NextResponse.json({ message: msg }, { status })
  }
}
