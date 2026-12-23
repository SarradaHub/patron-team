/**
 * Rótulos: índice 0 = "Com camisa", 1 = "Sem camisa", depois Time C … Time Z, Time 27…
 * Cada time guarda `labelIndex` ao nascer e mantém o nome enquanto existir; quem entra em campo
 * assume o nome de camisa livre (ver `shirtLabelChanges`).
 * Times antigos, sem `labelIndex`, recebem os índices livres: primeiro em campo, depois na espera.
 */

export const SHIRT_LABELS = ['Com camisa', 'Sem camisa'];

export function teamLabelAtIndex(index) {
  if (index < 0) return 'Time';
  if (index < SHIRT_LABELS.length) return SHIRT_LABELS[index];
  if (index < 26) {
    return `Time ${String.fromCharCode(65 + index)}`;
  }
  return `Time ${index + 1}`;
}

const hasLabelIndex = (t) => Number.isInteger(t?.labelIndex) && t.labelIndex >= 0;

/**
 * @param {object[]} teamsInField — times com status in_field (ordem do array preservada)
 * @param {object[]} teamsWaiting — times waiting (ex.: já ordenados por sortWaitingTeamsForRound)
 * @returns {Record<string, number>} teamId -> índice da letra
 */
export function buildTeamLabelIndexById(teamsInField, teamsWaiting) {
  const all = [...(teamsInField || []), ...(teamsWaiting || [])].filter((t) => t?.id);
  const map = {};
  const used = new Set();
  for (const t of all) {
    if (hasLabelIndex(t) && !used.has(t.labelIndex)) {
      map[t.id] = t.labelIndex;
      used.add(t.labelIndex);
    }
  }
  let next = 0;
  for (const t of all) {
    if (t.id in map) continue;
    while (used.has(next)) next += 1;
    map[t.id] = next;
    used.add(next);
  }
  return map;
}

/** @returns {Record<string, string>} teamId -> "Com camisa" | "Sem camisa" | "Time C" | … */
export function buildTeamLabelById(teamsInField, teamsWaiting) {
  const indexById = buildTeamLabelIndexById(teamsInField, teamsWaiting);
  return Object.fromEntries(
    Object.entries(indexById).map(([id, index]) => [id, teamLabelAtIndex(index)])
  );
}

/** Menor letra livre entre os times da rodada que continuam existindo. */
export function nextFreeLabelIndex(roundTeams) {
  const byCreated = [...(roundTeams || [])].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );
  const used = new Set(
    Object.values(
      buildTeamLabelIndexById(
        byCreated.filter((t) => t.status === 'in_field'),
        byCreated.filter((t) => t.status !== 'in_field')
      )
    )
  );
  let i = 0;
  while (used.has(i)) i += 1;
  return i;
}

/**
 * Times da partida que ainda não usam um nome de camisa assumem o livre; quem tinha esse nome
 * (na espera) fica com o índice antigo do time que entrou.
 * @param {string[]} matchTeamIds — [teamA, teamB]
 * @param {object[]} roundTeams — times que continuam existindo na rodada (incluindo os da partida)
 * @returns {Record<string, number>} teamId -> novo labelIndex (só quem muda)
 */
export function shirtLabelChanges(matchTeamIds, roundTeams) {
  const byCreated = [...(roundTeams || [])].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );
  const indexById = buildTeamLabelIndexById(
    byCreated.filter((t) => t.status === 'in_field'),
    byCreated.filter((t) => t.status !== 'in_field')
  );
  const isShirt = (i) => i < SHIRT_LABELS.length;
  for (const id of matchTeamIds) {
    if (!(id in indexById) || isShirt(indexById[id])) continue;
    const taken = new Set(matchTeamIds.filter((o) => o !== id).map((o) => indexById[o]));
    const target = SHIRT_LABELS.findIndex((_, i) => !taken.has(i));
    if (target < 0) continue;
    const holder = Object.keys(indexById).find((o) => indexById[o] === target);
    if (holder) indexById[holder] = indexById[id];
    indexById[id] = target;
  }
  const changes = {};
  for (const t of byCreated) {
    if (t.id in indexById && t.labelIndex !== indexById[t.id]) changes[t.id] = indexById[t.id];
  }
  return changes;
}

/**
 * Nome de um lado da partida: nome personalizado, letra do time, letra gravada no fim do jogo
 * (o perdedor deixa de existir) ou, em último caso, o lado do placar.
 */
export function matchSideName(match, sideLetter, teamById, labelById = {}) {
  const teamId = sideLetter === 'A' ? match?.teamA : match?.teamB;
  const t = teamById?.[teamId];
  const custom = t?.displayName?.trim();
  if (custom) return custom;
  if (hasLabelIndex(t)) return teamLabelAtIndex(t.labelIndex);
  const saved = sideLetter === 'A' ? match?.teamALabel : match?.teamBLabel;
  return saved || (t && labelById?.[teamId]) || teamLabelAtIndex(sideLetter === 'A' ? 0 : 1);
}

/** Nome do lado com o tamanho do elenco, para cabeçalhos do confronto. */
export function labelMatchSide(teamId, sideLetter, teamById, match = null, labelById = {}) {
  const m = match || (sideLetter === 'A' ? { teamA: teamId } : { teamB: teamId });
  const name = matchSideName(m, sideLetter, teamById, labelById);
  const n = teamById?.[teamId]?.players?.length ?? 0;
  return n ? `${name} (${n} jog.)` : name;
}
