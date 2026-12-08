import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalLayout } from '@/components/LegalLayout';
import { BUSINESS_DETAILS } from '@/src/lib/utm';

export const metadata: Metadata = {
  title: 'Business Details, SDK Audit & Licensing',
  description:
    'Verified business details, third-party SDK audit, font and image licenses, and accessibility standards for NutriScan.',
};

export default function ComplianceOverviewPage() {
  return (
    <LegalLayout
      eyebrow="Transparency & Trust"
      title="Business Details, SDK Audit & Licenses"
      subtitle="Complete disclosure of who operates NutriScan, every third-party SDK included in the application, font and image licensing, and WCAG accessibility commitments."
    >
      <section className="space-y-3">
        <h2 className="font-headline text-lg font-bold">1. Business Details</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Service & Operator
            </dt>
            <dd className="font-semibold text-sm mt-0.5">
              {BUSINESS_DETAILS.brandName} by {BUSINESS_DETAILS.operatorName}
            </dd>
          </div>
          <div className="p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Official Website
            </dt>
            <dd className="font-semibold text-sm mt-0.5">
              <a href={BUSINESS_DETAILS.websiteUrl} className="underline">
                {BUSINESS_DETAILS.domain}
              </a>
            </dd>
          </div>
          <div className="p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Support & Privacy Email
            </dt>
            <dd className="font-semibold text-sm mt-0.5">
              <a href={`mailto:${BUSINESS_DETAILS.supportEmail}`} className="underline">
                {BUSINESS_DETAILS.supportEmail}
              </a>
            </dd>
          </div>
          <div className="p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Phone & Support Hours
            </dt>
            <dd className="font-semibold text-sm mt-0.5">
              <a href={BUSINESS_DETAILS.phoneHref} className="underline">
                {BUSINESS_DETAILS.phoneDisplay}
              </a>{' '}
              · {BUSINESS_DETAILS.supportHours} ({BUSINESS_DETAILS.jurisdiction})
            </dd>
          </div>
        </dl>
      </section>

      <section className="space-y-3">
        <h2 className="font-headline text-lg font-bold">2. Third-Party SDK & Runtime Audit</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          All unused packages have been pruned from this application. NutriScan loads{' '}
          <strong>zero advertising SDKs, zero cross-site tracking pixels, and zero session-replay scripts</strong>.
          The complete list of active runtimes and SDKs is below:
        </p>
        <div className="overflow-x-auto rounded-2xl border border-light-outline-variant/50 dark:border-dark-outline-variant/50">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                <th className="p-3 font-semibold">SDK / Runtime</th>
                <th className="p-3 font-semibold">Scope</th>
                <th className="p-3 font-semibold">Purpose & Data Boundary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/30 dark:divide-dark-outline-variant/30 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  Python 3.11 Backend (stdlib)
                </td>
                <td className="p-3">Server-side</td>
                <td className="p-3">
                  Handles all food analysis, medical checks, recipe filtering, rate limiting, and
                  compliance endpoints with zero third-party pip packages.
                </td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  Google Gemini REST API
                </td>
                <td className="p-3">Server-side (Python)</td>
                <td className="p-3">
                  Invoked exclusively from the Python backend with server-side credentials; never
                  called from the browser.
                </td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  Firebase Web SDK (Auth + Firestore)
                </td>
                <td className="p-3">Client-side</td>
                <td className="p-3">
                  Provides Email, Google, and Guest authentication plus owner-isolated Firestore
                  records protected by strict security rules.
                </td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  Next.js + React + Tailwind CSS
                </td>
                <td className="p-3">Web UI</td>
                <td className="p-3">Core web application framework and responsive styling.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  Lucide React
                </td>
                <td className="p-3">Web UI</td>
                <td className="p-3">Open-source vector UI icons (ISC License).</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">3. Licensed Fonts & Images</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>
            <strong>Typography:</strong> Wix Madefor Display, Instrument Sans, and Source Code Pro
            are self-hosted via Next.js font optimization under the{' '}
            <strong>SIL Open Font License (OFL) 1.1</strong>.
          </li>
          <li>
            <strong>Icons & Brand Mark:</strong> UI icons are licensed under the{' '}
            <strong>ISC License</strong> (Lucide Icons). The NutriScan leaf favicon is an original
            SVG created specifically for NutriScan.
          </li>
          <li>
            <strong>Food Photographs:</strong> NutriScan does not use unlicensed stock imagery. All
            food images displayed in your pantry or scan reports are photographs you capture or
            upload directly, stored locally on your device.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">
          4. Accessibility & Honest Representation
        </h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          NutriScan is designed for WCAG 2.1 AA contrast across both light and dark modes, full
          keyboard navigation (including Skip-to-Content links, visible focus rings, and Escape
          shortcuts for dialogs), descriptive alt text on all images, and honest informational
          copy without fabricated reviews, countdown traps, or unsupported medical guarantees.
        </p>
        <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant pt-1">
          Need to exercise your privacy rights? Visit{' '}
          <Link href="/data-deletion" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            Data Deletion
          </Link>{' '}
          or{' '}
          <Link href="/unsubscribe" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            Unsubscribe
          </Link>
          .
        </p>
      </section>
    </LegalLayout>
  );
}
