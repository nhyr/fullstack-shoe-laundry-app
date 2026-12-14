import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVerifiedAdmin } from '@/lib/middleware'

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  try {
    const { searchParams } = new URL(req.url)
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') ?? 40)))

    const logs = await prisma.financeAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    })

    return NextResponse.json({ logs })
  } catch (err) {
    console.error('GET /api/admin/finance/audit-logs error:', err)
    return NextResponse.json({ message: 'Gagal memuat audit log keuangan' }, { status: 500 })
  }
}
