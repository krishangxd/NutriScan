import Link from 'next/link';
import { ArrowLeft, Compass, Leaf, Mail, Phone } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col justify-between px-4 py-10 overflow-x-clip">
      <div className="max-w-xl w-full mx-auto">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 font-headline text-lg font-bold tracking-tight text-light-primary dark:text-dark-primary hover:opacity-80 transition-opacity"
        >
          <span className="w-8 h-8 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
            <Leaf className="w-4 h-4" />
          </span>
          NutriScan
        </Link>
      </div>

      <main className="max-w-xl w-full mx-auto my-12 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 rounded-2xl p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <Compass className="w-3.5 h-3.5" />
          Error 404
        </div>
        <h1 className="mt-3 font-headline text-3xl sm:text-4xl font-bold tracking-tight">
          Page not found
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
          The page you tried to open does not exist or may have moved. Choose a destination below to continue using NutriScan.
        </p>

        <div className="mt-6 flex flex-wrap gap-2.5">
          <Link
            href="/"
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold hover:opacity-95 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>
          <Link
            href="/scanner"
            className="inline-flex items-center min-h-[44px] px-4 py-2.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container text-sm font-semibold transition"
          >
            Food Scanner
          </Link>
          <Link
            href="/kitchen"
            className="inline-flex items-center min-h-[44px] px-4 py-2.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container text-sm font-semibold transition"
          >
            Smart Kitchen
          </Link>
          <Link
            href="/nutrition"
            className="inline-flex items-center min-h-[44px] px-4 py-2.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container text-sm font-semibold transition"
          >
            Nutrition Profile
          </Link>
        </div>

        <div className="mt-7 pt-5 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 flex flex-wrap items-center gap-4 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <a
            href="mailto:support@brainsmiths.in"
            className="inline-flex items-center gap-1.5 hover:text-light-on-surface dark:hover:text-dark-on-surface underline-offset-4 hover:underline"
          >
            <Mail className="w-3.5 h-3.5" />
            support@brainsmiths.in
          </a>
          <a
            href="tel:+919876543210"
            className="inline-flex items-center gap-1.5 hover:text-light-on-surface dark:hover:text-dark-on-surface underline-offset-4 hover:underline"
          >
            <Phone className="w-3.5 h-3.5" />
            +91 98765 43210
          </a>
        </div>
      </main>

      <footer className="max-w-xl w-full mx-auto text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
        © {new Date().getFullYear()} NutriScan · nutriscan.brainsmiths.in
      </footer>
    </div>
  );
}
