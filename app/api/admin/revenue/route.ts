import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { getUnifiedSixMonthRevenueBreakdown } from '@/lib/finance/queries'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const breakdown = await getUnifiedSixMonthRevenueBreakdown()
    return NextResponse.json(breakdown)
  } catch (err) {
    console.error('GET /api/admin/revenue error:', err)
    return NextResponse.json({ message: 'Internal server error' }, { status: 500 })
  }
}
