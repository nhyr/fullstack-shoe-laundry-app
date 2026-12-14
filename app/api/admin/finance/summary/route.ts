import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { getFinanceDashboardData } from '@/lib/finance/queries'
import { financeFilterQuerySchema } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { searchParams } = new URL(req.url)
    const parsed = financeFilterQuerySchema.safeParse(Object.fromEntries(searchParams.entries()))
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Parameter periode tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const data = await getFinanceDashboardData({
      period: parsed.data.period,
      from: parsed.data.from || null,
      to: parsed.data.to || null,
    })

    return NextResponse.json(data)
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memuat ringkasan keuangan'
    const status = msg.includes('Tanggal') ? 400 : 500
    if (status === 500) console.error('GET /api/admin/finance/summary error:', err)
    return NextResponse.json({ message: msg }, { status })
  }
}
