import { NextRequest, NextResponse } from 'next/server'
import { processMidtransPaymentEvent, PaymentServiceError } from '@/lib/payments/service'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()

    // Midtrans test ping
    if (!body?.order_id || !body?.signature_key) {
      return NextResponse.json({ ok: true })
    }

    const result = await processMidtransPaymentEvent({
      payload: body,
      requireSignature: true,
      sourceLabel: 'Midtrans Notification',
    })

    return NextResponse.json({
      ok: true,
      status: result.status,
      changed: result.changed,
    })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('Notification error:', err)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
