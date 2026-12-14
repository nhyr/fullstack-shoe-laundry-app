import crypto from 'crypto'
import midtransClient from 'midtrans-client'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { writeFinanceAuditLog } from '@/lib/finance/queries'
import { generateFinanceRef, toSafeNumber } from '@/lib/finance/validation'
import type { VerifiedAdminUser } from '@/lib/middleware'

export class PaymentServiceError extends Error {
  statusCode: number
  constructor(message: string, statusCode = 400) {
    super(message)
    this.name = 'PaymentServiceError'
    this.statusCode = statusCode
  }
}

export function getMidtransConfig() {
  return {
    isProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
    serverKey: process.env.MIDTRANS_SERVER_KEY ?? '',
    clientKey:
      process.env.MIDTRANS_CLIENT_KEY ??
      process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY ??
      '',
  }
}

export function createMidtransSnapClient() {
  const cfg = getMidtransConfig()
  return new midtransClient.Snap({
    isProduction: cfg.isProduction,
    serverKey: cfg.serverKey,
    clientKey: cfg.clientKey,
  })
}

export function createMidtransCoreClient() {
  const cfg = getMidtransConfig()
  return new midtransClient.CoreApi({
    isProduction: cfg.isProduction,
    serverKey: cfg.serverKey,
    clientKey: cfg.clientKey,
  })
}

export function verifyMidtransSignature(params: {
  order_id: string
  status_code: string | number
  gross_amount: string | number
  signature_key: string
  serverKey?: string
}): boolean {
  const key = params.serverKey ?? process.env.MIDTRANS_SERVER_KEY ?? ''
  if (!key || !params.signature_key) return false

  const expected = crypto
    .createHash('sha512')
    .update(`${params.order_id}${params.status_code}${params.gross_amount}${key}`)
    .digest('hex')

  const expectedBuf = Buffer.from(expected, 'utf8')
  const actualBuf = Buffer.from(String(params.signature_key), 'utf8')
  if (expectedBuf.length !== actualBuf.length) return false
  return crypto.timingSafeEqual(expectedBuf, actualBuf)
}

export interface MidtransEventPayload {
  order_id: string
  status_code?: string | number
  gross_amount?: string | number
  signature_key?: string
  transaction_status: string
  fraud_status?: string
  payment_type?: string
  transaction_id?: string
  settlement_time?: string
  transaction_time?: string
  refund_amount?: string | number
  refund_key?: string
  refunds?: Array<{
    refund_chargeback_id?: string | number
    refund_amount?: string | number
    refund_key?: string
    created_at?: string
  }>
  [key: string]: unknown
}

export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string
): 'PAID' | 'PENDING' | 'FAILED' | 'REFUND_EVENT' {
  if (transactionStatus === 'refund' || transactionStatus === 'partial_refund') {
    return 'REFUND_EVENT'
  }
  if (transactionStatus === 'capture') {
    if (fraudStatus === 'accept' || fraudStatus === undefined) return 'PAID'
    if (fraudStatus === 'deny') return 'FAILED'
    return 'PENDING'
  }
  if (transactionStatus === 'settlement') {
    return 'PAID'
  }
  if (['cancel', 'deny', 'expire'].includes(transactionStatus)) {
    return 'FAILED'
  }
  return 'PENDING'
}

