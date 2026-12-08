import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalLayout } from '@/components/LegalLayout';
import { BUSINESS_DETAILS } from '@/src/lib/utm';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'How NutriScan minimizes personal data collection, protects local food photos, handles children’s age consent, and honors data deletion requests.',
};

export default function PrivacyPolicyPage() {
  return (
    <LegalLayout
      eyebrow="Legal & Privacy"
      title="Privacy Policy"
      subtitle="NutriScan is built on data minimization: we collect only the minimum information required to operate your food pantry, scan reports, and optional nutrition preferences."
    >
      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">1. Who Operates NutriScan</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          NutriScan ({BUSINESS_DETAILS.domain}) is operated by{' '}
          <strong>{BUSINESS_DETAILS.operatorName}</strong> ({BUSINESS_DETAILS.jurisdiction}). For
          privacy inquiries, data access, or deletion requests, contact{' '}
          <a
            href={`mailto:${BUSINESS_DETAILS.privacyEmail}`}
            className="underline font-medium text-light-on-surface dark:text-dark-on-surface"
          >
            {BUSINESS_DETAILS.privacyEmail}
          </a>{' '}
          or call{' '}
          <a
            href={BUSINESS_DETAILS.phoneHref}
            className="underline font-medium text-light-on-surface dark:text-dark-on-surface"
          >
            {BUSINESS_DETAILS.phoneDisplay}
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">2. Data Minimization: What We Collect</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          We only collect data strictly necessary for features you choose to use. We never require
          your phone number, home address, government ID, or payment card to use NutriScan.
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>
            <strong>Account basics:</strong> Display name (optional) and email address when signing
            in with Email or Google. Guest sessions use an anonymous Firebase session ID without
            collecting your email.
          </li>
          <li>
            <strong>Food pantry & scan summaries:</strong> Food names, storage dates, approximate
            nutrient notes, and saved recipes stored privately under your user ID in Firebase
            Firestore.
          </li>
          <li>
            <strong>Optional Personal Nutrition & Medical Conditions:</strong> Collected only if
            you explicitly enable Personal Nutrition. Isolated in a dedicated private document and
            never shared with advertisers.
          </li>
          <li>
            <strong>Food photos (Local-First):</strong> Full food images are compressed in your
            browser and saved locally in your browser&apos;s IndexedDB storage. During a scan, the
            compressed image is transmitted over HTTPS to our Python backend solely to generate the
            analysis and is not permanently stored on our servers.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">3. How We Use Your Data</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>Authenticate your account and isolate your private food records.</li>
          <li>
            Run visual food inspection, approximate nutrient estimation, informational medical
            condition checks, and Smart Kitchen recipe filtering via our Python backend.
          </li>
          <li>
            Respond to support inquiries you initiate and honor unsubscribe or data deletion
            requests.
          </li>
          <li>
            We <strong>never sell your personal data</strong>, run third-party behavioral ad
            networks, or use your health/nutrition profile for advertising.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">
          4. Children&apos;s Privacy & Age Consent (COPPA / GDPR-K / DPDP)
        </h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          NutriScan requires users creating an account to confirm they are at least{' '}
          <strong>16 years old</strong> (or the applicable age of digital consent in their
          jurisdiction), or that a <strong>parent or legal guardian</strong> has reviewed this
          Privacy Policy and provided explicit consent before any minor&apos;s dietary or health
          preferences are entered. Parents or guardians may inspect or delete a minor&apos;s data at
          any time through the{' '}
          <Link href="/data-deletion" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            Data Deletion Center
          </Link>{' '}
          or by emailing {BUSINESS_DETAILS.privacyEmail}.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">5. Data Retention & Your Rights</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          You control your data at all times. You may:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>
            Delete individual food items, saved recipes, or your entire Personal Nutrition profile
            instantly inside the app.
          </li>
          <li>
            Permanently erase all account records and request full account deletion anytime via our{' '}
            <Link href="/data-deletion" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
              Data Deletion Request page
            </Link>
            .
          </li>
          <li>
            Manage browser storage and opt out of optional UTM referral tracking anytime via our{' '}
            <Link href="/legal/cookies" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
              Cookie Policy
            </Link>
            .
          </li>
          <li>
            Unsubscribe from non-essential reminders or emails in one step via our{' '}
            <Link href="/unsubscribe" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
              Unsubscribe page
            </Link>
            .
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">6. Third-Party Processors</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          We keep third-party infrastructure minimal and audited: Google Firebase (Authentication
          and Firestore private database) and Google Gemini API (server-side food image and recipe
          analysis). See our full{' '}
          <Link href="/legal/compliance" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            Third-Party SDK Audit & Licensing page
          </Link>{' '}
          for exact details.
        </p>
      </section>
    </LegalLayout>
  );
}
