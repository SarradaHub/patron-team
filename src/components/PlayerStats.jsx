import React, { useMemo, useState } from 'react';
import StatsTable from './StatsTable.jsx';
import StatsKpis from './StatsKpis.jsx';
import { buildStatsCsv, csvFilename, downloadCsv } from '../domain/statsCsv.js';

const STATUS_LABEL = {
  available: 'Disponível',
  in_field: 'Em campo',
  tired: 'Cansado',
};

const STATUS_BADGE = {
  in_field: 'badge-positive',
  tired: 'badge-warning',
};

const n = (key) => (row) => Number(row[key]) || 0;
const goalsPlusAssists = (row) => (Number(row.goals) || 0) + (Number(row.assists) || 0);
const statusLabel = (row) => STATUS_LABEL[row.status] || STATUS_LABEL.available;

const GLOBAL_COLUMNS = [
  { key: 'name', label: 'Jogador', value: (row) => row.name || '', text: true, primary: true },
  {
    key: 'status',
    label: 'Status',
    value: statusLabel,
    sortable: false,
    render: (row) => (
      <span className={`badge ${STATUS_BADGE[row.status] || 'badge-neutral'}`}>{statusLabel(row)}</span>
    ),
  },
  { key: 'wins', label: 'V', value: n('wins') },
  { key: 'draws', label: 'E', value: n('draws') },
  { key: 'losses', label: 'D', value: n('losses') },
  { key: 'goals', label: 'Gols', value: n('goals') },
  { key: 'assists', label: 'Assist.', value: n('assists') },
  { key: 'total', label: 'Total', value: goalsPlusAssists, emphasis: true },
];

const ROLE_FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'line', label: 'Linha' },
  { id: 'goalkeeper', label: 'Só goleiro' },
];

function TopContributors({ players }) {
  const top = [...players]
    .filter((p) => goalsPlusAssists(p) > 0)
    .sort((a, b) => goalsPlusAssists(b) - goalsPlusAssists(a) || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, 6);
  if (top.length === 0) return null;
  const max = goalsPlusAssists(top[0]);
  return (
    <figure className="top-chart" data-testid="top-contributors">
      <figcaption className="subpanel-title">Top 6 em gols + assistências</figcaption>
      <ol className="top-chart-list">
        {top.map((player) => {
          const goals = Number(player.goals) || 0;
          const assists = Number(player.assists) || 0;
          return (
            <li key={player.id} className="top-chart-row">
              <span className="top-chart-name">{player.name}</span>
              <span
                className="top-chart-bar"
                style={{ '--bar-size': `${(goalsPlusAssists(player) / max) * 100}%` }}
                aria-hidden="true"
              >
                <span className="top-chart-goals" style={{ flexGrow: goals }} />
                <span className="top-chart-assists" style={{ flexGrow: assists }} />
              </span>
              <span className="top-chart-value">
                {goals + assists}
                <span className="visually-hidden">
                  {' '}
                  ({goals} gols, {assists} assistências)
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="top-chart-legend" aria-hidden="true">
        <span className="legend-swatch legend-goals" /> Gols
        <span className="legend-swatch legend-assists" /> Assistências
      </p>
    </figure>
  );
}

/**
 * Estatísticas globais: KPIs, Top 6 G+A, filtros nome / Linha / Só goleiro, tabela/cards e CSV.
 */
export default function PlayerStats({ players }) {
  const [filterText, setFilterText] = useState('');
  const [role, setRole] = useState('all');

  const filtered = useMemo(() => {
    const term = filterText.trim().toLowerCase();
    return players.filter((p) => {
      if (role === 'line' && p.goalkeeperOnly) return false;
      if (role === 'goalkeeper' && !p.goalkeeperOnly) return false;
      return !term || (p.name || '').toLowerCase().includes(term);
    });
  }, [players, filterText, role]);

  const sum = (key) => players.reduce((acc, p) => acc + (Number(p[key]) || 0), 0);

  const handleCsv = () => {
    downloadCsv(csvFilename('estatisticas-globais'), buildStatsCsv(GLOBAL_COLUMNS, filtered));
  };

  return (
    <div className="stats-container">
      <div className="panel stats-panel" data-testid="global-stats-panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-kicker">Todas as rodadas deste aparelho</span>
            <h2 className="panel-title">Estatísticas globais</h2>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleCsv}
            disabled={filtered.length === 0}
            data-testid="global-stats-csv"
          >
            Baixar CSV
          </button>
        </div>

        <StatsKpis
          label="Resumo global"
          items={[
            { label: 'Atletas', value: players.length, testId: 'kpi-global-players' },
            { label: 'Gols', value: sum('goals'), testId: 'kpi-global-goals' },
            { label: 'Assistências', value: sum('assists'), testId: 'kpi-global-assists' },
            { label: 'Presenças', value: sum('matches'), testId: 'kpi-global-presences' },
          ]}
        />

        <TopContributors players={players} />

        <div className="stats-filters stats-filters--row">
          <div className="stats-filter-field">
            <label className="field-label" htmlFor="global-player-filter">
              Filtrar por nome
            </label>
            <input
              id="global-player-filter"
              type="search"
              className="input-text"
              placeholder="Nome do jogador"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
          </div>
          <div className="segmented" role="group" aria-label="Filtrar por posição">
            {ROLE_FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`segmented-btn${role === option.id ? ' is-active' : ''}`}
                aria-pressed={role === option.id}
                onClick={() => setRole(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="empty-message">
            {filterText || role !== 'all'
              ? 'Nenhum jogador encontrado com esse filtro.'
              : 'Nenhum jogador cadastrado. Adicione jogadores para ver as estatísticas!'}
          </p>
        ) : (
          <StatsTable
            caption="Estatísticas globais"
            columns={GLOBAL_COLUMNS}
            rows={filtered}
            rowKey={(row) => row.id}
            initialSort={{ key: 'goals', dir: 'desc' }}
            rowClassName={(row) => `stats-row status-row-${row.status}`}
          />
        )}
      </div>
    </div>
  );
}
