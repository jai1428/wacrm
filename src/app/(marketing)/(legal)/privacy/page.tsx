import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  alternates: { canonical: `${BRAND.url}/privacy` },
  title: "Privacy Policy",
  description: `How ${BRAND.name} collects, uses and protects your information.`,
};

const CONTACT_EMAIL = "likejai@gmail.com";

export default function PrivacyPolicyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="text-sm text-muted-foreground">Effective date: 20 December 2026</p>

      <p>
        {BRAND.name} (&quot;{BRAND.name}&quot;, &quot;we&quot;, &quot;us&quot;) is a WhatsApp customer
        relationship management (CRM) service operated by {BRAND.company}. This policy explains what
        information we collect when you use {BRAND.domain} and the {BRAND.name} app, how we use it, and the
        choices you have.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li>
          <strong>Account information</strong> — your name, email address and password (stored in
          hashed form) when you create a {BRAND.name} account.
        </li>
        <li>
          <strong>Workspace and contact data</strong> — the contacts, notes, tags, deals and other
          records you or your team add to {BRAND.name}.
        </li>
        <li>
          <strong>WhatsApp messages</strong> — when a business connects its WhatsApp Business
          account, we receive and store the messages, media and delivery statuses exchanged through
          the WhatsApp Business Platform (Cloud API) provided by Meta, together with the sender&apos;s
          phone number and WhatsApp profile name.
        </li>
        <li>
          <strong>Technical information</strong> — basic logs such as IP address, browser type and
          timestamps, used to keep the service secure and working.
        </li>
      </ul>

      <h2>How we use information</h2>
      <ul>
        <li>To provide the service: showing conversations in the inbox, sending messages you ask us to send, and running the automations you set up.</li>
        <li>To keep accounts secure, prevent abuse and fix problems.</li>
        <li>To contact you about your account or important changes to the service.</li>
      </ul>
      <p>
        We do not sell personal information, and we do not use WhatsApp message content for
        advertising.
      </p>

      <h2>How information is shared</h2>
      <ul>
        <li>
          <strong>Meta (WhatsApp)</strong> — messages you send are delivered through Meta&apos;s WhatsApp
          Business Platform, subject to Meta&apos;s own terms and policies.
        </li>
        <li>
          <strong>Service providers</strong> — we use trusted providers to run {BRAND.name}, including
          Supabase (database and file storage) and Vercel (hosting). They process data only to
          provide their services to us.
        </li>
        <li>
          <strong>Legal reasons</strong> — we may disclose information if required by law or to
          protect the rights and safety of our users and others.
        </li>
      </ul>

      <h2>Data retention</h2>
      <p>
        We keep account and workspace data for as long as the account is active. Businesses using{' '}
        {BRAND.name} can delete contacts and conversations at any time. When an account is deleted, we
        delete its data from our active systems within 30 days, except where we must keep it longer
        to meet legal obligations.
      </p>

      <h2>Security</h2>
      <p>
        Data is sent over encrypted connections (HTTPS). Access tokens and other secrets are stored
        encrypted, and access to data is restricted to the workspace it belongs to.
      </p>

      <h2 id="data-deletion">Your choices and data deletion</h2>
      <p>
        You can access, correct or delete your information from your {BRAND.name} account settings. To
        ask us to delete your account and all associated data — or, if you messaged a business that
        uses {BRAND.name}, to ask for your messages and contact details to be removed — email us at{" "}
        <a href={`mailto:${CONTACT_EMAIL}?subject=${BRAND.name}%20data%20deletion%20request`}>{CONTACT_EMAIL}</a>{" "}
        with the subject &quot;Data deletion request&quot; and the phone number or email address
        concerned. We will confirm and complete the request within 30 days.
      </p>

      <h2>Children</h2>
      <p>{BRAND.name} is a business tool and is not intended for anyone under 18.</p>

      <h2>Changes to this policy</h2>
      <p>
        We may update this policy from time to time. We will post the new version on this page and
        update the effective date above.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about this policy can be sent to{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </>
  );
}
