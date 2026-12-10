diff --git a/package.json b/package.json
index 9e704c7..4b03e42 100644
--- a/package.json
+++ b/package.json
@@ -24,7 +24,7 @@
   "devDependencies": {
     "@tailwindcss/postcss": "4.1.11",
     "@tailwindcss/typography": "^0.5.19",
-    "@types/node": "^20",
+    "@types/node": "^20.19.43",
     "@types/react": "^19",
     "@types/react-dom": "^19",
     "eslint": "9.39.1",
@@ -32,6 +32,6 @@
     "firebase-tools": "^15.0.0",
     "tailwindcss": "4.1.11",
     "tw-animate-css": "^1.4.0",
-    "typescript": "5.9.3"
+    "typescript": "^5.9.3"
   }
 }
diff --git a/src/server/python-bridge.ts b/src/server/python-bridge.ts
index ca6458f..4820093 100644
--- a/src/server/python-bridge.ts
+++ b/src/server/python-bridge.ts
@@ -1,4 +1,4 @@
-import { spawn, type ChildProcess } from 'node:child_process';
+import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
 import net from 'node:net';
 import path from 'node:path';
 import { NextRequest, NextResponse } from 'next/server';
@@ -100,6 +100,42 @@ async function pickAvailableLocalPort(): Promise<number> {
   return allocateEphemeralPort();
 }
 
+type PythonCmd = { cmd: string; args: string[] };
+let cachedPython: PythonCmd | null = null;
+
+function findPython(): PythonCmd {
+  if (cachedPython) return cachedPython;
+
+  const candidates: PythonCmd[] = [];
+  const fromEnv = (process.env.PYTHON_BIN || '').trim();
+  if (fromEnv) candidates.push({ cmd: fromEnv, args: [] });
+
+  if (process.platform === 'win32') {
+    candidates.push(
+      { cmd: 'py', args: ['-3'] },
+      { cmd: 'python', args: [] },
+      { cmd: 'python3', args: [] }
+    );
+  } else {
+    candidates.push({ cmd: 'python3', args: [] }, { cmd: 'python', args: [] });
+  }
+
+  for (const c of candidates) {
+    const r = spawnSync(
+      c.cmd,
+      [...c.args, '-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)'],
+      { stdio: 'ignore', timeout: 5000 }
+    );
+    if (r.status === 0) {
+      cachedPython = c;
+      return c;
+    }
+  }
+  throw new Error(
+    'No working Python 3 found. Install Python 3.9+ (3.11+ recommended) or set PYTHON_BIN in .env, e.g. PYTHON_BIN=C:\\Python312\\python.exe'
+  );
+}
+
 async function ensurePythonBackendRunning(): Promise<string> {
   const remoteUrl = getConfiguredRemoteUrl();
   if (remoteUrl && (await pingPythonHealth(remoteUrl))) {
@@ -137,7 +173,9 @@ async function ensurePythonBackendRunning(): Promise<string> {
       }
 
       const stderrLines: string[] = [];
-      const proc = spawn('python3', [scriptPath], {
+      const py = findPython();
+      let spawnError = '';
+      const proc = spawn(py.cmd, [...py.args, scriptPath], {
         cwd: process.cwd(),
         env: {
           ...process.env,
@@ -157,6 +195,10 @@ async function ensurePythonBackendRunning(): Promise<string> {
         }
       });
 
+      proc.on('error', (err) => {
+        spawnError = err.message;
+      });
+
       proc.on('exit', () => {
         if (globalThis.__nutriPythonProc === proc) {
           globalThis.__nutriPythonProc = undefined;
@@ -167,11 +209,9 @@ async function ensurePythonBackendRunning(): Promise<string> {
 
       globalThis.__nutriPythonProc = proc;
 
-      // Poll until the persistent Python backend accepts connections (up to 6s)
-      for (let i = 0; i < 40; i++) {
-        if (proc.exitCode !== null) {
-          break;
-        }
+      // Poll until the backend answers (up to ~30s)
+      for (let i = 0; i < 200; i++) {
+        if (proc.exitCode !== null || spawnError) break;
         if (await pingPythonHealth(baseUrl)) {
           globalThis.__nutriPythonBaseUrl = baseUrl;
           return baseUrl;
@@ -179,7 +219,8 @@ async function ensurePythonBackendRunning(): Promise<string> {
         await new Promise((resolve) => setTimeout(resolve, 150));
       }
 
-      const detail = stderrLines.length > 0 ? ` (${stderrLines[stderrLines.length - 1]})` : '';
+      const last = spawnError || stderrLines[stderrLines.length - 1] || '';
+      const detail = last ? ` (${last})` : '';
       throw new Error(
         `The Python backend did not start in time. Please check Python 3 availability.${detail}`
       );
