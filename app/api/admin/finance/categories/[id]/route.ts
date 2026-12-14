import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'
import { writeFinanceAuditLog } from '@/lib/finance/queries'
import { updateCategorySchema } from '@/lib/finance/validation'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, user } = await requireVerifiedAdmin(req)
  if (error || !user) return error

  try {
    const { id } = await params
    const body = await req.json()
    const parsed = updateCategorySchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'Input tidak valid', errors: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const existing = await prisma.financeCategory.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ message: 'Kategori tidak ditemukan' }, { status: 404 })
    }

    if (parsed.data.name && parsed.data.name !== existing.name) {
      const dup = await prisma.financeCategory.findUnique({
        where: { name_type: { name: parsed.data.name, type: existing.type } },
      })
      if (dup) {
        return NextResponse.json({ message: 'Nama kategori sudah digunakan' }, { status: 409 })
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const cat = await tx.financeCategory.update({
        where: { id },
        data: parsed.data,
      })

      await writeFinanceAuditLog(tx, {
        action: 'UPDATE_CATEGORY',
        entityType: 'FINANCE_CATEGORY',
        entityId: cat.id,
        actorId: user.id,
        actorType: 'ADMIN',
        actorName: user.name,
        previousData: existing,
        newData: cat,
      })

      return cat
    })

    return NextResponse.json({ category: updated })
  } catch (err) {
    console.error('PATCH /api/admin/finance/categories/[id] error:', err)
    return NextResponse.json({ message: 'Gagal memperbarui kategori' }, { status: 500 })
  }
}
