# Changing the brand

The product name, domain, support email, company name, logo paths and
theme colour live in one file: `src/lib/brand.ts`. Screens, public
pages, help articles, emails, push notifications, `/llms.txt`, the
website chat credit and all 11 languages read them from there.

## 1. In the code (one deploy)

1. **`src/lib/brand.ts`**: change `name`, `company`, `DOMAIN` (the
   site address and support email follow it) and `themeColor`. Keep the
   name to letters, digits, spaces and `. - &`; it goes inside
   translated messages.
2. **Logo files in `public/`**: replace them, keeping the file names and
   sizes (the names are listed under `logo` in `src/lib/brand.ts`):
   - `metawox-logo.png`: wide logo for light backgrounds (1200 × 202)
   - `metawox-logo-dark.png`: wide logo for dark backgrounds
   - `metawox-mark.png`: square mark
   - `metawox-icon-192.png` and `metawox-icon-512.png`: app icons
   - `metawox-icon-maskable-512.png`: app icon with safe padding
   - Also replace `src/app/icon.png`, `src/app/apple-icon.png` and
     `src/app/favicon.ico`.
   - Then raise the cache version in `public/sw.js` (`metawox-shell-v2`)
     so installed apps pick up the new icon.
3. **Colours**: the app's default theme is the `metawox` block in
   `src/app/globals.css` (light and dark). Change its colour values;
   keep the id `metawox`, because people's saved theme choice uses it.
4. **Twelve files still write the name or domain directly.** Search and
   replace `Metawox` and `metawox.com` in them (user-facing text only,
   not identifiers like `isMetawox` or `provider === 'metawox'`). They
   are listed at the top of `src/lib/brand.test.ts`:
   - `src/components/settings/ai-config.tsx`
   - `src/components/settings/wallets-panel.tsx`
   - `src/app/admin/(panel)/whatsapp/page.tsx`
   - `src/app/admin/(auth)/setup-2fa/setup-two-factor.tsx`
   - `src/app/api/ai/config/route.ts`
   - `src/app/api/whatsapp/config/route.ts`
   - `src/lib/ai/config.ts`
   - `src/lib/instagram/api.ts`
   - `src/lib/crm/providers.ts`
   - `src/lib/developers/spec.ts`
   - `src/components/settings/language-card.tsx` (14 languages)
   - `public/chat.js`: the "Chat by Metawox" credit under the website
     chat (it can use `cfg.brand`, which `/api/webchat/[id]` already sends)
5. Run `vitest run src/lib/brand.test.ts`. It fails if any screen
   writes the name or domain directly instead of using `BRAND`.

Translation files keep the original name (`Metawox`). It is replaced
with the new name when the messages load, so nothing needs
re-translating. The same goes for notices the database wrote, such as
wallet alerts.

## 2. Outside the code

- **Vercel**: add the new domain, set `NEXT_PUBLIC_SITE_URL` to it, and
  redirect the old domain to the new one. Keep the old domain working:
  customers have the website chat (`chat.js`) and chat button
  (`widget.js`) on their sites, pointing at it.
- **Supabase → Authentication**: site URL, redirect URLs, and the email
  templates (sign-up, password reset, invitations) with their sender
  name.
- **Meta app**: app name and icon, privacy policy, terms and data
  deletion links, and the webhook URLs (WhatsApp, Instagram, Messenger)
  on the new domain. Meta shows the app name to customers during
  Embedded Signup, and the name must not include Meta's trademarks.
- **Other services**: Razorpay, Google (Search Console, Business
  Profile), Shiprocket and CRM settings that store our address.
- **Email**: a support mailbox on the new domain.

## 3. What stays on purpose

These internal names keep `metawox`. Renaming them would break running
jobs, saved settings or customers' websites, and nobody sees them:

- database values and job names (`provider = 'metawox'`,
  `metawox-*-cron`)
- environment variables (`METAWOX_AI_API_KEY` and others)
- the theme id `metawox`
- browser storage keys and globals in `chat.js`, `widget.js` and
  `sw.js`
- the logo file names in `public/` (`metawox-logo.png` and others):
  replace the images, keep the names
