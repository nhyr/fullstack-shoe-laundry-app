import { deflateRawSync } from 'zlib'
import { sanitizeSpreadsheetCell } from './calculations'
import { formatDateTimeID, formatIDR } from './timezone'

export interface ExportColumn {
  key: string
  header: string
  type?: 'text' | 'number' | 'currency'
  width?: number
  align?: 'left' | 'right'
}

export interface ExportSummaryItem {
  label: string
  value: string | number
  isCurrency?: boolean
}

export interface ExportDataset {
  title: string
  subtitle?: string
  periodLabel: string
  generatedAt?: Date
  columns: ExportColumn[]
  rows: Array<Record<string, string | number | null | undefined>>
  totalsRow?: Record<string, string | number | null | undefined>
  summary?: ExportSummaryItem[]
  notes?: string[]
}

// ==================== CSV EXPORTER ====================

function escapeCsvField(val: string | number | null | undefined): string {
  const safe = sanitizeSpreadsheetCell(val)
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

export function generateCsvBuffer(dataset: ExportDataset): Buffer {
  const lines: string[] = []
  const printedAt = formatDateTimeID(dataset.generatedAt ?? new Date())

  lines.push([escapeCsvField('NYUCIIN AJA - Laporan Keuangan'), escapeCsvField(dataset.title)].join(','))
  lines.push([escapeCsvField('Periode'), escapeCsvField(dataset.periodLabel)].join(','))
  lines.push([escapeCsvField('Tanggal Cetak'), escapeCsvField(printedAt)].join(','))
  lines.push('')

  lines.push(dataset.columns.map((c) => escapeCsvField(c.header)).join(','))

  for (const row of dataset.rows) {
    lines.push(dataset.columns.map((c) => escapeCsvField(row[c.key])).join(','))
  }

  if (dataset.totalsRow) {
    lines.push(dataset.columns.map((c) => escapeCsvField(dataset.totalsRow?.[c.key])).join(','))
  }

  if (dataset.summary && dataset.summary.length > 0) {
    lines.push('')
    lines.push([escapeCsvField('RINGKASAN'), escapeCsvField('NILAI')].join(','))
    for (const item of dataset.summary) {
      const displayVal =
        typeof item.value === 'number' && item.isCurrency
          ? item.value
          : item.value
      lines.push([escapeCsvField(item.label), escapeCsvField(displayVal)].join(','))
    }
  }

  if (dataset.notes && dataset.notes.length > 0) {
    lines.push('')
    for (const note of dataset.notes) {
      lines.push(escapeCsvField(note))
    }
  }

  // UTF-8 BOM so Microsoft Excel reads Indonesian characters cleanly
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8')
}

// ==================== XLSX (OOXML) EXPORTER ====================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

interface ZipEntry {
  name: string
  data: Buffer
}

function buildZipArchive(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const raw = entry.data
    const compressed = deflateRawSync(raw)
    const crc = crc32(raw)

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4) // version needed
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8 flag
    localHeader.writeUInt16LE(8, 8) // deflate
    localHeader.writeUInt16LE(0, 10) // mod time
    localHeader.writeUInt16LE(0x5421, 12) // mod date
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(raw.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, compressed)

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(8, 10)
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0x5421, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(raw.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + compressed.length
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, ...centralParts, eocd])
}

