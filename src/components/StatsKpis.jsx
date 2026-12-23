import React from 'react';

/**
 * Faixa de KPIs: número grande em mono + rótulo curto.
 */
export default function StatsKpis({ items, label }) {
  return (
    <dl className="kpi-grid" aria-label={label}>
      {items.map((item) => (
        <div key={item.label} className="kpi-card" data-testid={item.testId}>
          <dt className="kpi-label">{item.label}</dt>
          <dd className="kpi-value">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
