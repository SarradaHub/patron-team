export function attendanceRole(player) {
  return player?.goalkeeperOnly || player?.preferGoalkeeper ? 'goalkeeper' : 'line';
}

export function playerRow(player) {
  const id = typeof player?.id === 'string' ? player.id.trim() : '';
  const name = typeof player?.name === 'string' ? player.name.trim() : '';
  if (!id || !name) return null;
  return {
    id,
    name,
    goalkeeper_only: Boolean(player.goalkeeperOnly),
    prefer_goalkeeper: Boolean(player.preferGoalkeeper || player.goalkeeperOnly),
    joined_at: player.joinedAt || new Date().toISOString(),
  };
}

export function playerRows(players) {
  return (players || []).map(playerRow).filter(Boolean);
}

export const DEFAULT_LOCATION = 'COPM';

export function playedOnDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Date().toISOString().slice(0, 10);
}

export function sessionLocation(value) {
  const location = typeof value === 'string' ? value.trim() : '';
  return location || DEFAULT_LOCATION;
}
