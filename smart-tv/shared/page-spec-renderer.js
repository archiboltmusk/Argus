/**
 * Thin PageSpec v1 renderer + LRUD spatial navigation for Tizen & webOS TV shells.
 * Consumes argus-tokens.css + icons.svg + PageSpec JSON emitted by argus-core.
 */
export function renderPageSpec(rootEl, spec, onAction) {
  if (!rootEl || !spec) return;
  const inset = spec.safe_inset || { top: 54, bottom: 54, left: 96, right: 96 };
  rootEl.style.padding = `${inset.top}px ${inset.right}px ${inset.bottom}px ${inset.left}px`;
  rootEl.style.background = 'var(--argus-bg-canvas)';
  rootEl.style.color = 'var(--argus-text-primary)';

  const navHtml = (spec.nav_items || []).length
    ? `<nav style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:28px;">${spec.nav_items.map((n, idx) => `
        <button type="button" class="argus-tv-nav" data-row="0" data-col="${idx}" data-route="${n.page_id}" data-id="${n.page_id}"
          style="display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border-radius:999px;background:${n.page_id === spec.page_id ? 'var(--argus-accent-white)' : 'var(--argus-bg-surface)'};color:${n.page_id === spec.page_id ? '#050507' : 'var(--argus-text-primary)'};border:1px solid var(--argus-border-subtle);font-size:15px;font-weight:600;">
          <svg width="18" height="18"><use href="icons.svg#icon-${n.icon}"></use></svg>
          <span>${n.label}</span>
        </button>
      `).join('')}</nav>`
    : '';

  const rowOffset = (spec.nav_items || []).length ? 1 : 0;

  const sectionsHtml = (spec.sections || []).map((sec, i) => {
    const rowIdx = i + rowOffset;
    if (sec.kind === 'hero' || sec.kind === 'detail_header') {
      return `
        <section class="argus-hero" data-row="${rowIdx}" tabindex="0" data-route="player" data-id="${sec.id}"
          style="border-radius: var(--argus-tv-glass-radius); background: var(--argus-bg-surface); border: 1px solid var(--argus-border-subtle); padding: 32px; margin-bottom: 36px;">
          <h1 style="font-size: var(--argus-tv-hero-size); margin: 0 0 10px;">${sec.title}</h1>
          <p style="font-size: var(--argus-tv-body-size); color: var(--argus-text-secondary); margin: 0 0 18px;">${sec.subtitle || sec.synopsis || sec.meta_line || ''}</p>
          <span style="display:inline-block; padding: 10px 20px; border-radius: 999px; background: var(--argus-accent-white); color: #050507; font-weight: 700;">${sec.primary_cta}</span>
        </section>
      `;
    }
    if (sec.kind === 'rail' || sec.kind === 'grid' || sec.kind === 'download_queue' || sec.kind === 'profile_grid') {
      const cards = (sec.items || []).map((item, colIdx) => `
        <button type="button" class="argus-tv-card" data-row="${rowIdx}" data-col="${colIdx}" data-route="${item.action_route}" data-id="${item.id}"
          style="min-width: 220px; text-align: left; padding: 14px; border-radius: var(--argus-tv-card-radius); background: var(--argus-bg-surface); color: var(--argus-text-primary); border: 1px solid var(--argus-border-subtle);">
          <div style="font-size: 20px; font-weight: 600;">${item.title}</div>
          ${item.subtitle ? `<div style="font-size: 15px; color: var(--argus-text-secondary); margin-top: 6px;">${item.subtitle}</div>` : ''}
        </button>
      `).join('');
      return `
        <section style="margin-bottom: 36px;">
          <h2 style="font-size: var(--argus-tv-title-size); margin: 0 0 14px;">${sec.title || spec.title}</h2>
          <div style="display: flex; gap: 24px; overflow-x: auto;">${cards || '<span style="color:var(--argus-text-muted)">Empty</span>'}</div>
        </section>
      `;
    }
    if (sec.kind === 'settings_group') {
      return `
        <section style="margin-bottom: 28px; padding: 20px; border-radius: 16px; background: var(--argus-bg-surface); border: 1px solid var(--argus-border-subtle);">
          <h2 style="font-size: var(--argus-tv-title-size); margin: 0 0 12px;">${sec.title}</h2>
          ${(sec.rows || []).map((r, c) => `<button type="button" data-row="${rowIdx}" data-col="${c}" data-route="settings" data-id="${r.id}" style="display:flex;justify-content:space-between;width:100%;padding:12px;background:var(--argus-bg-elevated);color:var(--argus-text-primary);border:none;border-radius:10px;margin-bottom:8px;"><span>${r.label}</span><span>${r.value}</span></button>`).join('')}
        </section>
      `;
    }
    return `
      <section data-row="${rowIdx}" tabindex="0" style="padding: 20px; border-radius: 16px; background: var(--argus-bg-elevated); margin-bottom: 24px;">
        <strong style="font-size: 20px;">${sec.title || spec.title}</strong>
        <div style="color: var(--argus-text-secondary); margin-top: 6px;">${sec.message || sec.engine_label || sec.chapter_label || sec.pair_code || ''}</div>
      </section>
    `;
  }).join('');

  rootEl.innerHTML = navHtml + sectionsHtml;

  const rowMemory = new Map();
  rootEl.onclick = (e) => {
    const target = e.target.closest('[data-route]');
    if (target && onAction) onAction(target.dataset.route, target.dataset.id);
  };

  rootEl.onkeydown = (e) => {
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
  };
}
