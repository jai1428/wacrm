import type { SupabaseClient } from '@supabase/supabase-js'

import type { FormDef } from './form-def'

export interface FormRow {
  id: string
  account_id: string
  name: string
  category: string
  definition: FormDef
  message_body: string
  button_label: string
  on_submit_tag_id: string | null
  on_submit_disposition_id: string | null
  thank_you_text: string | null
  status: 'draft' | 'published' | 'error'
  meta_flow_id: string | null
  published_definition: FormDef | null
  published_at: string | null
  last_error: string | null
  archived: boolean
  created_at: string
  updated_at: string
}

export const FORM_COLUMNS =
  'id, account_id, name, category, definition, message_body, button_label, on_submit_tag_id, on_submit_disposition_id, thank_you_text, status, meta_flow_id, published_definition, published_at, last_error, archived, created_at, updated_at'

export async function loadForm(db: SupabaseClient, accountId: string, formId: string): Promise<FormRow | null> {
  const { data } = await db.from('wa_forms').select(FORM_COLUMNS).eq('id', formId).eq('account_id', accountId).maybeSingle()
  return (data as FormRow | null) ?? null
}

/** True when the saved form differs from what Meta has. */
export function hasUnpublishedChanges(form: Pick<FormRow, 'definition' | 'published_definition'>): boolean {
  if (!form.published_definition) return true
  return JSON.stringify(form.definition) !== JSON.stringify(form.published_definition)
}
