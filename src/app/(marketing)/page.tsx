import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { LandingPage } from '@/components/landing/landing-page'
import { pageMetadata } from '@/components/marketing/feature-page'
import { BRAND } from '@/lib/brand'

export const metadata = pageMetadata({
  title: 'WhatsApp CRM and Shared Team Inbox for Business',
  description:
    `${BRAND.name} is a WhatsApp CRM with a shared team inbox, bulk broadcasts, no-code automation, an AI chatbot and sales pipelines on the official WhatsApp Business API. Start a 14-day free trial.`,
  path: '/',
})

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
