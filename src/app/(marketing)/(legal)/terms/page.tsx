import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  alternates: { canonical: `${BRAND.url}/terms` },
  title: "Terms of Service",
  description: `The terms that apply when you use ${BRAND.name}.`,
};

const CONTACT_EMAIL = "likejai@gmail.com";

export default function TermsPage() {
  return (
    <>
      <h1>Terms of Service</h1>
      <p className="text-sm text-muted-foreground">Effective date: 21 December 2026</p>

      <p>
        These terms apply to your use of {BRAND.name}, a WhatsApp CRM service operated by {BRAND.company}{' '}
        (&quot;we&quot;, &quot;us&quot;). By creating an account or using {BRAND.name}, you agree to them.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must provide accurate information and keep your login details secure.</li>
        <li>You are responsible for the activity of everyone you invite to your workspace.</li>
      </ul>

      <h2>Acceptable use</h2>
      <ul>
        <li>
          You must follow Meta&apos;s WhatsApp Business Messaging Policy and WhatsApp Business Terms,
          including getting people&apos;s permission before you message them.
        </li>
        <li>You must not use {BRAND.name} to send spam, illegal content, or content that harms others.</li>
        <li>You must not try to break, overload or gain unauthorised access to the service.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        You keep ownership of the contacts, messages and other content you add to {BRAND.name}. You give
        us permission to store and process that content only as needed to provide the service. Our{" "}
        <Link href="/privacy">Privacy Policy</Link> explains how we handle personal information.
      </p>

      <h2>Third-party services</h2>
      <p>
        Messaging relies on Meta&apos;s WhatsApp Business Platform. Meta may charge for messages, limit
        or suspend accounts under its own policies, and we are not responsible for Meta&apos;s services.
      </p>

      <h2>Message and AI charges</h2>
      <ul>
        <li>
          Meta bills its WhatsApp message charges to your own WhatsApp Business account. You are
          responsible for keeping a valid payment method with Meta. We do not pay or advance Meta&apos;s
          charges for you.
        </li>
        <li>
          On each template message sent through {BRAND.name}, we charge a platform fee of 10% of Meta&apos;s
          published rate for that message, paid from your prepaid {BRAND.name} message wallet. Template
          sending pauses when the message wallet is empty.
        </li>
        <li>
          If you use {BRAND.name} AI, it is charged by tokens from your prepaid {BRAND.name} AI wallet, a separate
          balance from the message wallet. One credit equals 1,000 tokens, counting the input and output
          tokens the AI model reports for each call. AI pauses when the AI wallet is empty. If you connect
          your own AI provider key instead, your provider bills you directly.
        </li>
        <li>
          Wallet balances can only be used for {BRAND.name} services, and one wallet&apos;s balance cannot be
          used for the other. The minimum recharge is ₹500. Fees and rates in force are shown in the
          app before you send.
        </li>
      </ul>

      <h2>Availability</h2>
      <p>
        We work to keep {BRAND.name} available and secure, but the service is provided &quot;as is&quot;
        without guarantees of uninterrupted operation.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the extent the law allows, we are not liable for indirect or consequential losses arising
        from your use of {BRAND.name}.
      </p>

      <h2>Ending your use</h2>
      <p>
        You can stop using {BRAND.name} and ask us to delete your account at any time. We may suspend
        accounts that break these terms.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms and will post the new version on this page.</p>

      <h2>Contact</h2>
      <p>
        Questions about these terms can be sent to{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </>
  );
}