export async function createSnapTransactionForOrder(params: {
  orderId: string
  requesterId: string
  isAdmin?: boolean
}) {
  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    include: { payment: true, user: true, shoeType: true },
  })

  if (!order) {
    throw new PaymentServiceError('Order tidak ditemukan', 404)
  }

  if (!params.isAdmin && order.userId !== params.requesterId) {
    throw new PaymentServiceError('Order tidak ditemukan', 404)
  }

  if (order.status === 'CANCELLED') {
    throw new PaymentServiceError('Order sudah dibatalkan dan tidak dapat dibayar', 400)
  }

  if (order.payment?.status === 'PAID' || order.payment?.status === 'REFUNDED') {
    throw new PaymentServiceError('Order ini sudah lunas atau direfund', 409)
  }

  const payableAmount = order.payment?.amount ?? order.totalPrice
  if (payableAmount <= 0) {
    throw new PaymentServiceError('Nominal tagihan tidak valid', 400)
  }

  // Reuse valid pending Snap token when amount matches
  if (
    order.payment?.snapToken &&
    order.payment.status === 'PENDING' &&
    order.payment.amount === payableAmount
  ) {
    return {
      snapToken: order.payment.snapToken,
      finalPrice: payableAmount,
      reused: true,
    }
  }

  const baseGross = order.shoeType.basePrice * order.quantity + order.surcharge
  const orderDiscount = Math.max(0, baseGross - payableAmount)

  const itemDetails =
    orderDiscount > 0
      ? [
          {
            id: order.shoeType.id,
            price: order.shoeType.basePrice,
            quantity: order.quantity,
            name: order.shoeType.name.slice(0, 50),
          },
          ...(order.surcharge > 0
            ? [{ id: 'SURCHARGE', price: order.surcharge, quantity: 1, name: 'Biaya Tambahan' }]
            : []),
          {
            id: 'DISCOUNT-ORDER',
            price: -orderDiscount,
            quantity: 1,
            name: 'Diskon Pesanan',
          },
        ]
      : [
          {
            id: order.shoeType.id,
            price: payableAmount,
            quantity: 1,
            name: `${order.shoeType.name} (${order.quantity} psg)`.slice(0, 50),
          },
        ]

  const snap = createMidtransSnapClient()
  const transaction = await snap.createTransaction({
    transaction_details: {
      order_id: order.id,
      gross_amount: payableAmount,
    },
    customer_details: {
      first_name: order.user.name,
      email: order.user.email,
      phone: order.user.phone ?? '',
    },
    item_details: itemDetails,
  } as unknown as Parameters<typeof snap.createTransaction>[0])

  await prisma.$transaction(async (tx) => {
    const existing = await tx.payment.findUnique({ where: { orderId: order.id } })
    if (existing?.status === 'PAID' || existing?.status === 'REFUNDED') {
      throw new PaymentServiceError('Pembayaran sudah terkonfirmasi', 409)
    }

    await tx.payment.upsert({
      where: { orderId: order.id },
      update: {
        snapToken: transaction.token,
        // Never overwrite PAID/REFUNDED (guarded above), only set PENDING on fresh/failed payment
        status: 'PENDING',
        amount: payableAmount,
        transactionId: existing?.transactionId ?? order.id,
      },
      create: {
        orderId: order.id,
        snapToken: transaction.token,
        amount: payableAmount,
        status: 'PENDING',
        transactionId: order.id,
      },
    })
  })

  return {
    snapToken: transaction.token as string,
    finalPrice: payableAmount,
    reused: false,
  }
}

function parseMidtransTimestamp(payload: MidtransEventPayload): Date {
  const raw = payload.settlement_time || payload.transaction_time
  if (typeof raw === 'string' && raw.trim()) {
    // Midtrans timestamps are WIB ("YYYY-MM-DD HH:mm:ss") unless ISO offset is present
    const trimmed = raw.trim()
    const normalized = trimmed.includes('T') || trimmed.includes('+') || trimmed.endsWith('Z')
      ? trimmed
      : `${trimmed.replace(' ', 'T')}+07:00`
    const d = new Date(normalized)
    if (!Number.isNaN(d.getTime())) return d
  }
  return new Date()
}

export interface ProcessMidtransResult {
  paymentId: string
  orderId: string
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED'
  changed: boolean
  ignoredReason?: string
}

/**
 * Centralized transactional processor for Midtrans webhooks, notifications, and direct verification.
 * Guarantees row-level serialization, gross_amount validation, idempotency, and monotonic status guards.
 */
