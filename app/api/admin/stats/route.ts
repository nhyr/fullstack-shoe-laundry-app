import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { getUnifiedRevenueStats } from '@/lib/finance/queries'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const stats = await getUnifiedRevenueStats()
    return NextResponse.json(stats)
  } catch (err) {
    console.error('GET /api/admin/stats error:', err)
    return NextResponse.json({ message: 'Internal server error' }, { status: 500 })
  }
}
