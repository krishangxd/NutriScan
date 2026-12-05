import type { Metadata } from 'next';
import {
  Instrument_Sans,
  Source_Code_Pro,
  Wix_Madefor_Display,
} from 'next/font/google';
import './globals.css';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { NutriScanProvider } from '@/components/NutriScanProvider';
import { AuthGate } from '@/components/AuthGate';

const wixDisplay = Wix_Madefor_Display({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-wix-display',
});

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-instrument-sans',
});

const sourceCodePro = Source_Code_Pro({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-source-code-pro',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://brainsmiths.in'),
  title: 'NutriScan — Your Food. Your Health. Your Intelligence.',
  description:
    'Intelligent food scanning, personal inventory tracking, waste-aware Smart Kitchen recipes, and optional personalised nutrition guidance.',
  alternates: {
    canonical: 'https://brainsmiths.in',
  },
  openGraph: {
    title: 'NutriScan — Your Food. Your Health. Your Intelligence.',
    description:
      'Intelligent food scanning, personal inventory tracking, waste-aware Smart Kitchen recipes, and optional personalised nutrition guidance.',
    url: 'https://brainsmiths.in',
    siteName: 'NutriScan',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NutriScan — Your Food. Your Health. Your Intelligence.',
    description:
      'Intelligent food scanning, personal inventory tracking, waste-aware Smart Kitchen recipes, and optional personalised nutrition guidance.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${wixDisplay.variable} ${instrumentSans.variable} ${sourceCodePro.variable}`}
      suppressHydrationWarning
    >
      <body
        className="bg-light-surface text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface antialiased min-h-screen"
        suppressHydrationWarning
      >
        <ErrorBoundary>
          <NutriScanProvider>
            <AuthGate>{children}</AuthGate>
          </NutriScanProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
