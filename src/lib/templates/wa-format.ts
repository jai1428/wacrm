export interface WaSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  mono?: boolean;
  /** An unfilled {{n}} placeholder. */
  variable?: boolean;
}

/** Fill {{1}}, {{2}}… with samples; blanks stay as placeholders. */
export function fillVariables(text: string, samples: string[]): string {
  return text.replace(/\{\{(\d+)\}\}/g, (m, n) => {
    const v = samples[Number(n) - 1]?.trim();
    return v ? v : m;
  });
}

const TOKEN = /(```[\s\S]+?```|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|\{\{\d+\}\})/g;

/**
 * Split one line of WhatsApp text into styled pieces: *bold*, _italic_,
 * ~strike~, ```monospace``` and leftover {{n}} placeholders. Styles can
 * nest one level, e.g. *_bold italic_*.
 */
export function parseWaLine(line: string, inherited: Omit<WaSegment, 'text'> = {}): WaSegment[] {
  const out: WaSegment[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    const tok = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push({ text: line.slice(last, at), ...inherited });
    if (tok.startsWith('```')) out.push({ text: tok.slice(3, -3), ...inherited, mono: true });
    else if (tok.startsWith('{{')) out.push({ text: tok, ...inherited, variable: true });
    else {
      const inner = tok.slice(1, -1);
      const style = tok[0] === '*' ? { bold: true } : tok[0] === '_' ? { italic: true } : { strike: true };
      out.push(...parseWaLine(inner, { ...inherited, ...style }));
    }
    last = at + tok.length;
  }
  if (last < line.length) out.push({ text: line.slice(last), ...inherited });
  return out;
}