function xmlEscape(val: string): string {
  return val
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function colLetter(index: number): string {
  let n = index + 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

function makeTextCell(ref: string, text: string, styleIdx = 0): string {
  const safe = xmlEscape(sanitizeSpreadsheetCell(text))
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t>${safe}</t></is></c>`
}

function makeNumberCell(ref: string, num: number, styleIdx = 3): string {
  const finite = Number.isFinite(num) ? num : 0
  return `<c r="${ref}" s="${styleIdx}"><v>${finite}</v></c>`
}

export function generateXlsxBuffer(dataset: ExportDataset): Buffer {
  const printedAt = formatDateTimeID(dataset.generatedAt ?? new Date())
  const rowsXml: string[] = []
  let rowNum = 1

  const pushRow = (cells: string[]) => {
    rowsXml.push(`<row r="${rowNum}">${cells.join('')}</row>`)
    rowNum++
  }

  // Title & Metadata
  pushRow([makeTextCell(`A${rowNum}`, `NYUCIIN AJA — ${dataset.title}`, 1)])
  if (dataset.subtitle) {
    pushRow([makeTextCell(`A${rowNum}`, dataset.subtitle, 0)])
  }
  pushRow([makeTextCell(`A${rowNum}`, `Periode: ${dataset.periodLabel}`, 0)])
  pushRow([makeTextCell(`A${rowNum}`, `Tanggal Cetak: ${printedAt}`, 0)])
  rowNum++ // Blank row

  // Table Headers (style 2 = green header)
  const headerCells = dataset.columns.map((col, i) =>
    makeTextCell(`${colLetter(i)}${rowNum}`, col.header, 2)
  )
  pushRow(headerCells)

  // Data Rows
  for (const row of dataset.rows) {
    const cells = dataset.columns.map((col, i) => {
      const ref = `${colLetter(i)}${rowNum}`
      const raw = row[col.key]
      if ((col.type === 'number' || col.type === 'currency') && typeof raw === 'number') {
        return makeNumberCell(ref, raw, col.type === 'currency' ? 3 : 0)
      }
      return makeTextCell(ref, raw === null || raw === undefined ? '' : String(raw), 0)
    })
    pushRow(cells)
  }

  // Totals Row
  if (dataset.totalsRow) {
    const cells = dataset.columns.map((col, i) => {
      const ref = `${colLetter(i)}${rowNum}`
      const raw = dataset.totalsRow?.[col.key]
      if ((col.type === 'number' || col.type === 'currency') && typeof raw === 'number') {
        return makeNumberCell(ref, raw, col.type === 'currency' ? 4 : 1)
      }
      return makeTextCell(ref, raw === null || raw === undefined ? '' : String(raw), 1)
    })
    pushRow(cells)
  }

  // Summary Block
  if (dataset.summary && dataset.summary.length > 0) {
    rowNum++
    pushRow([makeTextCell(`A${rowNum}`, 'RINGKASAN KEUANGAN', 1)])
    for (const item of dataset.summary) {
      const r = rowNum
      const labelCell = makeTextCell(`A${r}`, item.label, 1)
      const valCell =
        typeof item.value === 'number'
          ? makeNumberCell(`B${r}`, item.value, item.isCurrency ? 4 : 1)
          : makeTextCell(`B${r}`, String(item.value), 1)
      pushRow([labelCell, valCell])
    }
  }

  // Notes
  if (dataset.notes && dataset.notes.length > 0) {
    rowNum++
    for (const note of dataset.notes) {
      pushRow([makeTextCell(`A${rowNum}`, note, 0)])
    }
  }

  const colsXml = dataset.columns
    .map((c, idx) => {
      const width = c.width ?? Math.max(14, Math.min(36, c.header.length + 6))
      return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`
    })
    .join('')

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
</worksheet>`

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="3">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF16A34A"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Laporan Keuangan" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`

  return buildZipArchive([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRelsXml, 'utf8') },
    { name: 'xl/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheetXml, 'utf8') },
  ])
}

// ==================== PDF 1.4 EXPORTER ====================

function pdfEscape(input: string): string {
  // Replace common Unicode chars outside ASCII WinAnsi cleanly
  const normalized = input
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E]/g, '?')
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  if (maxChars <= 3) return text.slice(0, maxChars)
  return text.slice(0, maxChars - 2) + '..'
}

