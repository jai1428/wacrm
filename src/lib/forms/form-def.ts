/**
 * WhatsApp Forms (roadmap #24): a form built in Metawox is published to
 * Meta as a one-screen WhatsApp Flow. The customer fills it in inside
 * WhatsApp and the answers come back on the webhook as an `nfm_reply`.
 */

export const FORM_FIELD_TYPES = [
  { type: 'text', label: 'Short text', hint: 'Name, city, reference number' },
  { type: 'textarea', label: 'Long text', hint: 'Requirements or remarks' },
  { type: 'email', label: 'Email', hint: 'Checked by WhatsApp' },
  { type: 'phone', label: 'Phone', hint: 'Alternate number' },
  { type: 'number', label: 'Number', hint: 'Budget, family size, quantity' },
  { type: 'date', label: 'Date', hint: 'Visit, appointment or birthday' },
  { type: 'dropdown', label: 'Dropdown', hint: 'Pick one from a long list' },
  { type: 'choice', label: 'Single choice', hint: 'Pick one of a few' },
  { type: 'checkboxes', label: 'Checkboxes', hint: 'Pick several' },
  { type: 'opt_in', label: 'Consent tick', hint: 'I agree to be contacted' },
] as const;

export type FormFieldType = (typeof FORM_FIELD_TYPES)[number]['type'];

export const FORM_CATEGORIES = [
  { id: 'LEAD_GENERATION', label: 'Lead form' },
  { id: 'APPOINTMENT_BOOKING', label: 'Booking' },
  { id: 'CONTACT_US', label: 'Contact us' },
  { id: 'CUSTOMER_SUPPORT', label: 'Support request' },
  { id: 'SURVEY', label: 'Survey or feedback' },
  { id: 'OTHER', label: 'Other' },
] as const;

export type FormCategory = (typeof FORM_CATEGORIES)[number]['id'];

/** Where an answer is saved on the contact: its name, email, or one of the workspace's custom fields. */
export type FormTarget = 'name' | 'email' | `custom:${string}` | null;

export interface FormField {
  /** Stable key, also the Flow JSON field name (letters, digits, underscore). */
  key: string;
  type: FormFieldType;
  label: string;
  required: boolean;
  helper?: string;
  options?: string[];
  target?: FormTarget;
}

export interface FormDef {
  title: string;
  intro: string;
  submit_label: string;
  fields: FormField[];
}

/** Meta's limits for Flow JSON 7.x, kept a little under where they're unclear. */
export const LIMITS = {
  title: 30,
  intro: 1000,
  submit: 30,
  fields: 15,
  helper: 80,
  option: 30,
  label: { text: 20, textarea: 20, email: 20, phone: 20, number: 20, date: 40, dropdown: 30, choice: 30, checkboxes: 30, opt_in: 120 },
  options: { dropdown: 200, choice: 20, checkboxes: 20 },
  messageBody: 1024,
  buttonLabel: 20,
} as const;

export const hasOptions = (t: FormFieldType) => t === 'dropdown' || t === 'choice' || t === 'checkboxes';

const KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** A new key that isn't used yet: q1, q2, … */
export function nextFieldKey(fields: Pick<FormField, 'key'>[]): string {
  const used = new Set(fields.map((f) => f.key));
  let n = fields.length + 1;
  while (used.has(`q${n}`)) n++;
  return `q${n}`;
}

const trimList = (xs: string[] | undefined) => (xs ?? []).map((x) => x.trim()).filter(Boolean);

/** Problems that would stop Meta accepting the form, in plain words. Empty when it's ready. */
export function validateForm(def: FormDef): string[] {
  const errors: string[] = [];
  const title = def.title.trim();
  if (!title) errors.push('Add a title.');
  else if (title.length > LIMITS.title) errors.push(`Keep the title to ${LIMITS.title} characters.`);
  if (def.intro.trim().length > LIMITS.intro) errors.push(`Keep the intro to ${LIMITS.intro} characters.`);
  const submit = def.submit_label.trim();
  if (!submit) errors.push('Add a label for the submit button.');
  else if (submit.length > LIMITS.submit) errors.push(`Keep the submit button to ${LIMITS.submit} characters.`);
  if (def.fields.length === 0) errors.push('Add at least one question.');
  if (def.fields.length > LIMITS.fields) errors.push(`A form can have up to ${LIMITS.fields} questions.`);

  const keys = new Set<string>();
  def.fields.forEach((f, i) => {
    const name = f.label.trim() || `Question ${i + 1}`;
    if (!KEY.test(f.key) || keys.has(f.key)) errors.push(`${name}: internal name is invalid.`);
    keys.add(f.key);
    if (!f.label.trim()) errors.push(`Question ${i + 1}: add a label.`);
    else if (f.label.trim().length > LIMITS.label[f.type]) {
      errors.push(`${name}: WhatsApp allows ${LIMITS.label[f.type]} characters for this label.`);
    }
    if ((f.helper ?? '').trim().length > LIMITS.helper) errors.push(`${name}: keep the hint to ${LIMITS.helper} characters.`);
    if (hasOptions(f.type)) {
      const opts = trimList(f.options);
      const max = LIMITS.options[f.type as 'dropdown' | 'choice' | 'checkboxes'];
      if (opts.length === 0) errors.push(`${name}: add at least one option.`);
      if (opts.length > max) errors.push(`${name}: up to ${max} options.`);
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) errors.push(`${name}: options must be different.`);
      if (opts.some((o) => o.length > LIMITS.option)) errors.push(`${name}: keep each option to ${LIMITS.option} characters.`);
    }
  });
  return errors;
}

