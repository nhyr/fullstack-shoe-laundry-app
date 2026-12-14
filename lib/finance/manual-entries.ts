import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { writeFinanceAuditLog } from './queries'
import { parseWibInputDateTime, resolveWibPeriodRange } from './timezone'
import {
  createFinanceEntrySchema,
  financeFilterQuerySchema,
  generateFinanceRef,
  toSafeNumber,
  updateFinanceEntrySchema,
  voidFinanceEntrySchema,
} from './validation'

export type EntryKind = 'INCOME' | 'EXPENSE'

export class FinanceEntryError extends Error {
  statusCode: number
  details?: unknown
  constructor(message: string, statusCode = 400, details?: unknown) {
    super(message)
    this.name = 'FinanceEntryError'
    this.statusCode = statusCode
    this.details = details
  }
}

function serializeEntry(row: {
  id: string
  referenceNumber: string
  categoryId: string
  amount: bigint
  transactionDate: Date
  paymentMethod: string
  title: string
  description: string | null
  reference: string | null
  proofUrl: string | null
  proofPublicId: string | null
  proofResourceType: string | null
  proofMimeType: string | null
  status: string
  voidReason: string | null
  voidedAt: Date | null
  createdAt: Date
  updatedAt: Date
  category: { id: string; name: string; type: string; classification: string }
  createdBy: { id: string; name: string }
  updatedBy?: { id: string; name: string } | null
  voidedBy?: { id: string; name: string } | null
}) {
  return {
    id: row.id,
    referenceNumber: row.referenceNumber,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    categoryType: row.category.type,
    classification: row.category.classification,
    amount: toSafeNumber(row.amount),
    transactionDate: row.transactionDate.toISOString(),
    paymentMethod: row.paymentMethod,
    title: row.title,
    description: row.description,
    reference: row.reference,
    proofUrl: row.proofUrl,
    proofPublicId: row.proofPublicId,
    proofResourceType: row.proofResourceType,
    proofMimeType: row.proofMimeType,
    status: row.status,
    voidReason: row.voidReason,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    createdByName: row.createdBy.name,
    updatedByName: row.updatedBy?.name ?? null,
    voidedByName: row.voidedBy?.name ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function listManualEntries(kind: EntryKind, searchParams: URLSearchParams) {
  const rawQuery = Object.fromEntries(searchParams.entries())
  const parsed = financeFilterQuerySchema.safeParse(rawQuery)
  if (!parsed.success) {
    throw new FinanceEntryError('Parameter filter tidak valid', 400, parsed.error.flatten())
  }
  const q = parsed.data
  const range = resolveWibPeriodRange(q.period, q.from, q.to)

  const where: Prisma.FinanceIncomeWhereInput & Prisma.FinanceExpenseWhereInput = {
    ...(q.status !== 'ALL' ? { status: q.status } : {}),
    ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    ...(q.paymentMethod ? { paymentMethod: q.paymentMethod } : {}),
    ...(q.classification !== 'ALL' ? { category: { classification: q.classification } } : {}),
    ...(range.from || range.toExclusive
      ? {
          transactionDate: {
            ...(range.from ? { gte: range.from } : {}),
            ...(range.toExclusive ? { lt: range.toExclusive } : {}),
          },
        }
      : {}),
    ...(q.search
      ? {
          OR: [
            { title: { contains: q.search, mode: 'insensitive' } },
            { referenceNumber: { contains: q.search, mode: 'insensitive' } },
            { reference: { contains: q.search, mode: 'insensitive' } },
            { description: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  }

  const orderByField =
    q.sortBy === 'amount' ? 'amount' : q.sortBy === 'createdAt' ? 'createdAt' : 'transactionDate'
  const orderBy = { [orderByField]: q.sortOrder } as const

  const include = {
    category: { select: { id: true, name: true, type: true, classification: true } },
    createdBy: { select: { id: true, name: true } },
    updatedBy: { select: { id: true, name: true } },
    voidedBy: { select: { id: true, name: true } },
  }

  const skip = (q.page - 1) * q.limit

  const [rows, total, totalAmountAgg] =
    kind === 'INCOME'
      ? await Promise.all([
          prisma.financeIncome.findMany({ where, include, orderBy, skip, take: q.limit }),
          prisma.financeIncome.count({ where }),
          prisma.financeIncome.aggregate({ where: { ...where, status: 'ACTIVE' }, _sum: { amount: true } }),
        ])
      : await Promise.all([
          prisma.financeExpense.findMany({ where, include, orderBy, skip, take: q.limit }),
          prisma.financeExpense.count({ where }),
          prisma.financeExpense.aggregate({ where: { ...where, status: 'ACTIVE' }, _sum: { amount: true } }),
        ])

  return {
    items: rows.map(serializeEntry),
    totalActiveAmount: toSafeNumber(totalAmountAgg._sum.amount),
    pagination: {
      page: q.page,
      limit: q.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / q.limit)),
    },
    period: {
      from: range.fromDateStr,
      to: range.toDateStr,
      label: range.label,
    },
  }
}

export async function createManualEntry(
  kind: EntryKind,
  body: unknown,
  adminUser: { id: string; name: string }
) {
  const parsed = createFinanceEntrySchema.safeParse(body)
  if (!parsed.success) {
    throw new FinanceEntryError('Data tidak valid', 400, parsed.error.flatten())
  }
  const input = parsed.data
  const txDate = parseWibInputDateTime(input.transactionDate)

  const category = await prisma.financeCategory.findUnique({ where: { id: input.categoryId } })
  if (!category || !category.isActive || category.type !== kind) {
    throw new FinanceEntryError(
      `Kategori ${kind === 'INCOME' ? 'pemasukan' : 'pengeluaran'} tidak ditemukan atau tidak aktif`,
      400
    )
  }

  const prefix = kind === 'INCOME' ? 'INC' : 'EXP'
  const entityType = kind === 'INCOME' ? 'FINANCE_INCOME' : 'FINANCE_EXPENSE'

  const created = await prisma.$transaction(async (tx) => {
    const data = {
      referenceNumber: generateFinanceRef(prefix),
      categoryId: input.categoryId,
      amount: BigInt(input.amount),
      transactionDate: txDate,
      paymentMethod: input.paymentMethod,
      title: input.title,
      description: input.description ?? null,
      reference: input.reference ?? null,
      proofUrl: input.proofUrl ?? null,
      proofPublicId: input.proofPublicId ?? null,
      proofResourceType: input.proofResourceType ?? null,
      proofMimeType: input.proofMimeType ?? null,
      status: 'ACTIVE' as const,
      createdById: adminUser.id,
      updatedById: adminUser.id,
    }

    const include = {
      category: { select: { id: true, name: true, type: true, classification: true } },
      createdBy: { select: { id: true, name: true } },
      updatedBy: { select: { id: true, name: true } },
      voidedBy: { select: { id: true, name: true } },
    }

    const record =
      kind === 'INCOME'
        ? await tx.financeIncome.create({ data, include })
        : await tx.financeExpense.create({ data, include })

    await writeFinanceAuditLog(tx, {
      action: 'CREATE',
      entityType,
      entityId: record.id,
      actorId: adminUser.id,
      actorType: 'ADMIN',
      actorName: adminUser.name,
      newData: {
        referenceNumber: record.referenceNumber,
        categoryName: record.category.name,
        classification: record.category.classification,
        title: record.title,
        amount: input.amount,
        transactionDate: txDate.toISOString(),
        paymentMethod: record.paymentMethod,
      },
    })

    return record
  })

  return serializeEntry(created)
}

export async function getManualEntryById(kind: EntryKind, id: string) {
  const include = {
    category: { select: { id: true, name: true, type: true, classification: true } },
    createdBy: { select: { id: true, name: true } },
    updatedBy: { select: { id: true, name: true } },
    voidedBy: { select: { id: true, name: true } },
  }
  const row =
    kind === 'INCOME'
      ? await prisma.financeIncome.findUnique({ where: { id }, include })
      : await prisma.financeExpense.findUnique({ where: { id }, include })

  if (!row) {
    throw new FinanceEntryError('Data transaksi tidak ditemukan', 404)
  }
  return serializeEntry(row)
}

export async function updateManualEntry(
  kind: EntryKind,
  id: string,
  body: unknown,
  adminUser: { id: string; name: string }
) {
  const parsed = updateFinanceEntrySchema.safeParse(body)
  if (!parsed.success) {
    throw new FinanceEntryError('Data pembaruan tidak valid', 400, parsed.error.flatten())
  }
  const input = parsed.data
  const entityType = kind === 'INCOME' ? 'FINANCE_INCOME' : 'FINANCE_EXPENSE'

  if (input.categoryId) {
    const category = await prisma.financeCategory.findUnique({ where: { id: input.categoryId } })
    if (!category || !category.isActive || category.type !== kind) {
      throw new FinanceEntryError('Kategori tidak valid atau tidak aktif', 400)
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const existing =
      kind === 'INCOME'
        ? await tx.financeIncome.findUnique({ where: { id }, include: { category: true } })
        : await tx.financeExpense.findUnique({ where: { id }, include: { category: true } })

    if (!existing) {
      throw new FinanceEntryError('Data transaksi tidak ditemukan', 404)
    }
    if (existing.status === 'VOID') {
      throw new FinanceEntryError('Transaksi yang sudah dibatalkan (VOID) tidak dapat diubah', 409)
    }

    const nextDate = input.transactionDate ? parseWibInputDateTime(input.transactionDate) : undefined

    const updateData = {
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.amount !== undefined ? { amount: BigInt(input.amount) } : {}),
      ...(nextDate !== undefined ? { transactionDate: nextDate } : {}),
      ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.reference !== undefined ? { reference: input.reference } : {}),
      ...(input.proofUrl !== undefined ? { proofUrl: input.proofUrl } : {}),
      ...(input.proofPublicId !== undefined ? { proofPublicId: input.proofPublicId } : {}),
      ...(input.proofResourceType !== undefined ? { proofResourceType: input.proofResourceType } : {}),
      ...(input.proofMimeType !== undefined ? { proofMimeType: input.proofMimeType } : {}),
      updatedById: adminUser.id,
    }

    const include = {
      category: { select: { id: true, name: true, type: true, classification: true } },
      createdBy: { select: { id: true, name: true } },
      updatedBy: { select: { id: true, name: true } },
      voidedBy: { select: { id: true, name: true } },
    }

    const record =
      kind === 'INCOME'
        ? await tx.financeIncome.update({ where: { id }, data: updateData, include })
        : await tx.financeExpense.update({ where: { id }, data: updateData, include })

    await writeFinanceAuditLog(tx, {
      action: 'UPDATE',
      entityType,
      entityId: record.id,
      actorId: adminUser.id,
      actorType: 'ADMIN',
      actorName: adminUser.name,
      reason: input.reason ?? 'Pembaruan data transaksi oleh admin',
      previousData: {
        categoryName: existing.category.name,
        title: existing.title,
        amount: toSafeNumber(existing.amount),
        transactionDate: existing.transactionDate.toISOString(),
        paymentMethod: existing.paymentMethod,
      },
      newData: {
        categoryName: record.category.name,
        title: record.title,
        amount: toSafeNumber(record.amount),
        transactionDate: record.transactionDate.toISOString(),
        paymentMethod: record.paymentMethod,
      },
    })

    return record
  })

  return serializeEntry(updated)
}

export async function voidManualEntry(
  kind: EntryKind,
  id: string,
  body: unknown,
  adminUser: { id: string; name: string }
) {
  const parsed = voidFinanceEntrySchema.safeParse(body)
  if (!parsed.success) {
    throw new FinanceEntryError('Alasan pembatalan wajib diisi (minimal 3 karakter)', 400, parsed.error.flatten())
  }
  const { reason } = parsed.data
  const entityType = kind === 'INCOME' ? 'FINANCE_INCOME' : 'FINANCE_EXPENSE'

  const voided = await prisma.$transaction(async (tx) => {
    const existing =
      kind === 'INCOME'
        ? await tx.financeIncome.findUnique({ where: { id }, include: { category: true } })
        : await tx.financeExpense.findUnique({ where: { id }, include: { category: true } })

    if (!existing) {
      throw new FinanceEntryError('Data transaksi tidak ditemukan', 404)
    }
    if (existing.status === 'VOID') {
      throw new FinanceEntryError('Transaksi sudah berstatus VOID sebelumnya', 409)
    }

    const data = {
      status: 'VOID' as const,
      voidReason: reason,
      voidedAt: new Date(),
      voidedById: adminUser.id,
      updatedById: adminUser.id,
    }

    const include = {
      category: { select: { id: true, name: true, type: true, classification: true } },
      createdBy: { select: { id: true, name: true } },
      updatedBy: { select: { id: true, name: true } },
      voidedBy: { select: { id: true, name: true } },
    }

    const record =
      kind === 'INCOME'
        ? await tx.financeIncome.update({ where: { id }, data, include })
        : await tx.financeExpense.update({ where: { id }, data, include })

    await writeFinanceAuditLog(tx, {
      action: 'VOID',
      entityType,
      entityId: record.id,
      actorId: adminUser.id,
      actorType: 'ADMIN',
      actorName: adminUser.name,
      reason,
      previousData: {
        status: existing.status,
        title: existing.title,
        amount: toSafeNumber(existing.amount),
      },
      newData: {
        status: 'VOID',
        voidReason: reason,
        voidedAt: record.voidedAt?.toISOString(),
      },
    })

    return record
  })

  return serializeEntry(voided)
}
