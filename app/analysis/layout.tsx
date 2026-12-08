import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Food Scan Analysis & Nutrients',
  description:
    'Review visual food condition, estimated freshness, approximate macros and micronutrients, storage tips, and medical condition checks.',
};

export default function AnalysisLayout({ children }: { children: React.ReactNode }) {
  return children;
}
