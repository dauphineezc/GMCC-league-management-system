import { db } from "@/db/index";
import { userError } from "@/lib/apiErrors";
import { games, teams, type GameSetScore } from "@/db/schema";
import { resolveLeagueByRef } from "@/lib/db/resolveLeague";
import { findTeamInLeagueByName } from "@/lib/repositories/teamsRepo";
import { and, asc, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";

export type GameRow = typeof games.$inferSelect;

export async function listLeagueGamesRaw(leagueRef: string): Promise<GameRow[]> {
  const league = await resolveLeagueByRef(leagueRef);
  if (!league) return [];
  return db
    .select()
    .from(games)
    .where(eq(games.leagueId, league.id))
    .orderBy(asc(games.startsAt));
}

/** Legacy-shaped game objects for existing UI helpers. */
export function gameRowToLegacy(g: GameRow, leagueSlug: string) {
  return {
    id: g.id,
    leagueId: leagueSlug,
    homeTeamId: g.homeTeamId,
    awayTeamId: g.awayTeamId,
    homeTeamName: g.homeTeamName,
    awayTeamName: g.awayTeamName,
    location: g.location,
    dateTimeISO: g.startsAt?.toISOString() ?? null,
    status: g.status,
    homeScore: g.homeScore,
    awayScore: g.awayScore,
    setScores: g.setScores ?? null,
    createdAt: g.createdAt?.toISOString(),
  };
}

function countSetWins(setScores: GameSetScore[]): { home: number; away: number } {
  let home = 0;
  let away = 0;
  for (const s of setScores) {
    if (s.homeScore > s.awayScore) home++;
    else if (s.awayScore > s.homeScore) away++;
  }
  return { home, away };
}

export async function updateGameResult(
  leagueRef: string,
  gameId: string,
  homeScore: number,
  awayScore: number,
  setScores?: GameSetScore[] | null
): Promise<GameRow | null> {
  const league = await resolveLeagueByRef(leagueRef);
  if (!league) return null;

  let nextHome = homeScore;
  let nextAway = awayScore;
  let nextSets: GameSetScore[] | null = null;

  if (setScores != null) {
    if (setScores.length !== 3) {
      throw userError("Volleyball results require exactly 3 games");
    }
    for (const s of setScores) {
      if (
        typeof s.homeScore !== "number" ||
        typeof s.awayScore !== "number" ||
        s.homeScore < 0 ||
        s.awayScore < 0
      ) {
        throw userError("Invalid set scores");
      }
    }
    nextSets = setScores;
    const wins = countSetWins(setScores);
    nextHome = wins.home;
    nextAway = wins.away;
  }

  const rows = await db
    .update(games)
    .set({
      homeScore: nextHome,
      awayScore: nextAway,
      setScores: nextSets,
      status: "final",
    })
    .where(and(eq(games.id, gameId), eq(games.leagueId, league.id)))
    .returning();
  return rows[0] ?? null;
}

export async function createScheduledGame(input: {
  leagueRef: string;
  homeTeamName: string;
  awayTeamName: string;
  location: string;
  startsAt: Date;
}): Promise<GameRow | null> {
  const league = await resolveLeagueByRef(input.leagueRef);
  if (!league) return null;

  const homeTeam = await findTeamInLeagueByName(input.leagueRef, input.homeTeamName);
  const awayTeam = await findTeamInLeagueByName(input.leagueRef, input.awayTeamName);

  const rows = await db
    .insert(games)
    .values({
      leagueId: league.id,
      homeTeamId: homeTeam?.id ?? null,
      awayTeamId: awayTeam?.id ?? null,
      homeTeamName: input.homeTeamName.trim(),
      awayTeamName: input.awayTeamName.trim(),
      location: input.location.trim(),
      startsAt: input.startsAt,
      status: "scheduled",
    })
    .returning();
  return rows[0] ?? null;
}

export async function getGameById(
  leagueRef: string,
  gameId: string
): Promise<GameRow | null> {
  const league = await resolveLeagueByRef(leagueRef);
  if (!league) return null;
  const rows = await db
    .select()
    .from(games)
    .where(and(eq(games.id, gameId), eq(games.leagueId, league.id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateScheduledGameDetails(input: {
  leagueRef: string;
  gameId: string;
  homeTeamName: string;
  awayTeamName: string;
  location: string;
  startsAt: Date;
  status?: "scheduled" | "final" | "canceled" | "completed";
}): Promise<GameRow | null> {
  const league = await resolveLeagueByRef(input.leagueRef);
  if (!league) return null;

  const existing = await getGameById(input.leagueRef, input.gameId);
  if (!existing) return null;

  const homeTeam = await findTeamInLeagueByName(input.leagueRef, input.homeTeamName);
  const awayTeam = await findTeamInLeagueByName(input.leagueRef, input.awayTeamName);

  const hasResults =
    (existing.homeScore != null && existing.awayScore != null) ||
    (Array.isArray(existing.setScores) && existing.setScores.length > 0);
  const status = hasResults
    ? "final"
    : (input.status ?? existing.status ?? "scheduled");

  const rows = await db
    .update(games)
    .set({
      homeTeamId: homeTeam?.id ?? null,
      awayTeamId: awayTeam?.id ?? null,
      homeTeamName: input.homeTeamName.trim(),
      awayTeamName: input.awayTeamName.trim(),
      location: input.location.trim(),
      startsAt: input.startsAt,
      status,
    })
    .where(and(eq(games.id, input.gameId), eq(games.leagueId, league.id)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteGame(
  leagueRef: string,
  gameId: string
): Promise<boolean> {
  const league = await resolveLeagueByRef(leagueRef);
  if (!league) return false;
  const rows = await db
    .delete(games)
    .where(and(eq(games.id, gameId), eq(games.leagueId, league.id)))
    .returning({ id: games.id });
  return rows.length > 0;
}

/**
 * Persist status transitions for past games:
 * - scheduled → completed when start + grace has passed and scores are missing
 * - scheduled/completed → final when scores are present
 */
export async function syncPastGameStatuses(
  graceMinutes: number
): Promise<{ completed: number; finalized: number }> {
  const cutoff = new Date(Date.now() - graceMinutes * 60_000);

  const finalized = await db
    .update(games)
    .set({ status: "final" })
    .where(
      and(
        or(eq(games.status, "scheduled"), eq(games.status, "completed")),
        lt(games.startsAt, cutoff),
        isNotNull(games.homeScore),
        isNotNull(games.awayScore)
      )
    )
    .returning({ id: games.id });

  const completed = await db
    .update(games)
    .set({ status: "completed" })
    .where(
      and(
        eq(games.status, "scheduled"),
        lt(games.startsAt, cutoff),
        or(isNull(games.homeScore), isNull(games.awayScore))
      )
    )
    .returning({ id: games.id });

  return { completed: completed.length, finalized: finalized.length };
}

/** @deprecated Prefer syncPastGameStatuses — kept for callers that only need a count. */
export async function finalizePastGamesWithScores(graceMinutes: number): Promise<number> {
  const { completed, finalized } = await syncPastGameStatuses(graceMinutes);
  return completed + finalized;
}

export async function listGamesForTeams(teamIds: string[]): Promise<Map<string, GameRow[]>> {
  const map = new Map<string, GameRow[]>();
  if (!teamIds.length) return map;
  for (const id of teamIds) map.set(id, []);

  const rows = await db
    .select()
    .from(games)
    .where(or(inArray(games.homeTeamId, teamIds), inArray(games.awayTeamId, teamIds)))
    .orderBy(asc(games.startsAt));

  for (const g of rows) {
    if (g.homeTeamId && map.has(g.homeTeamId)) map.get(g.homeTeamId)!.push(g);
    if (g.awayTeamId && map.has(g.awayTeamId)) map.get(g.awayTeamId)!.push(g);
  }
  return map;
}

export async function getLeagueTeamsForStandings(leagueRef: string) {
  const league = await resolveLeagueByRef(leagueRef);
  if (!league) return [];
  return db.select().from(teams).where(eq(teams.leagueId, league.id));
}
