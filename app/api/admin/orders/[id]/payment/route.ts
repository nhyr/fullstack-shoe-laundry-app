import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { createSnapTransactionForOrder, PaymentServiceError } from '@/lib/payments/service'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const { id } = await params
    const result = await createSnapTransactionForOrder({
      orderId: id,
      requesterId: user.id,
      isAdmin: true,
    })

    return NextResponse.json({ token: result.snapToken, finalPrice: result.finalPrice })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('POST admin payment error:', err)
    return NextResponse.json({ error: 'Gagal membuat pembayaran' }, { status: 500 })
  }
}
