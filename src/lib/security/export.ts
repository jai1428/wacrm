import type { SupabaseClient } from '@supabase/supabase-js'
import { buildZip, toCsv, type ZipEntry } from './zip'
import { BRAND } from '@/lib/brand'

/**
 * Workspace data export (roadmap #38): one ZIP of CSV files that opens
 * in Excel or Google Sheets. Runs with the service role, always scoped
 * to one account_id.
 */

export const EXPORT_MAX_ROWS = 300_000
const PAGE = 1000
const HIDDEN = new Set(['user_id', 'account_id', 'avatar_url', 'search_vector', 'embedding'])

type Row = Record<string, unknown>
type Page = (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>

async function fetchAll(page: Page, max = EXPORT_MAX_ROWS): Promise<{ rows: Row[]; truncated: boolean }> {
  const rows: Row[] = []
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await page(from, Math.min(from + PAGE, max) - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return { rows, truncated: false }
  }
  return { rows, truncated: true }
}

function columnsOf(rows: Row[], first: string[] = []): string[] {
  const cols = new Set(first)
  for (const r of rows.slice(0, 200)) for (const k of Object.keys(r)) if (!HIDDEN.has(k)) cols.add(k)
  return [...cols]
}

export interface ExportResult {
  zip: Buffer
  counts: Record<string, number>
  truncated: string[]
}

export async function buildWorkspaceExport(db: SupabaseClient, accountId: string, accountName: string): Promise<ExportResult> {
  const counts: Record<string, number> = {}
  const truncated: string[] = []
  const entries: ZipEntry[] = []
  const note = (file: string, n: number, cut: boolean) => {
    counts[file] = n
    if (cut) truncated.push(file)
  }

  // Contacts, with their tags and custom field values as columns.
  const contacts = await fetchAll((a, b) => db.from('contacts').select('*').eq('account_id', accountId).order('created_at').range(a, b))
  const fields = await fetchAll((a, b) => db.from('custom_fields').select('id, field_name').eq('account_id', accountId).eq('entity', 'contact').order('position').range(a, b))
  const fieldName = new Map(fields.rows.map((f) => [f.id as string, String(f.field_name ?? f.id)]))
  const ids = contacts.rows.map((c) => c.id as string)
  const phoneOf = new Map(contacts.rows.map((c) => [c.id as string, c.phone as string]))

  const values = new Map<string, Row>()
  const tags = new Map<string, string[]>()
  const tagName = new Map<string, string>()
  const tagRows = await fetchAll((a, b) => db.from('tags').select('id, name').eq('account_id', accountId).range(a, b))
  for (const t of tagRows.rows) tagName.set(t.id as string, String(t.name))
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200)
    const cv = await fetchAll((a, b) => db.from('contact_custom_values').select('contact_id, custom_field_id, value').in('contact_id', chunk).range(a, b))
    for (const v of cv.rows) {
      const row = values.get(v.contact_id as string) ?? {}
      row[fieldName.get(v.custom_field_id as string) ?? String(v.custom_field_id)] = v.value
      values.set(v.contact_id as string, row)
    }
    const ct = await fetchAll((a, b) => db.from('contact_tags').select('contact_id, tag_id').in('contact_id', chunk).range(a, b))
    for (const t of ct.rows) {
      const list = tags.get(t.contact_id as string) ?? []
      list.push(tagName.get(t.tag_id as string) ?? '')
      tags.set(t.contact_id as string, list)
    }
  }
  const fieldCols = [...new Set(fields.rows.map((f) => fieldName.get(f.id as string)!))]
  const contactRows = contacts.rows.map((c) => ({
    ...c,
    tags: (tags.get(c.id as string) ?? []).filter(Boolean).join('; '),
    ...Object.fromEntries(Object.entries(values.get(c.id as string) ?? {}).map(([k, v]) => [`field: ${k}`, v])),
  }))
  const contactCols = [...columnsOf(contacts.rows, ['id', 'name', 'phone', 'email']), 'tags', ...fieldCols.map((f) => `field: ${f}`)]
  entries.push({ name: 'contacts.csv', data: toCsv(contactCols, contactRows) })
  note('contacts.csv', contactRows.length, contacts.truncated)

  // Messages, oldest first, with the contact's phone.
  const messages = await fetchAll((a, b) =>
    db
      .from('messages')
      .select('id, created_at, sender_type, content_type, content_text, media_url, template_name, status, conversation_id, conversations!inner(contact_id, account_id)')
      .eq('conversations.account_id', accountId)
      .order('created_at')
      .order('id')
      .range(a, b),
  )
  const messageRows = messages.rows.map((m) => {
    const conv = (m.conversations ?? {}) as Row
    const contactId = conv.contact_id as string | undefined
    return {
      created_at: m.created_at,
      contact_phone: contactId ? phoneOf.get(contactId) : '',
      contact_id: contactId,
      from: m.sender_type,
      type: m.content_type,
      text: m.content_text,
      media_url: m.media_url,
      template: m.template_name,
      status: m.status,
      conversation_id: m.conversation_id,
      id: m.id,
    }
  })
  entries.push({
    name: 'messages.csv',
    data: toCsv(['created_at', 'contact_phone', 'contact_id', 'from', 'type', 'text', 'media_url', 'template', 'status', 'conversation_id', 'id'], messageRows),
  })
  note('messages.csv', messageRows.length, messages.truncated)

  for (const [table, file] of [
    ['contact_notes', 'notes.csv'],
    ['companies', 'companies.csv'],
    ['deals', 'deals.csv'],
  ] as const) {
    const res = await fetchAll((a, b) => db.from(table).select('*').eq('account_id', accountId).order('created_at').range(a, b))
    entries.push({ name: file, data: toCsv(columnsOf(res.rows, ['id']), res.rows) })
    note(file, res.rows.length, res.truncated)
  }

  const readme = [
    `${BRAND.name} data export — ${accountName}`,
    `Made ${new Date().toISOString()}`,
    '',
    ...Object.entries(counts).map(([f, n]) => `${f}: ${n} rows${truncated.includes(f) ? ` (first ${EXPORT_MAX_ROWS} only)` : ''}`),
    '',
    'Times are in UTC. media_url links open only for signed-in members of the workspace.',
  ].join('\r\n')
  entries.unshift({ name: 'README.txt', data: readme })

  return { zip: buildZip(entries), counts, truncated }
}
