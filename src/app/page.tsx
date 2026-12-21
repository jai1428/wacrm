import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { LandingPage } from '@/components/landing/landing-page'

export const metadata: Metadata = {
  title: { absolute: 'Metawox — WhatsApp CRM and shared inbox for your team' },
  description:
    'One shared WhatsApp inbox, broadcasts, automations and AI replies for growing Indian businesses, on the official WhatsApp Business Platform. Start a 14-day free trial.',
  openGraph: {
    title: 'Metawox — WhatsApp CRM and shared inbox for your team',
    description:
      'One shared WhatsApp inbox, broadcasts, automations and AI replies on the official WhatsApp Business Platform.',
    url: 'https://metawox.com',
    siteName: 'Metawox',
    images: [{ url: '/metawox-logo.png', width: 1200, height: 202, alt: 'Metawox' }],
    type: 'website',
  },
}

// Signed-in users go straight to their workspace; everyone else sees
// the public landing page.
export default async function RootPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (user) redirect('/dashboard')

  return <LandingPage />
}
