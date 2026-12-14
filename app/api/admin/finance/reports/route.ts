import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { getFinanceReportData } from '@/lib/finance/queries'
import { financeFilterQuerySchema, reportTypeSchema } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { searchParams } = new URL(req.url)
    const typeParsed = reportTypeSchema.safeParse(searchParams.get('type') ?? 'income')
    if (!typeParsed.success) {
      return NextResponse.json(
        { message: 'Jenis laporan tidak valid. Gunakan: income, expense, profit_loss, cashflow, transactions, unpaid' },
        { status: 400 }
      )
    }

    const filterParsed = financeFilterQuerySchema.safeParse(Object.fromEntries(searchParams.entries()))
    if (!filterParsed.success) {
      return NextResponse.json(
        { message: 'Parameter filter tidak valid', errors: filterParsed.error.flatten() },
        { status: 400 }
      )
    }

    const report = await getFinanceReportData(typeParsed.data, {
      period: filterParsed.data.period,
      from: filterParsed.data.from || null,
      to: filterParsed.data.to || null,
    })

    return NextResponse.json(report)
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menyusun laporan keuangan'
    const status = msg.includes('Tanggal') ? 400 : 500
    if (status === 500) console.error('GET /api/admin/finance/reports error:', err)
    return NextResponse.json({ message: msg }, { status })
  }
}
