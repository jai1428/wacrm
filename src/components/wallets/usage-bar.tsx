import { cn } from '@/lib/utils';
import { LEVEL_STYLE, usedPercent, walletLevel } from '@/lib/wallets/levels';

/**
 * How much of the last recharge is used. Yellow from 70% used, orange
 * from 80%, amber from 90%, red when empty (stopped).
 */
export function UsageBar({
  balance,
  base,
  className,
  showLabel = true,
}: {
  balance: number;
  base: number;
  className?: string;
  showLabel?: boolean;
}) {
  const used = usedPercent(balance, base);
  const level = walletLevel(balance, base);
  const style = LEVEL_STYLE[level];
  const rounded = Math.floor(used);
  return (
    <div className={className}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        aria-label={`${rounded}% of the last recharge used`}
        className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full transition-[width]', style.bar)}
          style={{ width: `${Math.max(used, level === 100 ? 100 : 2)}%` }}
        />
      </div>
      {showLabel && (
        <div className="mt-1.5 flex items-center justify-between text-xs">
          <span className="text-muted-foreground">{rounded}% used since last recharge</span>
          <span className={cn('font-medium', style.text)}>{style.label}</span>
        </div>
      )}
    </div>
  );
}

/** Legend for the colour steps. */
export function UsageLegend() {
  const steps: { level: 70 | 80 | 90 | 100; text: string }[] = [
    { level: 70, text: '70% used' },
    { level: 80, text: '80% used' },
    { level: 90, text: '90% used, alert sent' },
    { level: 100, text: 'Empty, stopped' },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {steps.map((s) => (
        <li key={s.level} className="flex items-center gap-1.5">
          <span className={cn('h-2.5 w-2.5 rounded-full', LEVEL_STYLE[s.level].bar)} aria-hidden />
          {s.text}
        </li>
      ))}
    </ul>
  );
}
