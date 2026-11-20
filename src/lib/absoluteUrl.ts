import { headers } from "next/headers";

const LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

/** Public base URL from config, so emailed links never depend on request headers. */
export function configuredBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  for (const raw of [env.APP_BASE_URL, env.NEXT_PUBLIC_APP_URL, env.NEXT_PUBLIC_SITE_URL]) {
    const value = raw?.trim().replace(/\/+$/, "");
    if (!value || !/^https?:\/\//i.test(value)) continue;
    if (env.VERCEL && LOCALHOST.test(value)) continue;
    return value;
  }
  const vercelHost =
    env.VERCEL_ENV === "production" ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_URL;
  return vercelHost ? `https://${vercelHost}` : null;
}

export async function absoluteUrl(path: string) {
  const p = path.startsWith("/") ? path : `/${path}`;
  const base = configuredBaseUrl();
  if (base) return `${base}${p}`;

  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  const host = h.get("host") ?? "localhost:3000";
  return `${proto}://${host}${p}`;
}
