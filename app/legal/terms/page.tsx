import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalLayout } from '@/components/LegalLayout';
import { BUSINESS_DETAILS } from '@/src/lib/utm';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Terms of Service for NutriScan, including informational-only food safety and medical nutrition boundaries, acceptable use, and transparent pricing.',
};

export default function TermsOfServicePage() {
  return (
    <LegalLayout
      eyebrow="Legal & Agreements"
      title="Terms of Service"
      subtitle="Clear, plain-language terms governing your use of NutriScan — with zero hidden fees and explicit food-safety and medical boundaries."
    >
      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">1. Acceptance of Terms</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          By accessing or using NutriScan ({BUSINESS_DETAILS.domain}), operated by{' '}
          <strong>{BUSINESS_DETAILS.operatorName}</strong>, you agree to these Terms of Service and
          our{' '}
          <Link href="/legal/privacy" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            Privacy Policy
          </Link>
          . If you are under 16 years old, a parent or legal guardian must agree on your behalf.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">
          2. Informational Scope — Not Medical Advice or a Food-Safety Guarantee
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>
            <strong>Food condition vs. safety:</strong> Visual inspection from a photograph cannot
            detect invisible bacteria, pathogens, toxins, or internal spoilage. You remain solely
            responsible for inspecting aroma, texture, storage temperatures, and deciding whether a
            food item is safe to eat.
          </li>
          <li>
            <strong>Approximate nutrients & medical condition notes:</strong> Nutrient numbers are
            standard-serving estimates, and medical condition suitability notes are informational
            guidance only. NutriScan does not diagnose, treat, cure, or prevent any medical
            condition and never replaces a licensed physician or registered dietitian.
          </li>
          <li>
            <strong>Allergen verification:</strong> Always verify packaged ingredient labels and
            manufacturer cross-contact warnings before preparing or consuming any recipe.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">3. Transparent Pricing & No Hidden Fees</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          NutriScan is currently <strong>free to use</strong> with no credit card required, no
          hidden fees, and no surprise auto-renewing subscriptions. If optional paid features are
          ever introduced, pricing will be stated upfront before purchase and covered by our{' '}
          <Link href="/legal/refund" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            Refund Policy
          </Link>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">4. Acceptable Use & Fair Concurrency</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          You agree to upload only lawful, non-harmful food photographs and not to attempt automated
          scraping, denial-of-service floods, or bypassing rate limits designed to keep NutriScan
          responsive for all concurrent users.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">5. Your Content & Account Termination</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          You retain full ownership of all food photographs, pantry entries, and notes you add to
          NutriScan. You may stop using NutriScan and permanently delete your account and stored
          records anytime at{' '}
          <Link href="/data-deletion" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
            {BUSINESS_DETAILS.domain}/data-deletion
          </Link>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">6. Contact</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Questions about these Terms? Email{' '}
          <a
            href={`mailto:${BUSINESS_DETAILS.supportEmail}`}
            className="underline font-medium text-light-on-surface dark:text-dark-on-surface"
          >
            {BUSINESS_DETAILS.supportEmail}
          </a>{' '}
          ({BUSINESS_DETAILS.supportHours}).
        </p>
      </section>
    </LegalLayout>
  );
}
