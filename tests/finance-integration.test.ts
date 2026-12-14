import 'dotenv/config'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { NextRequest } from 'next/server'

// Point DATABASE_URL to isolated *_test database BEFORE importing Prisma!
const baseUrl = new URL(process.env.DATABASE_URL!)
if (!baseUrl.pathname.endsWith('_test')) {
  baseUrl.pathname = `${baseUrl.pathname}_test`
}
process.env.DATABASE_URL = baseUrl.toString()
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key'
process.env.MIDTRANS_SERVER_KEY = process.env.MIDTRANS_SERVER_KEY || 'SB-Mid-server-test-key'

const { prisma } = await import('../lib/prisma.ts')
const { signToken } = await import('../lib/auth.ts')
const { ensureDefaultFinanceCategories } = await import('../lib/finance/categories.ts')

const { POST: webhookPOST } = await import('../app/api/payments/webhook/route.ts')
const { GET: summaryGET } = await import('../app/api/admin/finance/summary/route.ts')
const { GET: cashflowGET } = await import('../app/api/admin/finance/cashflow/route.ts')
const { GET: reportsGET } = await import('../app/api/admin/finance/reports/route.ts')
const { GET: exportGET } = await import('../app/api/admin/finance/export/route.ts')
const { GET: statsGET } = await import('../app/api/admin/stats/route.ts')
const { POST: incomePOST } = await import('../app/api/admin/finance/income/route.ts')
const { POST: expensesPOST } = await import('../app/api/admin/finance/expenses/route.ts')
const { PATCH: expensePATCH, DELETE: expenseDELETE } = await import('../app/api/admin/finance/expenses/[id]/route.ts')
const { POST: refundsPOST } = await import('../app/api/admin/finance/refunds/route.ts')
const { POST: cashPayPOST } = await import('../app/api/admin/finance/cash-payment/route.ts')
const { POST: reconcilePOST } = await import('../app/api/admin/finance/reconcile/route.ts')

function makeReq(url: string, opts?: { method?: string; token?: string; body?: unknown }) {
  const headers = new Headers()
  if (opts?.token) headers.set('Authorization', `Bearer ${opts.token}`)
  if (opts?.body !== undefined) headers.set('Content-Type', 'application/json')
  return new NextRequest(url, {
    method: opts?.method ?? 'GET',
    headers,
    ...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  })
}

