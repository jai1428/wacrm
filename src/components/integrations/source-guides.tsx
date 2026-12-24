'use client';

import { useState } from 'react';
import { CalendarClock, Check, Copy, FileSpreadsheet, Loader2, Megaphone, ShoppingBag, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { sheetsScript } from '@/lib/integrations/sheets-script';

/** Step-by-step setups for common lead sources (roadmap #28). */
export function SourceGuides({
  url,
  hookId,
  onConnected,
  onApplyShipping,
  onApplyStore,
  shiprocketEmail,
}: {
  url: string;
  hookId: string;
  onConnected: () => void;
  /** Fills in shipping settings for Shiprocket or a generic courier tool. */
  onApplyShipping: (kind: 'shiprocket' | 'generic') => void;
  /** Turns this webhook into a Shopify or WooCommerce connection (roadmap #26). */
  onApplyStore: (platform: 'shopify' | 'woocommerce') => void;
  shiprocketEmail: string | null;
}) {
  const t = useTranslations('SourceGuides');
  const btn = (onClick: () => void) =>
    function StepButton(c: React.ReactNode) {
      return (
        <button type="button" className="font-medium text-primary hover:underline" onClick={onClick}>
          {c}
        </button>
      );
    };
  const [srEmail, setSrEmail] = useState('');
  const [srAccess, setSrAccess] = useState('');
  const [srSaving, setSrSaving] = useState(false);

  async function saveShiprocket() {
    setSrSaving(true);
    try {
      const res = await fetch('/api/connections/shiprocket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: srEmail, access: srAccess }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? t('srFailed'));
        return;
      }
      setSrAccess('');
      toast.success(t('srConnected'));
      onConnected();
    } finally {
      setSrSaving(false);
    }
  }

  async function removeShiprocket() {
    if (!window.confirm(t('srDisconnectConfirm'))) return;
    const res = await fetch('/api/connections/shiprocket', { method: 'DELETE' });
    if (!res.ok) toast.error(t('disconnectFailed'));
    else onConnected();
  }

  const [sheetName, setSheetName] = useState('');
  const [copied, setCopied] = useState(false);
  const [access, setAccess] = useState('');
  const [connecting, setConnecting] = useState(false);

  async function connectCalendly() {
    setConnecting(true);
    try {
      const res = await fetch(`/api/connections/${hookId}/calendly`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; alreadyConnected?: boolean };
      if (!res.ok) {
        toast.error(body.error ?? t('calendlyFailed'));
        return;
      }
      setAccess('');
      toast.success(body.alreadyConnected ? t('calendlyAlready') : t('calendlyConnected'));
      onConnected();
    } finally {
      setConnecting(false);
    }
  }

  function copyScript() {
    navigator.clipboard.writeText(sheetsScript(url, sheetName.trim())).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="sheets">
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="shopify">
              <ShoppingBag className="mr-1.5 h-4 w-4" aria-hidden /> Shopify
            </TabsTrigger>
            <TabsTrigger value="woocommerce">
              <ShoppingBag className="mr-1.5 h-4 w-4" aria-hidden /> WooCommerce
            </TabsTrigger>
            <TabsTrigger value="sheets">
              <FileSpreadsheet className="mr-1.5 h-4 w-4" aria-hidden /> Google Sheets
            </TabsTrigger>
            <TabsTrigger value="facebook">
              <Megaphone className="mr-1.5 h-4 w-4" aria-hidden /> Facebook Lead Ads
            </TabsTrigger>
            <TabsTrigger value="shiprocket">
              <Truck className="mr-1.5 h-4 w-4" aria-hidden /> Shiprocket
            </TabsTrigger>
            <TabsTrigger value="shipway">
              <Truck className="mr-1.5 h-4 w-4" aria-hidden /> Shipway
            </TabsTrigger>
            <TabsTrigger value="calendly">
              <CalendarClock className="mr-1.5 h-4 w-4" aria-hidden /> Calendly
            </TabsTrigger>
          </TabsList>

          <TabsContent value="shopify" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">{t('shopifyIntro')}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>{t.rich('shopify1', { btn: btn(() => onApplyStore('shopify')) })}</li>
              <li>{t('shopify2')}</li>
              <li>{t('shopify3')}</li>
              <li>{t('shopify4')}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t('shopifyNote')}</p>
          </TabsContent>

          <TabsContent value="woocommerce" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">{t('wooIntro')}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>{t.rich('woo1', { btn: btn(() => onApplyStore('woocommerce')) })}</li>
              <li>{t('woo2')}</li>
              <li>{t('woo3')}</li>
              <li>{t('woo4')}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t('wooNote')}</p>
          </TabsContent>

          <TabsContent value="sheets" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">{t('sheetsIntro')}</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[200px] flex-1 space-y-1.5">
                <Label htmlFor="sheet-name">{t('sheetName')}</Label>
                <Input id="sheet-name" value={sheetName} placeholder={t('sheetPlaceholder')} onChange={(e) => setSheetName(e.target.value)} />
              </div>
              <Button onClick={copyScript}>
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied ? t('copied') : t('copyScript')}
              </Button>
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>{t('sheets1')}</li>
              <li>{t('sheets2')}</li>
              <li>{t('sheets3')}</li>
              <li>{t('sheets4')}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t('sheetsNote')}</p>
          </TabsContent>

          <TabsContent value="facebook" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">{t('fbIntro')}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>{t('fb1')}</li>
              <li>{t('fb2')}</li>
              <li>{t('fb3')}</li>
              <li>{t('fb4')}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t('fbNote')}</p>
          </TabsContent>
          <TabsContent value="shiprocket" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">{t('srIntro')}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>{t.rich('sr1', { btn: btn(() => onApplyShipping('shiprocket')) })}</li>
              <li>{t('sr2')}</li>
              <li>{t('sr3')}</li>
            </ol>
            {shiprocketEmail ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
                <span className="text-foreground">{t('srUser', { email: shiprocketEmail })}</span>
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={removeShiprocket}>
                  {t('disconnect')}
                </Button>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="sr-email">{t('srEmail')}</Label>
                  <Input id="sr-email" type="email" autoComplete="off" value={srEmail} onChange={(e) => setSrEmail(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sr-access">{t('srPassword')}</Label>
                  <Input id="sr-access" type="password" autoComplete="new-password" value={srAccess} onChange={(e) => setSrAccess(e.target.value)} />
                </div>
                <Button onClick={saveShiprocket} disabled={srSaving || !srEmail.trim() || !srAccess}>
                  {srSaving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  {t('connect')}
                </Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t('srNote')}</p>
          </TabsContent>

          <TabsContent value="shipway" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">{t('swIntro')}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>{t.rich('sw1', { btn: btn(() => onApplyShipping('generic')) })}</li>
              <li>{t('sw2')}</li>
              <li>{t('sw3')}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t('swNote')}</p>
          </TabsContent>

          <TabsContent value="calendly" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">{t('calIntro')}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>{t('cal1')}</li>
              <li>{t('cal2')}</li>
              <li>{t('cal3')}</li>
            </ol>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[240px] flex-1 space-y-1.5">
                <Label htmlFor="calendly-access">{t('calToken')}</Label>
                <Input
                  id="calendly-access"
                  type="password"
                  autoComplete="off"
                  value={access}
                  onChange={(e) => setAccess(e.target.value)}
                />
              </div>
              <Button onClick={connectCalendly} disabled={connecting || access.trim().length < 20}>
                {connecting && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {t('calConnect')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t('calNote')}</p>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
