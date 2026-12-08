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

const SITE_URL = 'https://nutriscan.brainsmiths.in';
const DEFAULT_TITLE = 'NutriScan — Smart Food Analysis & Nutrition';
const DEFAULT_DESCRIPTION =
  'Fast visual food scanning, approximate nutrient insights, medical condition suitability guidance, pantry tracking, and personalized Smart Kitchen recipes.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: '%s | NutriScan',
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: 'NutriScan',
  icons: {
    icon: '/icon.svg',
    shortcut: '/icon.svg',
    apple: '/icon.svg',
  },
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    url: SITE_URL,
    siteName: 'NutriScan',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
};

const JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'NutriScan',
  url: SITE_URL,
  applicationCategory: 'HealthApplication',
  operatingSystem: 'Web',
  description: DEFAULT_DESCRIPTION,
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'USD',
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
        className="bg-light-surface text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface antialiased min-h-screen overflow-x-clip"
        suppressHydrationWarning
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
        <ErrorBoundary>
          <NutriScanProvider>
            <AuthGate>{children}</AuthGate>
          </NutriScanProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
