/**
 * Ordem de chegada da fila: joinedAt crescente, empate por id. Sem joinedAt vai para o fim.
 */
export function sortPlayersByQueueOrder(players) {
  return [...players].sort((a, b) => {
    const ta = a?.joinedAt ? new Date(a.joinedAt).getTime() : Number.POSITIVE_INFINITY;
    const tb = b?.joinedAt ? new Date(b.joinedAt).getTime() : Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  });
}
