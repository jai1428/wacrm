'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Smartphone, X } from 'lucide-react';

import { canPromptInstall, captureInstallPrompt, isIos, isStandalone, onInstallChange, promptInstall, registerServiceWorker } from '@/lib/push/client';

const DISMISS_KEY = 'metawox-app-banner-dismissed';
let started = false;

/** Registers the service worker and keeps the browser's install prompt. Renders nothing. */
export function AppServiceWorker() {
  useEffect(() => {
    if (started) return;
    started = true;
    captureInstallPrompt();
    void registerServiceWorker();
  }, []);
  return null;
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return true;
  }
}

const noop = () => () => {};

/** A small, dismissible "Get the app" note on phones that haven't installed Metawox. */
export function AppInstallBanner() {
  const t = useTranslations('AppInstall');
  const installable = useSyncExternalStore(onInstallChange, canPromptInstall, () => false);
  const standalone = useSyncExternalStore(noop, isStandalone, () => true);
  const ios = useSyncExternalStore(noop, isIos, () => false);
  const storedDismissed = useSyncExternalStore(noop, readDismissed, () => true);
  const [dismissed, setDismissed] = useState(false);
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  if (standalone || storedDismissed || dismissed || !narrow || (!installable && !ios)) return null;

  const close = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* private mode */
    }
  };

  return (
    <div className="mb-4 flex items-center gap-3 rounded-lg border border-border bg-card p-3">
      <Smartphone className="size-5 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1 text-sm text-foreground">
        {ios ? (
          <>
            {t('ios')}{' '}
            <Link href="/settings?tab=profile" className="text-primary hover:underline">
              {t('how')}
            </Link>
          </>
        ) : (
          t('android')
        )}
      </p>
      {!ios && (
        <button type="button" className="shrink-0 text-sm font-medium text-primary hover:underline" onClick={() => promptInstall()}>
          {t('install')}
        </button>
      )}
      <button type="button" onClick={close} className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground" aria-label={t('dismiss')}>
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
