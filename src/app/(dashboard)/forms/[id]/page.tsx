'use client';

import { useTranslations } from 'next-intl';
import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Archive, ClipboardList, Hammer, Inbox } from 'lucide-react';
import { toast } from 'sonner';

import { FormBuilder } from '@/components/forms/form-builder';
import { FormResponses } from '@/components/forms/form-responses';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { FORM_COLUMNS, type FormRow } from '@/lib/forms/load';
import { createClient } from '@/lib/supabase/client';

export default function FormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const [form, setForm] = useState<FormRow | null | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const t = useTranslations('FormPage');

  const load = useCallback(() => {
    if (!accountId) return;
    createClient()
      .from('wa_forms')
      .select(FORM_COLUMNS)
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => setForm((data as FormRow | null) ?? null));
  }, [accountId, id]);

  useEffect(() => {
    load();
  }, [load, version]);

  async function archive() {
    if (!form) return;
    const { error } = await createClient().from('wa_forms').update({ archived: true }).eq('id', form.id);
    if (error) toast.error(t('archiveFailed'));
    else {
      toast.success(t('archived'));
      router.push('/forms');
    }
  }

  if (form === undefined) return <p className="py-8 text-center text-sm text-muted-foreground">{t('loading')}</p>;
  if (form === null) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-muted-foreground">{t('notFound')}</p>
        <Link href="/forms" className="mt-2 inline-block text-sm text-primary hover:underline">
          {t('back')}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/forms" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden /> {t('forms')}
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <ClipboardList className="h-6 w-6 text-primary" aria-hidden />
            {form.name}
          </h1>
        </div>
        {isAdmin && (
          <Button variant="ghost" size="sm" onClick={archive} className="text-muted-foreground">
            <Archive className="size-3.5" aria-hidden />
            {t('archive')}
          </Button>
        )}
      </div>

      <Tabs defaultValue="build">
        <TabsList>
          <TabsTrigger value="build">
            <Hammer className="mr-1.5 h-4 w-4" aria-hidden /> {t('build')}
          </TabsTrigger>
          <TabsTrigger value="responses">
            <Inbox className="mr-1.5 h-4 w-4" aria-hidden /> {t('responses')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="build" className="mt-4">
          <FormBuilder key={form.updated_at} form={form} canEdit={isAdmin} onSaved={() => setVersion((v) => v + 1)} />
        </TabsContent>
        <TabsContent value="responses" className="mt-4">
          <FormResponses formId={form.id} formName={form.name} fields={form.definition.fields ?? []} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
