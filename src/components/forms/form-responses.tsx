'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Inbox } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { FormAnswer, FormField } from '@/lib/forms/form-def';
import { createClient } from '@/lib/supabase/client';

interface ResponseRow {
  id: string;
  created_at: string;
  conversation_id: string | null;
  answers: FormAnswer[];
  contacts: { name: string | null; phone: string } | null;
}

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Every submission of a form, newest first, with a CSV download. */
export function FormResponses({ formId, formName, fields }: { formId: string; formName: string; fields: FormField[] }) {
  const [rows, setRows] = useState<ResponseRow[] | null>(null);
  const t = useTranslations('FormResponses');
  const format = useFormatter();

  useEffect(() => {
    createClient()
      .from('wa_form_responses')
      .select('id, created_at, conversation_id, answers, contacts(name, phone)')
      .eq('form_id', formId)
      .order('created_at', { ascending: false })
      .limit(500)
      .then(({ data }) => setRows((data ?? []) as unknown as ResponseRow[]));
  }, [formId]);

  // Columns: the form's questions now, plus any older ones still in answers.
  const columns = useMemo(() => {
    const cols = fields.map((f) => ({ key: f.key, label: f.label }));
    for (const r of rows ?? []) {
      for (const a of r.answers) if (!cols.some((c) => c.key === a.key)) cols.push({ key: a.key, label: a.label });
    }
    return cols;
  }, [fields, rows]);

  function download() {
    if (!rows) return;
    const header = [t('submitted'), t('name'), t('phone'), ...columns.map((c) => c.label)];
    const lines = rows.map((r) => {
      const by = new Map(r.answers.map((a) => [a.key, a.text]));
      return [new Date(r.created_at).toISOString(), r.contacts?.name ?? '', r.contacts?.phone ?? '', ...columns.map((c) => by.get(c.key) ?? '')];
    });
    const csv = [header, ...lines].map((l) => l.map(csvCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t('fileName', { name: formName.replace(/[^\w\- ]+/g, '').trim() || t('form') })}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!rows) return <p className="py-8 text-center text-sm text-muted-foreground">{t('loading')}</p>;
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-12 text-center">
        <Inbox className="size-6 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">{t('empty')}</p>
        <p className="max-w-sm text-xs text-muted-foreground">{t('emptyHint')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {t('count', { count: rows.length })}
        </p>
        <Button variant="outline" size="sm" onClick={download}>
          <Download className="size-3.5" aria-hidden />
          {t('download')}
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('submitted')}</TableHead>
              <TableHead>{t('contact')}</TableHead>
              {columns.map((c) => (
                <TableHead key={c.key}>{c.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const by = new Map(r.answers.map((a) => [a.key, a.text]));
              return (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {format.dateTime(new Date(r.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {r.conversation_id ? (
                      <Link href={`/inbox?c=${r.conversation_id}`} className="text-primary hover:underline">
                        {r.contacts?.name || r.contacts?.phone || t('contact')}
                      </Link>
                    ) : (
                      r.contacts?.name || r.contacts?.phone || t('contact')
                    )}
                  </TableCell>
                  {columns.map((c) => (
                    <TableCell key={c.key} className="max-w-[240px] truncate" title={by.get(c.key) ?? ''}>
                      {by.get(c.key) ?? '—'}
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
