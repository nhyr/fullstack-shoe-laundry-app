import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { generateCsvBuffer } from '@/lib/finance/exporters'
import { getFinanceReportData } from '@/lib/finance/queries'
import { formatDateTimeID, resolveWibPeriodRange } from '@/lib/finance/timezone'
import { formatPaymentMethodLabel } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  const { searchParams } = new URL(req.url)
  const type = searchParams.get('type')
  const from = searchParams.get('from')
  const to = searchParams.get('to')

  try {
    if (type === 'revenue') {
      const report = await getFinanceReportData('income', {
        period: from || to ? 'custom' : 'all',
        from,
        to,
      })
      const buf = generateCsvBuffer(report.dataset)
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="revenue-export-${Date.now()}.csv"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    if (type === 'orders') {
      const range = resolveWibPeriodRange(from || to ? 'custom' : 'all', from, to)
      const orders = await prisma.order.findMany({
        where:
          range.from || range.toExclusive
            ? {
                createdAt: {
                  ...(range.from ? { gte: range.from } : {}),
                  ...(range.toExclusive ? { lt: range.toExclusive } : {}),
                },
              }
            : {},
        include: {
          user: { select: { name: true, email: true } },
          shoeType: { select: { name: true } },
          payment: { select: { status: true, amount: true, paymentMethod: true, paidAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      })

      const buf = generateCsvBuffer({
        title: 'Export Data Order',
        periodLabel: range.label,
        columns: [
          { key: 'orderNumber', header: 'No. Order', type: 'text' },
          { key: 'customer', header: 'Pelanggan', type: 'text' },
          { key: 'service', header: 'Layanan', type: 'text' },
          { key: 'qty', header: 'Qty', type: 'number' },
          { key: 'orderStatus', header: 'Status Order', type: 'text' },
          { key: 'paymentStatus', header: 'Status Bayar', type: 'text' },
          { key: 'paymentMethod', header: 'Metode', type: 'text' },
          { key: 'total', header: 'Nominal Tagihan (Rp)', type: 'currency' },
          { key: 'createdAt', header: 'Tanggal Order', type: 'text' },
          { key: 'paidAt', header: 'Tanggal Bayar', type: 'text' },
        ],
        rows: orders.map((o) => ({
          orderNumber: o.orderNumber,
          customer: o.user.name,
          service: o.shoeType.name,
          qty: o.quantity,
          orderStatus: o.status,
          paymentStatus: o.payment?.status ?? 'BELUM_BAYAR',
          paymentMethod: formatPaymentMethodLabel(o.payment?.paymentMethod),
          total: o.payment?.amount ?? o.totalPrice,
          createdAt: formatDateTimeID(o.createdAt),
          paidAt: o.payment?.paidAt ? formatDateTimeID(o.payment.paidAt) : '-',
        })),
      })

      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="orders-export-${Date.now()}.csv"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    return NextResponse.json(
      { message: 'Invalid export type. Use ?type=revenue or ?type=orders' },
      { status: 400 }
    )
  } catch (err) {
    console.error('GET /api/admin/export error:', err)
    return NextResponse.json({ message: 'Internal server error' }, { status: 500 })
  }
}
