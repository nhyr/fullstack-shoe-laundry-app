import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { generateCsvBuffer } from '@/lib/finance/exporters'
import { getFinanceReportData } from '@/lib/finance/queries'
import { formatDateTimeID } from '@/lib/finance/timezone'
import { formatPaymentMethodLabel } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  const { searchParams } = new URL(req.url)
  const type = searchParams.get('type') ?? 'orders'

  if (type === 'orders') {
    const orders = await prisma.order.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { name: true } },
        shoeType: { select: { name: true } },
        payment: { select: { status: true, amount: true, paymentMethod: true, paidAt: true } },
      },
    })

    const buf = generateCsvBuffer({
      title: 'Export Data Order',
      periodLabel: 'Semua Periode',
      columns: [
        { key: 'orderNumber', header: 'No Order', type: 'text' },
        { key: 'customer', header: 'Pelanggan', type: 'text' },
        { key: 'service', header: 'Layanan', type: 'text' },
        { key: 'qty', header: 'Qty', type: 'number' },
        { key: 'total', header: 'Total (Rp)', type: 'currency' },
        { key: 'status', header: 'Status Order', type: 'text' },
        { key: 'paymentStatus', header: 'Pembayaran', type: 'text' },
        { key: 'paymentMethod', header: 'Metode', type: 'text' },
        { key: 'createdAt', header: 'Tanggal', type: 'text' },
      ],
      rows: orders.map((o) => ({
        orderNumber: o.orderNumber,
        customer: o.user.name,
        service: o.shoeType.name,
        qty: o.quantity,
        total: o.payment?.amount ?? o.totalPrice,
        status: o.status,
        paymentStatus: o.payment?.status ?? '-',
        paymentMethod: formatPaymentMethodLabel(o.payment?.paymentMethod),
        createdAt: formatDateTimeID(o.createdAt),
      })),
    })

    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="orders-${Date.now()}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    })
  }

  if (type === 'revenue') {
    const report = await getFinanceReportData('income', { period: 'all' })
    const buf = generateCsvBuffer(report.dataset)

    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="revenue-${Date.now()}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    })
  }

  return NextResponse.json({ error: 'type tidak valid' }, { status: 400 })
}