function inputComponent(f: FormField): Record<string, unknown> {
  const base: Record<string, unknown> = { name: f.key, label: f.label.trim(), required: f.required };
  const helper = f.helper?.trim();
  const withHelper = (c: Record<string, unknown>) => (helper ? { ...c, 'helper-text': helper } : c);
  const items = trimList(f.options).map((title, i) => ({ id: `o${i}`, title }));
  switch (f.type) {
    case 'text':
      return withHelper({ type: 'TextInput', 'input-type': 'text', ...base });
    case 'email':
      return withHelper({ type: 'TextInput', 'input-type': 'email', ...base });
    case 'phone':
      return withHelper({ type: 'TextInput', 'input-type': 'phone', ...base });
    case 'number':
      return withHelper({ type: 'TextInput', 'input-type': 'number', ...base });
    case 'textarea':
      return withHelper({ type: 'TextArea', ...base });
    case 'date':
      return withHelper({ type: 'DatePicker', ...base });
    case 'dropdown':
      return { type: 'Dropdown', ...base, 'data-source': items };
    case 'choice':
      return { type: 'RadioButtonsGroup', ...base, 'data-source': items };
    case 'checkboxes':
      return { type: 'CheckboxGroup', ...base, 'data-source': items };
    case 'opt_in':
      return { type: 'OptIn', ...base };
  }
}

export const FLOW_SCREEN = 'FORM';

/** The one-screen Flow JSON Meta publishes for this form. */
export function buildFlowJson(def: FormDef) {
  const children: Record<string, unknown>[] = [];
  const intro = def.intro.trim();
  if (intro) children.push({ type: 'TextBody', text: intro });
  for (const f of def.fields) children.push(inputComponent(f));
  children.push({
    type: 'Footer',
    label: def.submit_label.trim(),
    'on-click-action': {
      name: 'complete',
      payload: Object.fromEntries(def.fields.map((f) => [f.key, `\${form.${f.key}}`])),
    },
  });
  return {
    version: '7.3',
    screens: [
      {
        id: FLOW_SCREEN,
        title: def.title.trim(),
        terminal: true,
        success: true,
        layout: { type: 'SingleColumnLayout', children },
      },
    ],
  };
}

export interface FormAnswer {
  key: string;
  label: string;
  /** Readable answer: option titles, "Yes"/"No", a date as YYYY-MM-DD. */
  text: string;
  /** For checkboxes: the chosen option titles. */
  list?: string[];
  target: FormTarget;
}

function asDate(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // Older Flow versions send a millisecond timestamp.
  if (/^\d{10,}$/.test(s)) {
    const d = new Date(Number(s));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return s;
}

/** Reads Meta's `response_json` for a form, using the fields it was sent with. */
export function parseFormResponse(
  responseJson: string,
  fields: FormField[],
): { token: string | null; answers: FormAnswer[] } | null {
  let data: Record<string, unknown>;
  try {
    const parsed = JSON.parse(responseJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    data = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const token = typeof data.flow_token === 'string' ? data.flow_token : null;
  const answers: FormAnswer[] = [];
  for (const f of fields) {
    const raw = data[f.key];
    if (raw === undefined || raw === null || raw === '') continue;
    const opts = trimList(f.options);
    const title = (id: unknown) => {
      const m = /^o(\d+)$/.exec(String(id));
      return m && opts[Number(m[1])] !== undefined ? opts[Number(m[1])] : String(id);
    };
    let text: string;
    let list: string[] | undefined;
    switch (f.type) {
      case 'dropdown':
      case 'choice':
        text = title(raw);
        break;
      case 'checkboxes':
        list = (Array.isArray(raw) ? raw : [raw]).map(title);
        text = list.join(', ');
        break;
      case 'opt_in':
        text = raw === true || raw === 'true' ? 'Yes' : 'No';
        break;
      case 'date':
        text = asDate(raw);
        break;
      default:
        text = String(raw).trim().slice(0, 4000);
    }
    if (!text) continue;
    answers.push({ key: f.key, label: f.label, text, list, target: f.target ?? null });
  }
  return { token, answers };
}

/** The value to save into a custom field of `fieldType`, before checkFieldValue. */
export function answerForField(a: FormAnswer, fieldType: string): string {
  if (fieldType === 'multiselect') return JSON.stringify(a.list ?? [a.text]);
  if (fieldType === 'boolean') return a.text === 'Yes' ? 'true' : a.text === 'No' ? 'false' : a.text;
  return a.text;
}

/** A fresh form with a sensible start: name, email and a consent tick. */
export function starterForm(): FormDef {
  return {
    title: 'Tell us about you',
    intro: 'Takes less than a minute. We will get back to you on WhatsApp.',
    submit_label: 'Submit',
    fields: [
      { key: 'q1', type: 'text', label: 'Your name', required: true, target: 'name' },
      { key: 'q2', type: 'email', label: 'Email', required: false, target: 'email' },
    ],
  };
}
