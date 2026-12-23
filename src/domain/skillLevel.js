/**
 * Nível técnico global: G + A + (3×V + E). Funções puras — sem I/O.
 */

export function skillPoints(row) {
  if (!row) return 0;
  const n = (value) => Number(value) || 0;
  return n(row.goals) + n(row.assists) + 3 * n(row.wins) + n(row.draws);
}

/** @returns {Map<string, number>} */
export function skillByPlayerId(statsRows) {
  return new Map((statsRows || []).map((row) => [String(row.playerId), skillPoints(row)]));
}

function joinedAtMs(player) {
  const ms = new Date(player?.joinedAt).getTime();
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/**
 * Ordena ids por nível (maior primeiro); empate por joinedAt e depois id.
 */
export function sortIdsBySkill(ids, skillById, playerById) {
  return [...ids].sort((a, b) => {
    const diff = (skillById.get(String(b)) || 0) - (skillById.get(String(a)) || 0);
    if (diff !== 0) return diff;
    const ta = joinedAtMs(playerById[String(a)]);
    const tb = joinedAtMs(playerById[String(b)]);
    if (ta !== tb) return ta - tb;
    return String(a).localeCompare(String(b));
  });
}
