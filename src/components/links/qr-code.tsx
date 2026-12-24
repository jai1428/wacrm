'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Dark/light grid for `text`, or null if it is too long for a QR code. */
export function qrMatrix(text: string): boolean[][] | null {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    const n = qr.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
  } catch {
    return null;
  }
}

function pathFor(matrix: boolean[][], margin: number): string {
  let d = '';
  matrix.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }),
  );
  return d;
}

function downloadPng(matrix: boolean[][], filename: string) {
  const margin = 4;
  const scale = 16;
  const size = (matrix.length + margin * 2) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  matrix.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
    }),
  );
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = filename;
  a.click();
}

/** A scannable QR code for `value`, with a PNG download for print. */
export function QrCode({
  value,
  size = 160,
  filename = 'whatsapp-qr.png',
  label,
}: {
  value: string;
  size?: number;
  filename?: string;
  label: string;
}) {
  const t = useTranslations('QrCode');
  const matrix = useMemo(() => qrMatrix(value), [value]);
  if (!matrix) {
    return <p className="text-xs text-destructive">{t('tooLong')}</p>;
  }
  const margin = 2;
  const box = matrix.length + margin * 2;

  return (
    <div className="flex flex-col items-start gap-2">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${box} ${box}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        className="rounded-md border border-border bg-white"
      >
        <rect width={box} height={box} fill="#ffffff" />
        <path d={pathFor(matrix, margin)} fill="#000000" />
      </svg>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => downloadPng(matrix, filename)}
        className="border-border text-muted-foreground hover:bg-muted"
      >
        <Download className="h-3.5 w-3.5" />
        {t('download')}
      </Button>
    </div>
  );
}
