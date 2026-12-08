import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Dietary & Medical Conditions',
  description:
    'Configure dietary styles, allergens, intolerances, nutrition goals, and medical conditions so scans and recipes adapt to your needs.',
};

export default function NutritionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