export function generatePdfBuffer(dataset: ExportDataset): Buffer {
  const landscape = dataset.columns.length > 5
  const pageWidth = landscape ? 841.89 : 595.28
  const pageHeight = landscape ? 595.28 : 841.89
  const marginX = 36
  const marginTop = 36
  const marginBottom = 42
  const contentWidth = pageWidth - marginX * 2
  const printedAt = formatDateTimeID(dataset.generatedAt ?? new Date())

  // Compute proportional column widths
  const rawWidths = dataset.columns.map((c) => c.width ?? Math.max(12, c.header.length + 4))
  const totalRawWidth = rawWidths.reduce((s, w) => s + w, 0) || 1
  const colWidths = rawWidths.map((w) => (w / totalRawWidth) * contentWidth)

  const pages: string[] = []
  let ops: string[] = []
  let y = pageHeight - marginTop

  const drawText = (x: number, posY: number, text: string, font: 'F1' | 'F2', size: number, rgb = '0.06 0.09 0.16') => {
    ops.push(`BT /${font} ${size} Tf ${rgb} rg ${x.toFixed(2)} ${posY.toFixed(2)} Td (${pdfEscape(text)}) Tj ET`)
  }

  const drawRect = (x: number, posY: number, w: number, h: number, fillRgb: string) => {
    ops.push(`${fillRgb} rg ${x.toFixed(2)} ${posY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`)
  }

  const drawLine = (x1: number, y1: number, x2: number, y2: number, strokeRgb = '0.88 0.91 0.94') => {
    ops.push(`0.5 w ${strokeRgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`)
  }

  const drawHeaderBanner = (isFirstPage: boolean) => {
    // Emerald top banner
    drawRect(marginX, y - 42, contentWidth, 42, '0.086 0.639 0.290')
    drawText(marginX + 14, y - 18, 'NYUCIIN AJA — Platform Laundry Sepatu Online', 'F2', 11, '1 1 1')
    drawText(marginX + 14, y - 34, dataset.title, 'F2', 13, '1 1 1')
    drawText(pageWidth - marginX - 210, y - 18, `Periode: ${dataset.periodLabel}`, 'F1', 8.5, '0.90 0.98 0.92')
    drawText(pageWidth - marginX - 210, y - 33, `Dicetak: ${printedAt}`, 'F1', 8.5, '0.90 0.98 0.92')
    y -= 54

    if (isFirstPage && dataset.subtitle) {
      drawText(marginX, y, dataset.subtitle, 'F1', 9, '0.39 0.45 0.55')
      y -= 14
    }
  }

  const drawTableHeader = () => {
    drawRect(marginX, y - 20, contentWidth, 20, '0.94 0.99 0.96')
    drawLine(marginX, y, marginX + contentWidth, y, '0.13 0.77 0.37')
    drawLine(marginX, y - 20, marginX + contentWidth, y - 20, '0.13 0.77 0.37')
    let cx = marginX
    dataset.columns.forEach((col, idx) => {
      const cw = colWidths[idx]
      const maxChars = Math.max(4, Math.floor((cw - 8) / 4.8))
      drawText(cx + 4, y - 13, truncateText(col.header, maxChars), 'F2', 8, '0.08 0.33 0.18')
      cx += cw
    })
    y -= 20
  }

  const startNewPage = () => {
    if (ops.length > 0) {
      pages.push(ops.join('\n'))
    }
    ops = []
    y = pageHeight - marginTop
    drawHeaderBanner(false)
    drawTableHeader()
  }

  // First Page
  drawHeaderBanner(true)

  // Optional Summary Cards before table
  if (dataset.summary && dataset.summary.length > 0) {
    const colsPerRow = landscape ? 3 : 2
    const boxGap = 8
    const boxW = (contentWidth - boxGap * (colsPerRow - 1)) / colsPerRow
    const boxH = 30
    for (let i = 0; i < dataset.summary.length; i += colsPerRow) {
      if (y - boxH < marginBottom + 40) {
        pages.push(ops.join('\n'))
        ops = []
        y = pageHeight - marginTop
      }
      for (let j = 0; j < colsPerRow; j++) {
        const item = dataset.summary[i + j]
        if (!item) continue
        const bx = marginX + j * (boxW + boxGap)
        drawRect(bx, y - boxH, boxW, boxH, '0.97 0.98 0.99')
        drawLine(bx, y, bx + boxW, y)
        drawLine(bx, y - boxH, bx + boxW, y - boxH)
        const valText =
          typeof item.value === 'number' && item.isCurrency
            ? formatIDR(item.value)
            : String(item.value)
        drawText(bx + 8, y - 11, truncateText(item.label, 38), 'F1', 7.5, '0.39 0.45 0.55')
        drawText(bx + 8, y - 23, truncateText(valText, 32), 'F2', 9.5, '0.06 0.09 0.16')
      }
      y -= boxH + 6
    }
    y -= 6
  }

  // Table
  if (dataset.columns.length > 0) {
    if (y - 44 < marginBottom) {
      startNewPage()
    } else {
      drawTableHeader()
    }

    const rowHeight = 18
    dataset.rows.forEach((row, rIdx) => {
      if (y - rowHeight < marginBottom) {
        startNewPage()
      }
      if (rIdx % 2 === 1) {
        drawRect(marginX, y - rowHeight, contentWidth, rowHeight, '0.98 0.99 0.99')
      }
      let cx = marginX
      dataset.columns.forEach((col, cIdx) => {
        const cw = colWidths[cIdx]
        const raw = row[col.key]
        let str = raw === null || raw === undefined ? '' : String(raw)
        if (col.type === 'currency' && typeof raw === 'number') {
          str = formatIDR(raw)
        }
        const maxChars = Math.max(4, Math.floor((cw - 8) / 4.4))
        drawText(cx + 4, y - 12, truncateText(str, maxChars), 'F1', 7.5, '0.15 0.20 0.28')
        cx += cw
      })
      drawLine(marginX, y - rowHeight, marginX + contentWidth, y - rowHeight, '0.93 0.95 0.97')
      y -= rowHeight
    })

    if (dataset.totalsRow) {
      if (y - 20 < marginBottom) {
        startNewPage()
      }
      drawRect(marginX, y - 20, contentWidth, 20, '0.94 0.99 0.96')
      drawLine(marginX, y - 20, marginX + contentWidth, y - 20, '0.13 0.77 0.37')
      let cx = marginX
      dataset.columns.forEach((col, cIdx) => {
        const cw = colWidths[cIdx]
        const raw = dataset.totalsRow?.[col.key]
        let str = raw === null || raw === undefined ? '' : String(raw)
        if (col.type === 'currency' && typeof raw === 'number') {
          str = formatIDR(raw)
        }
        const maxChars = Math.max(4, Math.floor((cw - 8) / 4.6))
        drawText(cx + 4, y - 13, truncateText(str, maxChars), 'F2', 8, '0.06 0.33 0.18')
        cx += cw
      })
      y -= 24
    }
  }

  // Notes footer
  if (dataset.notes && dataset.notes.length > 0) {
    y -= 6
    for (const note of dataset.notes) {
      if (y - 14 < marginBottom) {
        pages.push(ops.join('\n'))
        ops = []
        y = pageHeight - marginTop
        drawHeaderBanner(false)
      }
      drawText(marginX, y, truncateText(note, 130), 'F1', 7.5, '0.45 0.50 0.58')
      y -= 12
    }
  }

  if (ops.length > 0) {
    pages.push(ops.join('\n'))
  }

  // Assemble PDF Objects
  const objects: string[] = []
  const addObj = (body: string) => {
    objects.push(body)
    return objects.length
  }

  const catalogId = addObj('') // placeholder 1
  const pagesId = addObj('') // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')

  const pageIds: number[] = []
  pages.forEach((streamContent, idx) => {
    const footer = `BT /F1 7.5 Tf 0.55 0.60 0.68 rg ${marginX} 22 Td (Halaman ${idx + 1} dari ${pages.length} - NYUCIIN AJA Laporan Manajerial Berbasis Kas) Tj ET`
    const fullStream = `${streamContent}\n${footer}`
    const streamBytes = Buffer.byteLength(fullStream, 'latin1')
    const contentId = addObj(`<< /Length ${streamBytes} >>\nstream\n${fullStream}\nendstream`)
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    )
    pageIds.push(pageId)
  })

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')]
  const offsets: number[] = [0]
  let currentOffset = chunks[0].length

  objects.forEach((body, idx) => {
    offsets.push(currentOffset)
    const objStr = `${idx + 1} 0 obj\n${body}\nendobj\n`
    const buf = Buffer.from(objStr, 'latin1')
    chunks.push(buf)
    currentOffset += buf.length
  })

  const xrefOffset = currentOffset
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`]
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'))

  return Buffer.concat(chunks)
}
