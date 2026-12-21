import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  alternates: { canonical: "https://metawox.com/terms" },
  title: "Terms of Service",
  description: "The terms that apply when you use Metawox.",
};

const CONTACT_EMAIL = "likejai@gmail.com";

export default function TermsPage() {
  return (
    <>
      <h1>Terms of Service</h1>
      <p className="text-sm text-muted-foreground">Effective date: 20 December 2026</p>

      <p>
        These terms apply to your use of Metawox, a WhatsApp CRM service operated by Growwlisting
        (&quot;we&quot;, &quot;us&quot;). By creating an account or using Metawox, you agree to them.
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
        <li>You must not use Metawox to send spam, illegal content, or content that harms others.</li>
        <li>You must not try to break, overload or gain unauthorised access to the service.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        You keep ownership of the contacts, messages and other content you add to Metawox. You give
        us permission to store and process that content only as needed to provide the service. Our{" "}
        <Link href="/privacy">Privacy Policy</Link> explains how we handle personal information.
      </p>

      <h2>Third-party services</h2>
      <p>
        Messaging relies on Meta&apos;s WhatsApp Business Platform. Meta may charge for messages, limit
        or suspend accounts under its own policies, and we are not responsible for Meta&apos;s services.
      </p>

      <h2>Availability</h2>
      <p>
        We work to keep Metawox available and secure, but the service is provided &quot;as is&quot;
        without guarantees of uninterrupted operation.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the extent the law allows, we are not liable for indirect or consequential losses arising
        from your use of Metawox.
      </p>

      <h2>Ending your use</h2>
      <p>
        You can stop using Metawox and ask us to delete your account at any time. We may suspend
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
