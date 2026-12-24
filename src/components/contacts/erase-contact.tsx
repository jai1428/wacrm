'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, ShieldX } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

const CONFIRM_WORD = 'ERASE';

/**
 * Erase a person and everything about them (roadmap #38). Shown to
 * owners and admins at the bottom of a contact's History tab.
 */
export function EraseContact({ contactId, onErased }: { contactId: string; onErased: () => void }) {
  const t = useTranslations('Privacy.erase');
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  async function erase() {
    setBusy(true);
    const res = await fetch(`/api/contacts/${contactId}/erase`, { method: 'POST' }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast.error(t('failed'));
      return;
    }
    setOpen(false);
    toast.success(t('done'));
    onErased();
  }

  return (
    <div className="mt-8 border-t border-border/60 pt-4">
      <p className="text-xs text-muted-foreground">{t('hint')}</p>
      <Button variant="ghost" size="sm" className="mt-2 px-0 text-destructive hover:bg-transparent hover:text-destructive" onClick={() => setOpen(true)}>
        <ShieldX className="size-4" />
        {t('button')}
      </Button>

      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          if (!next) setTyped('');
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('desc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="erase-confirm">{t('typeToConfirm', { word: CONFIRM_WORD })}</Label>
            <Input id="erase-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={erase} disabled={busy || typed.trim().toUpperCase() !== CONFIRM_WORD}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
