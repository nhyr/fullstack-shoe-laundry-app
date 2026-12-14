import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { inflateRawSync } from 'node:zlib'
import {
  buildCashflowLedger,
  computeFinanceSummary,
  sanitizeSpreadsheetCell,
} from '../lib/finance/calculations.ts'
import {
  generateCsvBuffer,
  generatePdfBuffer,
  generateXlsxBuffer,
} from '../lib/finance/exporters.ts'
import {
  formatWibDateStr,
  parseWibDateEndExclusive,
  parseWibDateStart,
  resolveWibPeriodRange,
} from '../lib/finance/timezone.ts'

describe('Finance Calculations & Managerial Cash-Basis Rules', () => {
  it('computes gross, net laundry, other income, surplus, and capital separation accurately', () => {
    const d = new Date('2026-12-10T05:00:00.000Z')
    const summaryWithoutCapital = computeFinanceSummary({
      payments: [
        {
          id: 'p1',
          orderId: 'o1',
          orderNumber: 'ORD-1',
          customerName: 'Budi',
          shoeTypeName: 'Deep Cleaning',
          amount: 25000, // order not DONE yet, still PAID
          status: 'PAID',
          paymentMethod: 'gopay',
          paidAt: d,
          transactionId: 'tx1',
        },
        {
          id: 'p2',
          orderId: 'o2',
          orderNumber: 'ORD-2',
          customerName: 'Siti',
          shoeTypeName: 'Fast Cleaning',
          amount: 16000, // order totalPrice 20k after discount -> actual Payment.amount 16k
          status: 'PAID',
          paymentMethod: 'bca_va',
          paidAt: d,
          transactionId: 'tx2',
        },
      ],
      refunds: [
        {
          id: 'r1',
          paymentId: 'p1',
          refundNumber: 'RFD-1',
          orderNumber: 'ORD-1',
          customerName: 'Budi',
          amount: 5000,
          refundedAt: d,
          paymentMethod: 'BANK_TRANSFER',
          reason: 'Partial refund',
          source: 'ADMIN_MANUAL',
          verificationStatus: 'VERIFIED',
        },
      ],
      incomes: [
        {
          id: 'i1',
          referenceNumber: 'INC-1',
          title: 'Jual parfum sepatu',
          description: null,
          categoryId: 'c1',
          categoryName: 'Penjualan Produk',
          classification: 'OPERATIONAL',
          amount: 3000,
          transactionDate: d,
          paymentMethod: 'CASH',
          reference: null,
        },
      ],
      expenses: [
        {
          id: 'e1',
          referenceNumber: 'EXP-1',
          title: 'Beli sabun',
          description: null,
          categoryId: 'c2',
          categoryName: 'Bahan Pembersih',
          classification: 'OPERATIONAL',
          amount: 10000,
          transactionDate: d,
          paymentMethod: 'CASH',
          reference: null,
        },
      ],
      openingBalance: 0,
      unpaidOrders: [
        {
          id: 'o3',
          orderNumber: 'ORD-3',
          customerName: 'Andi',
          shoeTypeName: 'Unyellowing',
          orderStatus: 'DONE',
          paymentStatus: 'PENDING',
          payableAmount: 35000,
          createdAt: d,
        },
      ],
    })

    assert.equal(summaryWithoutCapital.grossLaundryIncome, 41000)
    assert.equal(summaryWithoutCapital.actualRefunds, 5000)
    assert.equal(summaryWithoutCapital.netLaundryIncome, 36000)
    assert.equal(summaryWithoutCapital.totalRevenue, 39000)
    assert.equal(summaryWithoutCapital.totalOperationalExpense, 10000)
    assert.equal(summaryWithoutCapital.operatingSurplus, 29000)
    assert.equal(summaryWithoutCapital.netCashflow, 29000)
    assert.equal(summaryWithoutCapital.unpaidOrdersCount, 1)
    assert.equal(summaryWithoutCapital.unpaidOrdersTotal, 35000)

    // Now add capital deposit Rp50.000 -> must NOT change operatingSurplus, MUST increase netCashflow to Rp79.000
    const summaryWithCapital = computeFinanceSummary({
      payments: [
        {
          id: 'p1',
          orderId: 'o1',
          orderNumber: 'ORD-1',
          customerName: 'Budi',
          shoeTypeName: 'Deep Cleaning',
          amount: 25000,
          status: 'PAID',
          paymentMethod: 'gopay',
          paidAt: d,
          transactionId: 'tx1',
        },
        {
          id: 'p2',
          orderId: 'o2',
          orderNumber: 'ORD-2',
          customerName: 'Siti',
          shoeTypeName: 'Fast Cleaning',
          amount: 16000,
          status: 'PAID',
          paymentMethod: 'bca_va',
          paidAt: d,
          transactionId: 'tx2',
        },
      ],
      refunds: [
        {
          id: 'r1',
          paymentId: 'p1',
          refundNumber: 'RFD-1',
          orderNumber: 'ORD-1',
          customerName: 'Budi',
          amount: 5000,
          refundedAt: d,
          paymentMethod: 'BANK_TRANSFER',
          reason: 'Partial refund',
          source: 'ADMIN_MANUAL',
          verificationStatus: 'VERIFIED',
        },
      ],
      incomes: [
        {
          id: 'i1',
          referenceNumber: 'INC-1',
          title: 'Jual parfum sepatu',
          description: null,
          categoryId: 'c1',
          categoryName: 'Penjualan Produk',
          classification: 'OPERATIONAL',
          amount: 3000,
          transactionDate: d,
          paymentMethod: 'CASH',
          reference: null,
        },
        {
          id: 'i2',
          referenceNumber: 'INC-2',
          title: 'Setoran Modal Pemilik',
          description: null,
          categoryId: 'c3',
          categoryName: 'Setoran Modal Pemilik',
          classification: 'CAPITAL',
          amount: 50000,
          transactionDate: d,
          paymentMethod: 'BANK_TRANSFER',
          reference: null,
        },
      ],
      expenses: [
        {
          id: 'e1',
          referenceNumber: 'EXP-1',
          title: 'Beli sabun',
          description: null,
          categoryId: 'c2',
          categoryName: 'Bahan Pembersih',
          classification: 'OPERATIONAL',
          amount: 10000,
          transactionDate: d,
          paymentMethod: 'CASH',
          reference: null,
        },
      ],
      openingBalance: 0,
      unpaidOrders: [],
    })

    assert.equal(summaryWithCapital.totalRevenue, 39000)
    assert.equal(summaryWithCapital.operatingSurplus, 29000)
    assert.equal(summaryWithCapital.capitalInflow, 50000)
    assert.equal(summaryWithCapital.cashInflow, 94000)
    assert.equal(summaryWithCapital.cashOutflow, 15000)
    assert.equal(summaryWithCapital.netCashflow, 79000)
    assert.equal(summaryWithCapital.closingBalance, 79000)
  })

  it('builds chronological cashflow ledger with accurate running balances', () => {
    const ledger = buildCashflowLedger({
      openingBalance: 100000,
      payments: [
        {
          id: 'p1',
          orderId: 'o1',
          orderNumber: 'ORD-1',
          customerName: 'Budi',
          shoeTypeName: 'Fast Cleaning',
          amount: 20000,
          status: 'PAID',
          paymentMethod: 'qris',
          paidAt: new Date('2026-12-01T10:00:00+07:00'),
          transactionId: 'TX-1',
        },
      ],
      refunds: [
        {
          id: 'r1',
          paymentId: 'p1',
          refundNumber: 'RFD-1',
          orderNumber: 'ORD-1',
          customerName: 'Budi',
          amount: 5000,
          refundedAt: new Date('2026-12-02T10:00:00+07:00'),
          paymentMethod: 'BANK_TRANSFER',
          reason: 'Refund',
          source: 'ADMIN_MANUAL',
          verificationStatus: 'VERIFIED',
        },
      ],
      incomes: [],
      expenses: [
        {
          id: 'e1',
          referenceNumber: 'EXP-1',
          title: 'Listrik',
          description: null,
          categoryId: 'c1',
          categoryName: 'Listrik dan Air',
          classification: 'OPERATIONAL',
          amount: 15000,
          transactionDate: new Date('2026-12-01T15:00:00+07:00'),
          paymentMethod: 'CASH',
          reference: null,
        },
      ],
    })

    assert.equal(ledger.length, 3)
    assert.equal(ledger[0].runningBalance, 120000)
    assert.equal(ledger[1].runningBalance, 105000)
    assert.equal(ledger[2].runningBalance, 100000)
  })

  it('includes end-of-day Asia/Jakarta transactions up to 23:59:59.999 WIB', () => {
    const range = resolveWibPeriodRange('custom', '2026-12-01', '2026-12-31')
    assert.ok(range.from)
    assert.ok(range.toExclusive)

    const lateNightWib = new Date('2026-12-31T23:59:59.500+07:00')
    const nextDayMidnightWib = new Date('2027-01-01T00:00:00.000+07:00')

    assert.equal(lateNightWib >= range.from && lateNightWib < range.toExclusive, true)
    assert.equal(nextDayMidnightWib < range.toExclusive, false)
    assert.equal(formatWibDateStr(lateNightWib), '2026-12-31')
    assert.equal(parseWibDateStart('2026-12-31').toISOString(), '2026-12-30T17:00:00.000Z')
    assert.equal(parseWibDateEndExclusive('2026-12-31').toISOString(), '2026-12-31T17:00:00.000Z')
  })

  it('neutralizes CSV/Excel formula injection and generates valid CSV, XLSX, and PDF buffers', () => {
    assert.equal(sanitizeSpreadsheetCell('=CMD("calc")'), "'=CMD(\"calc\")")
    assert.equal(sanitizeSpreadsheetCell('+SUM(A1:A2)'), "'+SUM(A1:A2)")
    assert.equal(sanitizeSpreadsheetCell('-1+1'), "'-1+1")
    assert.equal(sanitizeSpreadsheetCell('@evil'), "'@evil")
    assert.equal(sanitizeSpreadsheetCell(25000), '25000')

    const dataset = {
      title: 'Laporan Uji Export',
      periodLabel: 'Desember 2026',
      columns: [
        { key: 'tgl', header: 'Tanggal', type: 'text' as const, width: 16 },
        { key: 'ket', header: 'Keterangan', type: 'text' as const, width: 28 },
        { key: 'nom', header: 'Nominal (Rp)', type: 'currency' as const, width: 18 },
      ],
      rows: [
        { tgl: '14 Des 2026', ket: '=MALICIOUS()', nom: 29000 },
      ],
      totalsRow: { tgl: 'TOTAL', ket: '', nom: 29000 },
      summary: [{ label: 'Surplus Operasional', value: 29000, isCurrency: true }],
    }

    const csv = generateCsvBuffer(dataset).toString('utf8')
    assert.ok(csv.includes("'=MALICIOUS()"))
    assert.ok(csv.includes('29000'))

    const xlsx = generateXlsxBuffer(dataset)
    // PKZIP magic bytes PK\x03\x04
    assert.equal(xlsx[0], 0x50)
    assert.equal(xlsx[1], 0x4b)
    assert.equal(xlsx[2], 0x03)
    assert.equal(xlsx[3], 0x04)
    // Verify xl/worksheets/sheet1.xml is inside and inflates cleanly
    const sheetName = Buffer.from('xl/worksheets/sheet1.xml', 'utf8')
    const localIdx = xlsx.indexOf(sheetName)
    assert.ok(localIdx > 0)
    const headerStart = localIdx - 30
    const compressedSize = xlsx.readUInt32LE(headerStart + 18)
    const dataStart = localIdx + sheetName.length
    const sheetXml = inflateRawSync(xlsx.subarray(dataStart, dataStart + compressedSize)).toString('utf8')
    assert.ok(sheetXml.includes('&apos;=MALICIOUS()'))
    assert.ok(sheetXml.includes('<v>29000</v>'))

    const pdf = generatePdfBuffer(dataset)
    const pdfStr = pdf.toString('latin1')
    assert.ok(pdfStr.startsWith('%PDF-1.4'))
    assert.ok(pdfStr.trimEnd().endsWith('%%EOF'))
    assert.ok(pdfStr.includes('NYUCIIN AJA'))
  })
})
