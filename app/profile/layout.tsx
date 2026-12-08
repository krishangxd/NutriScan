import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Account Settings, Privacy & FAQ',
  description:
    'Manage your NutriScan account, appearance theme, local privacy passcode, support contact options, and frequently asked questions.',
};

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
