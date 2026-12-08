import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Smart Kitchen Recipe Finder',
  description:
    'Generate personalized recipes strictly matched to your kitchen ingredients, dietary preferences, allergies, and medical conditions.',
};

export default function KitchenLayout({ children }: { children: React.ReactNode }) {
  return children;
}
