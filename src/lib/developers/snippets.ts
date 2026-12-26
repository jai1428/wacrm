// Ready-to-copy request examples for the developer portal (#42).
// Pure string building from the spec, so the pages, tests and any
// future "try it" panel show exactly the same code.

import { API_BASE_PATH, EXAMPLE_KEY, examplePath, type Endpoint } from './spec';

export const SNIPPET_LANGUAGES = [
  { id: 'curl', label: 'curl' },
  { id: 'node', label: 'Node.js' },
  { id: 'python', label: 'Python' },
  { id: 'php', label: 'PHP' },
] as const;

export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number]['id'];

function json(value: unknown, indent = 2): string {
  return JSON.stringify(value, null, indent);
}

/** Indent every line after the first. */
function indentRest(text: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return text.split('\n').map((line, i) => (i === 0 ? line : pad + line)).join('\n');
}

/** Python literal for a JSON value (True/False/None). */
function pyLiteral(value: unknown, depth = 0): string {
  const pad = '    '.repeat(depth + 1);
  const end = '    '.repeat(depth);
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return `[\n${value.map((v) => pad + pyLiteral(v, depth + 1)).join(',\n')},\n${end}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${pyLiteral(v, depth + 1)}`).join(',\n')},\n${end}}`;
}

/** PHP array literal for a JSON value. */
function phpLiteral(value: unknown, depth = 0): string {
  const pad = '    '.repeat(depth + 1);
  const end = '    '.repeat(depth);
  if (value === null || value === undefined) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return `[\n${value.map((v) => pad + phpLiteral(v, depth + 1)).join(',\n')},\n${end}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '[]';
  return `[\n${entries.map(([k, v]) => `${pad}'${k}' => ${phpLiteral(v, depth + 1)}`).join(',\n')},\n${end}]`;
}

/** Shell single-quote escaping. */
function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

export function requestUrl(baseUrl: string, e: Endpoint): string {
  return `${baseUrl.replace(/\/+$/, '')}${API_BASE_PATH}${examplePath(e)}`;
}

export function buildSnippet(lang: SnippetLanguage, e: Endpoint, baseUrl: string, apiKey = EXAMPLE_KEY): string {
  const url = requestUrl(baseUrl, e);
  const body = e.bodyExample;
  const hasBody = body !== undefined && e.method !== 'GET' && e.method !== 'DELETE';

  switch (lang) {
    case 'curl': {
      const lines = [`curl${e.method === 'GET' ? '' : ` -X ${e.method}`} ${url}`, `  -H "Authorization: Bearer ${apiKey}"`];
      if (hasBody) {
        lines.push('  -H "Content-Type: application/json"');
        lines.push(`  -d ${shellQuote(json(body))}`);
      }
      return lines.join(' \\\n');
    }
    case 'node': {
      const opts = [`  method: '${e.method}',`, '  headers: {', `    Authorization: 'Bearer ' + process.env.METAWOX_API_KEY,`];
      if (hasBody) opts.push(`    'Content-Type': 'application/json',`);
      opts.push('  },');
      if (hasBody) opts.push(`  body: JSON.stringify(${indentRest(json(body), 2)}),`);
      return [
        `const res = await fetch('${url}', {`,
        ...opts,
        '});',
        'const { data, error } = await res.json();',
        "if (!res.ok) throw new Error(`${error.code}: ${error.message}`);",
        'console.log(data);',
      ].join('\n');
    }
    case 'python': {
      const call = [`    "${url}",`, '    headers={"Authorization": f"Bearer {os.environ[\'METAWOX_API_KEY\']}"},'];
      if (hasBody) call.push(`    json=${indentRest(pyLiteral(body), 4)},`);
      call.push('    timeout=30,');
      return [
        'import os',
        'import requests',
        '',
        `res = requests.${e.method.toLowerCase()}(`,
        ...call,
        ')',
        'body = res.json()',
        'if not res.ok:',
        '    raise RuntimeError(f"{body[\'error\'][\'code\']}: {body[\'error\'][\'message\']}")',
        'print(body["data"])',
      ].join('\n');
    }
    case 'php': {
      const opts = [
        `    CURLOPT_CUSTOMREQUEST => '${e.method}',`,
        '    CURLOPT_RETURNTRANSFER => true,',
        '    CURLOPT_HTTPHEADER => [',
        "        'Authorization: Bearer ' . getenv('METAWOX_API_KEY'),",
      ];
      if (hasBody) opts.push("        'Content-Type: application/json',");
      opts.push('    ],');
      if (hasBody) opts.push(`    CURLOPT_POSTFIELDS => json_encode(${indentRest(phpLiteral(body), 4)}),`);
      return [
        '<?php',
        `$ch = curl_init('${url}');`,
        'curl_setopt_array($ch, [',
        ...opts,
        ']);',
        '$body = json_decode(curl_exec($ch), true);',
        '$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);',
        'curl_close($ch);',
        'if ($status >= 400) {',
        "    throw new Exception($body['error']['code'] . ': ' . $body['error']['message']);",
        '}',
        "print_r($body['data']);",
      ].join('\n');
    }
  }
}