function signMidtrans(orderId: string, statusCode: string, grossAmount: string) {
  return crypto
    .createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${process.env.MIDTRANS_SERVER_KEY}`)
    .digest('hex')
}

async function resetTestDatabase() {
  await prisma.financeAuditLog.deleteMany()
  await prisma.financeOpeningBalance.deleteMany()
  await prisma.paymentRefund.deleteMany()
  await prisma.financeExpense.deleteMany()
  await prisma.financeIncome.deleteMany()
  await prisma.loyaltyPoint.deleteMany()
  await prisma.orderTracking.deleteMany()
  await prisma.shoePhoto.deleteMany()
  await prisma.review.deleteMany()
  await prisma.pickupSchedule.deleteMany()
  await prisma.payment.deleteMany()
  await prisma.order.deleteMany()
  await prisma.shoeType.deleteMany()
  await prisma.user.deleteMany()
  await prisma.financeCategory.deleteMany()
}

describe('Finance Module Integration Tests (Isolated Test DB)', () => {
  let adminId = ''
  let adminToken = ''
  let customerId = ''
  let customerToken = ''
  let shoeId = ''
  let opIncomeCatId = ''
  let capitalIncomeCatId = ''
  let opExpenseCatId = ''

  before(async () => {
    await resetTestDatabase()
    await ensureDefaultFinanceCategories(prisma)

    const admin = await prisma.user.create({
      data: {
        name: 'Admin Finance Test',
        email: 'admin-test@nyuciin.local',
        password: 'hashed_secret_password_value',
        role: 'ADMIN',
      },
    })
    adminId = admin.id
    adminToken = signToken({ id: admin.id, role: 'ADMIN' })

    const customer = await prisma.user.create({
      data: {
        name: 'Pelanggan Test',
        email: 'user-test@nyuciin.local',
        password: 'hashed_customer_password',
        role: 'USER',
      },
    })
    customerId = customer.id
    customerToken = signToken({ id: customer.id, role: 'USER' })

    const shoe = await prisma.shoeType.create({
      data: { name: 'Deep Cleaning Test', basePrice: 25000, isActive: true },
    })
    shoeId = shoe.id

    const opIncCat = await prisma.financeCategory.findFirstOrThrow({
      where: { type: 'INCOME', classification: 'OPERATIONAL' },
    })
    opIncomeCatId = opIncCat.id

    const capIncCat = await prisma.financeCategory.findFirstOrThrow({
      where: { type: 'INCOME', classification: 'CAPITAL' },
    })
    capitalIncomeCatId = capIncCat.id

    const opExpCat = await prisma.financeCategory.findFirstOrThrow({
      where: { type: 'EXPENSE', classification: 'OPERATIONAL' },
    })
    opExpenseCatId = opExpCat.id
  })

  after(async () => {
    await prisma.$disconnect()
  })

  it('enforces RBAC: rejects missing token (401), invalid token (401), non-ADMIN (403), and demoted ADMIN (403)', async () => {
    const resNoAuth = await summaryGET(makeReq('http://localhost/api/admin/finance/summary'))
    assert.equal(resNoAuth.status, 401)

    const resInvalid = await summaryGET(
      makeReq('http://localhost/api/admin/finance/summary', { token: 'invalid.jwt.token' })
    )
    assert.equal(resInvalid.status, 401)

    const resUser = await summaryGET(
      makeReq('http://localhost/api/admin/finance/summary', { token: customerToken })
    )
    assert.equal(resUser.status, 403)

    const resExportUser = await exportGET(
      makeReq('http://localhost/api/admin/finance/export?type=cashflow&format=csv', { token: customerToken })
    )
    assert.equal(resExportUser.status, 403)

    // Create temporary admin, issue token, then demote in DB to USER -> DB role verification must return 403
    const tempAdmin = await prisma.user.create({
      data: {
        name: 'Temp Admin',
        email: 'temp-admin@nyuciin.local',
        password: 'hash',
        role: 'ADMIN',
      },
    })
    const staleAdminToken = signToken({ id: tempAdmin.id, role: 'ADMIN' })
    await prisma.user.update({ where: { id: tempAdmin.id }, data: { role: 'USER' } })

    const resDemoted = await summaryGET(
      makeReq('http://localhost/api/admin/finance/summary', { token: staleAdminToken })
    )
    assert.equal(resDemoted.status, 403)
  })

  it('calculates exact KPI, handles idempotent/concurrent webhooks, and matches reports & exports', async () => {
    // 1. Order 1: Rp25.000, status WASHING (not DONE), Payment PAID via webhook
    const order1 = await prisma.order.create({
      data: {
        orderNumber: 'ORD-TEST-001',
        userId: customerId,
        shoeTypeId: shoeId,
        quantity: 1,
        totalPrice: 25000,
        status: 'BOOKED',
      },
    })
    const pay1 = await prisma.payment.create({
      data: { orderId: order1.id, amount: 25000, status: 'PENDING', transactionId: order1.id },
    })

    // Reject invalid signature & tampered gross_amount first
    const badSigRes = await webhookPOST(
      makeReq('http://localhost/api/payments/webhook', {
        method: 'POST',
        body: {
          order_id: order1.id,
          status_code: '200',
          gross_amount: '25000',
          signature_key: 'bad',
          transaction_status: 'settlement',
        },
      })
    )
    assert.equal(badSigRes.status, 403)

    const badAmtRes = await webhookPOST(
      makeReq('http://localhost/api/payments/webhook', {
        method: 'POST',
        body: {
          order_id: order1.id,
          status_code: '200',
          gross_amount: '1000',
          signature_key: signMidtrans(order1.id, '200', '1000'),
          transaction_status: 'settlement',
        },
      })
    )
    assert.equal(badAmtRes.status, 400)

    // Send 2 concurrent valid webhooks for Order 1
    const webhookPayload1 = {
      order_id: order1.id,
      status_code: '200',
      gross_amount: '25000',
      signature_key: signMidtrans(order1.id, '200', '25000'),
      transaction_status: 'settlement',
      payment_type: 'gopay',
      transaction_id: 'MID-TX-001',
      settlement_time: '2026-12-10 14:00:00',
      secret_gateway_field: 'MUST_NOT_LEAK_IN_EXPORT',
    }
    const [whA, whB] = await Promise.all([
      webhookPOST(makeReq('http://localhost/api/payments/webhook', { method: 'POST', body: webhookPayload1 })),
      webhookPOST(makeReq('http://localhost/api/payments/webhook', { method: 'POST', body: webhookPayload1 })),
    ])
    assert.equal(whA.status, 200)
    assert.equal(whB.status, 200)

    const afterPay1 = await prisma.payment.findUniqueOrThrow({ where: { id: pay1.id } })
    assert.equal(afterPay1.status, 'PAID')
    const originalPaidAt = afterPay1.paidAt!
    assert.ok(originalPaidAt)

    // Stale pending/expire webhook MUST NOT downgrade PAID or change paidAt
    const staleRes = await webhookPOST(
      makeReq('http://localhost/api/payments/webhook', {
        method: 'POST',
        body: {
          order_id: order1.id,
          status_code: '202',
          gross_amount: '25000',
          signature_key: signMidtrans(order1.id, '202', '25000'),
          transaction_status: 'expire',
        },
      })
    )
    assert.equal(staleRes.status, 200)
    const afterStale = await prisma.payment.findUniqueOrThrow({ where: { id: pay1.id } })
    assert.equal(afterStale.status, 'PAID')
    assert.equal(afterStale.paidAt!.getTime(), originalPaidAt.getTime())

    // Loyalty & tracking should not be duplicated
    const lpCount = await prisma.loyaltyPoint.count({ where: { orderId: order1.id } })
    assert.equal(lpCount, 1)
    const trackPickupCount = await prisma.orderTracking.count({ where: { orderId: order1.id, status: 'PICKUP' } })
    assert.equal(trackPickupCount, 1)

    // 2. Order 2: Discounted order (Rp20.000 -> Rp16.000) paid via webhook
    const order2 = await prisma.order.create({
      data: {
        orderNumber: 'ORD-TEST-002',
        userId: customerId,
        shoeTypeId: shoeId,
        quantity: 1,
        totalPrice: 20000,
        status: 'DONE',
      },
    })
    await prisma.payment.create({
      data: { orderId: order2.id, amount: 16000, status: 'PENDING', transactionId: order2.id },
    })
    const wh2 = await webhookPOST(
      makeReq('http://localhost/api/payments/webhook', {
        method: 'POST',
        body: {
          order_id: order2.id,
          status_code: '200',
          gross_amount: '16000',
          signature_key: signMidtrans(order2.id, '200', '16000'),
          transaction_status: 'settlement',
          payment_type: 'bca_va',
          transaction_id: 'MID-TX-002',
          settlement_time: '2026-12-11 10:00:00',
        },
      })
    )
    assert.equal(wh2.status, 200)

    // 3. Order 3: DONE but PENDING Rp35.000 (not income, IS unpaid bill)
    const order3 = await prisma.order.create({
      data: {
        orderNumber: 'ORD-TEST-003',
        userId: customerId,
        shoeTypeId: shoeId,
        quantity: 1,
        totalPrice: 35000,
        status: 'DONE',
      },
    })
    await prisma.payment.create({
      data: { orderId: order3.id, amount: 35000, status: 'PENDING', transactionId: order3.id },
    })

    // 4. Order 4: CANCELLED (excluded from unpaid bills)
    await prisma.order.create({
      data: {
        orderNumber: 'ORD-TEST-004',
        userId: customerId,
        shoeTypeId: shoeId,
        quantity: 1,
        totalPrice: 25000,
        status: 'CANCELLED',
      },
    })

    // 5. Add Expense Rp10.000, Other Operational Income Rp3.000, Capital Deposit Rp50.000, Refund Rp5.000
    const expRes = await expensesPOST(
      makeReq('http://localhost/api/admin/finance/expenses', {
        method: 'POST',
        token: adminToken,
        body: {
          categoryId: opExpenseCatId,
          title: 'Beli Sabun Cuci',
          amount: 10000,
          transactionDate: '2026-12-12',
          paymentMethod: 'CASH',
        },
      })
    )
    assert.equal(expRes.status, 201)

    const incRes = await incomePOST(
      makeReq('http://localhost/api/admin/finance/income', {
        method: 'POST',
        token: adminToken,
        body: {
          categoryId: opIncomeCatId,
          title: 'Penjualan Parfum Sepatu',
          amount: 3000,
          transactionDate: '2026-12-12',
          paymentMethod: 'CASH',
        },
      })
    )
    assert.equal(incRes.status, 201)

    const capRes = await incomePOST(
      makeReq('http://localhost/api/admin/finance/income', {
        method: 'POST',
        token: adminToken,
        body: {
          categoryId: capitalIncomeCatId,
          title: 'Setoran Modal Awal',
          amount: 50000,
          transactionDate: '2026-12-12',
          paymentMethod: 'BANK_TRANSFER',
        },
      })
    )
    assert.equal(capRes.status, 201)

    const refRes = await refundsPOST(
      makeReq('http://localhost/api/admin/finance/refunds', {
        method: 'POST',
        token: adminToken,
        body: {
          paymentId: pay1.id,
          amount: 5000,
          refundedAt: '2026-12-13',
          paymentMethod: 'BANK_TRANSFER',
          reason: 'Kompensasi keterlambatan',
          externalReference: 'RFD-EXT-001',
        },
      })
    )
    assert.equal(refRes.status, 201)

    // Verify Summary API
    const sumRes = await summaryGET(
      makeReq('http://localhost/api/admin/finance/summary?period=custom&from=2026-12-01&to=2026-12-31', {
        token: adminToken,
      })
    )
    assert.equal(sumRes.status, 200)
    const sumJson = await sumRes.json()
    assert.equal(sumJson.summary.grossLaundryIncome, 41000)
    assert.equal(sumJson.summary.actualRefunds, 5000)
    assert.equal(sumJson.summary.netLaundryIncome, 36000)
    assert.equal(sumJson.summary.otherOperationalIncome, 3000)
    assert.equal(sumJson.summary.totalRevenue, 39000)
    assert.equal(sumJson.summary.totalOperationalExpense, 10000)
    assert.equal(sumJson.summary.operatingSurplus, 29000)
    assert.equal(sumJson.summary.capitalInflow, 50000)
    assert.equal(sumJson.summary.netCashflow, 79000)
    assert.equal(sumJson.summary.unpaidOrdersCount, 1)
    assert.equal(sumJson.summary.unpaidOrdersTotal, 35000)

    // Verify Cashflow API parity
    const cfRes = await cashflowGET(
      makeReq('http://localhost/api/admin/finance/cashflow?period=custom&from=2026-12-01&to=2026-12-31', {
        token: adminToken,
      })
    )
    const cfJson = await cfRes.json()
    assert.equal(cfJson.summary.closingBalance, 79000)

    // Verify Legacy /api/admin/stats uses unified payment-based laundry revenue (41k - 5k = 36k)
    const legacyStatsRes = await statsGET(makeReq('http://localhost/api/admin/stats', { token: adminToken }))
    const legacyStats = await legacyStatsRes.json()
    assert.equal(legacyStats.totalRevenue, 36000)

    // Verify Reports & Export parity + no secret leakage
    const plReportRes = await reportsGET(
      makeReq('http://localhost/api/admin/finance/reports?type=profit_loss&period=custom&from=2026-12-01&to=2026-12-31', {
        token: adminToken,
      })
    )
    const plReport = await plReportRes.json()
    assert.equal(plReport.summary.operatingSurplus, 29000)

    const csvExport = await exportGET(
      makeReq('http://localhost/api/admin/finance/export?type=cashflow&format=csv&period=custom&from=2026-12-01&to=2026-12-31', {
        token: adminToken,
      })
    )
    assert.equal(csvExport.status, 200)
    const csvText = await csvExport.text()
    assert.ok(csvText.includes('79000'))
    assert.equal(csvText.includes('MUST_NOT_LEAK_IN_EXPORT'), false)
    assert.equal(csvText.includes('hashed_secret_password_value'), false)

    const xlsxExport = await exportGET(
      makeReq('http://localhost/api/admin/finance/export?type=profit_loss&format=xlsx&period=custom&from=2026-12-01&to=2026-12-31', {
        token: adminToken,
      })
    )
    assert.equal(xlsxExport.status, 200)
    const xlsxBuf = Buffer.from(await xlsxExport.arrayBuffer())
    assert.equal(xlsxBuf[0], 0x50)
    assert.equal(xlsxBuf[1], 0x4b)

    const pdfExport = await exportGET(
      makeReq('http://localhost/api/admin/finance/export?type=profit_loss&format=pdf&period=custom&from=2026-12-01&to=2026-12-31', {
        token: adminToken,
      })
    )
    assert.equal(pdfExport.status, 200)
    const pdfText = Buffer.from(await pdfExport.arrayBuffer()).toString('latin1')
    assert.ok(pdfText.startsWith('%PDF-1.4'))
    assert.ok(pdfText.trimEnd().endsWith('%%EOF'))

    // Over-refund (> remaining 20.000) & duplicate externalReference must be rejected
    const overRefund = await refundsPOST(
      makeReq('http://localhost/api/admin/finance/refunds', {
        method: 'POST',
        token: adminToken,
        body: {
          paymentId: pay1.id,
          amount: 21000,
          refundedAt: '2026-12-13',
          reason: 'Over refund test',
        },
      })
    )
    assert.equal(overRefund.status, 400)

    const dupRefund = await refundsPOST(
      makeReq('http://localhost/api/admin/finance/refunds', {
        method: 'POST',
        token: adminToken,
        body: {
          paymentId: pay1.id,
          amount: 1000,
          refundedAt: '2026-12-13',
          reason: 'Dup ref test',
          externalReference: 'RFD-EXT-001',
        },
      })
    )
    assert.equal(dupRefund.status, 409)
  })

  it('handles cross-month refunds, WIB 23:59 boundaries, expense edit/void + audit, cash confirm, empty periods & reconciliation', async () => {
    // End-of-month Nov WIB payment: 2026-11-30 23:59:59 WIB
    const novOrder = await prisma.order.create({
      data: {
        orderNumber: 'ORD-NOV-2359',
        userId: customerId,
        shoeTypeId: shoeId,
        quantity: 1,
        totalPrice: 30000,
        status: 'WASHING',
      },
    })
    const novPayment = await prisma.payment.create({
      data: {
        orderId: novOrder.id,
        amount: 30000,
        status: 'PAID',
        paymentMethod: 'qris',
        paidAt: new Date('2026-11-30T23:59:59+07:00'),
        transactionId: 'TX-NOV-2359',
      },
    })

    // Refund in January 2027 -> must NOT alter November gross revenue
    const janRefund = await refundsPOST(
      makeReq('http://localhost/api/admin/finance/refunds', {
        method: 'POST',
        token: adminToken,
        body: {
          paymentId: novPayment.id,
          amount: 10000,
          refundedAt: '2027-01-05',
          reason: 'Refund bulan berikutnya',
        },
      })
    )
    assert.equal(janRefund.status, 201)

    const novSummary = await (
      await summaryGET(
        makeReq('http://localhost/api/admin/finance/summary?period=custom&from=2026-11-01&to=2026-11-30', {
          token: adminToken,
        })
      )
    ).json()
    assert.equal(novSummary.summary.grossLaundryIncome, 30000)
    assert.equal(novSummary.summary.actualRefunds, 0)
    assert.equal(novSummary.summary.closingBalance, 30000)

    // December opening balance must include Nov closing balance (30.000)
    const decSummary = await (
      await summaryGET(
        makeReq('http://localhost/api/admin/finance/summary?period=custom&from=2026-12-01&to=2026-12-31', {
          token: adminToken,
        })
      )
    ).json()
    assert.equal(decSummary.summary.openingBalance, 30000)
    assert.equal(decSummary.summary.closingBalance, 30000 + 79000)

    // Expense Edit + Void + Audit Trail
    const createdExp = await (
      await expensesPOST(
        makeReq('http://localhost/api/admin/finance/expenses', {
          method: 'POST',
          token: adminToken,
          body: {
            categoryId: opExpenseCatId,
            title: 'Uji Edit & Void',
            amount: 12000,
            transactionDate: '2026-12-14',
            paymentMethod: 'CASH',
          },
        })
      )
    ).json()
    const expId = createdExp.expense.id

    const editRes = await expensePATCH(
      makeReq(`http://localhost/api/admin/finance/expenses/${expId}`, {
        method: 'PATCH',
        token: adminToken,
        body: { amount: 15000, reason: 'Koreksi nota' },
      }),
      { params: Promise.resolve({ id: expId }) }
    )
    assert.equal(editRes.status, 200)

    const voidRes = await expenseDELETE(
      makeReq(`http://localhost/api/admin/finance/expenses/${expId}`, {
        method: 'DELETE',
        token: adminToken,
        body: { reason: 'Salah catat ganda' },
      }),
      { params: Promise.resolve({ id: expId }) }
    )
    assert.equal(voidRes.status, 200)

    const auditActions = await prisma.financeAuditLog.findMany({
      where: { entityId: expId },
      orderBy: { createdAt: 'asc' },
    })
    assert.deepEqual(
      auditActions.map((a) => a.action),
      ['CREATE', 'UPDATE', 'VOID']
    )

    // Cash payment confirmation on unpaid order ORD-TEST-003 (Rp35.000)
    const unpaidOrd = await prisma.order.findUniqueOrThrow({ where: { orderNumber: 'ORD-TEST-003' } })
    const wrongAmtCash = await cashPayPOST(
      makeReq('http://localhost/api/admin/finance/cash-payment', {
        method: 'POST',
        token: adminToken,
        body: { orderId: unpaidOrd.id, amount: 10000, reference: 'KWT-001' },
      })
    )
    assert.equal(wrongAmtCash.status, 400)

    const okCash = await cashPayPOST(
      makeReq('http://localhost/api/admin/finance/cash-payment', {
        method: 'POST',
        token: adminToken,
        body: { orderId: unpaidOrd.id, amount: 35000, paidAt: '2026-12-14', reference: 'KWT-001' },
      })
    )
    assert.equal(okCash.status, 201)

    const dupCash = await cashPayPOST(
      makeReq('http://localhost/api/admin/finance/cash-payment', {
        method: 'POST',
        token: adminToken,
        body: { orderId: unpaidOrd.id, amount: 35000, paidAt: '2026-12-14', reference: 'KWT-002' },
      })
    )
    assert.equal(dupCash.status, 409)

    // Empty future period must not error
    const emptyRes = await summaryGET(
      makeReq('http://localhost/api/admin/finance/summary?period=custom&from=2030-01-01&to=2030-01-31', {
        token: adminToken,
      })
    )
    assert.equal(emptyRes.status, 200)
    const emptyJson = await emptyRes.json()
    assert.equal(emptyJson.summary.grossLaundryIncome, 0)
    assert.equal(emptyJson.summary.operatingSurplus, 0)

    // Legacy reconciliation: PAID without paidAt + REFUNDED without PaymentRefund
    const legacyOrd = await prisma.order.create({
      data: {
        orderNumber: 'ORD-LEGACY-01',
        userId: customerId,
        shoeTypeId: shoeId,
        quantity: 1,
        totalPrice: 20000,
        status: 'DONE',
      },
    })
    const legacyPay = await prisma.payment.create({
      data: {
        orderId: legacyOrd.id,
        amount: 20000,
        status: 'PAID',
        paidAt: null,
      },
    })

    const reconCheck = await (
      await cashflowGET(
        makeReq('http://localhost/api/admin/finance/cashflow?period=month', { token: adminToken })
      )
    ).json()
    assert.ok(reconCheck.reconciliationItems.some((r: { paymentId: string }) => r.paymentId === legacyPay.id))

    const reconFix = await reconcilePOST(
      makeReq('http://localhost/api/admin/finance/reconcile', {
        method: 'POST',
        token: adminToken,
        body: {
          paymentId: legacyPay.id,
          paidAt: '2026-12-14',
          reason: 'Sesuai mutasi bank lama',
        },
      })
    )
    assert.equal(reconFix.status, 200)
  })
})
