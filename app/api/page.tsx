import type { Metadata } from 'next';
import { ApiAdminDashboard } from '@/components/ApiAdminDashboard';

export const metadata: Metadata = {
  title: 'Backend API Admin Dashboard',
  description:
    'X-API-Key protected administration console for the NutriScan internal Python backend (port 8000).',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ApiAdminPage() {
  return <ApiAdminDashboard />;
}
