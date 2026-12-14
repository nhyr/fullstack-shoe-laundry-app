import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getUserFromRequest } from '@/lib/auth-server'
import {
  createMidtransCoreClient,
  processMidtransPaymentEvent,
  PaymentServiceError,
  type MidtransEventPayload,
} from '@/lib/payments/service'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const { id } = await params

    const order = await prisma.order.findFirst({
      where: user.role === 'ADMIN' ? { id } : { id, userId: user.id },
      include: { payment: true },
    })

    if (!order || !order.payment) {
      return NextResponse.json({ error: 'Order/payment tidak ditemukan' }, { status: 404 })
    }

    if (order.payment.status === 'PAID' || order.payment.status === 'REFUNDED') {
      return NextResponse.json({ status: order.payment.status, alreadyPaid: order.payment.status === 'PAID' })
    }

    const coreApi = createMidtransCoreClient()
    let midtransStatus: MidtransEventPayload
    try {
      const txApi = coreApi as unknown as {
        transaction: { status: (orderId: string) => Promise<MidtransEventPayload> }
      }
      midtransStatus = await txApi.transaction.status(order.id)
    } catch {
      return NextResponse.json({ status: order.payment.status })
    }

    const result = await processMidtransPaymentEvent({
      payload: {
        ...midtransStatus,
        order_id: String(midtransStatus.order_id || order.id),
      },
      requireSignature: false,
      sourceLabel: 'Midtrans CoreAPI Verify',
    })

    return NextResponse.json({ status: result.status, changed: result.changed })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('Verify payment error:', err)
    return NextResponse.json({ error: 'Gagal verifikasi pembayaran' }, { status: 500 })
  }
}
