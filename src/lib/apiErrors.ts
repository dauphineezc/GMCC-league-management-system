/** An error whose message is written for end users and is safe to return to the client. */
export function userError(message: string, status = 400): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

/**
 * Status and message to return for a caught error. Only errors raised with a
 * 4xx status keep their message; anything else (database, Firebase, network)
 * becomes a generic 500 so internals don't leak to the browser.
 */
export function clientError(e: unknown, fallback: string): { status: number; message: string } {
  const status = (e as { status?: unknown } | null)?.status;
  const message = (e as { message?: unknown } | null)?.message;
  if (typeof status === "number" && status >= 400 && status < 500 && typeof message === "string") {
    return { status, message };
  }
  return { status: 500, message: fallback };
}
