import { NextRequest, NextResponse } from 'next/server'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { parseWibInputDateTime } from '@/lib/finance/timezone'
import { confirmCashPaymentSchema } from '@/lib/finance/validation'
import { confirmCashOrderPayment, PaymentServiceError } from '@/lib/payments/service'

export async function POST(req: NextRequest) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const body = await req.json()
    const parsed = confirmCashPaymentSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Input konfirmasi pembayaran tunai tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const paidAt = parsed.data.paidAt ? parseWibInputDateTime(parsed.data.paidAt) : new Date()
    const payment = await confirmCashOrderPayment({
      orderId: parsed.data.orderId,
      amount: parsed.data.amount,
      paidAt,
      reference: parsed.data.reference,
      notes: parsed.data.notes,
      adminUser: user,
    })

    return NextResponse.json({ payment }, { status: 201 })
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json({ message: err.message }, { status: err.statusCode })
    }
    console.error('POST /api/admin/finance/cash-payment error:', err)
    return NextResponse.json({ message: 'Gagal mengonfirmasi pembayaran tunai' }, { status: 500 })
  }
}
