'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, FlaskConical, Loader2, Trophy } from 'lucide-react';
import { toast } from 'sonner';

import { createClient } from '@/lib/supabase/client';
import {
  leaderOf,
  parseResults,
  rateOf,
  type AbLabel,
  type AbMetric,
  type ExperimentResults,
  type ExperimentStatus,
} from '@/lib/broadcasts/ab-test';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export interface Experiment {
  id: string;
  name: string;
  test_share: number;
  wait_minutes: number;
  metric: AbMetric;
  auto_send: boolean;
  status: ExperimentStatus;
  starts_at: string | null;
  decide_at: string | null;
  winner_label: AbLabel | null;
  winner_picked_by: 'auto' | 'person' | null;
  rest_broadcast_id: string | null;
  note: string | null;
  decided_at: string | null;
  created_at: string;
}

const COLS = 'id, name, test_share, wait_minutes, metric, auto_send, status, starts_at, decide_at, winner_label, winner_picked_by, rest_broadcast_id, note, decided_at, created_at';

const STATUS_STYLE: Record<ExperimentStatus, string> = {
  draft: 'border-border text-muted-foreground',
  testing: 'border-primary/30 bg-primary/10 text-primary',
  awaiting_approval: 'border-status-warning/30 bg-status-warning/10 text-status-warning',
  sending_winner: 'border-primary/30 bg-primary/10 text-primary',
  done: 'border-status-good/30 bg-status-good/10 text-status-good',
  cancelled: 'border-border text-muted-foreground',
};

export function StatusBadge({ status }: { status: ExperimentStatus }) {
  const t = useTranslations('AbTest');
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', STATUS_STYLE[status])}>
      {t(`status.${status}`)}
    </span>
  );
}

