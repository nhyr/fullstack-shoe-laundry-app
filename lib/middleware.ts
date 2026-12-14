// lib/middleware.ts
import { NextRequest, NextResponse } from 'next/server'
import { verifyToken } from './auth'
import { prisma } from './prisma'

export type AuthPayload = {
  id: string
  role: string
}

export type VerifiedAdminUser = {
  id: string
  name: string
  email: string
  role: 'ADMIN'
}

export function extractRequestToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim()
    if (bearer) return bearer
  }
  const cookieToken = req.cookies.get('auth_token')?.value ?? req.cookies.get('token')?.value
  return cookieToken ?? null
}

export function getAuthUser(req: NextRequest): AuthPayload | null {
  try {
    const token = extractRequestToken(req)
    if (!token) return null
    return verifyToken(token)
  } catch {
    return null
  }
}

export function requireAuth(req: NextRequest) {
  const user = getAuthUser(req)
  if (!user) {
    return {
      error: NextResponse.json({ message: 'Unauthorized' }, { status: 401 }),
      user: null,
    }
  }
  return { error: null, user }
}

export function requireAdmin(req: NextRequest) {
  const { error, user } = requireAuth(req)
  if (error || !user) return { error, user: null }

  if (user.role !== 'ADMIN') {
    return {
      error: NextResponse.json({ message: 'Forbidden' }, { status: 403 }),
      user: null,
    }
  }
  return { error: null, user }
}

/**
 * Verifies JWT AND checks the user's current role directly against PostgreSQL.
 * Prevents stale/forged tokens or demoted accounts from accessing finance routes.
 */
export async function requireVerifiedAdmin(req: NextRequest): Promise<
  | { error: NextResponse; user: null }
  | { error: null; user: VerifiedAdminUser }
> {
  const payload = getAuthUser(req)
  if (!payload) {
    return {
      error: NextResponse.json({ message: 'Unauthorized' }, { status: 401 }),
      user: null,
    }
  }

  if (payload.role !== 'ADMIN') {
    return {
      error: NextResponse.json({ message: 'Forbidden: Akses khusus admin' }, { status: 403 }),
      user: null,
    }
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: payload.id },
    select: { id: true, name: true, email: true, role: true },
  })

  if (!dbUser || dbUser.role !== 'ADMIN') {
    return {
      error: NextResponse.json({ message: 'Forbidden: Role admin tidak valid di database' }, { status: 403 }),
      user: null,
    }
  }

  return {
    error: null,
    user: {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      role: 'ADMIN',
    },
  }
}