export async function processMidtransPaymentEvent(params: {
  payload: MidtransEventPayload
  requireSignature: boolean
  sourceLabel: string
  serverKey?: string
}): Promise<ProcessMidtransResult> {
  const { payload, requireSignature, sourceLabel, serverKey } = params

  if (!payload.order_id || !payload.transaction_status) {
    throw new PaymentServiceError('Payload Midtrans tidak lengkap', 400)
  }

  if (requireSignature) {
    const valid = verifyMidtransSignature({
      order_id: String(payload.order_id),
      status_code: String(payload.status_code ?? ''),
      gross_amount: String(payload.gross_amount ?? ''),
      signature_key: String(payload.signature_key ?? ''),
      serverKey,
    })
    if (!valid) {
      throw new PaymentServiceError('Signature Midtrans tidak valid', 403)
    }
  }

  return prisma.$transaction(async (tx) => {
    // Locate payment by orderId or transactionId
    let payment = await tx.payment.findFirst({
      where: {
        OR: [
          { orderId: String(payload.order_id) },
          { transactionId: String(payload.order_id) },
        ],
      },
      include: { order: true },
    })

    if (!payment && payload.transaction_id) {
      payment = await tx.payment.findFirst({
        where: { transactionId: String(payload.transaction_id) },
        include: { order: true },
      })
    }

    if (!payment) {
      throw new PaymentServiceError('Payment tidak ditemukan', 404)
    }

    // Lock payment row for concurrent webhook serialization
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id} FOR UPDATE`

    // Re-read locked state
    const locked = await tx.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: {
        order: true,
        refunds: { where: { status: 'ACTIVE', verificationStatus: 'VERIFIED' } },
      },
    })

    // Verify gross_amount matches authorized payment amount
    if (payload.gross_amount !== undefined && payload.gross_amount !== null && payload.gross_amount !== '') {
      const parsedGross = Math.round(Number(payload.gross_amount))
      if (!Number.isFinite(parsedGross) || parsedGross !== locked.amount) {
        throw new PaymentServiceError(
          `Nominal pembayaran tidak cocok: diharapkan ${locked.amount}, diterima ${payload.gross_amount}`,
          400
        )
      }
    }

    const mapped = mapMidtransStatus(payload.transaction_status, payload.fraud_status)

    // Handle refund events explicitly
    if (mapped === 'REFUND_EVENT') {
      if (locked.status !== 'PAID' && locked.status !== 'REFUNDED') {
        return {
          paymentId: locked.id,
          orderId: locked.orderId,
          status: locked.status,
          changed: false,
          ignoredReason: 'Refund event diabaikan karena pembayaran belum PAID',
        }
      }

      const existingTotal = locked.refunds.reduce((s, r) => s + toSafeNumber(r.amount), 0)
      const refundList = Array.isArray(payload.refunds) && payload.refunds.length > 0
        ? payload.refunds
        : [
            {
              refund_key:
                payload.refund_key ||
                `${locked.id}-${payload.transaction_status}-${payload.refund_amount ?? locked.amount}`,
              refund_amount: payload.refund_amount ?? (locked.amount - existingTotal),
              created_at: payload.transaction_time,
            },
          ]

      let addedAny = false
      let runningRefundTotal = existingTotal

      for (const rf of refundList) {
        const refKey = String(
          rf.refund_key || rf.refund_chargeback_id || `${locked.id}-${rf.refund_amount}`
        )
        const rfAmount = Math.round(Number(rf.refund_amount ?? 0))
        if (!Number.isFinite(rfAmount) || rfAmount <= 0) continue

        const dup = await tx.paymentRefund.findUnique({ where: { externalReference: refKey } })
        if (dup) continue

        if (runningRefundTotal + rfAmount > locked.amount) {
          throw new PaymentServiceError('Total refund dari webhook melebihi nominal pembayaran', 400)
        }

        const rfDate = rf.created_at ? new Date(rf.created_at) : new Date()
        const createdRefund = await tx.paymentRefund.create({
          data: {
            paymentId: locked.id,
            refundNumber: generateFinanceRef('RFD'),
            externalReference: refKey,
            amount: BigInt(rfAmount),
            refundedAt: Number.isNaN(rfDate.getTime()) ? new Date() : rfDate,
            paymentMethod: payload.payment_type ?? locked.paymentMethod,
            reason: `Midtrans ${payload.transaction_status}`,
            source: 'MIDTRANS_WEBHOOK',
            verificationStatus: 'VERIFIED',
            status: 'ACTIVE',
          },
        })

        await writeFinanceAuditLog(tx, {
          action: 'REFUND',
          entityType: 'PAYMENT_REFUND',
          entityId: createdRefund.id,
          actorType: 'SYSTEM',
          actorName: sourceLabel,
          reason: `Webhook ${payload.transaction_status}`,
          newData: {
            paymentId: locked.id,
            amount: rfAmount,
            refundedAt: createdRefund.refundedAt.toISOString(),
            externalReference: refKey,
          },
        })

        runningRefundTotal += rfAmount
        addedAny = true
      }

      const nextStatus = runningRefundTotal >= locked.amount ? 'REFUNDED' : locked.status
      await tx.payment.update({
        where: { id: locked.id },
        data: {
          status: nextStatus,
          midtransResponse: payload as Prisma.InputJsonValue,
        },
      })

      return {
        paymentId: locked.id,
        orderId: locked.orderId,
        status: nextStatus,
        changed: addedAny || nextStatus !== locked.status,
      }
    }

    // Never downgrade PAID or REFUNDED back to PENDING/FAILED
    if (locked.status === 'PAID' || locked.status === 'REFUNDED') {
      return {
        paymentId: locked.id,
        orderId: locked.orderId,
        status: locked.status,
        changed: false,
        ignoredReason: `Status sudah ${locked.status}; event ${mapped} diabaikan untuk menjaga integritas`,
      }
    }

    if (mapped === 'PAID') {
      const paidAt = locked.paidAt ?? parseMidtransTimestamp(payload)
      await tx.payment.update({
        where: { id: locked.id },
        data: {
          status: 'PAID',
          paidAt,
          paymentMethod: payload.payment_type ?? locked.paymentMethod,
          transactionId: payload.transaction_id ? String(payload.transaction_id) : locked.transactionId,
          midtransResponse: payload as Prisma.InputJsonValue,
        },
      })

      const points = Math.floor(locked.amount / 1000)
      if (points > 0) {
        await tx.loyaltyPoint.upsert({
          where: { orderId: locked.orderId },
          create: {
            userId: locked.order.userId,
            orderId: locked.orderId,
            points,
            description: `Order ${locked.order.orderNumber}`,
          },
          update: {},
        })
      }

      if (locked.order.status === 'BOOKED') {
        await tx.order.update({
          where: { id: locked.orderId },
          data: { status: 'PICKUP' },
        })
        const existingPickupTrack = await tx.orderTracking.findFirst({
          where: { orderId: locked.orderId, status: 'PICKUP' },
        })
        if (!existingPickupTrack) {
          await tx.orderTracking.create({
            data: {
              orderId: locked.orderId,
              status: 'PICKUP',
              note: `Pembayaran terkonfirmasi (${sourceLabel}), pesanan menunggu pickup`,
            },
          })
        }
      }

      await writeFinanceAuditLog(tx, {
        action: 'PAYMENT_CONFIRMED',
        entityType: 'PAYMENT',
        entityId: locked.id,
        actorType: 'SYSTEM',
        actorName: sourceLabel,
        previousData: { status: locked.status, paidAt: locked.paidAt },
        newData: {
          status: 'PAID',
          amount: locked.amount,
          paidAt: paidAt.toISOString(),
          paymentMethod: payload.payment_type ?? locked.paymentMethod,
        },
      })

      return {
        paymentId: locked.id,
        orderId: locked.orderId,
        status: 'PAID',
        changed: true,
      }
    }

    // PENDING or FAILED transition from PENDING/FAILED
    const changed = locked.status !== mapped
    await tx.payment.update({
      where: { id: locked.id },
      data: {
        status: mapped,
        paymentMethod: payload.payment_type ?? locked.paymentMethod,
        transactionId: payload.transaction_id ? String(payload.transaction_id) : locked.transactionId,
        midtransResponse: payload as Prisma.InputJsonValue,
      },
    })

    return {
      paymentId: locked.id,
      orderId: locked.orderId,
      status: mapped,
      changed,
    }
  })
}

export async function recordAdminRefund(params: {
  paymentId: string
  amount: number
  refundedAt: Date
  paymentMethod?: string | null
  reason: string
  externalReference?: string | null
  adminUser: VerifiedAdminUser
}) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${params.paymentId} FOR UPDATE`

    const payment = await tx.payment.findUnique({
      where: { id: params.paymentId },
      include: {
        order: true,
        refunds: { where: { status: 'ACTIVE', verificationStatus: 'VERIFIED' } },
      },
    })

    if (!payment) {
      throw new PaymentServiceError('Data pembayaran tidak ditemukan', 404)
    }

    if (payment.status !== 'PAID' && payment.status !== 'REFUNDED') {
      throw new PaymentServiceError(
        'Refund hanya dapat dicatat untuk pembayaran yang sudah terkonfirmasi (PAID)',
        400
      )
    }

    if (params.externalReference) {
      const dup = await tx.paymentRefund.findUnique({
        where: { externalReference: params.externalReference },
      })
      if (dup) {
        throw new PaymentServiceError('Referensi refund sudah pernah tercatat', 409)
      }
    }

    const existingRefunded = payment.refunds.reduce((s, r) => s + toSafeNumber(r.amount), 0)
    if (existingRefunded + params.amount > payment.amount) {
      throw new PaymentServiceError(
        `Nominal refund melebihi sisa pembayaran yang dapat direfund (maksimal Rp ${(payment.amount - existingRefunded).toLocaleString('id-ID')})`,
        400
      )
    }

    if (payment.paidAt && params.refundedAt.getTime() < payment.paidAt.getTime() - 24 * 60 * 60 * 1000) {
      throw new PaymentServiceError('Tanggal refund tidak boleh lebih awal dari tanggal pembayaran', 400)
    }

    const refund = await tx.paymentRefund.create({
      data: {
        paymentId: payment.id,
        refundNumber: generateFinanceRef('RFD'),
        externalReference: params.externalReference || null,
        amount: BigInt(params.amount),
        refundedAt: params.refundedAt,
        paymentMethod: params.paymentMethod || payment.paymentMethod || 'BANK_TRANSFER',
        reason: params.reason,
        source: 'ADMIN_MANUAL',
        verificationStatus: 'VERIFIED',
        status: 'ACTIVE',
        createdById: params.adminUser.id,
      },
    })

    const newTotalRefunded = existingRefunded + params.amount
    const shouldMarkRefunded = newTotalRefunded >= payment.amount

    if (shouldMarkRefunded && payment.status !== 'REFUNDED') {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: 'REFUNDED' },
      })
    }

    await writeFinanceAuditLog(tx, {
      action: 'REFUND',
      entityType: 'PAYMENT_REFUND',
      entityId: refund.id,
      actorId: params.adminUser.id,
      actorType: 'ADMIN',
      actorName: params.adminUser.name,
      reason: params.reason,
      previousData: { paymentStatus: payment.status, refundedBefore: existingRefunded },
      newData: {
        refundNumber: refund.refundNumber,
        amount: params.amount,
        refundedAt: refund.refundedAt.toISOString(),
        paymentStatus: shouldMarkRefunded ? 'REFUNDED' : payment.status,
      },
    })

    return {
      ...refund,
      amount: toSafeNumber(refund.amount),
    }
  })
}

