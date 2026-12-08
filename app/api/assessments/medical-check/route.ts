import { NextRequest } from 'next/server';
import { proxyToPythonBackend } from '@/src/server/python-bridge';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  return proxyToPythonBackend(req, '/api/assessments/medical-check');
}
