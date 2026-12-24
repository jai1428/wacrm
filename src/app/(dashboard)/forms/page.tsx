'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ClipboardList, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { FORM_CATEGORIES, starterForm } from '@/lib/forms/form-def';
import { hasUnpublishedChanges, type FormRow } from '@/lib/forms/load';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface Stats {
  form_id: string;
  sends: number;
  responses: number;
  last_response: string | null;
}

function statusOf(f: FormRow): { label: string; className: string } {
  if (f.status === 'published' && !hasUnpublishedChanges(f)) {
    return { label: 'Published', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' };
  }
  if (f.status === 'published') return { label: 'Changes not published', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' };
  if (f.status === 'error') return { label: 'Needs a fix', className: 'bg-red-500/10 text-red-700 dark:text-red-400' };
  return { label: 'Draft', className: 'bg-muted text-muted-foreground' };
}

export default function FormsPage() {
  const router = useRouter();
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const [forms, setForms] = useState<FormRow[] | null>(null);
  const [stats, setStats] = useState<Record<string, Stats>>({});
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    const db = createClient();
    db.from('wa_forms')
      .select('*')
      .eq('account_id', accountId)
      .eq('archived', false)
      .order('updated_at', { ascending: false })
      .then(({ data }) => setForms((data ?? []) as FormRow[]));
    db.rpc('wa_form_stats').then(({ data }) =>
      setStats(Object.fromEntries(((data ?? []) as Stats[]).map((s) => [s.form_id, s]))),
    );
  }, [accountId]);

  async function create() {
    if (!accountId) return;
    setCreating(true);
    const { data, error } = await createClient()
      .from('wa_forms')
      .insert({ account_id: accountId, name: 'New form', definition: starterForm() })
      .select('id')
      .single();
    setCreating(false);
    if (error || !data) {
      toast.error("Couldn't create the form. Please try again.");
      return;
    }
    router.push(`/forms/${data.id}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          icon={ClipboardList}
          title="Forms"
          description="Booking, lead and feedback forms customers fill in inside WhatsApp. Answers are saved to the contact."
        />
        {isAdmin && (
          <Button onClick={create} disabled={creating} className="shrink-0">
            {creating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            New form
          </Button>
        )}
      </div>

      {!forms ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
      ) : forms.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-14 text-center">
          <ClipboardList className="size-7 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium text-foreground">No forms yet</p>
          <p className="max-w-md text-xs text-muted-foreground">
            Make a form for site visits, demos, admissions or feedback. Publish it once, then send it from any chat. Customers fill it in
            without leaving WhatsApp.
          </p>
          {isAdmin && (
            <Button size="sm" className="mt-2" onClick={create} disabled={creating}>
              <Plus className="size-3.5" aria-hidden />
              Create your first form
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Form</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                <TableHead className="text-right">Responses</TableHead>
                <TableHead className="text-right">Last response</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {forms.map((f) => {
                const s = stats[f.id];
                const st = statusOf(f);
                return (
                  <TableRow key={f.id} className="cursor-pointer" onClick={() => router.push(`/forms/${f.id}`)}>
                    <TableCell>
                      <Link href={`/forms/${f.id}`} className="font-medium text-foreground hover:underline" onClick={(e) => e.stopPropagation()}>
                        {f.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {FORM_CATEGORIES.find((c) => c.id === f.category)?.label ?? 'Form'} · {f.definition.fields?.length ?? 0} questions
                      </p>
                    </TableCell>
                    <TableCell>
                      <span className={cn('rounded-full px-2 py-0.5 text-xs', st.className)}>{st.label}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s?.sends ?? 0}</TableCell>
                    <TableCell className="text-right tabular-nums">{s?.responses ?? 0}</TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      {s?.last_response ? new Date(s.last_response).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
