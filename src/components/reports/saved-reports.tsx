'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Bookmark, BookmarkPlus, Trash2, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/use-auth'
import { createClient } from '@/lib/supabase/client'
import { pickSavedParams, savedSearch } from '@/lib/reports/saved'
import { cn } from '@/lib/utils'

interface SavedRow {
  id: string
  name: string
  params: unknown
  shared: boolean
  user_id: string
}

/** Saved views of the Reports page: yours, and the ones shared with the workspace. */
export function SavedReportsMenu({ manager, suggestedName }: { manager: boolean; suggestedName: string }) {
  const t = useTranslations('Reports.saved')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { user, accountId } = useAuth()
  const [rows, setRows] = useState<SavedRow[] | null>(null)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [shared, setShared] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await createClient().from('saved_reports').select('id, name, params, shared, user_id').order('name')
    if (error) console.error('[reports] saved views failed:', error)
    setRows((data ?? []) as SavedRow[])
  }, [])

  useEffect(() => {
    // Loaded once when the page opens; refreshed after each change below.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const save = async () => {
    if (!user || !accountId || !name.trim()) return
    setSaving(true)
    const { error } = await createClient()
      .from('saved_reports')
      .insert({
        account_id: accountId,
        user_id: user.id,
        name: name.trim().slice(0, 80),
        params: pickSavedParams(new URLSearchParams(searchParams.toString())),
        shared: manager && shared,
      })
    setSaving(false)
    if (error) {
      toast.error(error.message.includes('up to 50') ? t('limit') : t('saveFailed'))
      return
    }
    toast.success(t('savedToast', { name: name.trim() }))
    setOpen(false)
    void load()
  }

  const remove = async (row: SavedRow) => {
    const { error } = await createClient().from('saved_reports').delete().eq('id', row.id)
    if (error) {
      toast.error(t('deleteFailed'))
      return
    }
    toast.success(t('deletedToast', { name: row.name }))
    void load()
  }

  const mine = (rows ?? []).filter((r) => r.user_id === user?.id)
  const others = (rows ?? []).filter((r) => r.user_id !== user?.id)
  const item = (r: SavedRow) => {
    const canDelete = r.user_id === user?.id || (r.shared && manager)
    return (
      <DropdownMenuItem key={r.id} onClick={() => router.replace(`${pathname}?${savedSearch(r.params)}`, { scroll: false })} className="group">
        <span className="min-w-0 flex-1 truncate">{r.name}</span>
        {r.shared ? <Users className="ml-2 size-3.5 text-muted-foreground" aria-label={t('sharedBadge')} /> : null}
        {canDelete ? (
          <button
            type="button"
            className="ml-1 rounded p-0.5 text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100"
            aria-label={t('delete', { name: r.name })}
            onClick={(e) => {
              e.stopPropagation()
              void remove(r)
            }}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </DropdownMenuItem>
    )
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'print:hidden')}>
          <Bookmark className="mr-1.5 size-4" aria-hidden />
          {t('button')}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuItem
            onClick={() => {
              setName(suggestedName)
              setShared(false)
              setOpen(true)
            }}
          >
            <BookmarkPlus className="mr-2 size-4" aria-hidden />
            {t('saveView')}
          </DropdownMenuItem>
          {mine.length ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t('mine')}</DropdownMenuLabel>
                {mine.map(item)}
              </DropdownMenuGroup>
            </>
          ) : null}
          {others.length ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t('sharedWithMe')}</DropdownMenuLabel>
                {others.map(item)}
              </DropdownMenuGroup>
            </>
          ) : null}
          {rows && !rows.length ? <p className="px-2 py-2 text-xs text-muted-foreground">{t('none')}</p> : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('dialogTitle')}</DialogTitle>
            <DialogDescription>{t('dialogDescription')}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="saved-report-name">{t('name')}</Label>
              <Input id="saved-report-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>
            {manager ? (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={shared} onCheckedChange={(v) => setShared(v === true)} className="mt-0.5" />
                <span>
                  {t('share')}
                  <span className="block text-xs text-muted-foreground">{t('shareHint')}</span>
                </span>
              </label>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" disabled={saving || !name.trim()}>
                {t('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
