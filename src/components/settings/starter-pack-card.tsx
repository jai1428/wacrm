'use client';

import { useEffect, useState } from 'react';
import { Loader2, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { fieldTypeLabel } from '@/lib/custom-fields/field-types';
import { INDUSTRIES, type IndustryPack, type PackField } from '@/lib/custom-fields/industry-packs';
import { invalidateFieldDefs } from '@/components/custom-fields/use-field-defs';
import { clearDispositionCache } from '@/components/leads/lead-panel';

function FieldList({ title, fields }: { title: string; fields: PackField[] }) {
  if (fields.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-foreground">{title}</p>
      <ul className="flex flex-wrap gap-1.5">
        {fields.map((f) => (
          <li key={f.name} className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
            {f.name} <span className="text-muted-foreground/70">· {fieldTypeLabel(f.type)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Apply an industry starter pack to an existing workspace. Admins only (enforced by the database too). */
export function StarterPackCard() {
  const { accountId } = useAuth();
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
      toast.error("Couldn't apply the starter pack.");
      return;
    }
    const r = data as { fields_added: number; outcomes_added: number; pipeline_added: boolean; pipeline_name: string | null };
    invalidateFieldDefs();
    clearDispositionCache();
    const parts = [
      `${r.fields_added} ${r.fields_added === 1 ? 'field' : 'fields'}`,
      `${r.outcomes_added} lead ${r.outcomes_added === 1 ? 'outcome' : 'outcomes'}`,
    ];
    if (r.pipeline_added && r.pipeline_name) parts.push(`the "${r.pipeline_name}" pipeline`);
    toast.success(`Added ${parts.join(', ')}.`);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <PackagePlus className="size-4 text-primary" />
          Industry starter pack
        </CardTitle>
        <CardDescription className="text-muted-foreground">
          Ready-made fields, lead outcomes and a sales pipeline for your kind of business. Applying adds what&apos;s missing and never
          changes or removes what you already have.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <select
          value={industry}
          onChange={(e) => {
            setIndustry(e.target.value);
            setConfirming(false);
          }}
          aria-label="Industry"
          className="h-9 w-full max-w-sm rounded-md border border-border bg-background px-2 text-sm text-foreground"
        >
          <option value="">Choose an industry</option>
          {INDUSTRIES.filter((i) => i.key !== 'other').map((i) => (
            <option key={i.key} value={i.key}>
              {i.label}
            </option>
          ))}
        </select>

        {industry && !catalog && <Loader2 className="size-4 animate-spin text-primary" />}
        {pack && (
          <div className="space-y-3 rounded-lg border border-border p-3">
            <FieldList title="Lead fields" fields={pack.lead_fields} />
            <FieldList title="Deal fields" fields={pack.deal_fields} />
            <FieldList title="Company fields" fields={pack.company_fields} />
            {pack.dispositions.length > 0 && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Lead outcomes:</span> {pack.dispositions.map((d) => d.label).join(', ')}
              </p>
            )}
            {pack.pipeline && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Pipeline &quot;{pack.pipeline.name}&quot;:</span> {pack.pipeline.stages.join(' → ')}
              </p>
            )}
          </div>
        )}

        {pack &&
          (confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-foreground">Add these to your workspace?</span>
              <Button size="sm" variant="outline" className="border-border" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={apply} disabled={applying}>
                {applying && <Loader2 className="size-3.5 animate-spin" />}
                Yes, add them
              </Button>
            </div>
          ) : (
            <Button variant="outline" className="border-border" onClick={() => setConfirming(true)}>
              <PackagePlus className="size-4" />
              Apply {pack.label} pack
            </Button>
          ))}
      </CardContent>
    </Card>
  );
}
