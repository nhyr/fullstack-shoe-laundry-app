import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { parseWibInputDateTime } from '@/lib/finance/timezone'
import { createRefundSchema, toSafeNumber } from '@/lib/finance/validation'
import { PaymentServiceError, recordAdminRefund } from '@/lib/payments/service'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const [refunds, eligiblePayments] = await Promise.all([
      prisma.paymentRefund.findMany({
        where: { status: 'ACTIVE' },
        include: {
          payment: {
            include: {
              order: {
                select: { orderNumber: true, user: { select: { name: true } } },
              },
            },
          },
          createdBy: { select: { name: true } },
        },
        orderBy: { refundedAt: 'desc' },
        take: 100,
      }),
      prisma.payment.findMany({
        where: { status: { in: ['PAID', 'REFUNDED'] } },
        include: {
          order: { select: { orderNumber: true, user: { select: { name: true } } } },
          refunds: { where: { status: 'ACTIVE', verificationStatus: 'VERIFIED' } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ])

    return NextResponse.json({
      refunds: refunds.map((r) => ({
        id: r.id,
        refundNumber: r.refundNumber,
        paymentId: r.paymentId,
        orderNumber: r.payment.order.orderNumber,
        customerName: r.payment.order.user.name,
        amount: toSafeNumber(r.amount),
        refundedAt: r.refundedAt.toISOString(),
        paymentMethod: r.paymentMethod,
        reason: r.reason,
        externalReference: r.externalReference,
        source: r.source,
        verificationStatus: r.verificationStatus,
        createdByName: r.createdBy?.name ?? 'Sistem',
      })),
      refundablePayments: eligiblePayments
        .map((p) => {
          const refundedTotal = p.refunds.reduce((s, r) => s + toSafeNumber(r.amount), 0)
          const remaining = p.amount - refundedTotal
          return {
            paymentId: p.id,
            orderNumber: p.order.orderNumber,
            customerName: p.order.user.name,
            paidAmount: p.amount,
            refundedTotal,
            remainingRefundable: remaining,
            status: p.status,
            paidAt: p.paidAt ? p.paidAt.toISOString() : null,
            paymentMethod: p.paymentMethod,
          }
        })
        .filter((p) => p.remainingRefundable > 0),
    })
  } catch (err) {
    console.error('GET /api/admin/finance/refunds error:', err)
    return NextResponse.json({ message: 'Gagal memuat data refund' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const body = await req.json()
    const parsed = createRefundSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Input refund tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const refundedAt = parseWibInputDateTime(parsed.data.refundedAt)
    const refund = await recordAdminRefund({
      paymentId: parsed.data.paymentId,
      amount: parsed.data.amount,
      refundedAt,
      paymentMethod: parsed.data.paymentMethod,
      reason: parsed.data.reason,
      externalReference: parsed.data.externalReference,
      adminUser: user,
    })

    return NextResponse.json({ refund }, { status: 201 })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ message: err.message }, { status: err.statusCode })
    }
    console.error('POST /api/admin/finance/refunds error:', err)
    return NextResponse.json({ message: 'Gagal mencatat refund' }, { status: 500 })
  }
}
