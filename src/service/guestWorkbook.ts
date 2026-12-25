import { strToU8, unzipSync, zipSync } from 'fflate'

type Guest = { name: string; mobile: string; room: string }
type SheetRow = { row: number; cells: (string | null)[] }
const headers = ['Name', 'Phone Number', 'Room Number']
const maxBytes = 4 * 1024 * 1024
const invalid = 'Could not read this workbook. Save the guest list as a new .xlsx file.'
class SheetError extends Error {}

function elements(node: Document | Element, name: string) {
  return Array.from(node.getElementsByTagNameNS('*', name))
}

function xml(bytes: Uint8Array) {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (/<!DOCTYPE/i.test(source)) throw new SheetError(invalid)
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (elements(doc, 'parsererror').length) throw new SheetError(invalid)
  return doc
}

function richText(node: Element) {
  return elements(node, 't').map(t => t.textContent).join('')
}

// Read only the internal workbook metadata, strings and first worksheet.
// Excel may reorder sheets without renaming their underlying XML files.
function* excelRows(bytes: Uint8Array): Generator<SheetRow> {
  let remaining = 2 * maxBytes
  function parts(...paths: string[]) {
    let count = 0
    const seen = new Set<string>()
    return unzipSync(bytes, {
      filter({ name, size, originalSize }) {
        if (++count > 512) throw new SheetError('Too many files in this workbook. Copy the guest list to a new file.')
        if (!paths.includes(name)) return false
        if (seen.has(name)) throw new SheetError(invalid)
        seen.add(name)
        remaining -= Math.max(size, originalSize)
        if (remaining < 0) throw new SheetError('This sheet is too large. Copy just the guest columns into the template.')
        return true
      },
    })
  }
  const meta = parts('xl/workbook.xml', 'xl/_rels/workbook.xml.rels')
  const sheet = elements(xml(meta['xl/workbook.xml']), 'sheet')[0]
  const id = Array.from(sheet.attributes).find(a => a.localName === 'id')?.value
  const rel = elements(xml(meta['xl/_rels/workbook.xml.rels']), 'Relationship')
    .find(r => r.getAttribute('Id') === id)
  const path = rel?.getAttribute('Target')?.replace(/^\/?xl\//, '') ?? ''
  if (rel?.getAttribute('TargetMode') === 'External' || !/^worksheets\/[\w.-]+\.xml$/.test(path))
    throw new SheetError('Put the guest list on the first worksheet.')
  const files = parts('xl/' + path, 'xl/sharedStrings.xml')
  const strings = files['xl/sharedStrings.xml']
    ? elements(xml(files['xl/sharedStrings.xml']), 'si').map(richText)
    : []
  const rows = elements(xml(files['xl/' + path]), 'row')
  let previous = 0
  for (const record of rows) {
    const row = Number(record.getAttribute('r') ?? previous + 1)
    if (!Number.isInteger(row) || row <= previous || row > 1048576) throw new SheetError(invalid)
    previous = row
    const cells: SheetRow['cells'] = []
    for (const cell of elements(record, 'c')) {
      const ref = cell.getAttribute('r')
      let column = cells.length
      if (ref) {
        const match = /^([A-Z]{1,3})(\d+)$/.exec(ref)
        if (!match || Number(match[2]) !== row) throw new SheetError(invalid)
        column = 0
        for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64
        column--
      }
      if (column >= 16384 || column in cells) throw new SheetError(invalid)
      const type = cell.getAttribute('t') ?? 'n'
      let value = elements(cell, 'v')[0]?.textContent ?? ''
      if (elements(cell, 'f').length || type === 'e' || type === 'b') {
        // Never use formula results to identify guests. Ignore unrelated columns.
        cells[column] = null
        continue
      }
      if (type === 'inlineStr') value = richText(cell)
      else if (type === 's') {
        if (!/^\d+$/.test(value) || strings[Number(value)] === undefined) throw new SheetError(invalid)
        value = strings[Number(value)]
      } else if (type === 'n' && value && !/^\d+$/.test(value)) {
        const number = Number(value)
        if (!Number.isSafeInteger(number) || number < 0) {
          cells[column] = null
          continue
        }
        value = String(number)
      }
      cells[column] = value
    }
    yield { row, cells }
  }
}

// Comma-delimited UTF-8, including Excel's quoted commas and doubled quotes.
function* csvRows(text: string): Generator<SheetRow> {
  let cells: string[] = []
  let row = 1
  let line = 1
  let value = ''
  let quoted = false
  let closed = false
  for (const c of text.replace(/\r\n?/g, '\n') + '\n') {
    if (c === '\n') line++
    if (c === '"') {
      if (closed) value += '"'
      else if (!quoted && value) throw new SheetError(`Check the quotes in CSV row ${row}.`)
      closed = quoted
      quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n')) {
      cells.push(value)
      value = ''
      closed = false
      if (c === '\n') {
        yield { row, cells }
        cells = []
        row = line
      }
    } else {
      if (closed) throw new SheetError(`Check the quotes in CSV row ${row}.`)
      value += c
    }
  }
  if (quoted) throw new SheetError(`Check the quotes in CSV row ${row}.`)
}

export type GuestColumns = Record<keyof Guest, number>
export type GuestLayout = {
  roomsOnly?: boolean
  others?: Omit<GuestColumns, 'room'>[]
  repeatRoom?: boolean
}
const fields = ['name', 'mobile', 'room'] as const

function letter(index: number) {
  let label = ''
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26))
    label = String.fromCharCode(65 + (n - 1) % 26) + label
  return label
}

