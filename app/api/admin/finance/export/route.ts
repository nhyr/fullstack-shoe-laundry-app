import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { generateCsvBuffer, generatePdfBuffer, generateXlsxBuffer } from '@/lib/finance/exporters'
import { getFinanceReportData } from '@/lib/finance/queries'
import { exportFormatSchema, financeFilterQuerySchema, reportTypeSchema } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { searchParams } = new URL(req.url)
    const typeParsed = reportTypeSchema.safeParse(searchParams.get('type') ?? 'cashflow')
    if (!typeParsed.success) {
      return NextResponse.json({ message: 'Jenis laporan export tidak valid' }, { status: 400 })
    }

    const formatParsed = exportFormatSchema.safeParse(searchParams.get('format') ?? 'csv')
    if (!formatParsed.success) {
      return NextResponse.json({ message: 'Format export harus csv, xlsx, atau pdf' }, { status: 400 })
    }

    const filterParsed = financeFilterQuerySchema.safeParse(Object.fromEntries(searchParams.entries()))
    if (!filterParsed.success) {
      return NextResponse.json(
        { message: 'Parameter filter export tidak valid', errors: filterParsed.error.flatten() },
        { status: 400 }
      )
    }

    const report = await getFinanceReportData(typeParsed.data, {
      period: filterParsed.data.period,
      from: filterParsed.data.from || null,
      to: filterParsed.data.to || null,
    })

    const stamp = new Date().toISOString().slice(0, 10)
    const filenameBase = `nyuciin-aja-${typeParsed.data}-${stamp}`

    if (formatParsed.data === 'csv') {
      const buf = generateCsvBuffer(report.dataset)
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filenameBase}.csv"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    if (formatParsed.data === 'xlsx') {
      const buf = generateXlsxBuffer(report.dataset)
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${filenameBase}.xlsx"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    const buf = generatePdfBuffer(report.dataset)
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filenameBase}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengekspor laporan keuangan'
    const status = msg.includes('Tanggal') ? 400 : 500
    if (status === 500) console.error('GET /api/admin/finance/export error:', err)
    return NextResponse.json({ message: msg }, { status })
  }
}
