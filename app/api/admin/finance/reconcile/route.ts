import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { writeFinanceAuditLog } from '@/lib/finance/queries'
import { isValidDateStr, parseWibInputDateTime } from '@/lib/finance/timezone'

const reconcilePaidAtSchema = z.object({
  paymentId: z.string().uuid(),
  paidAt: z.string().trim().refine((v) => isValidDateStr(v) || !Number.isNaN(new Date(v).getTime()), {
    message: 'Tanggal bayar tidak valid',
  }),
  reason: z.string().trim().min(3, 'Alasan rekonsiliasi wajib diisi'),
})

export async function POST(req: NextRequest) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const body = await req.json()
    const parsed = reconcilePaidAtSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Input rekonsiliasi tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const paidAt = parseWibInputDateTime(parsed.data.paidAt)

    const updated = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({ where: { id: parsed.data.paymentId } })
      if (!payment) {
        return null
      }
      if (payment.status !== 'PAID' && payment.status !== 'REFUNDED') {
        throw new Error('Hanya pembayaran PAID atau REFUNDED yang dapat direkonsiliasi paidAt-nya')
      }

      const next = await tx.payment.update({
        where: { id: payment.id },
        data: { paidAt },
      })

      await writeFinanceAuditLog(tx, {
        action: 'RECONCILE',
        entityType: 'PAYMENT',
        entityId: payment.id,
        actorId: user.id,
        actorType: 'ADMIN',
        actorName: user.name,
        reason: parsed.data.reason,
        previousData: { paidAt: payment.paidAt },
        newData: { paidAt: paidAt.toISOString() },
      })

      return next
    })

    if (!updated) {
      return NextResponse.json({ message: 'Pembayaran tidak ditemukan' }, { status: 404 })
    }

    return NextResponse.json({ payment: updated })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal melakukan rekonsiliasi'
    return NextResponse.json({ message: msg }, { status: 400 })
  }
}
