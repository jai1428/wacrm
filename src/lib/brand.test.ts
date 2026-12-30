import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { BRAND, brandCatalogue, brandText, rewriteBrand } from './brand'

const NEW = { name: 'Acme Chat', domain: 'acme.in', url: 'https://acme.in', supportEmail: 'help@acme.in' }

describe('rewriteBrand', () => {
  it('swaps the name, domain, site address and support email', () => {
    expect(
      rewriteBrand('Metawox AI is paused. Write to support@metawox.com or open https://metawox.com/pricing. Links look like metawox.com/l/offer.', NEW),
    ).toBe('Acme Chat AI is paused. Write to help@acme.in or open https://acme.in/pricing. Links look like acme.in/l/offer.')
  })

  it("keeps words that only contain the name, and Indian-language text around it", () => {
    expect(rewriteBrand('isMetawox AskMetawox', NEW)).toBe('isMetawox AskMetawox')
    expect(rewriteBrand('Metawox में मेन्यू', NEW)).toBe('Acme Chat में मेन्यू')
    expect(rewriteBrand("Metawox's inbox, Metawox-এ", NEW)).toBe("Acme Chat's inbox, Acme Chat-এ")
  })

  it('leaves text alone while the brand is the original', () => {
    const same = { name: 'Metawox', domain: 'metawox.com', url: 'https://metawox.com', supportEmail: 'support@metawox.com' }
    expect(rewriteBrand('Metawox', same)).toBe('Metawox')
    expect(brandText('Metawox AI')).toBe(`${BRAND.name} AI`)
  })
})

describe('brandCatalogue', () => {
  it('rewrites every string in nested messages without touching keys or other values', () => {
    const out = brandCatalogue({ a: { title: 'Metawox', n: 3, list: ['metawox.com'] } })
    expect(out).toEqual({ a: { title: BRAND.name, n: 3, list: [BRAND.domain] } })
  })
})

describe('BRAND', () => {
  it('has a name that is safe inside translated messages', () => {
    expect(BRAND.name).toMatch(/^[\p{L}\p{N} .&-]+$/u)
    expect(BRAND.url).toBe(`https://${BRAND.domain}`)
    expect(BRAND.url.endsWith('/')).toBe(false)
  })
})

/* Guard: new screens use BRAND instead of writing the name or domain. */
const SRC = join(__dirname, '..')
const ALLOWED = new Set([
  'lib/brand.ts',
  'content/llms.ts',
  // Still name the brand directly; change these by hand when rebranding
  // (listed in docs/REBRAND.md). Don't add to this list.
  'components/settings/ai-config.tsx',
  'components/settings/wallets-panel.tsx',
  'app/admin/(panel)/whatsapp/page.tsx',
  'app/api/ai/config/route.ts',
  'lib/instagram/api.ts',
  'app/admin/(auth)/setup-2fa/setup-two-factor.tsx',
  'lib/ai/config.ts',
  'lib/developers/spec.ts',
  'app/api/whatsapp/config/route.ts',
  'lib/crm/providers.ts',
  'components/settings/language-card.tsx',
])
const TOKEN = /(?<![A-Za-z0-9_])Metawox(?![A-Za-z0-9_])|metawox\.com/

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) files(p, out)
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

describe('brand guard', () => {
  it('no user-facing text in src names the brand directly (use BRAND from @/lib/brand)', () => {
    const found: string[] = []
    for (const file of files(SRC)) {
      const rel = relative(SRC, file).split('\\').join('/')
      if (ALLOWED.has(rel) || rel.startsWith('i18n/')) continue
      const text = readFileSync(file, 'utf8')
      if (!TOKEN.test(text)) continue
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const visit = (n: ts.Node) => {
        const isText =
          ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) ||
          ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)
        if (isText && !ts.isImportDeclaration(n.parent) && TOKEN.test((n as ts.LiteralLikeNode).text)) {
          const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf))
          found.push(`${rel}:${line + 1}`)
        }
        ts.forEachChild(n, visit)
      }
      visit(sf)
    }
    expect(found).toEqual([])
  })
})
