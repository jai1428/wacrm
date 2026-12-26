'use client';

// Settings → Privacy & security: the Metawox partner that manages this
// workspace (roadmap #37). The owner approves or declines a request, or
// removes the partner. Renders nothing when there is no partner.

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Handshake, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface PartnerInfo {
  status: 'pending' | 'active';
  origin: 'created' | 'linked';
  requestedAt: string;
  acceptedAt: string | null;
  name: string;
  email: string | null;
  phone: string | null;
}

export function PartnerAccessCard() {
  const t = useTranslations('PartnerAccess');
  const format = useFormatter();
  const [info, setInfo] = useState<{ partner: PartnerInfo | null; canDecide: boolean } | null>(null);
  const [busy, setBusy] = useState<'approve' | 'remove' | null>(null);
  const [confirm, setConfirm] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/account/partner').catch(() => null);
    if (!res?.ok) return;
    setInfo((await res.json()) as { partner: PartnerInfo | null; canDecide: boolean });
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  if (!info?.partner) return null;
  const p = info.partner;
  const pending = p.status === 'pending';

  async function act(kind: 'approve' | 'remove') {
    setBusy(kind);
    const res = await fetch('/api/account/partner', { method: kind === 'approve' ? 'POST' : 'DELETE' }).catch(() => null);
    setBusy(null);
    setConfirm(false);
    if (!res?.ok) {
      toast.error(t('failed'));
      return;
    }
    toast.success(kind === 'approve' ? t('approved', { name: p.name }) : pending ? t('declined') : t('removed', { name: p.name }));
    await load();
  }

  return (
    <Card className={pending ? 'border-primary/50' : undefined}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Handshake className="size-4 text-primary" aria-hidden />
          {pending ? t('requestTitle', { name: p.name }) : t('title')}
        </CardTitle>
        <CardDescription>
          {pending
            ? t('requestBody', { name: p.name })
            : p.origin === 'created'
              ? t('managedCreated', { name: p.name })
              : t('managedLinked', { name: p.name, date: format.dateTime(new Date(p.acceptedAt ?? p.requestedAt), { dateStyle: 'medium' }) })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="text-sm">
          <p className="font-medium">{t('canHeading')}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
            <li>{t('can1')}</li>
            <li>{t('can2')}</li>
            <li>{t('can3')}</li>
          </ul>
          <p className="mt-2 text-muted-foreground">{t('cannot')}</p>
        </div>
        {(p.email || p.phone) && (
          <p className="text-sm text-muted-foreground">
            {t('contact')} {[p.email, p.phone].filter(Boolean).join(', ')}
          </p>
        )}
        {info.canDecide ? (
          <div className="flex flex-wrap gap-2">
            {pending && (
              <Button onClick={() => act('approve')} disabled={busy !== null}>
                {busy === 'approve' && <Loader2 className="size-4 animate-spin" />}
                {t('approve')}
              </Button>
            )}
            <Button variant="outline" onClick={() => (pending ? act('remove') : setConfirm(true))} disabled={busy !== null}>
              {busy === 'remove' && <Loader2 className="size-4 animate-spin" />}
              {pending ? t('decline') : t('remove')}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('ownerOnly')}</p>
        )}
      </CardContent>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('removeTitle', { name: p.name })}</AlertDialogTitle>
            <AlertDialogDescription>{t('removeBody', { name: p.name })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => act('remove')}>{t('removeConfirm')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