/** Recent A/B tests, for the Broadcasts page. */
export function AbTestList() {
  const t = useTranslations('AbTest');
  const locale = useLocale();
  const [rows, setRows] = useState<Experiment[] | null>(null);
  useEffect(() => {
    createClient()
      .from('broadcast_experiments')
      .select(COLS)
      .neq('status', 'draft')
      .order('created_at', { ascending: false })
      .limit(5)
      .then(({ data }) => setRows((data as Experiment[] | null) ?? []));
  }, []);
  if (!rows || rows.length === 0) return null;
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="mb-2 flex items-center gap-2 text-sm font-medium">
        <FlaskConical className="size-4 text-primary" aria-hidden />
        {t('listTitle')}
      </p>
      <ul className="divide-y divide-border">
        {rows.map((e) => (
          <li key={e.id}>
            <Link href={`/broadcasts/tests/${e.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-primary">
              <span className="truncate">{e.name}</span>
              <span className="flex shrink-0 items-center gap-2">
                {e.winner_label && (e.status === 'sending_winner' || e.status === 'done') ? (
                  <span className="text-xs text-muted-foreground">{t('winnerShort', { label: e.winner_label })}</span>
                ) : null}
                <StatusBadge status={e.status} />
                <span className="text-xs text-muted-foreground">{when.format(new Date(e.created_at))}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One A/B test: versions, results, winner and actions. */
export function AbTestDetail({ id }: { id: string }) {
  const t = useTranslations('AbTest');
  const locale = useLocale();
  const [exp, setExp] = useState<Experiment | null>(null);
  const [results, setResults] = useState<ExperimentResults | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = createClient();
    const [{ data: e, error: eErr }, { data: r, error: rErr }] = await Promise.all([
      db.from('broadcast_experiments').select(COLS).eq('id', id).maybeSingle(),
      db.rpc('experiment_results', { p_experiment: id }),
    ]);
    if (eErr || rErr || !e) {
      setError(true);
      return;
    }
    setExp(e as Experiment);
    setResults(parseResults(r));
  }, [id]);

  useEffect(() => {
    const first = window.setTimeout(load, 0);
    return () => window.clearTimeout(first);
  }, [load]);

  const live = exp?.status === 'testing' || exp?.status === 'sending_winner';
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [live, load]);

  const leader = useMemo(() => (exp && results ? leaderOf(results.variants, exp.metric) : null), [exp, results]);
  const pct = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }), [locale]);
  const num = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const when = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);

  async function sendWinner(label: AbLabel) {
    setBusy(label);
    const { error: err } = await createClient().rpc('experiment_send_winner', { p_experiment: id, p_label: label });
    setBusy(null);
    if (err) {
      toast.error(err.message);
      return;
    }
    toast.success(t('toastWinnerSent', { label }));
    load();
  }

  async function cancel() {
    setBusy('cancel');
    const db = createClient();
    const { error: err } = await db.from('broadcast_experiments').update({ status: 'cancelled' }).eq('id', id);
    if (!err) await db.from('experiment_holdouts').delete().eq('experiment_id', id);
    setBusy(null);
    if (err) {
      toast.error(err.message);
      return;
    }
    toast.success(t('toastCancelled'));
    load();
  }

  if (error) return <p className="py-10 text-center text-sm text-muted-foreground">{t('notFound')}</p>;
  if (!exp || !results) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  const metricLabel = t(`metrics.${exp.metric}`);
  const canPick = exp.status === 'testing' || exp.status === 'awaiting_approval';
  const perVersionCount = results.variants[0]?.recipients ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="icon" render={<Link href="/broadcasts" />} aria-label={t('back')}>
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-foreground">{exp.name}</h1>
              <StatusBadge status={exp.status} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('settingsLine', {
                share: exp.test_share,
                hours: exp.wait_minutes / 60,
                metric: metricLabel,
                then: exp.auto_send ? t('auto') : t('ask'),
              })}
            </p>
          </div>
        </div>
        {canPick ? (
          <Button variant="outline" size="sm" onClick={cancel} disabled={busy !== null} className="border-border text-muted-foreground">
            {busy === 'cancel' ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t('cancel')}
          </Button>
        ) : null}
      </div>

      <Banner exp={exp} results={results} leader={leader} when={when} num={num} perVersion={perVersionCount} metricLabel={metricLabel} />

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('col.version')}</TableHead>
              <TableHead className="text-right">{t('col.sent')}</TableHead>
              <TableHead className="text-right">{t('col.delivered')}</TableHead>
              <TableHead className="text-right">{t('metrics.reads')}</TableHead>
              <TableHead className="text-right">{t('metrics.replies')}</TableHead>
              <TableHead className="text-right">{t('metrics.clicks')}</TableHead>
              <TableHead className="text-right">{t('metrics.conversions')}</TableHead>
              {canPick ? <TableHead className="w-40"><span className="sr-only">{t('col.action')}</span></TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {results.variants.map((v) => {
              const lead = leader?.label === v.label && !leader.tie;
              const chosen = exp.winner_label === v.label && (exp.status === 'sending_winner' || exp.status === 'done');
              const r = (m: AbMetric) => (v.delivered > 0 ? pct.format(rateOf(v, m)) : '–');
              return (
                <TableRow key={v.label} className={cn((lead || chosen) && 'bg-primary/5')}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{v.label}</span>
                      <Link href={`/broadcasts/${v.broadcastId}`} className="font-medium hover:text-primary">
                        {v.template}
                      </Link>
                      {chosen ? <Trophy className="size-4 text-status-good" aria-label={t('winner')} /> : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {num.format(v.sent)}
                    {v.pending > 0 ? <div className="text-[11px] text-muted-foreground">{t('pending', { count: v.pending })}</div> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {v.sent > 0 ? pct.format(v.delivered / v.sent) : '–'}
                    {v.failed > 0 ? <div className="text-[11px] text-muted-foreground">{t('failed', { count: v.failed })}</div> : null}
                  </TableCell>
                  <TableCell className={cn('text-right tabular-nums', exp.metric === 'reads' && 'font-semibold')}>{r('reads')}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', exp.metric === 'replies' && 'font-semibold')}>{r('replies')}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', exp.metric === 'clicks' && 'font-semibold')}>{r('clicks')}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', exp.metric === 'conversions' && 'font-semibold')}>{r('conversions')}</TableCell>
                  {canPick ? (
                    <TableCell className="text-right">
                      <Button size="sm" variant={lead ? 'default' : 'outline'} onClick={() => sendWinner(v.label)} disabled={busy !== null || results.holdouts === 0}>
                        {busy === v.label ? <Loader2 className="size-3.5 animate-spin" /> : null}
                        {t('sendToRest', { label: v.label })}
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">{t('howCounted')}</p>
    </div>
  );
}

function Banner({
  exp,
  results,
  leader,
  when,
  num,
  perVersion,
  metricLabel,
}: {
  exp: Experiment;
  results: ExperimentResults;
  leader: ReturnType<typeof leaderOf>;
  when: Intl.DateTimeFormat;
  num: Intl.NumberFormat;
  perVersion: number;
  metricLabel: string;
}) {
  const t = useTranslations('AbTest');
  const leaderLine = leader
    ? leader.tie
      ? t('leaderTie')
      : t('leader', {
          label: leader.label,
          lift: leader.lift !== null ? Math.round(leader.lift * 100) : 0,
          hasLift: leader.lift !== null && leader.lift > 0 ? 'yes' : 'no',
          metric: metricLabel.toLowerCase(),
          sure: leader.confidence ?? 0,
          hasSure: leader.confidence !== null ? 'yes' : 'no',
        })
    : t('noResultsYet');

  let title = '';
  let body = leaderLine;
  switch (exp.status) {
    case 'testing':
      title = t('bannerTesting', { count: perVersion, rest: num.format(results.holdouts) });
      body = `${leaderLine} ${exp.decide_at ? t('decidesAt', { when: when.format(new Date(exp.decide_at)), auto: exp.auto_send ? 'yes' : 'no' }) : ''}`;
      break;
    case 'awaiting_approval':
      title = t('bannerAwaiting', { rest: num.format(results.holdouts) });
      body = `${exp.note && exp.note !== 'approval' ? t(`notes.${exp.note === 'tie' || exp.note === 'no_delivered' || exp.note === 'no_result' ? exp.note : 'approval'}`) : ''} ${leaderLine}`;
      break;
    case 'sending_winner':
    case 'done':
      title = t(exp.status === 'done' ? 'bannerDone' : 'bannerSending', {
        label: exp.winner_label ?? '',
        by: exp.winner_picked_by === 'auto' ? 'auto' : 'person',
      });
      break;
    case 'cancelled':
      title = t('bannerCancelled');
      break;
    default:
      title = t('status.draft');
  }

  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
      <p className="font-medium text-foreground">{title}</p>
      <p className="mt-0.5 text-muted-foreground">{body.trim()}</p>
      {exp.rest_broadcast_id ? (
        <Link href={`/broadcasts/${exp.rest_broadcast_id}`} className="mt-2 inline-block text-primary hover:underline">
          {t('openRest')}
        </Link>
      ) : null}
    </div>
  );
}
