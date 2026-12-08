import { NextRequest } from 'next/server';
import { proxyToPythonBackend } from '@/src/server/python-bridge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  return proxyToPythonBackend(req, '/api/admin/rate-limits/reset');
}
