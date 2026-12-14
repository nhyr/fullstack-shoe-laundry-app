// lib/midtrans.ts
import 'dotenv/config'
import midtransClient from 'midtrans-client'

const serverKey = process.env.MIDTRANS_SERVER_KEY ?? ''
const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true'

export const snap = new midtransClient.Snap({
  isProduction,
  serverKey,
  clientKey: process.env.MIDTRANS_CLIENT_KEY ?? '',
})
