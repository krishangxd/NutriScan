import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Recipe Steps & Substitutions',
  description:
    'Follow step-by-step cooking instructions, view ingredient compatibility, copy shopping lists, print recipes, and find safe swaps.',
};

export default function RecipeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
