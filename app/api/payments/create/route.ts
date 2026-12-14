import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/auth-server'
import { createSnapTransactionForOrder, PaymentServiceError } from '@/lib/payments/service'

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const body = await req.json()
    const orderId = typeof body?.orderId === 'string' ? body.orderId : ''
    if (!orderId) {
      return NextResponse.json({ error: 'orderId wajib diisi' }, { status: 400 })
    }

    const result = await createSnapTransactionForOrder({
      orderId,
      requesterId: user.id,
      isAdmin: user.role === 'ADMIN',
    })

    return NextResponse.json({
      snapToken: result.snapToken,
      finalPrice: result.finalPrice,
      isFirstOrder: false,
      discount: 0,
    })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ error: err.message, message: err.message }, { status: err.statusCode })
    }
    console.error('POST /api/payments/create error:', err)
    return NextResponse.json({ error: 'Gagal membuat transaksi pembayaran' }, { status: 500 })
  }
}
