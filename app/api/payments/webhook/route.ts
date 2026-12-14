import { NextRequest, NextResponse } from 'next/server'
import { processMidtransPaymentEvent, PaymentServiceError } from '@/lib/payments/service'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()

    // Midtrans dashboard test ping
    if (!body?.order_id || !body?.signature_key) {
      return NextResponse.json({ ok: true, message: 'OK' })
    }

    const result = await processMidtransPaymentEvent({
      payload: body,
      requireSignature: true,
      sourceLabel: 'Midtrans Webhook',
    })

    return NextResponse.json({
      message: 'OK',
      status: result.status,
      changed: result.changed,
    })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ message: err.message }, { status: err.statusCode })
    }
    console.error('Webhook error:', err)
    return NextResponse.json({ message: 'Server error' }, { status: 500 })
  }
}
