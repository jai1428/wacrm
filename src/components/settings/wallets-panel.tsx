'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { isAiFeature } from '@/lib/ai/controls';
import { Loader2, MessageSquareText, Sparkles } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';
import { UsageBar, UsageLegend } from '@/components/wallets/usage-bar';
import {
  DEFAULT_MIN_TOPUP_INR,
  DEFAULT_TOKENS_PER_CREDIT,
  formatCredits,
  formatMessageUnits,
  formatPaise,
  formatTokens,
  type WalletKind,
  type WalletRow,
} from '@/lib/wallets/levels';

interface LedgerLine {
  id: string;
  kind: WalletKind;
  entry: 'topup' | 'usage' | 'adjustment' | 'refund';
  amount: number;
  charged: number;
  balance_after: number;
  paid_paise: number | null;
  details: {
    mode?: string;
    model?: string;
    plan_tokens?: number;
    category?: string;
    country?: string;
    meta_rate_inr?: number;
    fee_pct?: number;
    input_tokens?: number;
    output_tokens?: number;
    estimated?: boolean;
    note?: string;
  };
  created_at: string;
}

interface WalletsResponse {
  wallets: Record<WalletKind, WalletRow>;
  settings: {
    tokensPerCredit: number;
    minTopupInr: number;
    messageFeePct: number;
    creditPriceInr: number | null;
  };
  usesMetawoxAi: boolean;
  plan?: { planBalance: number; planAllowance: number; periodStart: string | null };
  messageWalletEnforced?: boolean;
  internal?: boolean;
  ledger: LedgerLine[];
}

const RECHARGE_NUMBER = '918368140344';

const MODES = ['auto_reply', 'draft', 'playground', 'insight', 'follow_up', 'help', 'web_chat', 'translate'];

