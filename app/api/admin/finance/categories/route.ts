import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { ensureDefaultFinanceCategories } from '@/lib/finance/categories'
import { writeFinanceAuditLog } from '@/lib/finance/queries'
import { createCategorySchema } from '@/lib/finance/validation'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const count = await prisma.financeCategory.count()
    if (count === 0) {
      await ensureDefaultFinanceCategories(prisma)
    }

    const { searchParams } = new URL(req.url)
    const type = searchParams.get('type')
    const activeOnly = searchParams.get('activeOnly') === 'true'

    const categories = await prisma.financeCategory.findMany({
      where: {
        ...(type === 'INCOME' || type === 'EXPENSE' ? { type } : {}),
        ...(activeOnly ? { isActive: true } : {}),
      },
      orderBy: [{ type: 'asc' }, { classification: 'asc' }, { name: 'asc' }],
    })

    return NextResponse.json({ categories })
  } catch (err) {
    console.error('GET /api/admin/finance/categories error:', err)
    return NextResponse.json({ message: 'Gagal memuat kategori keuangan' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const body = await req.json()
    const parsed = createCategorySchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Input kategori tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const existing = await prisma.financeCategory.findUnique({
      where: {
        name_type: {
          name: parsed.data.name,
          type: parsed.data.type,
        },
      },
    })

    if (existing) {
      return NextResponse.json(
        { message: `Kategori "${parsed.data.name}" untuk jenis ${parsed.data.type} sudah ada` },
        { status: 409 }
      )
    }

    const created = await prisma.$transaction(async (tx) => {
      const cat = await tx.financeCategory.create({
        data: {
          name: parsed.data.name,
          type: parsed.data.type,
          classification: parsed.data.classification,
          description: parsed.data.description ?? null,
          isActive: true,
        },
      })

      await writeFinanceAuditLog(tx, {
        action: 'CREATE_CATEGORY',
        entityType: 'FINANCE_CATEGORY',
        entityId: cat.id,
        actorId: user.id,
        actorType: 'ADMIN',
        actorName: user.name,
        newData: cat,
      })

      return cat
    })

    return NextResponse.json({ category: created }, { status: 201 })
  } catch (err) {
    console.error('POST /api/admin/finance/categories error:', err)
    return NextResponse.json({ message: 'Gagal membuat kategori keuangan' }, { status: 500 })
  }
}
