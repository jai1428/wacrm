'use client';

import { useEffect, useState } from 'react';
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

const MODE_LABEL: Record<string, string> = {
  auto_reply: 'Auto-reply',
  draft: 'Reply draft',
  playground: 'Test chat',
};

const ENTRY_LABEL: Record<LedgerLine['entry'], string> = {
  topup: 'Recharge',
  usage: 'Used',
  adjustment: 'Adjustment',
  refund: 'Refund',
};

function rechargeLink(kind: WalletKind, minInr: number) {
  const text = `Hi, I want to recharge my Metawox ${kind === 'ai' ? 'AI' : 'message'} wallet (minimum Rs ${minInr}).`;
  return `https://wa.me/${RECHARGE_NUMBER}?text=${encodeURIComponent(text)}`;
}

function when(iso: string) {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function WalletsPanel() {
  const [data, setData] = useState<WalletsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/wallets', { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) setError(json.error ?? 'Could not load your wallets.');
        else setData(json);
      })
      .catch(() => !cancelled && setError('Could not load your wallets.'));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }
  if (!data) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading wallets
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
        title="Wallets"
        description="Two prepaid wallets, kept apart. The message wallet pays the Metawox fee on template messages. The AI wallet pays for Metawox AI. Neither uses the other's balance."
      />

      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <WalletCard
            icon={<Sparkles className="h-4 w-4 text-primary" />}
            title="AI wallet"
            balance={`${formatCredits(ai.balance, perCredit)} credits`}
            sub={`${formatTokens(ai.balance)} tokens of top-up left. 1 credit = ${formatTokens(perCredit)} tokens`}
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
                ? 'Metawox AI pauses when this wallet is empty.'
                : 'You use your own AI key now, so this wallet is not being used.'
            }
          />
          <WalletCard
            icon={<MessageSquareText className="h-4 w-4 text-primary" />}
            title="Message wallet"
            balance={formatMessageUnits(msg.balance)}
            sub={`Pays the Metawox fee of ${data.settings.messageFeePct}% of Meta's rate on each template message`}
            row={msg}
            href={rechargeLink('message', minInr)}
            minInr={minInr}
            note={
              data.internal
                ? 'This is a Metawox team workspace, so no fees are taken.'
                : 'Meta bills your WhatsApp Business account for the message itself. The fee is taken once per delivered template.'
            }
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">How AI tokens are counted</CardTitle>
            <CardDescription>
              Metawox AI is charged by tokens, the same way OpenAI, Anthropic and Google charge for
              their models. You pay for what each reply actually uses, not a flat price per reply.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              A token is a small piece of text. In English, 1,000 tokens is about 750 words. Hindi
              and other Indian languages use more tokens for the same words.
            </p>
            <p>Every AI reply counts two kinds of tokens:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <span className="font-medium text-foreground">Input tokens:</span> what the AI reads
                before it answers. That is your business instructions, the matching parts of your
                knowledge base and the recent messages in the chat.
              </li>
              <li>
                <span className="font-medium text-foreground">Output tokens:</span> the reply the AI
                writes.
              </li>
            </ul>
            <p>
              Credits used = (input tokens + output tokens) ÷ {formatTokens(perCredit)}. A reply that
              reads 1,400 tokens and writes 100 uses 1,500 tokens, which is 1.5 credits. Short
              instructions and a tidy knowledge base keep replies cheaper. Every reply is listed
              below with its exact token count.
            </p>
            <UsageLegend />
          </CardContent>
        </Card>

        <LedgerCard
          title="AI wallet activity"
          empty="No AI usage or recharges yet."
          lines={aiLines}
          render={(l) => {
            if (l.entry === 'usage') {
              const input = l.details.input_tokens ?? 0;
              const output = l.details.output_tokens ?? 0;
              return {
                what: `${MODE_LABEL[l.details.mode ?? ''] ?? 'AI'}${l.details.estimated ? ' (estimated)' : ''}`,
                detail: `${formatTokens(input)} in + ${formatTokens(output)} out = ${formatTokens(-l.amount)} tokens${l.details.plan_tokens ? ` (${formatCredits(l.details.plan_tokens, perCredit)} from plan credits)` : ''}`,
                change: `−${formatCredits(-l.charged, perCredit)} cr`,
                after: `${formatCredits(l.balance_after, perCredit)} cr`,
              };
            }
            return {
              what: ENTRY_LABEL[l.entry],
              detail: l.paid_paise ? `Paid ${formatPaise(l.paid_paise)}` : (l.details.note ?? ''),
              change: `${l.charged >= 0 ? '+' : '−'}${formatCredits(Math.abs(l.charged), perCredit)} cr`,
              after: `${formatCredits(l.balance_after, perCredit)} cr`,
            };
          }}
        />

        <LedgerCard
          title="Message wallet activity"
          empty="No message fees or recharges yet."
          lines={msgLines}
          render={(l) => ({
            what:
              l.entry === 'usage'
                ? `Fee, ${l.details.category ?? 'template'}`
                : ENTRY_LABEL[l.entry],
            detail:
              l.entry === 'usage'
                ? `${l.details.country ?? ''} Meta rate ₹${l.details.meta_rate_inr ?? '?'} × ${l.details.fee_pct ?? '?'}%`
                : l.paid_paise
                  ? `Paid ${formatPaise(l.paid_paise)}`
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
          <p className="text-xs text-muted-foreground">Not recharged yet.</p>
        )}
        <p className="text-xs text-muted-foreground">{note}</p>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-[var(--primary-hover)]"
          >
            Recharge
          </a>
          <span className="text-xs text-muted-foreground">
            Minimum ₹{minInr.toLocaleString('en-IN')}. Online payment is coming soon; for now we
            recharge it for you on WhatsApp.
          </span>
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
                  <th className="py-2 pr-3 font-medium">When</th>
                  <th className="py-2 pr-3 font-medium">What</th>
                  <th className="py-2 pr-3 font-medium">Detail</th>
                  <th className="py-2 pr-3 text-right font-medium">Change</th>
                  <th className="py-2 text-right font-medium">Balance</th>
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
  const resets = plan.periodStart
    ? new Date(new Date(plan.periodStart).setMonth(new Date(plan.periodStart).getMonth() + 1))
    : null;
  const usedPct =
    plan.planAllowance > 0 ? Math.round(((plan.planAllowance - plan.planBalance) / plan.planAllowance) * 100) : 0;
  return (
    <div className="rounded-md border border-border bg-muted/40 p-3 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-foreground">Plan credits this month</span>
        <span className="tabular-nums text-foreground">
          {formatCredits(plan.planBalance, perCredit)} of {formatCredits(plan.planAllowance, perCredit)}
        </span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-background">
        <div className="h-full rounded-full bg-primary" style={{ width: `${100 - usedPct}%` }} />
      </div>
      <p className="mt-1.5 text-muted-foreground">
        Used first, before top-up credits. They reset
        {resets ? ` on ${resets.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ' every month'} and
        don&apos;t carry over.
      </p>
    </div>
  );
}
