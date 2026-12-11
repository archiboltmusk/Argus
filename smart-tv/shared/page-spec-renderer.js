/**
 * Thin PageSpec v1 renderer + LRUD spatial navigation for Tizen & webOS TV shells.
 * Consumes argus-tokens.css + PageSpec JSON emitted by argus-core.
 */
export function renderPageSpec(rootEl, spec, onAction) {
  if (!rootEl || !spec) return;
  const inset = spec.safe_inset || { top: 54, bottom: 54, left: 96, right: 96 };
  rootEl.style.padding = `${inset.top}px ${inset.right}px ${inset.bottom}px ${inset.left}px`;
  rootEl.style.background = 'var(--argus-bg-canvas)';
  rootEl.style.color = 'var(--argus-text-primary)';

  const sectionsHtml = (spec.sections || []).map((sec, rowIdx) => {
    if (sec.kind === 'hero') {
      return `
        <section class="argus-hero" data-row="${rowIdx}" tabindex="0" data-route="player" data-id="${sec.id}"
          style="border-radius: var(--argus-tv-glass-radius); background: var(--argus-bg-surface); border: 1px solid var(--argus-border-subtle); padding: 32px; margin-bottom: 36px;">
          <h1 style="font-size: var(--argus-tv-hero-size); margin: 0 0 10px;">${sec.title}</h1>
          <p style="font-size: var(--argus-tv-body-size); color: var(--argus-text-secondary); margin: 0 0 18px;">${sec.subtitle}</p>
          <span style="display:inline-block; padding: 10px 20px; border-radius: 999px; background: var(--argus-accent-white); color: #050507; font-weight: 700;">${sec.primary_cta}</span>
        </section>
      `;
    }
    if (sec.kind === 'rail' || sec.kind === 'grid') {
      const cards = (sec.items || []).map((item, colIdx) => `
        <button type="button" class="argus-tv-card" data-row="${rowIdx}" data-col="${colIdx}" data-route="${item.action_route}" data-id="${item.id}"
          style="min-width: 220px; text-align: left; padding: 14px; border-radius: var(--argus-tv-card-radius); background: var(--argus-bg-surface); color: var(--argus-text-primary); border: 1px solid var(--argus-border-subtle);">
          <div style="font-size: 20px; font-weight: 600;">${item.title}</div>
          ${item.subtitle ? `<div style="font-size: 15px; color: var(--argus-text-secondary); margin-top: 6px;">${item.subtitle}</div>` : ''}
        </button>
      `).join('');
      return `
        <section style="margin-bottom: 36px;">
          <h2 style="font-size: var(--argus-tv-title-size); margin: 0 0 14px;">${sec.title}</h2>
          <div style="display: flex; gap: 24px; overflow-x: auto;">${cards}</div>
        </section>
      `;
    }
    return `
      <section style="padding: 16px; border-radius: 12px; background: var(--argus-bg-elevated); margin-bottom: 24px;">
        <strong>${sec.title}</strong>
        <div style="color: var(--argus-text-secondary);">${sec.message}</div>
      </section>
    `;
  }).join('');

  rootEl.innerHTML = sectionsHtml;

  const rowMemory = new Map();
  rootEl.addEventListener('click', (e) => {
    const target = e.target.closest('[data-route]');
    if (target && onAction) onAction(target.dataset.route, target.dataset.id);
  });

  rootEl.addEventListener('keydown', (e) => {
    const active = document.activeElement?.closest('[data-row]');
    if (!active) return;
    const row = Number(active.dataset.row || 0);
    const col = Number(active.dataset.col || 0);
    rowMemory.set(row, col);

    if (e.key === 'ArrowRight') {
      const next = rootEl.querySelector(`[data-row="${row}"][data-col="${col + 1}"]`);
      if (next) { e.preventDefault(); next.focus(); }
    } else if (e.key === 'ArrowLeft') {
      const prev = rootEl.querySelector(`[data-row="${row}"][data-col="${Math.max(0, col - 1)}"]`);
      if (prev) { e.preventDefault(); prev.focus(); }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const nextRow = e.key === 'ArrowDown' ? row + 1 : Math.max(0, row - 1);
      const savedCol = rowMemory.get(nextRow) ?? 0;
      const target = rootEl.querySelector(`[data-row="${nextRow}"][data-col="${savedCol}"]`)
        || rootEl.querySelector(`[data-row="${nextRow}"]`);
      if (target) { e.preventDefault(); target.focus(); }
    } else if (e.key === 'Enter' && onAction) {
      e.preventDefault();
      onAction(active.dataset.route, active.dataset.id);
    }
  });
}
