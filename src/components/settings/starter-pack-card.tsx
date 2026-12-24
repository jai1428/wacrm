'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Loader2, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { FIELD_TYPES, fieldTypeLabel } from '@/lib/custom-fields/field-types';
import { INDUSTRIES, type IndustryPack, type PackField } from '@/lib/custom-fields/industry-packs';
import { invalidateFieldDefs } from '@/components/custom-fields/use-field-defs';
import { clearDispositionCache } from '@/components/leads/lead-panel';

function FieldList({ title, fields }: { title: string; fields: PackField[] }) {
  const tf = useTranslations('FieldTypes');
  if (fields.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-foreground">{title}</p>
      <ul className="flex flex-wrap gap-1.5">
        {fields.map((f) => (
          <li key={f.name} className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
            {f.name} <span className="text-muted-foreground/70">· {FIELD_TYPES.some((x) => x.type === f.type) ? tf(`types.${f.type}.label`) : fieldTypeLabel(f.type)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Apply an industry starter pack to an existing workspace. Admins only (enforced by the database too). */
export function StarterPackCard() {
  const { accountId } = useAuth();
  const t = useTranslations('StarterPack');
  const ti = useTranslations('Industries');
  const [catalog, setCatalog] = useState<Record<string, IndustryPack> | null>(null);
  const [industry, setIndustry] = useState('');
  const [applying, setApplying] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const db = createClient();
    db.rpc('industry_pack_catalog').then(({ data }) => setCatalog((data ?? {}) as Record<string, IndustryPack>));
    if (accountId) {
      db.from('accounts')
        .select('industry')
        .eq('id', accountId)
        .single()
        .then(({ data }) => {
          const current = (data as { industry?: string | null } | null)?.industry;
          if (current) setIndustry(current);
        });
    }
  }, [accountId]);

  const pack = industry && catalog ? catalog[industry] : null;

  async function apply() {
    if (!industry) return;
    setApplying(true);
    const { data, error } = await createClient().rpc('apply_industry_pack', { p_industry: industry });
    setApplying(false);
    setConfirming(false);
    if (error) {
      toast.error(t('applyFailed'));
      return;
    }
    const r = data as { fields_added: number; outcomes_added: number; pipeline_added: boolean; pipeline_name: string | null };
    invalidateFieldDefs();
    clearDispositionCache();
    const parts = [t('fields', { count: r.fields_added }), t('outcomes', { count: r.outcomes_added })];
    if (r.pipeline_added && r.pipeline_name) parts.push(t('pipeline', { name: r.pipeline_name }));
    toast.success(t('added', { list: parts.join(', ') }));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <PackagePlus className="size-4 text-primary" />
          {t('title')}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <select
          value={industry}
          onChange={(e) => {
            setIndustry(e.target.value);
            setConfirming(false);
          }}
          aria-label={t('industry')}
          className="h-9 w-full max-w-sm rounded-md border border-border bg-background px-2 text-sm text-foreground"
        >
          <option value="">{t('choose')}</option>
          {INDUSTRIES.filter((i) => i.key !== 'other').map((i) => (
            <option key={i.key} value={i.key}>
              {ti(`${i.key}.label`)}
            </option>
          ))}
        </select>

        {industry && !catalog && <Loader2 className="size-4 animate-spin text-primary" />}
        {pack && (
          <div className="space-y-3 rounded-lg border border-border p-3">
            <FieldList title={t('leadFields')} fields={pack.lead_fields} />
            <FieldList title={t('dealFields')} fields={pack.deal_fields} />
            <FieldList title={t('companyFields')} fields={pack.company_fields} />
            {pack.dispositions.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t.rich('outcomesLabel', { list: pack.dispositions.map((d) => d.label).join(', '), b: (c) => <span className="font-medium text-foreground">{c}</span> })}
              </p>
            )}
            {pack.pipeline && (
              <p className="text-xs text-muted-foreground">
                {t.rich('pipelineLabel', { name: pack.pipeline.name, stages: pack.pipeline.stages.join(' → '), b: (c) => <span className="font-medium text-foreground">{c}</span> })}
              </p>
            )}
          </div>
        )}

        {pack &&
          (confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-foreground">{t('confirm')}</span>
              <Button size="sm" variant="outline" className="border-border" onClick={() => setConfirming(false)}>
                {t('cancel')}
              </Button>
              <Button size="sm" onClick={apply} disabled={applying}>
                {applying && <Loader2 className="size-3.5 animate-spin" />}
                {t('yes')}
              </Button>
            </div>
          ) : (
            <Button variant="outline" className="border-border" onClick={() => setConfirming(true)}>
              <PackagePlus className="size-4" />
              {t('apply', { name: ti(`${industry}.label`) })}
            </Button>
          ))}
      </CardContent>
    </Card>
  );
}