function rechargeLink(kind: WalletKind, minInr: number) {
  const text = `Hi, I want to recharge my Metawox ${kind === 'ai' ? 'AI' : 'message'} wallet (minimum Rs ${minInr}).`;
  return `https://wa.me/${RECHARGE_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function WalletsPanel() {
  const [data, setData] = useState<WalletsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations('WalletsPanel');
  const tAi = useTranslations('AiControls');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/wallets', { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) setError(json.error ?? t('loadFailed'));
        else setData(json);
      })
      .catch(() => !cancelled && setError(t('loadFailed')));
    return () => {
      cancelled = true;
    };
  }, [t]);

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }
  if (!data) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
      </div>
    );
  }

  const perCredit = data.settings.tokensPerCredit || DEFAULT_TOKENS_PER_CREDIT;
  const minInr = data.settings.minTopupInr || DEFAULT_MIN_TOPUP_INR;
  const ai = data.wallets.ai;
  const msg = data.wallets.message;
  const aiLines = data.ledger.filter((l) => l.kind === 'ai');
  const msgLines = data.ledger.filter((l) => l.kind === 'message');

  return (
    <div>
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
      />

      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <WalletCard
            icon={<Sparkles className="h-4 w-4 text-primary" />}
            title={t('aiWallet')}
            balance={t('credits', { value: formatCredits(ai.balance, perCredit) })}
            sub={t('aiSub', { tokens: formatTokens(ai.balance), perCredit: formatTokens(perCredit) })}
            extra={
              data.plan && data.plan.planAllowance > 0 ? (
                <PlanCredits plan={data.plan} perCredit={perCredit} />
              ) : null
            }
            row={ai}
            href={rechargeLink('ai', minInr)}
            minInr={minInr}
            note={
              data.usesMetawoxAi
                ? t('aiPauses')
                : t('ownKey')
            }
          />
          <WalletCard
            icon={<MessageSquareText className="h-4 w-4 text-primary" />}
            title={t('msgWallet')}
            balance={formatMessageUnits(msg.balance)}
            sub={t('msgSub', { pct: data.settings.messageFeePct })}
            row={msg}
            href={rechargeLink('message', minInr)}
            minInr={minInr}
            note={
              data.internal
                ? t('teamWorkspace')
                : t('metaBills')
            }
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('howTitle')}</CardTitle>
            <CardDescription>{t('howDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>{t('how1')}</p>
            <p>{t('how2')}</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>{t.rich('howInput', { b: (c) => <span className="font-medium text-foreground">{c}</span> })}</li>
              <li>{t.rich('howOutput', { b: (c) => <span className="font-medium text-foreground">{c}</span> })}</li>
            </ul>
            <p>{t('how3', { perCredit: formatTokens(perCredit) })}</p>
            <UsageLegend />
          </CardContent>
        </Card>

        <LedgerCard
          title={t('aiActivity')}
          empty={t('aiEmpty')}
          lines={aiLines}
          render={(l) => {
            if (l.entry === 'usage') {
              const input = l.details.input_tokens ?? 0;
              const output = l.details.output_tokens ?? 0;
              return {
                what: `${MODES.includes(l.details.mode ?? '') ? t(`mode.${l.details.mode}`) : isAiFeature(l.details.mode) ? tAi(`feature.${l.details.mode}`) : t('mode.other')}${l.details.estimated ? t('estimated') : ''}`,
                detail: `${t('usageDetail', { input: formatTokens(input), output: formatTokens(output), total: formatTokens(-l.amount) })}${l.details.plan_tokens ? t('fromPlan', { credits: formatCredits(l.details.plan_tokens, perCredit) }) : ''}`,
                change: `−${t('cr', { value: formatCredits(-l.charged, perCredit) })}`,
                after: t('cr', { value: formatCredits(l.balance_after, perCredit) }),
              };
            }
            return {
              what: t(`entry.${l.entry}`),
              detail: l.paid_paise ? t('paid', { amount: formatPaise(l.paid_paise) }) : (l.details.note ?? ''),
              change: `${l.charged >= 0 ? '+' : '−'}${t('cr', { value: formatCredits(Math.abs(l.charged), perCredit) })}`,
              after: t('cr', { value: formatCredits(l.balance_after, perCredit) }),
            };
          }}
        />

        <LedgerCard
          title={t('msgActivity')}
          empty={t('msgEmpty')}
          lines={msgLines}
          render={(l) => ({
            what:
              l.entry === 'usage'
                ? t('fee', { category: l.details.category ?? t('template') })
                : t(`entry.${l.entry}`),
            detail:
              l.entry === 'usage'
                ? t('feeDetail', { country: l.details.country ?? '', rate: String(l.details.meta_rate_inr ?? '?'), pct: String(l.details.fee_pct ?? '?') })
                : l.paid_paise
                  ? t('paid', { amount: formatPaise(l.paid_paise) })
                  : (l.details.note ?? ''),
            change: `${l.charged >= 0 ? '+' : '−'}${formatMessageUnits(Math.abs(l.charged))}`,
            after: formatMessageUnits(l.balance_after),
          })}
        />
      </div>
    </div>
  );
}

function WalletCard({
  icon,
  title,
  balance,
  sub,
  row,
  href,
  minInr,
  note,
  extra,
}: {
  extra?: React.ReactNode;
  icon: React.ReactNode;
  title: string;
  balance: string;
  sub: string;
  row: WalletRow;
  href: string;
  minInr: number;
  note: string;
}) {
  const t = useTranslations('WalletsPanel');
  const format = useFormatter();
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          {icon} {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {balance}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
        </div>
        {extra}
        {row.cycle_base > 0 ? (
          <UsageBar balance={row.balance} base={row.cycle_base} />
        ) : (
          <p className="text-xs text-muted-foreground">{t('notRecharged')}</p>
        )}
        <p className="text-xs text-muted-foreground">{note}</p>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-[var(--primary-hover)]"
          >
            {t('recharge')}
          </a>
          <span className="text-xs text-muted-foreground">{t('minimum', { min: format.number(minInr) })}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function LedgerCard({
  title,
  empty,
  lines,
  render,
}: {
  title: string;
  empty: string;
  lines: LedgerLine[];
  render: (l: LedgerLine) => { what: string; detail: string; change: string; after: string };
}) {
  const t = useTranslations('WalletsPanel');
  const format = useFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{t('when')}</th>
                  <th className="py-2 pr-3 font-medium">{t('what')}</th>
                  <th className="py-2 pr-3 font-medium">{t('detail')}</th>
                  <th className="py-2 pr-3 text-right font-medium">{t('change')}</th>
                  <th className="py-2 text-right font-medium">{t('balance')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const r = render(l);
                  return (
                    <tr key={l.id} className="border-b border-border/60 last:border-0">
                      <td className="whitespace-nowrap py-2 pr-3 text-muted-foreground">
                        {when(l.created_at)}
                      </td>
                      <td className="py-2 pr-3 text-foreground">{r.what}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{r.detail}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-foreground">
                        {r.change}
                      </td>
                      <td className="whitespace-nowrap py-2 text-right tabular-nums text-muted-foreground">
                        {r.after}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PlanCredits({
  plan,
  perCredit,
}: {
  plan: { planBalance: number; planAllowance: number; periodStart: string | null };
  perCredit: number;
}) {
  const t = useTranslations('WalletsPanel');
  const format = useFormatter();
  const resets = plan.periodStart
    ? new Date(new Date(plan.periodStart).setMonth(new Date(plan.periodStart).getMonth() + 1))
    : null;
  const usedPct =
    plan.planAllowance > 0 ? Math.round(((plan.planAllowance - plan.planBalance) / plan.planAllowance) * 100) : 0;
  return (
    <div className="rounded-md border border-border bg-muted/40 p-3 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-foreground">{t('planCredits')}</span>
        <span className="tabular-nums text-foreground">
          {t('of', { left: formatCredits(plan.planBalance, perCredit), total: formatCredits(plan.planAllowance, perCredit) })}
        </span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-background">
        <div className="h-full rounded-full bg-primary" style={{ width: `${100 - usedPct}%` }} />
      </div>
      <p className="mt-1.5 text-muted-foreground">
        {resets ? t('resetsOn', { date: format.dateTime(resets, { day: 'numeric', month: 'short' }) }) : t('resetsMonthly')}
      </p>
    </div>
  );
}
