'use client';

// Block / unblock a customer on the WhatsApp number (roadmap #39), shown
// at the bottom of the contact panel beside a chat.

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Ban, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { Contact } from '@/types';

export function BlockContactButton({ contact }: { contact: Contact }) {
  const t = useTranslations('NumberTools');
  const [state, setState] = useState<{ id: string; blocked: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const blocked = state?.id === contact.id ? state.blocked : Boolean(contact.wa_blocked_at);

  // Only WhatsApp contacts can be blocked on the number.
  if (!contact.phone?.trim() && !contact.wa_user_id) return null;

  async function toggle() {
    const action = blocked ? 'unblock' : 'block';
    if (action === 'block' && !window.confirm(t('blockConfirm', { name: contact.name || contact.phone || '' }))) return;
    setBusy(true);
    const res = await fetch('/api/whatsapp/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactId: contact.id, action }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { note?: string | null; message?: string; error?: string };
    setBusy(false);
    if (!res?.ok) {
      toast.error(body.error === 'no_whatsapp' ? t('noWhatsapp') : (body.message ?? t('error')));
      return;
    }
    setState({ id: contact.id, blocked: action === 'block' });
    if (body.note) toast.warning(body.note, { duration: 9000 });
    else toast.success(action === 'block' ? t('blockedToast') : t('unblockedToast', { name: contact.name || contact.phone || '' }));
  }

  return (
    <div className="space-y-1.5">
      {blocked && <p className="px-1 text-xs text-destructive">{t('blockedBadge')}</p>}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={toggle}
        disabled={busy}
        className={blocked ? 'w-full justify-start' : 'w-full justify-start text-destructive hover:text-destructive'}
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Ban className="mr-2 h-4 w-4" aria-hidden />}
        {blocked ? t('unblockOnWa') : t('blockOnWa')}
      </Button>
    </div>
  );
}
