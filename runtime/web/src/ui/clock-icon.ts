import { html } from '../vendor/preact-htm.js';

/** Shared clock for live timing and tool history. */
export function renderClockIcon(size = 12) {
    return html`
        <svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="9"></circle>
            <path d="M12 7v5l3 2"></path>
        </svg>
    `;
}
