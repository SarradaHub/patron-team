import React, { useMemo, useState } from 'react';
import StatsTable from './StatsTable.jsx';
import StatsKpis from './StatsKpis.jsx';
import { buildStatsCsv, csvFilename, downloadCsv } from '../domain/statsCsv.js';

export const roundPoints = (row) => 3 * (Number(row.wins) || 0) + (Number(row.draws) || 0);

const n = (key) => (row) => Number(row[key]) || 0;

export const ROUND_COLUMNS = [
  { key: 'name', label: 'Jogador', value: (row) => row.name || '', text: true, primary: true },
  { key: 'points', label: 'Pts', value: roundPoints, emphasis: true },
  { key: 'goals', label: 'Gols', value: n('goals') },
  { key: 'assists', label: 'Ass.', value: n('assists') },
  { key: 'ownGoals', label: 'G.C.', value: n('ownGoals') },
  { key: 'matches', label: 'Partidas', value: n('matches') },
  { key: 'goalkeeperMatches', label: 'GK', value: n('goalkeeperMatches') },
  { key: 'wins', label: 'V', value: n('wins') },
  { key: 'draws', label: 'E', value: n('draws') },
  { key: 'losses', label: 'D', value: n('losses') },
];

/**
 * Estatísticas da rodada: KPIs, busca, Pts (3×V + E), tabela/cards e CSV.
 */
export default function RoundStatistics({ rows, finalizedMatches = 0, roundName = 'rodada' }) {
  const [filterText, setFilterText] = useState('');
  const allRows = rows || [];

  const filtered = useMemo(() => {
    const term = filterText.trim().toLowerCase();
    if (!term) return allRows;
    return allRows.filter((row) => (row.name || '').toLowerCase().includes(term));
  }, [allRows, filterText]);

  const totalGoals = allRows.reduce(
    (sum, row) => sum + (Number(row.goals) || 0) + (Number(row.ownGoals) || 0),
    0
  );
  const average = finalizedMatches > 0 ? (totalGoals / finalizedMatches).toFixed(1).replace('.', ',') : '0';

  const handleCsv = () => {
    downloadCsv(
      csvFilename(`estatisticas-${roundName}`.replace(/[^\w-]+/g, '-').toLowerCase()),
      buildStatsCsv(ROUND_COLUMNS, filtered)
    );
  };

  return (
    <div className="panel round-stats-panel" data-testid="round-stats-panel">
      <div className="panel-header">
        <div className="panel-title-group">
          <span className="panel-kicker">Partidas finalizadas desta rodada</span>
          <h2 className="panel-title">Estatísticas da rodada</h2>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          onClick={handleCsv}
          disabled={filtered.length === 0}
          data-testid="round-stats-csv"
        >
          Baixar CSV
        </button>
      </div>
      <StatsKpis
        label="Resumo da rodada"
        items={[
          { label: 'Partidas finalizadas', value: finalizedMatches, testId: 'kpi-round-matches' },
          { label: 'Gols', value: totalGoals, testId: 'kpi-round-goals' },
          { label: 'Média por partida', value: average, testId: 'kpi-round-average' },
          { label: 'Jogadores', value: allRows.length, testId: 'kpi-round-players' },
        ]}
      />
      {allRows.length === 0 ? (
        <p className="empty-message">
          Nenhum jogador nos times desta rodada ainda. Forme times ou importe dados.
        </p>
      ) : (
        <>
          <div className="stats-filters">
            <label className="field-label" htmlFor="round-player-filter">
              Buscar jogador
            </label>
            <input
              id="round-player-filter"
              type="search"
              className="input-text"
              placeholder="Nome do jogador"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
          </div>
          <p className="info-message subtle">
            <strong>Pts</strong> = 3×V + E. Gols e assistências vêm das stats por partida;{' '}
            <strong>GK</strong> conta partidas como goleiro externo.
          </p>
          {filtered.length === 0 ? (
            <p className="empty-message">Nenhum jogador encontrado com esse nome.</p>
          ) : (
            <StatsTable
              caption="Estatísticas da rodada"
              columns={ROUND_COLUMNS}
              rows={filtered}
              rowKey={(row) => row.playerId}
              initialSort={{ key: 'points', dir: 'desc' }}
            />
          )}
        </>
      )}
    </div>
  );
}
