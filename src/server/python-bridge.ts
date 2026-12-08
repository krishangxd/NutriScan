import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';

const DEFAULT_PYTHON_PORT = process.env.PYTHON_BACKEND_PORT || '8000';
const DEFAULT_PYTHON_URL = `http://127.0.0.1:${DEFAULT_PYTHON_PORT}`;

function getBackendBaseUrl(): string {
  const configured = (process.env.PYTHON_BACKEND_URL || DEFAULT_PYTHON_URL).trim();
  return configured.replace(/\/+$/, '');
}

function isLocalBackend(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

declare global {
  var __nutriPythonProc: ChildProcess | undefined;
  var __nutriPythonReadyPromise: Promise<void> | undefined;
}

async function pingPythonHealth(baseUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function ensurePythonBackendRunning(): Promise<string> {
  const baseUrl = getBackendBaseUrl();
  if (!isLocalBackend(baseUrl)) {
    return baseUrl;
  }

  if (await pingPythonHealth(baseUrl)) {
    return baseUrl;
  }

  if (!globalThis.__nutriPythonReadyPromise) {
    globalThis.__nutriPythonReadyPromise = (async () => {
      if (await pingPythonHealth(baseUrl)) return;

      const scriptPath = path.resolve(process.cwd(), 'backend', 'server.py');
      const existing = globalThis.__nutriPythonProc;
      if (!existing || existing.killed || existing.exitCode !== null) {
        const proc = spawn('python3', [scriptPath], {
          cwd: process.cwd(),
          env: {
            ...process.env,
            PYTHONUNBUFFERED: '1',
            PYTHON_BACKEND_PORT: DEFAULT_PYTHON_PORT,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        proc.stderr?.on('data', (chunk: Buffer) => {
          console.error(chunk.toString('utf8').trim());
        });

        proc.on('exit', () => {
          globalThis.__nutriPythonProc = undefined;
          globalThis.__nutriPythonReadyPromise = undefined;
        });

        globalThis.__nutriPythonProc = proc;
      }

      // Poll until the persistent Python backend accepts connections (up to 6s)
      for (let i = 0; i < 40; i++) {
        if (await pingPythonHealth(baseUrl)) {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }

      throw new Error(
        'The Python backend did not start in time. Please check Python 3 availability.'
      );
    })().catch((err) => {
      globalThis.__nutriPythonReadyPromise = undefined;
      throw err;
    });
  }

  await globalThis.__nutriPythonReadyPromise;
  return baseUrl;
}

export async function proxyToPythonBackend(
  req: NextRequest,
  targetPath: string
): Promise<NextResponse> {
  try {
    const baseUrl = await ensurePythonBackendRunning();
    const method = req.method.toUpperCase();
    const forwardedFor =
      req.headers.get('x-forwarded-for') ||
      req.headers.get('x-real-ip') ||
      '127.0.0.1';

    const headers: Record<string, string> = {
      'X-Forwarded-For': forwardedFor,
      Accept: 'application/json',
    };

    const apiKey = req.headers.get('x-api-key');
    if (apiKey) {
      headers['X-API-Key'] = apiKey;
    }

    let bodyText: string | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      bodyText = await req.text();
      headers['Content-Type'] = 'application/json';
    }

    const upstream = await fetch(`${baseUrl}${targetPath}`, {
      method,
      headers,
      body: bodyText,
      cache: 'no-store',
    });

    const responseText = await upstream.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(responseText);
    } catch {
      parsed = { error: responseText || 'Unexpected response from Python backend.' };
    }

    const nextRes = NextResponse.json(parsed, { status: upstream.status });
    nextRes.headers.set('Cache-Control', 'no-store');
    const retryAfter = upstream.headers.get('retry-after');
    if (retryAfter) {
      nextRes.headers.set('Retry-After', retryAfter);
    }
    return nextRes;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Unable to reach the Python backend service right now.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
