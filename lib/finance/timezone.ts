export const WIB_TIMEZONE = 'Asia/Jakarta'
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

export type FinancePeriodPreset = 'today' | 'week' | 'month' | 'year' | 'custom' | 'all'

export interface DateRange {
  from: Date | null
  toExclusive: Date | null
  fromDateStr: string | null
  toDateStr: string | null
  label: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidDateStr(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const check = new Date(Date.UTC(y, m - 1, d))
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  )
}

/**
 * Returns YYYY-MM-DD in Asia/Jakarta for any Date.
 */
export function formatWibDateStr(date: Date): string {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const d = String(shifted.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Parses YYYY-MM-DD (WIB) into UTC Date at 00:00:00.000+07:00.
 */
export function parseWibDateStart(dateStr: string): Date {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`Tanggal tidak valid: ${dateStr}`)
  }
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) - WIB_OFFSET_MS)
}

/**
 * Parses YYYY-MM-DD (WIB) into exclusive upper bound (next day 00:00:00.000+07:00).
 * Ensures transactions up to 23:59:59.999 WIB on the end date are included.
 */
export function parseWibDateEndExclusive(dateStr: string): Date {
  const start = parseWibDateStart(dateStr)
  return new Date(start.getTime() + 24 * 60 * 60 * 1000)
}

/**
 * Parses a date or datetime string from user input into Date.
 * If given YYYY-MM-DD, treats it as noon WIB (12:00+07:00) so timezone shifts never move the calendar day.
 */
export function parseWibInputDateTime(input: string): Date {
  const trimmed = input.trim()
  if (isValidDateStr(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number)
    // 12:00:00 WIB -> 05:00:00 UTC
    return new Date(Date.UTC(y, m - 1, d, 5, 0, 0, 0))
  }
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Format tanggal tidak valid')
  }
  return parsed
}

export function resolveWibPeriodRange(
  period: string | null | undefined,
  customFrom?: string | null,
  customTo?: string | null,
  now: Date = new Date()
): DateRange {
  const normalized = (period ?? 'month').toLowerCase()
  const todayStr = formatWibDateStr(now)
  const [y, m, d] = todayStr.split('-').map(Number)

  if (normalized === 'all') {
    return {
      from: null,
      toExclusive: null,
      fromDateStr: null,
      toDateStr: null,
      label: 'Semua Periode',
    }
  }

  if (normalized === 'today' || normalized === 'daily') {
    return {
      from: parseWibDateStart(todayStr),
      toExclusive: parseWibDateEndExclusive(todayStr),
      fromDateStr: todayStr,
      toDateStr: todayStr,
      label: `Hari Ini (${formatDateID(parseWibDateStart(todayStr))})`,
    }
  }

  if (normalized === 'week' || normalized === 'weekly') {
    // Monday-based week in WIB
    const wibMidnightUtc = new Date(Date.UTC(y, m - 1, d))
    const dayOfWeek = wibMidnightUtc.getUTCDay() // 0=Sun..6=Sat
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1
    const mondayUtc = new Date(Date.UTC(y, m - 1, d - diffToMonday))
    const sundayUtc = new Date(Date.UTC(y, m - 1, d - diffToMonday + 6))
    const fromStr = mondayUtc.toISOString().slice(0, 10)
    const toStr = sundayUtc.toISOString().slice(0, 10)
    return {
      from: parseWibDateStart(fromStr),
      toExclusive: parseWibDateEndExclusive(toStr),
      fromDateStr: fromStr,
      toDateStr: toStr,
      label: `Minggu Ini (${fromStr} s/d ${toStr})`,
    }
  }

  if (normalized === 'year' || normalized === 'yearly') {
    const fromStr = `${y}-01-01`
    const toStr = `${y}-12-31`
    return {
      from: parseWibDateStart(fromStr),
      toExclusive: parseWibDateEndExclusive(toStr),
      fromDateStr: fromStr,
      toDateStr: toStr,
      label: `Tahun ${y}`,
    }
  }

  if (normalized === 'custom' || (customFrom || customTo)) {
    const fromStr = customFrom && isValidDateStr(customFrom) ? customFrom : null
    const toStr = customTo && isValidDateStr(customTo) ? customTo : null
    if (fromStr && toStr && fromStr > toStr) {
      throw new Error('Tanggal mulai tidak boleh lebih besar dari tanggal akhir')
    }
    return {
      from: fromStr ? parseWibDateStart(fromStr) : null,
      toExclusive: toStr ? parseWibDateEndExclusive(toStr) : null,
      fromDateStr: fromStr,
      toDateStr: toStr,
      label:
        fromStr && toStr
          ? `${fromStr} s/d ${toStr}`
          : fromStr
            ? `Mulai ${fromStr}`
            : toStr
              ? `Sampai ${toStr}`
              : 'Rentang Kustom',
    }
  }

  // Default: month / monthly
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const fromStr = `${y}-${String(m).padStart(2, '0')}-01`
  const toStr = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  const monthLabel = new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: WIB_TIMEZONE,
  }).format(parseWibDateStart(fromStr))

  return {
    from: parseWibDateStart(fromStr),
    toExclusive: parseWibDateEndExclusive(toStr),
    fromDateStr: fromStr,
    toDateStr: toStr,
    label: `Bulan ${monthLabel}`,
  }
}

export function formatIDR(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount))
}

export function formatDateID(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: WIB_TIMEZONE,
  }).format(d)
}

export function formatDateTimeID(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: WIB_TIMEZONE,
  }).format(d) + ' WIB'
}

export function formatWibMonthKey(date: Date): string {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}
