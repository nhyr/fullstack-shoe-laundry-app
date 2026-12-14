import { NextRequest, NextResponse } from 'next/server'
import { v2 as cloudinary } from 'cloudinary'
import { requireVerifiedAdmin } from '@/lib/middleware'

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
})

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
])

function hasValidMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 4) return false
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  }
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  }
  if (mime === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    )
  }
  if (mime === 'application/pdf') {
    return buf.subarray(0, 4).toString('ascii') === '%PDF'
  }
  return false
}

export async function POST(req: NextRequest) {
  const { error } = await requireVerifiedAdmin(req)
  if (error) return error

  if (
    !process.env.CLOUDINARY_CLOUD_NAME ||
    !process.env.CLOUDINARY_API_KEY ||
    !process.env.CLOUDINARY_API_SECRET
  ) {
    return NextResponse.json(
      { message: 'Konfigurasi Cloudinary belum tersedia' },
      { status: 500 }
    )
  }

  try {
    const formData = await req.formData()
    const file = formData.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ message: 'File bukti transaksi wajib dipilih' }, { status: 400 })
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        { message: 'Format file tidak didukung. Gunakan JPG, PNG, WebP, atau PDF' },
        { status: 400 }
      )
    }

    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { message: 'Ukuran file harus antara 1 byte hingga maksimal 5MB' },
        { status: 400 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    if (!hasValidMagicBytes(buffer, file.type)) {
      return NextResponse.json(
        { message: 'Isi file tidak sesuai dengan tipe file yang diizinkan' },
        { status: 400 }
      )
    }

    const isPdf = file.type === 'application/pdf'
    const resourceType = isPdf ? 'raw' : 'image'

    const result = await new Promise<{ public_id: string; format?: string }>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            folder: 'nyuciin-aja/finance-proofs',
            type: 'authenticated',
            resource_type: resourceType,
            ...(isPdf
              ? {}
              : {
                  transformation: [
                    { width: 1400, height: 1400, crop: 'limit' },
                    { quality: 'auto' },
                  ],
                }),
          },
          (uploadErr, uploadResult) => {
            if (uploadErr || !uploadResult) {
              reject(uploadErr ?? new Error('Upload gagal'))
            } else {
              resolve(uploadResult)
            }
          }
        )
        .end(buffer)
    })

    const proofUrl = `/api/admin/finance/proof?publicId=${encodeURIComponent(result.public_id)}&resourceType=${resourceType}&mimeType=${encodeURIComponent(file.type)}`

    return NextResponse.json(
      {
        proofUrl,
        proofPublicId: result.public_id,
        proofResourceType: resourceType,
        proofMimeType: file.type,
      },
      { status: 201 }
    )
  } catch (err) {
    console.error('POST /api/admin/finance/upload error:', err)
    return NextResponse.json({ message: 'Gagal mengunggah bukti transaksi' }, { status: 500 })
  }
}
