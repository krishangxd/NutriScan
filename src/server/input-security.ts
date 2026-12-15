/**
 * Defense-in-depth input validation for all Next.js /api/* proxy routes.
 *
 * Blocks SQL injection patterns, NoSQL operator keys ($gt, $ne, $where, etc.),
 * prototype pollution keys, null bytes, malformed Base64 payloads, and excessive
 * JSON nesting depth before requests are forwarded to the Python backend.
 */

const MAX_JSON_DEPTH = 8;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// High-precision SQL injection signatures tuned to avoid false positives on food names
// (e.g. "Lay's", "Ben & Jerry's", "Select Cuts", "Drop Biscuits" remain allowed).
const SQL_INJECTION_PATTERNS: RegExp[] = [
  // Boolean tautology injection: ' OR '1'='1, ' OR '1'='1', ' OR 1=1, " AND 1=1
  /(?:['"`)\]]\s*|\b)(?:or|and)\s+(?:['"`][^'"`]{0,32}['"`]\s*=\s*['"`][^'"`]{0,32}['"`]?|\d+\s*=\s*\d+|true\b)/i,
  // Stacked SQL statements after semicolon: ; DROP TABLE, ; SELECT, ; DELETE, etc.
  /;\s*(?:select|insert|update|delete|drop|alter|create|truncate|exec|execute|union|replace|grant|revoke|merge|call|declare)\b/i,
  // UNION SELECT injection
  /\bunion\s+(?:all\s+)?select\b/i,
  // Direct SQL DML/DDL clauses
  /\bselect\b[\s\S]{1,120}\bfrom\b/i,
  /\binsert\s+into\b/i,
  /\bdelete\s+from\b/i,
  /\bdrop\s+(?:table|database|schema|index|view)\b/i,
  /\balter\s+(?:table|database|user)\b/i,
  /\bupdate\s+[a-z0-9_."`[\]]+\s+set\b/i,
  // SQL comment terminators after quote/number or MySQL conditional comments
  /['"`]\s*(?:--|#|\/\*)/,
  /\/\*![0-9]*/,
  // Blind / time-based / metadata catalog SQL probes
  /\b(?:pg_sleep|waitfor\s+delay|benchmark\s*\(|sleep\s*\(\s*\d+|extractvalue\s*\(|updatexml\s*\(|load_file\s*\(|into\s+(?:outfile|dumpfile)|information_schema|sqlite_master|pg_catalog)\b/i,
];

const BASE64_FIELD_NAMES = new Set(['imageBase64']);
const BASE64_RE = /^[A-Za-z0-9+/=\r\n]+$/;

export function containsSqlInjection(value: string): boolean {
  if (!value) return false;
  if (value.includes('\u0000')) return true;
  for (const pattern of SQL_INJECTION_PATTERNS) {
    if (pattern.test(value)) {
      return true;
    }
  }
  return false;
}

export function sanitizeHeaderValue(value: string | null, maxLength = 256): string | null {
  if (!value) return null;
  const cleaned = value.replace(/[\r\n\u0000]+/g, '').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLength);
}

export function validateApiQueryParams(searchParams: URLSearchParams): string | null {
  for (const [key, value] of searchParams.entries()) {
    if (key.startsWith('$') || FORBIDDEN_KEYS.has(key)) {
      return 'Invalid query parameter name.';
    }
    if (containsSqlInjection(key) || containsSqlInjection(value)) {
      return 'Potentially unsafe SQL or query syntax detected in URL parameters.';
    }
  }
  return null;
}

function inspectJsonValue(value: unknown, depth: number, fieldName?: string): string | null {
  if (depth > MAX_JSON_DEPTH) {
    return 'Request payload nesting exceeds the maximum allowed depth.';
  }

  if (typeof value === 'string') {
    if (value.includes('\u0000')) {
      return 'Invalid null byte detected in request payload.';
    }
    if (fieldName && BASE64_FIELD_NAMES.has(fieldName)) {
      if (value.length > 7_000_000 || (value.length > 0 && !BASE64_RE.test(value))) {
        return 'Invalid Base64 image payload.';
      }
      return null;
    }
    if (containsSqlInjection(value)) {
      return 'Potentially unsafe SQL or query syntax detected in request input.';
    }
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const err = inspectJsonValue(item, depth + 1);
      if (err) return err;
    }
    return null;
  }

  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith('$') || FORBIDDEN_KEYS.has(k) || k.includes('\u0000')) {
        return 'Disallowed operator or reserved key detected in request payload.';
      }
      if (containsSqlInjection(k)) {
        return 'Potentially unsafe SQL or query syntax detected in request key.';
      }
      const err = inspectJsonValue(v, depth + 1, k);
      if (err) return err;
    }
  }

  return null;
}

export function validateApiJsonBody(rawBody: string): string | null {
  if (!rawBody || !rawBody.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return 'Request body must be valid JSON.';
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return 'Request JSON payload must be an object.';
  }
  return inspectJsonValue(parsed, 0);
}
