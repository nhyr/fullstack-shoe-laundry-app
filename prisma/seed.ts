import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient, type FinanceCategoryType, type FinanceClassification } from '@prisma/client'

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! })
const prisma = new PrismaClient({ adapter })

const DEFAULT_SHOE_TYPES = [
  {
    name: 'Fast Cleaning',
    basePrice: 20000,
    description: 'Pencucian instan pada bagian upper dan midsole',
    isActive: true,
  },
  {
    name: 'Deep Cleaning',
    basePrice: 25000,
    description: 'Perawatan pembersihan pada seluruh permukaan (Upper, Midsole, Outsole & Insole)',
    isActive: true,
  },
  {
    name: 'Unyellowing',
    basePrice: 35000,
    description: 'Perawatan pada bagian midsole yang telah menguning untuk menghilangkan warna kuning tanpa repaint',
    isActive: true,
  },
]

const DEFAULT_FINANCE_CATEGORIES: Array<{
  name: string
  type: FinanceCategoryType
  classification: FinanceClassification
  description: string
  isSystem?: boolean
}> = [
  { name: 'Penjualan Produk Perawatan Sepatu', type: 'INCOME', classification: 'OPERATIONAL', description: 'Penjualan cleaner, parfum sepatu, tali sepatu, atau produk pendukung laundry' },
  { name: 'Jasa Tambahan Non-Order', type: 'INCOME', classification: 'OPERATIONAL', description: 'Pemasukan jasa operasional yang tidak tercatat sebagai order online' },
  { name: 'Pemasukan Operasional Lainnya', type: 'INCOME', classification: 'OPERATIONAL', description: 'Pemasukan operasional lain di luar pembayaran order utama' },
  { name: 'Setoran Modal Pemilik', type: 'INCOME', classification: 'CAPITAL', description: 'Tambahan modal dari pemilik usaha (masuk kas, bukan pendapatan/laba)', isSystem: true },
  { name: 'Pemasukan Non-Operasional', type: 'INCOME', classification: 'NON_OPERATIONAL', description: 'Pemasukan kas di luar aktivitas operasional utama (mis. penjualan aset bekas)' },

  { name: 'Bahan Pembersih', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Sabun cuci sepatu, cairan unyellowing, penghilang noda, dan parfum' },
  { name: 'Perlengkapan Laundry', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Sikat, kain microfiber, plastik kemasan, silica gel, dan tag order' },
  { name: 'Listrik dan Air', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Tagihan listrik, air PDAM, dan utilitas operasional workshop' },
  { name: 'Gaji/Upah', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Gaji karyawan, bonus, dan upah pekerja lepas cuci/antar-jemput' },
  { name: 'Transportasi/Pickup-Delivery', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'BBM kurir, biaya antar-jemput, parkir, dan perawatan kendaraan kurir' },
  { name: 'Sewa Tempat', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Biaya sewa kios, workshop, atau gudang operasional' },
  { name: 'Perawatan Alat', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Servis mesin pengering, UV cabinet, blower, dan peralatan cuci' },
  { name: 'Marketing', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Iklan media sosial, cetak brosur, promo, dan konten pemasaran' },
  { name: 'Biaya Payment Gateway', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Biaya administrasi transaksi Midtrans atau transfer bank' },
  { name: 'Lain-lain', type: 'EXPENSE', classification: 'OPERATIONAL', description: 'Biaya operasional lain yang tidak termasuk kategori di atas' },
  { name: 'Penarikan Modal / Prive', type: 'EXPENSE', classification: 'CAPITAL', description: 'Penarikan kas oleh pemilik (arus kas keluar non-beban operasional)', isSystem: true },
  { name: 'Pengeluaran Non-Operasional', type: 'EXPENSE', classification: 'NON_OPERATIONAL', description: 'Pengeluaran kas di luar aktivitas operasional utama' },
]

async function main() {
  for (const shoe of DEFAULT_SHOE_TYPES) {
    const existing = await prisma.shoeType.findFirst({ where: { name: shoe.name } })
    if (!existing) {
      await prisma.shoeType.create({ data: shoe })
    }
  }
  console.log('✅ ShoeType verified/seeded (idempotent)!')

  for (const cat of DEFAULT_FINANCE_CATEGORIES) {
    await prisma.financeCategory.upsert({
      where: { name_type: { name: cat.name, type: cat.type } },
      create: {
        name: cat.name,
        type: cat.type,
        classification: cat.classification,
        description: cat.description,
        isSystem: cat.isSystem ?? false,
        isActive: true,
      },
      update: {
        classification: cat.classification,
        description: cat.description,
      },
    })
  }
  console.log('✅ FinanceCategory seeded (idempotent)!')
}

main()
  .catch((err) => {
    console.error('Seed error:', err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
