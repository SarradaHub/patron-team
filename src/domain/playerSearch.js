/** Nome comparável: sem espaços extras, acentos ou diferença de maiúsculas. */
export function normalizePlayerName(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function findPlayerByName(players, name) {
  const target = normalizePlayerName(name);
  if (!target) return null;
  return (players || []).find((player) => normalizePlayerName(player?.name) === target) ?? null;
}

/** Junta o elenco do aparelho com o da nuvem, sem repetir id; quem só existe na nuvem vem marcado. */
export function rosterOptions(localPlayers, remotePlayers = []) {
  const options = [];
  const seen = new Set();
  for (const player of localPlayers || []) {
    if (!player?.id || seen.has(player.id)) continue;
    seen.add(player.id);
    options.push({ value: player.id, label: player.name, player, source: 'local' });
  }
  for (const player of remotePlayers || []) {
    if (!player?.id || seen.has(player.id)) continue;
    seen.add(player.id);
    options.push({ value: player.id, label: player.name, player, source: 'cloud' });
  }
  return options;
}

export function filterRosterOptions(options, query) {
  const target = normalizePlayerName(query);
  const matches = target
    ? options.filter((option) => normalizePlayerName(option.label).includes(target))
    : options;
  return [...matches].sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}
