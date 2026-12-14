import { NextRequest, NextResponse } from 'next/server'
import { v2 as cloudinary } from 'cloudinary'
import { requireVerifiedAdmin } from '@/lib/middleware'

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
})

export async function GET(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  const { searchParams } = new URL(req.url)
  const publicId = searchParams.get('publicId') ?? ''
  const resourceType = searchParams.get('resourceType') === 'raw' ? 'raw' : 'image'
  const mimeType = searchParams.get('mimeType') ?? (resourceType === 'raw' ? 'application/pdf' : 'image/jpeg')

  if (!publicId.startsWith('nyuciin-aja/finance-proofs/')) {
    return NextResponse.json({ message: 'Bukti transaksi tidak valid' }, { status: 400 })
  }

  try {
    const signedUrl = cloudinary.url(publicId, {
      resource_type: resourceType,
      type: 'authenticated',
      sign_url: true,
      secure: true,
    })

    const upstream = await fetch(signedUrl)
    if (!upstream.ok) {
      return NextResponse.json({ message: 'Bukti transaksi tidak ditemukan' }, { status: 404 })
    }

    const bytes = await upstream.arrayBuffer()
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': mimeType,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (err) {
    console.error('GET /api/admin/finance/proof error:', err)
    return NextResponse.json({ message: 'Gagal mengakses bukti transaksi' }, { status: 500 })
  }
}
