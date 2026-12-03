import { html } from '../vendor/preact-htm.js';

export function FilePill({
  prefix = 'file',
  label,
  title,
  onRemove,
  onClick,
  removeTitle = 'Remove',
  icon = 'file',
}) {
  const pillClass = `${prefix}-file-pill`;
  const nameClass = `${prefix}-file-name`;
  const removeClass = `${prefix}-file-remove`;

  const iconSvg = icon === 'message'
    ? html`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
      </svg>`
    : icon === 'folder'
      ? html`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
        </svg>`
      : html`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
        </svg>`;

  const mediaIcon = icon === 'audio'
    ? html`<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/>`
    : icon === 'video'
      ? html`<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 8 6 4-6 4Z"/>`
      : icon === 'image'
        ? html`<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1"/><path d="m3 17 5-5 4 4 3-3 6 6"/>`
        : null;

  return html`
    <span class=${pillClass} title=${title || label} onClick=${onClick}>
      ${mediaIcon ? html`<svg class=${`file-pill-icon-${icon}`} aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${mediaIcon}</svg>` : iconSvg}
      <span class=${nameClass}>${label}</span>
      ${onRemove && html`
        <button
          class=${removeClass}
          onClick=${(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          }}
          title=${removeTitle}
          type="button"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
      `}
    </span>
  `;
}
