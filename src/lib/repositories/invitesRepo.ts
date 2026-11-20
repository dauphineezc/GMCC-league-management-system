import { db } from "@/db/index";
import { invites } from "@/db/schema";
import { and, count, eq, gte, isNull } from "drizzle-orm";

export const DEFAULT_INVITE_TTL_HOURS = 24;
export const MAX_INVITE_TTL_HOURS = 48;

/** Whole hours in [1, MAX_INVITE_TTL_HOURS]; anything unusable falls back to the default. */
export function clampInviteTtlHours(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_INVITE_TTL_HOURS;
  return Math.min(Math.floor(n), MAX_INVITE_TTL_HOURS);
}

function makeCode8(): string {
  return crypto.randomUUID().replace(/-/g, "").substring(0, 8).toLowerCase();
}

async function hashToken(token: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

export const INVITE_LIMIT_PER_HOUR = 30;

export async function countRecentInvitesByUser(
  userId: string,
  windowMinutes = 60
): Promise<number> {
  const since = new Date(Date.now() - windowMinutes * 60_000);
  const [row] = await db
    .select({ n: count() })
    .from(invites)
    .where(and(eq(invites.createdBy, userId), gte(invites.createdAt, since)));
  return Number(row?.n ?? 0);
}

export async function createLinkInvite(
  teamId: string,
  options?: { ttlHours?: number; createdBy?: string }
): Promise<{ token: string; expiresIn: number }> {
  const ttlHours = clampInviteTtlHours(options?.ttlHours);
  const token = crypto.randomUUID().replace(/-/g, "");
  const code = `tok:${await hashToken(token)}`;
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await db.insert(invites).values({
    code,
    teamId,
    createdBy: options?.createdBy ?? null,
    expiresAt,
  });

  return { token, expiresIn: ttlHours };
}

export async function createCodeInvite(
  teamId: string,
  options?: { ttlHours?: number; createdBy?: string }
): Promise<{ code: string; expiresIn: number }> {
  const ttlHours = clampInviteTtlHours(options?.ttlHours);
  const code = makeCode8();
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await db.insert(invites).values({
    code,
    teamId,
    createdBy: options?.createdBy ?? null,
    expiresAt,
  });

  return { code: code.toUpperCase(), expiresIn: ttlHours };
}

export type PeekedInvite = { id: string; teamId: string; createdBy: string | null };

function invalidInvite(): never {
  throw Object.assign(new Error("Invalid/expired invite"), {
    status: 400,
    code: "INVITE_INVALID",
  });
}

async function peekInvite(code: string): Promise<PeekedInvite> {
  const now = new Date();
  const rows = await db
    .select()
    .from(invites)
    .where(and(eq(invites.code, code), isNull(invites.usedAt)))
    .limit(1);

  const invite = rows[0];
  if (!invite) invalidInvite();
  if (invite.expiresAt && invite.expiresAt < now) invalidInvite();

  return { id: invite.id, teamId: invite.teamId, createdBy: invite.createdBy ?? null };
}

export async function peekLinkInvite(token: string): Promise<PeekedInvite> {
  const raw = typeof token === "string" ? token.trim() : "";
  if (!raw) invalidInvite();
  return peekInvite(`tok:${await hashToken(raw)}`);
}

export async function peekCodeInvite(rawCode: string): Promise<PeekedInvite> {
  const raw = typeof rawCode === "string" ? rawCode.trim() : "";
  if (!raw) invalidInvite();
  return peekInvite(raw.toLowerCase());
}

/** Marks the invite used only if it is still unused. Safe to call after validation. */
export async function markInviteUsed(id: string, usedBy?: string): Promise<void> {
  const now = new Date();
  const updated = await db
    .update(invites)
    .set({ usedAt: now, usedBy: usedBy ?? null })
    .where(and(eq(invites.id, id), isNull(invites.usedAt)))
    .returning({ id: invites.id });

  if (!updated.length) invalidInvite();
}

async function consumeInvite(code: string, usedBy?: string): Promise<string> {
  const peeked = await peekInvite(code);
  await markInviteUsed(peeked.id, usedBy);
  return peeked.teamId;
}

export async function consumeLinkInvite(token: string, usedBy?: string): Promise<string> {
  const code = `tok:${await hashToken(token)}`;
  return consumeInvite(code, usedBy);
}

export async function consumeCodeInvite(rawCode: string, usedBy?: string): Promise<string> {
  return consumeInvite(rawCode.toLowerCase(), usedBy);
}
