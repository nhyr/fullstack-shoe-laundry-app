import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import {
  createManualEntry,
  FinanceEntryError,
  listManualEntries,
} from '@/lib/finance/manual-entries'
import { resolveWibPeriodRange } from '@/lib/finance/timezone'
import { financeFilterQuerySchema, toSafeNumber } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { searchParams } = new URL(req.url)
    const manualResult = await listManualEntries('INCOME', searchParams)

    const parsed = financeFilterQuerySchema.safeParse(Object.fromEntries(searchParams.entries()))
    const q = parsed.success ? parsed.data : financeFilterQuerySchema.parse({})
    const range = resolveWibPeriodRange(q.period, q.from, q.to)

    const orderPayments = await prisma.payment.findMany({
      where: {
        status: { in: ['PAID', 'REFUNDED'] },
        paidAt: {
          not: null,
          ...(range.from ? { gte: range.from } : {}),
          ...(range.toExclusive ? { lt: range.toExclusive } : {}),
        },
        ...(q.paymentMethod ? { paymentMethod: q.paymentMethod } : {}),
        ...(q.search
          ? {
              OR: [
                { transactionId: { contains: q.search, mode: 'insensitive' } },
                { order: { orderNumber: { contains: q.search, mode: 'insensitive' } } },
                { order: { user: { name: { contains: q.search, mode: 'insensitive' } } } },
              ],
            }
          : {}),
      },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            totalPrice: true,
            quantity: true,
            user: { select: { name: true, email: true } },
            shoeType: { select: { name: true } },
          },
        },
        refunds: {
          where: { status: 'ACTIVE', verificationStatus: 'VERIFIED' },
          select: { amount: true },
        },
      },
      orderBy: { paidAt: 'desc' },
    })

    const formattedOrderPayments = orderPayments.map((p) => {
      const refundedAmount = p.refunds.reduce((s, r) => s + toSafeNumber(r.amount), 0)
      return {
        id: p.id,
        orderId: p.orderId,
        orderNumber: p.order.orderNumber,
        orderStatus: p.order.status,
        customerName: p.order.user.name,
        serviceName: `${p.order.shoeType.name} (${p.order.quantity} psg)`,
        amount: p.amount,
        refundedAmount,
        netAmount: p.amount - refundedAmount,
        paymentMethod: p.paymentMethod ?? 'midtrans',
        transactionId: p.transactionId,
        status: p.status,
        paidAt: p.paidAt ? p.paidAt.toISOString() : null,
        readOnly: true,
      }
    })

    const unpaidOrders = await prisma.order.findMany({
      where: {
        status: { not: 'CANCELLED' },
        OR: [
          { payment: { is: null } },
          { payment: { is: { status: { in: ['PENDING', 'FAILED'] } } } },
        ],
      },
      include: {
        user: { select: { name: true } },
        shoeType: { select: { name: true } },
        payment: { select: { status: true, amount: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })

    return NextResponse.json({
      manualIncomes: manualResult.items,
      manualTotalActive: manualResult.totalActiveAmount,
      pagination: manualResult.pagination,
      period: manualResult.period,
      orderPayments: formattedOrderPayments,
      orderPaymentsTotalGross: formattedOrderPayments.reduce((s, p) => s + p.amount, 0),
      orderPaymentsTotalRefunded: formattedOrderPayments.reduce((s, p) => s + p.refundedAmount, 0),
      unpaidOrders: unpaidOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        customerName: o.user.name,
        serviceName: `${o.shoeType.name} (${o.quantity} psg)`,
        orderStatus: o.status,
        paymentStatus: o.payment?.status ?? 'BELUM_BAYAR',
        payableAmount: o.payment?.amount ?? o.totalPrice,
      })),
    })
  } catch (err) {
    if (err instanceof FinanceEntryError) {
      return NextResponse.json({ message: err.message, errors: err.details }, { status: err.statusCode })
    }
    console.error('GET /api/admin/finance/income error:', err)
    return NextResponse.json({ message: 'Gagal memuat data pemasukan' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const body = await req.json()
    const created = await createManualEntry('INCOME', body, user)
    return NextResponse.json({ income: created }, { status: 201 })
  } catch (err) {
    if (err instanceof FinanceEntryError) {
      return NextResponse.json({ message: err.message, errors: err.details }, { status: err.statusCode })
    }
    console.error('POST /api/admin/finance/income error:', err)
    return NextResponse.json({ message: 'Gagal mencatat pemasukan' }, { status: 500 })
  }
}
