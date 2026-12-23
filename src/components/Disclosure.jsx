import React, { useEffect, useState } from 'react';

/**
 * `<details>` de revelação progressiva. `forceOpen` abre por fora (ex.: login da nuvem pedido).
 */
export default function Disclosure({
  title,
  hint = null,
  defaultOpen = false,
  forceOpen = false,
  testId,
  className = '',
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  return (
    <details
      className={`panel disclosure ${className}`.trim()}
      data-testid={testId}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="disclosure-summary">
        <span className="disclosure-title">{title}</span>
        {hint ? <span className="disclosure-hint">{hint}</span> : null}
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}
