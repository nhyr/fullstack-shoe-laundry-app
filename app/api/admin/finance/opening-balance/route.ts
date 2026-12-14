import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { writeFinanceAuditLog } from '@/lib/finance/queries'
import { parseWibDateStart } from '@/lib/finance/timezone'
import { toSafeNumber, upsertOpeningBalanceSchema } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const row = await prisma.financeOpeningBalance.findUnique({
      where: { singletonKey: 'PRIMARY' },
      include: {
        createdBy: { select: { name: true } },
        updatedBy: { select: { name: true } },
      },
    })

    if (!row) {
      return NextResponse.json({ openingBalance: null })
    }

    return NextResponse.json({
      openingBalance: {
        id: row.id,
        amount: toSafeNumber(row.amount),
        effectiveDate: row.effectiveDate.toISOString(),
        notes: row.notes,
        createdByName: row.createdBy.name,
        updatedByName: row.updatedBy?.name ?? null,
        updatedAt: row.updatedAt.toISOString(),
      },
    })
  } catch (err) {
    console.error('GET /api/admin/finance/opening-balance error:', err)
    return NextResponse.json({ message: 'Gagal memuat saldo awal' }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const body = await req.json()
    const parsed = upsertOpeningBalanceSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Input saldo awal tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const effectiveStr = parsed.data.effectiveDate.slice(0, 10)
    const effectiveDate = parseWibDateStart(effectiveStr)

    const saved = await prisma.$transaction(async (tx) => {
      const existing = await tx.financeOpeningBalance.findUnique({
        where: { singletonKey: 'PRIMARY' },
      })

      const row = await tx.financeOpeningBalance.upsert({
        where: { singletonKey: 'PRIMARY' },
        create: {
          singletonKey: 'PRIMARY',
          amount: BigInt(parsed.data.amount),
          effectiveDate,
          notes: parsed.data.notes ?? null,
          createdById: user.id,
          updatedById: user.id,
        },
        update: {
          amount: BigInt(parsed.data.amount),
          effectiveDate,
          notes: parsed.data.notes ?? null,
          updatedById: user.id,
        },
        include: {
          createdBy: { select: { name: true } },
          updatedBy: { select: { name: true } },
        },
      })

      await writeFinanceAuditLog(tx, {
        action: 'SET_OPENING_BALANCE',
        entityType: 'OPENING_BALANCE',
        entityId: row.id,
        actorId: user.id,
        actorType: 'ADMIN',
        actorName: user.name,
        reason: parsed.data.reason ?? 'Pengaturan saldo awal pembukuan',
        previousData: existing
          ? {
              amount: toSafeNumber(existing.amount),
              effectiveDate: existing.effectiveDate.toISOString(),
            }
          : null,
        newData: {
          amount: parsed.data.amount,
          effectiveDate: effectiveDate.toISOString(),
          notes: row.notes,
        },
      })

      return row
    })

    return NextResponse.json({
      openingBalance: {
        id: saved.id,
        amount: toSafeNumber(saved.amount),
        effectiveDate: saved.effectiveDate.toISOString(),
        notes: saved.notes,
        createdByName: saved.createdBy.name,
        updatedByName: saved.updatedBy?.name ?? null,
        updatedAt: saved.updatedAt.toISOString(),
      },
    })
  } catch (err) {
    console.error('PUT /api/admin/finance/opening-balance error:', err)
    return NextResponse.json({ message: 'Gagal menyimpan saldo awal' }, { status: 500 })
  }
}
