import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/auth-server'
import { verifyToken } from '@/lib/auth'
import { createSnapTransactionForOrder, PaymentServiceError } from '@/lib/payments/service'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let user = await getUserFromRequest(req)
  if (!user) {
    const legacyToken = req.cookies.get('token')?.value
    if (legacyToken) {
      try {
        const parsed = verifyToken(legacyToken)
        user = { id: parsed.id, role: parsed.role as 'USER' | 'ADMIN', email: '', name: '' }
      } catch {
        user = null
      }
    }
  }

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { id } = await params
    const result = await createSnapTransactionForOrder({
      orderId: id,
      requesterId: user.id,
      isAdmin: user.role === 'ADMIN',
    })

    return NextResponse.json({ token: result.snapToken, finalPrice: result.finalPrice })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('POST payment error:', err)
    return NextResponse.json({ error: 'Gagal memproses pembayaran' }, { status: 500 })
  }
}
