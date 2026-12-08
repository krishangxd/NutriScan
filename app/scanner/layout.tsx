import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Food Freshness & Nutrient Scanner',
  description:
    'Scan any food photo for fast freshness estimates, approximate nutrient breakdown, storage tips, and medical condition suitability guidance.',
};

export default function ScannerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
