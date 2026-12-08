import {
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

export const NUTRISCAN_AI_MODEL = 'gemini-4-hydrogen';
export const NUTRISCAN_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export class GeminiServiceError extends Error {
  readonly statusCode: number;
  readonly retryable: boolean;

  constructor(message: string, statusCode = 500, retryable = false) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets (or your hosting environment variables).',
      500,
      false
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ParsedApiError {
  code?: number;
  status?: string;
  message?: string;
}

function parseUpstreamError(error: unknown): ParsedApiError {
  const result: ParsedApiError = {};

  if (typeof error === 'object' && error !== null) {
    const errObj = error as {
      status?: number | string;
      code?: number;
      message?: string;
    };
    if (typeof errObj.status === 'number') {
      result.code = errObj.status;
    } else if (typeof errObj.code === 'number') {
      result.code = errObj.code;
    }
    if (typeof errObj.message === 'string') {
      result.message = errObj.message;
      const trimmed = errObj.message.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
          const parsed = JSON.parse(trimmed) as {
            error?: { code?: number; status?: string; message?: string };
            code?: number;
            status?: string;
            message?: string;
          };
          const inner = parsed.error ?? parsed;
          if (typeof inner.code === 'number') result.code = inner.code;
          if (typeof inner.status === 'string') result.status = inner.status;
          if (typeof inner.message === 'string') result.message = inner.message;
        } catch {
          // Keep original message if not valid JSON
        }
      }
    }
  } else if (typeof error === 'string') {
    result.message = error;
  }

  return result;
}

function isTransientHighDemandError(parsed: ParsedApiError): boolean {
  const msg = (parsed.message ?? '').toLowerCase();
  const status = (parsed.status ?? '').toUpperCase();
  return (
    parsed.code === 503 ||
    parsed.code === 500 ||
    parsed.code === 502 ||
    parsed.code === 504 ||
    status === 'UNAVAILABLE' ||
    status === 'INTERNAL' ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout')
  );
}

function toFriendlyGeminiError(error: unknown): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const parsed = parseUpstreamError(error);
  const status = (parsed.status ?? '').toUpperCase();
  const msg = (parsed.message ?? '').toLowerCase();

  if (isTransientHighDemandError(parsed)) {
    return new GeminiServiceError(
      'The AI service is temporarily experiencing high demand. Please wait a few seconds and try again.',
      503,
      true
    );
  }

  if (parsed.code === 429 || status === 'RESOURCE_EXHAUSTED') {
    return new GeminiServiceError(
      'The AI service rate limit was reached. Please wait a moment and try again, or check your Gemini API key quota in Settings > Secrets.',
      429,
      true
    );
  }

  if (
    parsed.code === 401 ||
    parsed.code === 403 ||
    status === 'PERMISSION_DENIED' ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid')
  ) {
    return new GeminiServiceError(
      'Your Gemini API key could not be authorized. Please check GEMINI_API_KEY in Settings > Secrets (or your hosting environment variables).',
      403,
      false
    );
  }

  return new GeminiServiceError(
    parsed.message || 'The AI service could not complete this request right now.',
    parsed.code && parsed.code >= 400 && parsed.code < 600 ? parsed.code : 500,
    false
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Calls Gemini generateContent with exponential backoff retries on transient
 * 503/high-demand errors, and falls back to NUTRISCAN_FALLBACK_MODEL if the
 * primary model remains unavailable.
 */
export async function generateContentWithRetry(
  request: Omit<GenerateContentParameters, 'model'> & { model?: string }
): Promise<GenerateContentResponse> {
  const ai = getGeminiClient();
  const primaryModel = request.model ?? NUTRISCAN_AI_MODEL;

  const attempts: Array<{ model: string; delayBeforeMs: number }> = [
    { model: primaryModel, delayBeforeMs: 0 },
    { model: primaryModel, delayBeforeMs: 700 },
    { model: primaryModel, delayBeforeMs: 1600 },
  ];

  if (primaryModel !== NUTRISCAN_FALLBACK_MODEL) {
    attempts.push(
      { model: NUTRISCAN_FALLBACK_MODEL, delayBeforeMs: 400 },
      { model: NUTRISCAN_FALLBACK_MODEL, delayBeforeMs: 1200 }
    );
  }

  let lastError: unknown;

  for (const attempt of attempts) {
    if (attempt.delayBeforeMs > 0) {
      const jitter = Math.floor(Math.random() * 250);
      await sleep(attempt.delayBeforeMs + jitter);
    }

    try {
      const mergedConfig = {
        ...request.config,
        thinkingConfig: request.config?.thinkingConfig ?? {
          thinkingLevel: ThinkingLevel.LOW,
        },
      };
      return await ai.models.generateContent({
        ...request,
        model: attempt.model,
        config: mergedConfig,
      });
    } catch (error) {
      lastError = error;
      const parsed = parseUpstreamError(error);
      if (!isTransientHighDemandError(parsed)) {
        throw toFriendlyGeminiError(error);
      }
      console.warn(
        `Gemini transient error on ${attempt.model} (code=${parsed.code ?? 'unknown'}): retrying...`
      );
    }
  }

  throw toFriendlyGeminiError(lastError);
}

export function formatGeminiRouteError(
  error: unknown,
  fallbackMessage: string
): { message: string; status: number } {
  const friendly = toFriendlyGeminiError(error);
  return {
    message: friendly.message || fallbackMessage,
    status: friendly.statusCode || 500,
  };
}
