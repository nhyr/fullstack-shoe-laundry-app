import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import {
  createManualEntry,
  FinanceEntryError,
  listManualEntries,
} from '@/lib/finance/manual-entries'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { searchParams } = new URL(req.url)
    const result = await listManualEntries('EXPENSE', searchParams)
    return NextResponse.json({
      expenses: result.items,
      totalActiveAmount: result.totalActiveAmount,
      pagination: result.pagination,
      period: result.period,
    })
  } catch (err) {
    if (err instanceof FinanceEntryError) {
      return NextResponse.json({ message: err.message, errors: err.details }, { status: err.statusCode })
    }
    console.error('GET /api/admin/finance/expenses error:', err)
    return NextResponse.json({ message: 'Gagal memuat data pengeluaran' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const body = await req.json()
    const expense = await createManualEntry('EXPENSE', body, user)
    return NextResponse.json({ expense }, { status: 201 })
  } catch (err) {
    if (err instanceof FinanceEntryError) {
      return NextResponse.json({ message: err.message, errors: err.details }, { status: err.statusCode })
    }
    console.error('POST /api/admin/finance/expenses error:', err)
    return NextResponse.json({ message: 'Gagal mencatat pengeluaran' }, { status: 500 })
  }
}