export async function confirmCashOrderPayment(params: {
  orderId: string
  amount: number
  paidAt: Date
  reference: string
  notes?: string | null
  adminUser: VerifiedAdminUser
}) {
  // Pre-check Midtrans outside transaction if a snapToken already exists to prevent conflict
  const preOrder = await prisma.order.findUnique({
    where: { id: params.orderId },
    include: { payment: true },
  })
  if (!preOrder) {
    throw new PaymentServiceError('Order tidak ditemukan', 404)
  }
  if (preOrder.status === 'CANCELLED') {
    throw new PaymentServiceError('Order yang dibatalkan tidak dapat dikonfirmasi pembayarannya', 400)
  }
  if (preOrder.payment?.status === 'PAID' || preOrder.payment?.status === 'REFUNDED') {
    throw new PaymentServiceError('Order ini sudah lunas / direfund', 409)
  }

  if (preOrder.payment?.snapToken && process.env.MIDTRANS_SERVER_KEY) {
    try {
      const coreApi = createMidtransCoreClient()
      const midtransStatus = (await (coreApi as unknown as { transaction: { status: (id: string) => Promise<MidtransEventPayload> } }).transaction.status(preOrder.id))
      const mapped = mapMidtransStatus(midtransStatus.transaction_status, midtransStatus.fraud_status)
      if (mapped === 'PAID') {
        await processMidtransPaymentEvent({
          payload: midtransStatus,
          requireSignature: false,
          sourceLabel: 'Midtrans Sync Before Cash Confirm',
        })
        throw new PaymentServiceError(
          'Order ini ternyata sudah terbayar melalui Midtrans dan baru saja disinkronkan. Tidak dapat dikonfirmasi tunai ganda.',
          409
        )
      }
    } catch (err) {
      if (err instanceof PaymentServiceError) throw err
      // Ignore 404 from Midtrans when user never completed Snap
    }
  }

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: params.orderId },
      include: { payment: true },
    })
    if (!order) {
      throw new PaymentServiceError('Order tidak ditemukan', 404)
    }
    if (order.payment) {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${order.payment.id} FOR UPDATE`
    }

    const latestPayment = await tx.payment.findUnique({ where: { orderId: order.id } })
    if (latestPayment?.status === 'PAID' || latestPayment?.status === 'REFUNDED') {
      throw new PaymentServiceError('Pembayaran untuk order ini sudah tercatat lunas', 409)
    }

    const expectedAmount = latestPayment?.amount ?? order.totalPrice
    if (params.amount !== expectedAmount) {
      throw new PaymentServiceError(
        `Nominal tunai harus sama dengan tagihan sah (Rp ${expectedAmount.toLocaleString('id-ID')})`,
        400
      )
    }

    const txRef = params.reference.trim()
    const duplicateRef = await tx.payment.findFirst({
      where: { transactionId: txRef, orderId: { not: order.id } },
    })
    if (duplicateRef) {
      throw new PaymentServiceError('Nomor referensi kwitansi tunai sudah digunakan order lain', 409)
    }

    const savedPayment = await tx.payment.upsert({
      where: { orderId: order.id },
      update: {
        status: 'PAID',
        amount: expectedAmount,
        paymentMethod: 'cash_cod',
        transactionId: txRef,
        paidAt: params.paidAt,
        midtransResponse: {
          channel: 'ADMIN_CASH_CONFIRMATION',
          confirmedBy: params.adminUser.name,
          reference: txRef,
          notes: params.notes ?? null,
        },
      },
      create: {
        orderId: order.id,
        status: 'PAID',
        amount: expectedAmount,
        paymentMethod: 'cash_cod',
        transactionId: txRef,
        paidAt: params.paidAt,
        midtransResponse: {
          channel: 'ADMIN_CASH_CONFIRMATION',
          confirmedBy: params.adminUser.name,
          reference: txRef,
          notes: params.notes ?? null,
        },
      },
    })

    const points = Math.floor(expectedAmount / 1000)
    if (points > 0) {
      await tx.loyaltyPoint.upsert({
        where: { orderId: order.id },
        create: {
          userId: order.userId,
          orderId: order.id,
          points,
          description: `Order ${order.orderNumber} (Tunai)`,
        },
        update: {},
      })
    }

    if (order.status === 'BOOKED') {
      await tx.order.update({
        where: { id: order.id },
        data: { status: 'PICKUP' },
      })
      const existingTrack = await tx.orderTracking.findFirst({
        where: { orderId: order.id, status: 'PICKUP' },
      })
      if (!existingTrack) {
        await tx.orderTracking.create({
          data: {
            orderId: order.id,
            status: 'PICKUP',
            note: `Pembayaran tunai dikonfirmasi admin (${txRef})`,
            updatedBy: params.adminUser.name,
          },
        })
      }
    }

    await writeFinanceAuditLog(tx, {
      action: 'PAYMENT_CONFIRMED',
      entityType: 'PAYMENT',
      entityId: savedPayment.id,
      actorId: params.adminUser.id,
      actorType: 'ADMIN',
      actorName: params.adminUser.name,
      reason: params.notes ?? 'Konfirmasi pembayaran tunai/COD oleh admin',
      newData: {
        orderNumber: order.orderNumber,
        amount: expectedAmount,
        paymentMethod: 'cash_cod',
        reference: txRef,
        paidAt: params.paidAt.toISOString(),
      },
    })

    return savedPayment
  })
}
