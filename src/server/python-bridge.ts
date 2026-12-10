import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';

const PREFERRED_PYTHON_PORT = Number(process.env.PYTHON_BACKEND_PORT || '8001') || 8001;
const PYTHON_SERVICE_NAME = 'NutriScan Python Backend';

function getConfiguredRemoteUrl(): string | null {
  const configured = (process.env.PYTHON_BACKEND_URL || '').trim();
  if (!configured) return null;
  try {
    const parsed = new URL(configured);
    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1') {
      return null;
    }
    // Guard against accidentally pointing PYTHON_BACKEND_URL at this Next.js app itself
    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl) {
      try {
        const appHost = new URL(appUrl).hostname.toLowerCase();
        if (host === appHost) return null;
      } catch {
        // ignore invalid APP_URL
      }
    }
    if (
      host === 'nutriscan.brainsmiths.in' ||
      parsed.pathname.replace(/\/+$/, '') === '/api'
    ) {
      return null;
    }
    return configured.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

declare global {
  var __nutriPythonProc: ChildProcess | undefined;
  var __nutriPythonBaseUrl: string | undefined;
  var __nutriPythonReadyPromise: Promise<string> | undefined;
}

async function pingPythonHealth(baseUrl: string, timeoutMs = 1200): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; service?: string };
    return Boolean(data?.ok && data?.service === PYTHON_SERVICE_NAME);
  } catch {
    return false;
  }
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, '127.0.0.1');
  });
}

function allocateEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error('Could not allocate a free loopback port.'));
      });
    });
  });
}

async function pickAvailableLocalPort(): Promise<number> {
  const candidates = [PREFERRED_PYTHON_PORT, 8001, 8002, 8005, 8010, 8100];
  const seen = new Set<number>();
  for (const port of candidates) {
    if (seen.has(port)) continue;
    seen.add(port);
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  return allocateEphemeralPort();
}

type PythonCmd = { cmd: string; args: string[] };
let cachedPython: PythonCmd | null = null;

function findPython(): PythonCmd {
  if (cachedPython) return cachedPython;

  const candidates: PythonCmd[] = [];
  const fromEnv = (process.env.PYTHON_BIN || '').trim();
  if (fromEnv) candidates.push({ cmd: fromEnv, args: [] });

  if (process.platform === 'win32') {
    candidates.push(
      { cmd: 'py', args: ['-3'] },
      { cmd: 'python', args: [] },
      { cmd: 'python3', args: [] }
    );
  } else {
    candidates.push({ cmd: 'python3', args: [] }, { cmd: 'python', args: [] });
  }

  for (const c of candidates) {
    const r = spawnSync(
      c.cmd,
      [...c.args, '-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)'],
      { stdio: 'ignore', timeout: 5000 }
    );
    if (r.status === 0) {
      cachedPython = c;
      return c;
    }
  }
  throw new Error(
    'No working Python 3 found. Install Python 3.9+ (3.11+ recommended) or set PYTHON_BIN in .env, e.g. PYTHON_BIN=C:\\Python312\\python.exe'
  );
}

async function ensurePythonBackendRunning(): Promise<string> {
  const remoteUrl = getConfiguredRemoteUrl();
  if (remoteUrl) {
    // Remote hosts (e.g. free tiers) can cold-start slowly, so allow a few longer attempts.
    for (let i = 0; i < 3; i++) {
      if (await pingPythonHealth(remoteUrl, 8000)) return remoteUrl;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }

  // Vercel/serverless cannot run a long-lived local Python process.
  if (process.env.VERCEL) {
    throw new Error(
      remoteUrl
        ? `Remote Python backend (${remoteUrl}) is not responding. Check that it is running and that ${remoteUrl}/api/health returns ok.`
        : 'PYTHON_BACKEND_URL is not set. Vercel cannot run backend/server.py; host it elsewhere (Render/Railway/Fly) and set PYTHON_BACKEND_URL in Vercel env vars.'
    );
  }

  // Reuse already-running local Python backend if healthy
  if (
    globalThis.__nutriPythonBaseUrl &&
    (await pingPythonHealth(globalThis.__nutriPythonBaseUrl))
  ) {
    return globalThis.__nutriPythonBaseUrl;
  }

  // Also check preferred port in case a standalone instance is already healthy there
  const preferredUrl = `http://127.0.0.1:${PREFERRED_PYTHON_PORT}`;
  if (await pingPythonHealth(preferredUrl)) {
    globalThis.__nutriPythonBaseUrl = preferredUrl;
    return preferredUrl;
  }

  if (!globalThis.__nutriPythonReadyPromise) {
    globalThis.__nutriPythonReadyPromise = (async () => {
      const port = await pickAvailableLocalPort();
      const baseUrl = `http://127.0.0.1:${port}`;
      const scriptPath = path.resolve(process.cwd(), 'backend', 'server.py');

      const existing = globalThis.__nutriPythonProc;
      if (existing && !existing.killed && existing.exitCode === null) {
        try {
          existing.kill('SIGTERM');
        } catch {
          // ignore
        }
      }

      const stderrLines: string[] = [];
      const py = findPython();
      let spawnError = '';
      const proc = spawn(py.cmd, [...py.args, scriptPath], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PYTHONUNBUFFERED: '1',
          PYTHON_BACKEND_HOST: '127.0.0.1',
          PYTHON_BACKEND_PORT: String(port),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      proc.stderr?.on('data', (chunk: Buffer) => {
        const msg = chunk.toString('utf8').trim();
        if (msg) {
          stderrLines.push(msg);
          if (stderrLines.length > 10) stderrLines.shift();
          console.error(msg);
        }
      });

      proc.on('error', (err) => {
        spawnError = err.message;
      });

      proc.on('exit', () => {
        if (globalThis.__nutriPythonProc === proc) {
          globalThis.__nutriPythonProc = undefined;
          globalThis.__nutriPythonBaseUrl = undefined;
          globalThis.__nutriPythonReadyPromise = undefined;
        }
      });

      globalThis.__nutriPythonProc = proc;

      // Poll until the backend answers (up to ~30s)
      for (let i = 0; i < 200; i++) {
        if (proc.exitCode !== null || spawnError) break;
        if (await pingPythonHealth(baseUrl)) {
          globalThis.__nutriPythonBaseUrl = baseUrl;
          return baseUrl;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }

      const last = spawnError || stderrLines[stderrLines.length - 1] || '';
      const detail = last ? ` (${last})` : '';
      throw new Error(
        `The Python backend did not start in time. Please check Python 3 availability.${detail}`
      );
    })().catch((err) => {
      globalThis.__nutriPythonReadyPromise = undefined;
      throw err;
    });
  }

  return globalThis.__nutriPythonReadyPromise;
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
