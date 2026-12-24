'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations, useFormatter } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, ShieldCheck } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TwoStepSetup } from '@/components/security/two-step-setup';

interface Factor {
  id: string;
  created_at: string;
}

/** Login & security: personal 2-step verification (roadmap #38). */
export function TwoStepCard() {
  const t = useTranslations('TwoStep');
  const format = useFormatter();
  const [loading, setLoading] = useState(true);
  const [factor, setFactor] = useState<Factor | null>(null);
  const [required, setRequired] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [{ data: factors }, { data: policy }] = await Promise.all([
      supabase.auth.mfa.listFactors(),
      supabase.rpc('my_security_policy'),
    ]);
    const verified = factors?.totp.find((f) => f.status === 'verified');
    setFactor(verified ? { id: verified.id, created_at: verified.created_at } : null);
    setRequired(Boolean((policy as { require_two_step?: boolean } | null)?.require_two_step));
    setLoading(false);
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  async function turnOff() {
    if (!factor) return;
    setRemoving(true);
    const { error } = await createClient().auth.mfa.unenroll({ factorId: factor.id });
    setRemoving(false);
    if (error) {
      toast.error(t('turnOffFailed'));
      return;
    }
    toast.success(t('turnedOff'));
    await load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <ShieldCheck className="size-4 text-primary" />
          {t('cardTitle')}
          {!loading && (
            <Badge variant={factor ? 'default' : 'secondary'} className="ml-1">
              {factor ? t('on') : t('off')}
            </Badge>
          )}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t('cardDesc')}</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t('loading')} />
        ) : factor ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {t('onSince', { date: format.dateTime(new Date(factor.created_at), { dateStyle: 'medium' }) })}
              {required && <span className="block">{t('requiredByWorkspace')}</span>}
            </p>
            <Button variant="outline" onClick={turnOff} disabled={removing || required}>
              {removing && <Loader2 className="size-4 animate-spin" />}
              {t('turnOff')}
            </Button>
          </div>
        ) : (
          <Button onClick={() => setSetupOpen(true)}>{t('turnOn')}</Button>
        )}
      </CardContent>

      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('dialogTitle')}</DialogTitle>
            <DialogDescription>{t('dialogDesc')}</DialogDescription>
          </DialogHeader>
          {setupOpen && (
            <TwoStepSetup
              onDone={async () => {
                setSetupOpen(false);
                toast.success(t('turnedOn'));
                await load();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
