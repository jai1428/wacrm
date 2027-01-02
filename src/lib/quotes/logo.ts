/**
 * The workspace logo on quotations. Logos are saved as JPEG (the
 * settings dialog converts PNG/WebP in the browser), so the PDF can
 * carry the file as it is, without decoding it.
 */

import type { SupabaseClient } from '@supabase/supabase-js'

import { parseMediaUrl } from '@/lib/storage/media-ref'

export interface JpegImage {
  bytes: Uint8Array
  width: number
  height: number
  /** 1 = gray, 3 = colour. */
  components: 1 | 3
}

export const LOGO_MAX_BYTES = 1_500_000

/** Reads a JPEG's size and colour channels; null if it isn't a JPEG the PDF can carry (CMYK, broken). */
export function jpegInfo(bytes: Uint8Array): Omit<JpegImage, 'bytes'> | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    const len = (bytes[i + 2] << 8) | bytes[i + 3]
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6]
      const width = (bytes[i + 7] << 8) | bytes[i + 8]
      const components = bytes[i + 9]
      if (!width || !height || (components !== 1 && components !== 3)) return null
      return { width, height, components }
    }
    if (len < 2) return null
    i += 2 + len
  }
  return null
}

/**
 * The logo for a workspace's quotation, read straight from storage.
 * Only the workspace's own uploads are used; anything else (or a
 * missing file) means no logo.
 */
export async function loadQuoteLogo(admin: SupabaseClient, accountId: string, logoUrl: string | null | undefined): Promise<JpegImage | null> {
  const ref = parseMediaUrl(logoUrl)
  if (!ref || ref.owner.kind !== 'account' || ref.owner.id !== accountId.toLowerCase()) return null
  try {
    const { data, error } = await admin.storage.from(ref.bucket).download(ref.path)
    if (error || !data || data.size > LOGO_MAX_BYTES) return null
    const bytes = new Uint8Array(await data.arrayBuffer())
    const info = jpegInfo(bytes)
    return info ? { bytes, ...info } : null
  } catch {
    return null
  }
}

/** Fits a logo in a box, keeping its shape. */
export function fitLogo(width: number, height: number, maxW: number, maxH: number): { w: number; h: number } {
  const scale = Math.min(maxW / width, maxH / height)
  return { w: Math.round(width * scale * 100) / 100, h: Math.round(height * scale * 100) / 100 }
}
