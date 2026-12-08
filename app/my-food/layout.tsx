import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'My Food Pantry & Freshness Log',
  description:
    'Track your scanned and manually added foods, monitor freshness status, filter by category, and manage kitchen inventory cleanly.',
};

export default function MyFoodLayout({ children }: { children: React.ReactNode }) {
  return children;
}
