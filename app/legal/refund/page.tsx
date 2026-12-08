import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalLayout } from '@/components/LegalLayout';
import { BUSINESS_DETAILS } from '@/src/lib/utm';

export const metadata: Metadata = {
  title: 'Refund & Pricing Policy',
  description:
    'Transparent pricing and refund policy for NutriScan — currently free with zero hidden fees and clear refund commitments.',
};

export default function RefundPolicyPage() {
  return (
    <LegalLayout
      eyebrow="Transparent Billing"
      title="Refund & Pricing Policy"
      subtitle="Honest pricing with zero hidden fees, zero pre-checked add-ons, and zero cancellation obstacles."
    >
      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">1. Current Pricing: Free to Use</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          NutriScan is currently <strong>free to use</strong> for personal food scanning,
          approximate nutrient insights, medical condition suitability checks, pantry tracking, and
          Smart Kitchen recipe recommendations. No payment method is collected, and there are{' '}
          <strong>no hidden fees or automatic trial charges</strong>.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">
          2. Refund Commitment for Future Optional Paid Plans
        </h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          If {BUSINESS_DETAILS.operatorName} introduces optional paid plans or add-ons in the
          future, the following clear terms will apply:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>
            <strong>14-Day Full Refund Window:</strong> Any first-time paid purchase or subscription
            may be refunded in full within 14 calendar days of the charge — no retention mazes or
            phone-only cancellation barriers.
          </li>
          <li>
            <strong>Duplicate or Accidental Charges:</strong> Any verified duplicate billing or
            unauthorized charge is refunded in full within 5–7 business days to the original payment
            method.
          </li>
          <li>
            <strong>One-Click Cancellation:</strong> Any recurring plan can be canceled directly
            from account settings with immediate email confirmation and an unsubscribe link.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">3. How to Request Support or a Refund</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Contact us anytime at{' '}
          <a
            href={`mailto:${BUSINESS_DETAILS.supportEmail}`}
            className="underline font-medium text-light-on-surface dark:text-dark-on-surface"
          >
            {BUSINESS_DETAILS.supportEmail}
          </a>{' '}
          or{' '}
          <a
            href={BUSINESS_DETAILS.phoneHref}
            className="underline font-medium text-light-on-surface dark:text-dark-on-surface"
          >
            {BUSINESS_DETAILS.phoneDisplay}
          </a>{' '}
          ({BUSINESS_DETAILS.supportHours}). Also see our{' '}
          <Link href="/legal/terms" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            Terms of Service
          </Link>
          .
        </p>
      </section>
    </LegalLayout>
  );
}
