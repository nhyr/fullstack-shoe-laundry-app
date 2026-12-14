import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import {
  FinanceEntryError,
  getManualEntryById,
  updateManualEntry,
  voidManualEntry,
} from '@/lib/finance/manual-entries'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { id } = await params
    const income = await getManualEntryById('INCOME', id)
    return NextResponse.json({ income })
  } catch (err) {
    if (err instanceof FinanceEntryError) {
      return NextResponse.json({ message: err.message }, { status: err.statusCode })
    }
    console.error('GET /api/admin/finance/income/[id] error:', err)
    return NextResponse.json({ message: 'Gagal memuat detail pemasukan' }, { status: 500 })
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const { id } = await params
    const body = await req.json()
    const income = await updateManualEntry('INCOME', id, body, user)
    return NextResponse.json({ income })
  } catch (err) {
    if (err instanceof FinanceEntryError) {
      return NextResponse.json({ message: err.message, errors: err.details }, { status: err.statusCode })
    }
    console.error('PATCH /api/admin/finance/income/[id] error:', err)
    return NextResponse.json({ message: 'Gagal memperbarui pemasukan' }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const { id } = await params
    const body = await req.json().catch(() => ({}))
    const income = await voidManualEntry('INCOME', id, body, user)
    return NextResponse.json({ income, message: 'Pemasukan berhasil dibatalkan (VOID)' })
  } catch (err) {
    if (err instanceof FinanceEntryError) {
      return NextResponse.json({ message: err.message, errors: err.details }, { status: err.statusCode })
    }
    console.error('DELETE /api/admin/finance/income/[id] error:', err)
    return NextResponse.json({ message: 'Gagal membatalkan pemasukan' }, { status: 500 })
  }
}
