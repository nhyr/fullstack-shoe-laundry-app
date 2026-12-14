import type { FinanceCategoryType, FinanceClassification, PrismaClient } from '@prisma/client'

export interface DefaultFinanceCategorySeed {
  name: string
  type: FinanceCategoryType
  classification: FinanceClassification
  description: string
  isSystem?: boolean
}

export const DEFAULT_FINANCE_CATEGORIES: DefaultFinanceCategorySeed[] = [
  // Pemasukan Operasional Lain
  {
    name: 'Penjualan Produk Perawatan Sepatu',
    type: 'INCOME',
    classification: 'OPERATIONAL',
    description: 'Penjualan cleaner, parfum sepatu, tali sepatu, atau produk pendukung laundry',
  },
  {
    name: 'Jasa Tambahan Non-Order',
    type: 'INCOME',
    classification: 'OPERATIONAL',
    description: 'Pemasukan jasa operasional yang tidak tercatat sebagai order online',
  },
  {
    name: 'Pemasukan Operasional Lainnya',
    type: 'INCOME',
    classification: 'OPERATIONAL',
    description: 'Pemasukan operasional lain di luar pembayaran order utama',
  },
  // Modal Masuk (Non-Pendapatan)
  {
    name: 'Setoran Modal Pemilik',
    type: 'INCOME',
    classification: 'CAPITAL',
    description: 'Tambahan modal dari pemilik usaha (masuk kas, bukan pendapatan/laba)',
    isSystem: true,
  },
  // Pemasukan Non-Operasional
  {
    name: 'Pemasukan Non-Operasional',
    type: 'INCOME',
    classification: 'NON_OPERATIONAL',
    description: 'Pemasukan kas di luar aktivitas operasional utama (mis. penjualan aset bekas)',
  },

  // Pengeluaran Operasional
  {
    name: 'Bahan Pembersih',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Sabun cuci sepatu, cairan unyellowing, penghilang noda, dan parfum',
  },
  {
    name: 'Perlengkapan Laundry',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Sikat, kain microfiber, plastik kemasan, silica gel, dan tag order',
  },
  {
    name: 'Listrik dan Air',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Tagihan listrik, air PDAM, dan utilitas operasional workshop',
  },
  {
    name: 'Gaji/Upah',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Gaji karyawan, bonus, dan upah pekerja lepas cuci/antar-jemput',
  },
  {
    name: 'Transportasi/Pickup-Delivery',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'BBM kurir, biaya antar-jemput, parkir, dan perawatan kendaraan kurir',
  },
  {
    name: 'Sewa Tempat',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Biaya sewa kios, workshop, atau gudang operasional',
  },
  {
    name: 'Perawatan Alat',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Servis mesin pengering, UV cabinet, blower, dan peralatan cuci',
  },
  {
    name: 'Marketing',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Iklan media sosial, cetak brosur, promo, dan konten pemasaran',
  },
  {
    name: 'Biaya Payment Gateway',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Biaya administrasi transaksi Midtrans atau transfer bank',
  },
  {
    name: 'Lain-lain',
    type: 'EXPENSE',
    classification: 'OPERATIONAL',
    description: 'Biaya operasional lain yang tidak termasuk kategori di atas',
  },
  // Modal Keluar / Prive
  {
    name: 'Penarikan Modal / Prive',
    type: 'EXPENSE',
    classification: 'CAPITAL',
    description: 'Penarikan kas oleh pemilik (arus kas keluar non-beban operasional)',
    isSystem: true,
  },
  // Pengeluaran Non-Operasional
  {
    name: 'Pengeluaran Non-Operasional',
    type: 'EXPENSE',
    classification: 'NON_OPERATIONAL',
    description: 'Pengeluaran kas di luar aktivitas operasional utama',
  },
]

export async function ensureDefaultFinanceCategories(prisma: PrismaClient) {
  for (const cat of DEFAULT_FINANCE_CATEGORIES) {
    await prisma.financeCategory.upsert({
      where: {
        name_type: {
          name: cat.name,
          type: cat.type,
        },
      },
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
}