function prepareSheet(rows: Generator<SheetRow>) {
  let header: SheetRow | undefined
  const records: SheetRow[] = []
  for (const record of rows) {
    if (!record.cells.some(value => value === null || value.trim())) continue
    if (!header) {
      header = record
      continue
    }
    if (records.length >= 500) throw new SheetError('Import up to 500 guests at a time.')
    records.push(record)
  }
  if (!header || !records.length) throw new SheetError('Add guest details below the column headers on the first sheet.')
  const columns = header.cells.flatMap((cell, index) => {
    const title = cell?.trim()
    return title ? [{ title, index, label: letter(index) + ' · ' + title }] : []
  })
  if (columns.length < 2) throw new SheetError('Give each column a heading on the first row.')
  // Only preselect the exact, unique headings from the supplied template.
  // A missing Room Number requires an explicit choice to ignore that field.
  const suggested: GuestColumns = { name: -1, mobile: -1, room: -1 }
  fields.forEach((field, i) => {
    const found = columns.filter(c => c.title === headers[i])
    if (found.length === 1) suggested[field] = found[0].index
  })

  // Keep the source values in memory for remapping. Only the three selected
  // fields can be returned to the caller and sent for a confirmed import.
  function read(mapping: GuestColumns, { roomsOnly, others = [], repeatRoom }: GuestLayout = {}) {
    const people = [mapping, ...others]
    const selected = people.flatMap(person => roomsOnly ? [person.name] : [person.name, person.mobile])
    const roomRequired = roomsOnly || repeatRoom || others.length > 0
    if (roomRequired || mapping.room !== -2) selected.push(mapping.room)
    if (selected.some(index => !columns.some(c => c.index === index)))
      throw new SheetError(roomRequired ? 'Choose a column for each field.' :
        'Choose a column for each field or select “No room column”.')
    if (new Set(selected).size !== selected.length)
      throw new SheetError('Use a different column for each field.')
    const guests: (Guest & { row: number })[] = []
    let priorRoom = '', priorRow = 0
    for (const { row, cells } of records) {
      const field = (index: number) => {
        const cell = cells[index]
        if (cell === null || cell?.trimStart().startsWith('='))
          throw new SheetError(`Row ${row} needs plain text or whole numbers. Paste values instead of formulas.`)
        return cell?.trim() ?? ''
      }
      const explicit = field(mapping.room)
      // Carry down only by request. A separator breaks the association so
      // names after a blank line never silently join the preceding room.
      const room = explicit || (repeatRoom && row === priorRow + 1 ? priorRoom : '')
      const start = guests.length
      for (const person of people) {
        const name = field(person.name)
        const mobile = roomsOnly ? '' : field(person.mobile)
        if (!name && !mobile) continue
        if (guests.length >= 500) throw new SheetError('Import up to 500 guests at a time.')
        if (repeatRoom && !room) throw new SheetError(`Enter the room for the group starting on row ${row}.`)
        guests.push({ row, name, mobile, room })
      }
      if (explicit && start === guests.length && !repeatRoom)
        throw new SheetError(`Row ${row} has a room with no guests. Check the selected columns.`)
      priorRow = row
      priorRoom = explicit || (start !== guests.length ? room : '')
    }
    if (!guests.length) throw new SheetError('No guests found in those columns. Check the mapping.')
    return guests
  }
  return { columns, suggested, read, headerRow: header.row }
}

export async function readGuestSheet(file: File) {
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw new SheetError('Choose an .xlsx or .csv file.')
  if (file.size > maxBytes) throw new SheetError('Choose a file up to 4 MB.')
  try {
    const bytes = await file.arrayBuffer()
    return prepareSheet(/\.csv$/i.test(file.name)
      ? csvRows(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      : excelRows(new Uint8Array(bytes)))
  } catch (error) {
    if (error instanceof SheetError) throw error
    throw new SheetError(invalid)
  }
}

function escapeText(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Every value is an inline string, including numbers and formula-like names.
// The template columns use Excel's Text format to retain '+' and leading zeros.
export function guestWorkbook(guests: Guest[]): Blob {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  const rows = [headers, ...guests.map(g => [g.name, g.mobile, g.room])]
  const data = rows.map((values, i) => {
    const cells = values.map((v, j) =>
      `<c r="${'ABC'[j]}${i + 1}" s="${i ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${escapeText(v)}</t></is></c>`
    ).join('')
    return `<row r="${i + 1}">${cells}</row>`
  }).join('')
  const bytes = zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}.worksheet+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${mime}.styles+xml"/>
    </Types>`),
    '_rels/.rels': strToU8(`<Relationships xmlns="${pkg}">
      <Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/>
    </Relationships>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${ns}" xmlns:r="${rel}">
      <sheets><sheet name="Guests" sheetId="1" r:id="rId1"/></sheets>
    </workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${pkg}">
      <Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/>
    </Relationships>`),
    'xl/styles.xml': strToU8(`<styleSheet xmlns="${ns}">
      <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF183353"/></patternFill></fill></fills>
      <borders count="1"><border/></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="3">
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
        <xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>
      </cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${ns}">
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols><col min="1" max="1" width="32" style="1" customWidth="1"/><col min="2" max="3" width="23" style="1" customWidth="1"/></cols>
      <sheetData>${data}</sheetData>
    </worksheet>`),
  })
  return new Blob([bytes], { type: mime + '.sheet' })
}
