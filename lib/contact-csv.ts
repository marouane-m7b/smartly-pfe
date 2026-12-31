import { createHash } from 'node:crypto'
import { parse, type InfoRecord } from 'csv-parse/sync'
import type { Db } from 'mongodb'
import { contactErrors, contactSources, createContact, eventSource, readContactForm } from './contacts'

export const maxContactCsvBytes = 256 * 1024
const maxContactRows = 2000
const expectedHeader = ['nom', 'email', 'telephone', 'source', 'evenement']
const formFields = ['name', 'email', 'phone', 'source', 'event']
const formulaPrefix = /^[=+@-]/
const formulaMessage = 'Valeur refusée car elle ressemble à une formule de tableur.'

type CsvRecord = { record: string[]; info: InfoRecord }
type ImportStatus = 'created' | 'skipped' | 'rejected'
type ImportRow = { line: number; status: ImportStatus; reason: string }

export type ContactImportReport = {
  counts: Record<ImportStatus, number>
  rows: ImportRow[]
}

function normalized(value: string) {
  return value.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function parseCsv(text: string): { records: CsvRecord[] } | { error: string } {
  let records: CsvRecord[]
  try {
    records = parse(text, {
      bom: true, info: true, trim: true, skip_empty_lines: true,
      relax_column_count: true, max_record_size: maxContactCsvBytes,
    }) as unknown as CsvRecord[]
  } catch {
    return { error: 'Le fichier CSV est illisible. Vérifiez les guillemets et le séparateur.' }
  }

  const [header, ...rows] = records
  if (header?.record.length !== expectedHeader.length
      || expectedHeader.some((name, index) => normalized(header.record[index]) !== name)) {
    return { error: 'Utilisez les colonnes nom, email, telephone, source et evenement dans cet ordre.' }
  }
  if (rows.length === 0) return { error: 'Le fichier ne contient aucun contact.' }
  if (rows.length > maxContactRows) return { error: 'Le fichier dépasse 2 000 contacts.' }
  return { records: rows }
}

function validateRow(record: string[]) {
  if (record.length !== formFields.length) {
    return { error: 'La ligne doit contenir cinq colonnes.' }
  }

  const [name, email, phone, rawSource, event] = record.map((value) => value.trim())
  const unsafePhone = formulaPrefix.test(phone) && !/^\+[\d .()-]+$/.test(phone)
  if ([name, email, rawSource, event].some((value) => formulaPrefix.test(value)) || unsafePhone) {
    return { error: formulaMessage }
  }

  const sourceKey = normalized(rawSource)
  const source = sourceKey === 'salon'
    ? eventSource
    : contactSources.find((choice) => normalized(choice) === sourceKey) ?? rawSource
  const form = new FormData()
  for (const [index, value] of [name, email, phone, source, event].entries()) {
    form.set(formFields[index], value)
  }
  const input = readContactForm(form)
  return 'error' in input ? { error: contactErrors[input.error] } : input
}

export async function importContacts(
  db: Db,
  organizationId: string,
  text: string,
): Promise<{ report: ContactImportReport } | { error: string }> {
  const input = parseCsv(text)
  if ('error' in input) return input

  const report: ContactImportReport = { counts: { created: 0, skipped: 0, rejected: 0 }, rows: [] }
  for (const { record, info } of input.records) {
    const line = info.lines
    const contact = validateRow(record)
    if ('error' in contact) {
      report.rows.push({ line, status: 'rejected', reason: contact.error })
      report.counts.rejected++
      continue
    }

    const fields = contact.fields
    const fingerprint = fields.email ? undefined : createHash('sha256')
      .update(JSON.stringify([fields.name, fields.phone, fields.source, fields.event]))
      .digest('hex')
    const result = await createContact(db, organizationId, fields, fingerprint)
    if (result === 'created') {
      report.rows.push({ line, status: 'created', reason: 'Contact enregistré.' })
      report.counts.created++
    } else {
      const reason = fields.email ? contactErrors.duplicate : 'Ce contact sans e-mail a déjà été importé.'
      report.rows.push({ line, status: 'skipped', reason })
      report.counts.skipped++
    }
  }
  return { report }
}
