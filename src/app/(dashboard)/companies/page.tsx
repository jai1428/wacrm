'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, ExternalLink, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { GatedButton } from '@/components/ui/gated-button';
import { DISPOSITION_DOT, useDispositions } from '@/components/leads/lead-panel';
import { clearCompanyCache } from '@/components/companies/use-companies';
import { CustomFieldsForm } from '@/components/custom-fields/custom-fields-form';
import { useFieldDefs } from '@/components/custom-fields/use-field-defs';
import { checkAll, defaultValues } from '@/lib/custom-fields/field-types';
import { loadCustomValues, saveCustomValues } from '@/lib/custom-fields/values';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import type { Company, Contact } from '@/types';

interface CompanyRow extends Company {
  contacts: { count: number }[];
}

type CompanyDraft = Pick<Company, 'name' | 'website' | 'industry' | 'size' | 'city' | 'notes'>;

const EMPTY: CompanyDraft = { name: '', website: '', industry: '', size: '', city: '', notes: '' };
const SIZES = ['1-10', '11-50', '51-200', '201-1000', '1000+'];

function websiteHref(raw: string | null): string | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    return new URL(url).toString();
  } catch {
    return null;
  }
}

export default function CompaniesPage() {
  const { accountId } = useAuth();
  const canEdit = useCan('send-messages');
  const canDelete = useCan('edit-settings');
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CompanyRow | 'new' | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    const { data, error } = await createClient()
      .from('companies')
      .select('*, contacts(count)')
      .eq('account_id', accountId)
      .order('name')
      .limit(1000);
    if (error) {
      toast.error("Couldn't load companies.");
      setRows([]);
      return;
    }
    const list = (data ?? []) as CompanyRow[];
    setRows(list);
    const openId = new URLSearchParams(window.location.search).get('open');
    if (openId) {
      const hit = list.find((c) => c.id === openId);
      if (hit) setSelected(hit);
      window.history.replaceState(null, '', '/companies');
    }
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once the workspace is known
    load();
  }, [load]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!rows) return null;
    if (!term) return rows;
    return rows.filter((r) =>
      [r.name, r.industry, r.city, r.website].some((v) => (v ?? '').toLowerCase().includes(term)),
    );
  }, [rows, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Companies</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Contacts join a company automatically from their Company field.
            {rows ? ` ${rows.length} ${rows.length === 1 ? 'company' : 'companies'}.` : ''}
          </p>
        </div>
        <GatedButton
          canAct={canEdit}
          gateReason="add companies"
          onClick={() => setSelected('new')}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="size-4" />
          Add company
        </GatedButton>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, industry, city or website"
          aria-label="Search companies"
          className="border-border bg-card pl-8"
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="text-muted-foreground">Company</TableHead>
              <TableHead className="hidden text-muted-foreground md:table-cell">Industry</TableHead>
              <TableHead className="hidden text-muted-foreground md:table-cell">City</TableHead>
              <TableHead className="hidden text-muted-foreground lg:table-cell">Size</TableHead>
              <TableHead className="text-right text-muted-foreground">Contacts</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible === null ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center">
                  <Loader2 className="mx-auto size-5 animate-spin text-primary" />
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-12 text-center">
                  <Building2 className="mx-auto mb-2 size-8 text-muted-foreground/60" />
                  <p className="text-sm text-foreground">
                    {rows && rows.length > 0 ? 'No companies match your search.' : 'No companies yet.'}
                  </p>
                  {rows && rows.length === 0 && (
                    <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                      Fill in the Company field on a contact (or in an import file) and the company appears here. You can also add one yourself.
                    </p>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((c) => (
                <TableRow key={c.id} onClick={() => setSelected(c)} className="cursor-pointer border-border hover:bg-muted/50">
                  <TableCell className="font-medium text-foreground">{c.name}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{c.industry || '-'}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{c.city || '-'}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{c.size || '-'}</TableCell>
                  <TableCell className="text-right tabular-nums text-foreground">{c.contacts?.[0]?.count ?? 0}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <CompanySheet
        company={selected}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setSelected(null)}
        onChanged={() => {
          clearCompanyCache();
          load();
        }}
      />
    </div>
  );
}

function CompanySheet({
  company,
  canEdit,
  canDelete,
  onClose,
  onChanged,
}: {
  company: CompanyRow | 'new' | null;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { accountId, user } = useAuth();
  const dispositions = useDispositions();
  const isNew = company === 'new';
  const existing = company && company !== 'new' ? company : null;
  const [draft, setDraft] = useState<CompanyDraft>(EMPTY);
  const [contacts, setContacts] = useState<Pick<Contact, 'id' | 'name' | 'phone' | 'disposition_id'>[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fieldDefs = useFieldDefs('company');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the form when another company opens
    setDraft(existing ? { name: existing.name, website: existing.website ?? '', industry: existing.industry ?? '', size: existing.size ?? '', city: existing.city ?? '', notes: existing.notes ?? '' } : EMPTY);
    setConfirmDelete(false);
    setContacts(null);
    setFieldErrors({});
    setFieldValues({});
    if (!existing) return;
    let cancelled = false;
    loadCustomValues(createClient(), 'company', existing.id)
      .then((v) => {
        if (!cancelled) setFieldValues(v);
      })
      .catch(() => undefined);
    createClient()
      .from('contacts')
      .select('id, name, phone, disposition_id')
      .eq('company_id', existing.id)
      .order('name')
      .limit(50)
      .then(({ data }) => {
        if (!cancelled) setContacts(data ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [existing]);

  // A new company starts with each field's default.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fills defaults when the add form opens
    if (company === 'new' && fieldDefs) setFieldValues(defaultValues(fieldDefs));
  }, [company, fieldDefs]);

  const set = (k: keyof CompanyDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setDraft((d) => ({ ...d, [k]: e.target.value }));

  async function save() {
    if (!accountId || !draft.name.trim()) return;
    const defs = fieldDefs ?? [];
    const toCheck: Record<string, string> = {};
    for (const f of defs) toCheck[f.id] = fieldValues[f.id] ?? '';
    const checked = checkAll(defs, toCheck);
    setFieldErrors(checked.errors);
    if (Object.keys(checked.errors).length > 0) {
      toast.error('Please fill in the required details.');
      return;
    }
    setSaving(true);
    const clean = (v: string | null) => (v ?? '').trim() || null;
    const fields = {
      name: draft.name.trim(),
      website: clean(draft.website),
      industry: clean(draft.industry),
      size: clean(draft.size),
      city: clean(draft.city),
      notes: clean(draft.notes),
    };
    const db = createClient();
    const res = existing
      ? await db.from('companies').update(fields).eq('id', existing.id).select('id').single()
      : await db.from('companies').insert({ ...fields, account_id: accountId, created_by: user?.id ?? null }).select('id').single();
    const error = res.error;
    if (error || !res.data) {
      setSaving(false);
      toast.error(error?.code === '23505' ? 'A company with this name already exists.' : "Couldn't save the company.");
      return;
    }
    if (defs.length > 0) {
      try {
        await saveCustomValues(db, 'company', res.data.id, checked.values);
      } catch {
        toast.error("The company was saved, but its custom details weren't.");
      }
    }
    setSaving(false);
    toast.success(existing ? 'Company saved' : 'Company added');
    onChanged();
    onClose();
  }

  async function remove() {
    if (!existing) return;
    const { error } = await createClient().from('companies').delete().eq('id', existing.id);
    if (error) {
      toast.error("Couldn't delete the company.");
      return;
    }
    toast.success('Company deleted');
    onChanged();
    onClose();
  }

  const href = websiteHref(draft.website);
  const count = existing?.contacts?.[0]?.count ?? 0;

  return (
    <Sheet open={company !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full border-border bg-popover p-0 text-popover-foreground sm:max-w-md">
        <div className="flex h-full flex-col">
          <SheetHeader className="border-b border-border/50 p-4">
            <SheetTitle className="text-foreground">{isNew ? 'Add company' : existing?.name}</SheetTitle>
            <SheetDescription className="text-muted-foreground">
              {isNew ? 'Contacts whose Company field matches this name join it automatically.' : `${count} ${count === 1 ? 'contact' : 'contacts'}`}
            </SheetDescription>
          </SheetHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            className="flex-1 space-y-4 overflow-y-auto p-4"
          >
            <fieldset disabled={!canEdit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="co-name">Name</Label>
                <Input id="co-name" value={draft.name} onChange={set('name')} maxLength={120} required />
                {existing && <p className="text-xs text-muted-foreground">Renaming also updates the Company field on its contacts.</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="co-web">Website</Label>
                <div className="flex gap-2">
                  <Input id="co-web" value={draft.website ?? ''} onChange={set('website')} maxLength={300} placeholder="example.com" />
                  {href && (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Open website"
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <ExternalLink className="size-4" />
                    </a>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="co-ind">Industry</Label>
                  <Input id="co-ind" value={draft.industry ?? ''} onChange={set('industry')} maxLength={80} placeholder="Real estate" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="co-city">City</Label>
                  <Input id="co-city" value={draft.city ?? ''} onChange={set('city')} maxLength={80} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="co-size">Employees</Label>
                <select
                  id="co-size"
                  value={draft.size ?? ''}
                  onChange={set('size')}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
                >
                  <option value="">Not set</option>
                  {SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="co-notes">Notes</Label>
                <Textarea id="co-notes" value={draft.notes ?? ''} onChange={set('notes')} maxLength={2000} rows={3} />
              </div>
              {fieldDefs && fieldDefs.length > 0 && (
                <div className="rounded-lg border border-border p-3">
                  <CustomFieldsForm
                    fields={fieldDefs}
                    values={fieldValues}
                    errors={fieldErrors}
                    idPrefix="co-cf"
                    compact
                    disabled={!canEdit}
                    onChange={(id, v) => {
                      setFieldValues((prev) => ({ ...prev, [id]: v }));
                      setFieldErrors((prev) => {
                        if (!prev[id]) return prev;
                        const next = { ...prev };
                        delete next[id];
                        return next;
                      });
                    }}
                  />
                </div>
              )}
            </fieldset>

            {canEdit && (
              <div className="flex items-center gap-2">
                <Button type="submit" disabled={!draft.name.trim() || saving}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  {isNew ? 'Add company' : 'Save changes'}
                </Button>
                <Button type="button" variant="outline" className="border-border" onClick={onClose}>
                  Cancel
                </Button>
              </div>
            )}

            {existing && (
              <div className="space-y-2 border-t border-border pt-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-foreground">Contacts</p>
                  {count > 0 && (
                    <Link href={`/contacts?company=${existing.id}`} className="text-xs text-primary hover:underline">
                      Open in Contacts
                    </Link>
                  )}
                </div>
                {contacts === null ? (
                  <Loader2 className="size-4 animate-spin text-primary" />
                ) : contacts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No contacts yet.</p>
                ) : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {contacts.map((ct) => {
                      const d = dispositions?.find((x) => x.id === ct.disposition_id);
                      return (
                        <li key={ct.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                          <span className="min-w-0 truncate text-foreground">{ct.name || ct.phone}</span>
                          {d ? (
                            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                              <span className={`size-2 rounded-full ${DISPOSITION_DOT[d.color] ?? 'bg-neutral-400'}`} />
                              {d.label}
                            </span>
                          ) : (
                            <span className="shrink-0 text-xs text-muted-foreground">{ct.phone}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {count > 50 && <p className="text-xs text-muted-foreground">Showing the first 50.</p>}
              </div>
            )}

            {existing && canDelete && (
              <div className="border-t border-border pt-4">
                {confirmDelete ? (
                  <div className="space-y-2">
                    <p className="text-sm text-foreground">
                      Delete {existing.name}? Its contacts stay, with the Company field cleared.
                    </p>
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" className="border-border" onClick={() => setConfirmDelete(false)}>
                        Keep it
                      </Button>
                      <Button type="button" className="bg-red-600 text-white hover:bg-red-700" onClick={remove}>
                        Delete company
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button type="button" variant="ghost" className="text-red-600 hover:text-red-700" onClick={() => setConfirmDelete(true)}>
                    <Trash2 className="size-4" />
                    Delete company
                  </Button>
                )}
              </div>
            )}
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