/** Signature checks for webhook receivers, one per language. */
export const SIGNATURE_SNIPPETS: Record<SnippetLanguage, string> = {
  curl: [
    '# Check a saved delivery by hand. Put the raw body in body.json,',
    '# the X-Wacrm-Signature header in SIG and your secret in SECRET.',
    "T=$(echo \"$SIG\" | sed -E 's/.*t=([0-9]+).*/\\1/')",
    "V1=$(echo \"$SIG\" | sed -E 's/.*v1=([0-9a-f]+).*/\\1/')",
    'EXPECTED=$(printf \'%s.%s\' "$T" "$(cat body.json)" | openssl dgst -sha256 -hmac "$SECRET" | sed \'s/^.* //\')',
    '[ "$EXPECTED" = "$V1" ] && echo "valid" || echo "NOT valid"',
  ].join('\n'),
  node: [
    "import crypto from 'node:crypto';",
    '',
    '// rawBody: the request body exactly as received (a string or Buffer),',
    '// before any JSON parsing. header: the X-Wacrm-Signature value.',
    'export function isFromMetawox(rawBody, header, secret, toleranceSeconds = 300) {',
    "  const match = /t=(\\d+),v1=([0-9a-f]{64})/.exec(header ?? '');",
    '  if (!match) return false;',
    '  const [, t, v1] = match;',
    '  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSeconds) return false;',
    "  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');",
    "  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(v1, 'hex'));",
    '}',
  ].join('\n'),
  python: [
    'import hashlib',
    'import hmac',
    'import re',
    'import time',
    '',
    '# raw_body: the request body bytes exactly as received.',
    '# header: the X-Wacrm-Signature value.',
    'def is_from_metawox(raw_body: bytes, header: str, secret: str, tolerance: int = 300) -> bool:',
    '    match = re.fullmatch(r"t=(\\d+),v1=([0-9a-f]{64})", header or "")',
    '    if not match:',
    '        return False',
    '    t, v1 = match.groups()',
    '    if abs(time.time() - int(t)) > tolerance:',
    '        return False',
    '    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()',
    '    return hmac.compare_digest(expected, v1)',
  ].join('\n'),
  php: [
    '<?php',
    '// $rawBody = file_get_contents(\'php://input\');',
    "// $header = $_SERVER['HTTP_X_WACRM_SIGNATURE'] ?? '';",
    'function is_from_metawox(string $rawBody, string $header, string $secret, int $tolerance = 300): bool {',
    "    if (!preg_match('/^t=(\\d+),v1=([0-9a-f]{64})$/', $header, $m)) {",
    '        return false;',
    '    }',
    '    [, $t, $v1] = $m;',
    '    if (abs(time() - (int) $t) > $tolerance) {',
    '        return false;',
    '    }',
    "    $expected = hash_hmac('sha256', $t . '.' . $rawBody, $secret);",
    '    return hash_equals($expected, $v1);',
    '}',
  ].join('\n'),
};
