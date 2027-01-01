import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { englishParts, mergeParts } from '@/i18n/load-messages'
import { pageTitleKey } from './page-title'

const dir = path.join(process.cwd(), 'src/app/(dashboard)')
const routes = readdirSync(dir).filter((d) => statSync(path.join(dir, d)).isDirectory())

describe('page titles', () => {
  it('names every app page with its menu label', async () => {
    const sidebar = (mergeParts(await englishParts()) as { Sidebar: Record<string, string> }).Sidebar
    for (const r of routes) {
      const key = pageTitleKey(`/${r}`)
      if (r !== 'dashboard') expect(key, r).not.toBe('dashboard')
      expect(sidebar[key], `${r} → ${key}`).toBeTruthy()
    }
  })

  it('prefers the longest path and ignores look-alike prefixes', () => {
    expect(pageTitleKey('/inbox/calls')).toBe('calls')
    expect(pageTitleKey('/inbox/abc')).toBe('inbox')
    expect(pageTitleKey('/reports')).toBe('reports')
    expect(pageTitleKey('/adsx')).toBe('dashboard')
  })
})
