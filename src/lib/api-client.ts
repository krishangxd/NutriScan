export class AiRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'AiRequestError';
    this.status = status;
  }
}

export async function postAiJson<T>(
  url: string,
  body: unknown,
  timeoutMs = 45000,
  allowRateLimitRetry = true
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AiRequestError(
        'The scan timed out while waiting for the server. Please tap retry.',
        504
      );
    }
    throw new AiRequestError(
      'Network error while contacting the scan service. Please check your connection and retry.',
      503
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429 && allowRateLimitRetry) {
    const rawRetry = Number(response.headers.get('retry-after') || '3');
    const delayMs = Math.min(6000, Math.max(1500, (Number.isFinite(rawRetry) ? rawRetry : 3) * 1000));
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return postAiJson<T>(url, body, timeoutMs, false);
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : null;

  if (!response.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed (${response.status}).`;
    throw new AiRequestError(message, response.status);
  }

  return data as T;
}
