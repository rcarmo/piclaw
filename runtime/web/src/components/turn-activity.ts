/**
 * components/turn-activity.ts – collapsible "Worked for …" log on agent replies.
 *
 * Progressive disclosure of one settled turn: a one-line summary (duration,
 * tool count, failures) that expands to the ordered steps (reasoning,
 * commentary, steering, tool calls). Tool cards expand to their arguments and
 * output; full content is fetched per step and output is paged. Everything is
 * read from GET /agent/turn-activity, so the reply post stays the unit users
 * delete and reference.
 *
 * Consumers: components/post.ts.
 */
import { html, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/preact-htm.js';
import { abortAgentTool, getTurnActivity, turnActivityImageUrl } from '../api.js';
import { listRunningMcpAppHandles, mcpAppTabPath, runningMcpAppTabPath } from '../panes/mcp-app-pane.js';
import { renderMarkdown, renderThinkingMarkdown } from '../markdown.js';
import { renderDisclosureTriangle } from '../ui/disclosure-triangle.js';
import { renderClockIcon } from '../ui/clock-icon.js';
import { attachHeaderAnchor } from '../ui/scroll-anchor.js';
import { copyTextToClipboard } from './post-runtime-safety.js';
import { highlightCodeToHtml } from '../utils/code-highlighting.js';
import { getAvatarInfo } from '../ui/agent-utils.js';
import { parseStatusStartedAt } from '../ui/status-duration.js';

/** The server flags durable replies, whose committed turn can be read on demand. */
export function hasTurnActivity(post) {
    return post?.data?.turn_activity === true;
}

export function formatActivityDuration(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '';
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const seconds = ms / 1000;
    if (seconds < 10) return `${seconds.toFixed(1)}s`;
    if (seconds < 60) return `${Math.round(seconds)}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ${Math.round(seconds % 60)}s`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatActivityBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatActivityTokens(count) {
    if (!Number.isFinite(count) || count <= 0) return '';
    return count < 1000 ? `${count} tokens` : `${(count / 1000).toFixed(count < 10000 ? 1 : 0)}k tokens`;
}

/** Collapsed summary: "Worked for 2m 55s" plus tools, tool time and output tokens. */
export function summariseTurnActivity(activity) {
    const duration = formatActivityDuration(activity?.duration_ms);
    const label = duration ? `Worked for ${duration}` : 'Worked';
    const meta = [];
    if (activity?.tools) meta.push(`${activity.tools} tool${activity.tools === 1 ? '' : 's'}`);
    const toolTime = formatActivityDuration(activity?.tool_ms);
    if (activity?.tools && activity?.tool_ms > 0 && toolTime) meta.push(`${toolTime} in tools`);
    const tokens = formatActivityTokens(activity?.output_tokens);
    if (tokens) meta.push(tokens);
    return { label, meta: meta.join(' · ') };
}

// Visible replies load their summaries a couple at a time; results are cached
// per reply so remounts (timeline refreshes, branch switches) do not refetch.
const cache = new Map();
const pending = [];
let active = 0;
const CONCURRENCY = 2;

function pump() {
    while (active < CONCURRENCY && pending.length) {
        const job = pending.shift();
        active += 1;
        job().finally(() => { active -= 1; pump(); });
    }
}

export function loadTurnActivity(chatJid, messageId) {
    const key = `${chatJid}\u0000${messageId}`;
    if (!cache.has(key)) {
        cache.set(key, new Promise((resolve) => {
            pending.push(() => Promise.resolve()
                .then(() => getTurnActivity(chatJid, messageId))
                .then(resolve, () => resolve(null)));
            pump();
        }));
    }
    return cache.get(key);
}

const STATUS_LABEL = { ok: 'Succeeded', error: 'Failed', running: 'No result', aborted: 'Stopped' };

function StatusIcon({ status }) {
    const path = status === 'ok' ? 'M20 6L9 17l-5-5'
        : status === 'error' ? 'M18 6L6 18M6 6l12 12'
            : status === 'aborted' ? 'M7 7h10v10H7z'
                : null;
    return html`
        <span class=${`turn-activity-status is-${status}`} role="img" aria-label=${STATUS_LABEL[status] || status} title=${STATUS_LABEL[status] || status}>
            ${path ? html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d=${path}></path></svg>` : renderClockIcon(14)}
        </span>
    `;
}

function useStepDetail(chatJid, messageId, stepId) {
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const mounted = useRef(true);
    useEffect(() => () => { mounted.current = false; }, []);
    const request = useCallback((offset, emittedOffset, merge) => {
        setLoading(true);
        setFailed(false);
        return getTurnActivity(chatJid, messageId, stepId, offset, emittedOffset)
            .then((next) => { if (mounted.current) setDetail((previous) => merge(previous, next)); })
            .catch(() => { if (mounted.current) setFailed(true); })
            .finally(() => { if (mounted.current) setLoading(false); });
    }, [chatJid, messageId, stepId]);
    // The model view and the emitted view page independently.
    const load = useCallback((offset = 0) => request(offset, 0, (previous, next) => (offset > 0 && previous
        ? { ...previous, output: `${previous.output || ''}${next.output || ''}`, truncated: next.truncated }
        : next)), [request]);
    const loadEmitted = useCallback((offset) => request(0, offset, (previous, next) => (previous?.emitted && next?.emitted
        ? { ...previous, emitted: { ...next.emitted, text: `${previous.emitted.text}${next.emitted.text}`, offset: previous.emitted.offset } }
        : previous || next)), [request]);
    return { detail, loading, failed, load, loadEmitted };
}

function CopyButton({ text, label }) {
    const [state, setState] = useState('idle');
    const copy = (event) => {
        event.stopPropagation();
        copyTextToClipboard(text)
            .then((ok) => setState(ok ? 'copied' : 'failed'))
            .catch(() => setState('failed'))
            .finally(() => setTimeout(() => setState('idle'), 1600));
    };
    const title = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : `Copy ${label}`;
    return html`
        <button type="button" class=${`turn-activity-copy${state === 'copied' ? ' is-success' : state === 'failed' ? ' is-error' : ''}`} onClick=${copy} title=${title} aria-label=${title} disabled=${!text}>
            ${state === 'copied'
                ? html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 6L9 17l-5-5"></path></svg>`
                : html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="9" width="10" height="10" rx="2"></rect><path d="M7 15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v1"></path></svg>`}
        </button>
    `;
}

function DiffText({ text }) {
    return html`${text.split('\n').map((line, index) => html`<span key=${index} class=${line.startsWith('@@') ? 'diff-hunk' : line.startsWith('+') ? 'diff-add' : line.startsWith('-') ? 'diff-del' : ''}>${line}\n</span>`)}`;
}

/**
 * One region of a tool card (input or output) with Kintsugi-style views:
 * Readable/Original or As emitted/As seen by model, and a copy button for
 * the view shown.
 */
function DetailRegion({ title, views, className = '' }) {
    const [activeKey, setActiveKey] = useState(null);
    const view = views.find((candidate) => candidate.key === activeKey) || views[0];
    // The same highlighter, grammars and token theme as chat code blocks and the editor.
    const highlighted = useMemo(() => {
        if (!view?.language || view.kind === 'diff' || !view.text) return null;
        try { return { __html: highlightCodeToHtml(view.text, view.language) }; } catch { return null; }
    }, [view?.text, view?.language, view?.kind]);
    if (!view) return null;
    return html`
        <section class=${`turn-activity-region ${className}`}>
            <div class="turn-activity-region-header">
                <span class="turn-activity-section-label">${title}${view.note ? html` <span class="turn-activity-note">${view.note}</span>` : null}</span>
                ${views.length > 1 && html`
                    <span class="turn-activity-view-toggle" role="group" aria-label=${`${title} view`}>
                        ${views.map((candidate) => html`<button type="button" key=${candidate.key} aria-pressed=${candidate.key === view.key ? 'true' : 'false'}
                            onClick=${(event) => { event.stopPropagation(); setActiveKey(candidate.key); }}>${candidate.label}</button>`)}
                    </span>`}
                <${CopyButton} text=${view.text} label=${`${title.toLowerCase()}${views.length > 1 ? ` (${view.label.toLowerCase()})` : ''}`} />
            </div>
            <pre class=${`turn-activity-pre ${view.className || ''}`} data-view=${view.key}>${view.kind === 'diff'
                ? html`<${DiffText} text=${view.text} />`
                : highlighted ? html`<code class=${`hljs language-${view.language}`} dangerouslySetInnerHTML=${highlighted}></code>` : view.text}</pre>
            ${view.footer || null}
        </section>
    `;
}

function TextStep({ step, chatJid, messageId }) {
    const { detail, loading, failed, load } = useStepDetail(chatJid, messageId, step.id);
    const [expanded, setExpanded] = useState(false);
    const [clamped, setClamped] = useState(false);
    const bodyRef = useRef(null);
    const partial = (step.chars || 0) > (step.text || '').length;
    const text = detail?.text ?? step.text ?? '';
    const rendered = useMemo(() => {
        try {
            return { __html: step.kind === 'thinking' ? renderThinkingMarkdown(text) : renderMarkdown(text, null) };
        } catch {
            return null;
        }
    }, [text, step.kind]);
    // Reasoning is clamped to three lines; offer "Show more" only when the clamp actually hides text.
    useLayoutEffect(() => {
        const body = bodyRef.current;
        if (!body || expanded || step.kind !== 'thinking') return;
        setClamped(body.scrollHeight > body.clientHeight + 1);
    }, [expanded, step.kind, rendered]);
    const showMore = (event) => {
        event.stopPropagation();
        setExpanded(true);
        if (partial && !detail && !loading) load();
    };
    const className = step.kind === 'thinking' ? 'turn-activity-thinking' : step.kind === 'input' ? 'turn-activity-input' : 'turn-activity-text';
    return html`
        <li class=${`turn-activity-step ${className}${expanded ? ' is-expanded' : ''}`}>
            ${step.kind === 'input' && html`<span class="turn-activity-step-label">Steered</span>`}
            ${rendered ? html`<div class="turn-activity-markdown" ref=${bodyRef} dangerouslySetInnerHTML=${rendered}></div>` : html`<div class="turn-activity-markdown" ref=${bodyRef}>${text}</div>`}
            <span class="turn-activity-text-actions"><${CopyButton} text=${text} label=${step.kind === 'thinking' ? 'reasoning' : step.kind === 'input' ? 'steering message' : 'commentary'} /></span>
            ${!expanded && (partial || clamped) && html`
                <button type="button" class="turn-activity-more" onClick=${showMore}>Show more</button>
            `}
            ${loading && html`<span class="turn-activity-note">Loading…</span>`}
            ${failed && html`<span class="turn-activity-note is-error">Could not load the full text.</span>`}
        </li>
    `;
}

/**
 * Kintsugi-style single-tool cancellation: stop one running call, optionally
 * telling the agent why, while the turn and any other calls carry on.
 */
function ToolStopControl({ chatJid, callId, title }) {
    const [confirming, setConfirming] = useState(false);
    const [note, setNote] = useState('');
    const [state, setState] = useState('idle');
    const mounted = useRef(true);
    const noteRef = useRef(null);
    useEffect(() => () => { mounted.current = false; }, []);
    useEffect(() => { if (confirming) noteRef.current?.focus?.(); }, [confirming]);
    const stop = (event) => {
        event.preventDefault();
        event.stopPropagation();
        setState('stopping');
        abortAgentTool(chatJid, callId, note)
            .then((result) => { if (mounted.current) setState(result?.aborted ? 'stopped' : 'finished'); })
            .catch(() => { if (mounted.current) setState('failed'); });
    };
    if (state === 'stopped') return html`<span class="turn-activity-note">Stopping…</span>`;
    if (state === 'finished') return html`<span class="turn-activity-note">Already finished</span>`;
    if (!confirming) {
        return html`<button type="button" class="turn-activity-stop" onClick=${(event) => { event.stopPropagation(); setConfirming(true); }}
            title="Stop this tool only; the agent will continue" aria-label=${`Stop ${title}; the agent will continue`}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="7" width="10" height="10" rx="1.5"></rect></svg>
        </button>`;
    }
    return html`
        <form class="turn-activity-stop-confirm" role="group" aria-label="Stop this tool" onSubmit=${stop} onClick=${(event) => event.stopPropagation()}
            onKeyDown=${(event) => { if (event.key === 'Escape') { event.stopPropagation(); setConfirming(false); } }}>
            <p>Stop this tool only? The agent continues with what it has.</p>
            <input type="text" value=${note} maxLength="2000" placeholder="Note for the agent (optional)" aria-label="Note for the agent (optional)"
                onInput=${(event) => setNote(event.currentTarget.value)} ref=${noteRef} />
            <div class="turn-activity-stop-actions">
                <button type="button" onClick=${() => setConfirming(false)}>Keep running</button>
                <button type="submit" class="is-danger" disabled=${state === 'stopping'}>Stop tool only</button>
            </div>
            ${state === 'failed' && html`<span class="turn-activity-note is-error">Could not stop the tool.</span>`}
        </form>
    `;
}

// Thumbnails per tool: a few beside the title, more in the open card.
const ROW_THUMBNAILS = 3;
const CARD_THUMBNAILS = 12;

/** Stored, downscaled previews of images a tool returned to the model. */
function ToolImages({ chatJid, messageId, step, count, limit, className, describe }) {
    const [failed, setFailed] = useState(() => new Set());
    const shown = Array.from({ length: Math.min(count, limit) }, (_, index) => index).filter((index) => !failed.has(index));
    if (!shown.length) return null;
    return html`
        <span class=${className}>
            ${shown.map((index) => html`<img key=${index} src=${turnActivityImageUrl(chatJid, messageId, step.id, index)}
                alt=${describe ? describe(index) : ''} loading="lazy" decoding="async" draggable="false"
                onError=${() => setFailed((previous) => new Set(previous).add(index))} />`)}
            ${count > limit && html`<span class="turn-activity-thumbs-more" aria-hidden=${describe ? 'false' : 'true'}>+${count - limit}</span>`}
        </span>
    `;
}

function ToolStep({ step, chatJid, messageId, liveOutput = '', live = false }) {
    const tool = step.tool;
    const optimizer = step.kind === 'optimizer';
    const [open, setOpen] = useState(false);
    const { detail, loading, failed, load, loadEmitted } = useStepDetail(chatJid, messageId, step.id);
    const bodyId = `turn-activity-${messageId}-${step.id}`.replace(/[^a-zA-Z0-9_-]/g, '-');
    const running = tool.status === 'running';
    const [liveHandles, setLiveHandles] = useState([]);
    useEffect(() => {
        setLiveHandles([]);
        if (!open || !live || !running || tool.name !== 'codemode') return;
        const request = new AbortController();
        let timer;
        const poll = async () => {
            try {
                const handles = await listRunningMcpAppHandles(chatJid, step.id, request.signal);
                if (request.signal.aborted || !handles) return;
                setLiveHandles(handles);
                timer = setTimeout(poll, 2000);
            } catch {
                if (!request.signal.aborted) setLiveHandles([]);
            }
        };
        void poll();
        return () => { request.abort(); clearTimeout(timer); };
    }, [open, live, running, tool.name, chatJid, step.id]);
    // A card loads its full detail (readable input, emitted output) when first opened.
    useEffect(() => { if (!optimizer && open && !detail && !loading && !failed && !running) load(0); }, [optimizer, open, detail, loading, failed, running, load]);
    const toggle = (event) => {
        event.stopPropagation();
        setOpen((value) => !value);
    };
    const more = (label, onClick) => html`<button type="button" class="turn-activity-more" onClick=${(event) => { event.stopPropagation(); onClick(); }} disabled=${loading}>${label}</button>`;

    const input = detail?.input;
    const readableLanguage = input?.readable ? (input.readable.language || (input.readable.kind === 'json' ? 'json' : undefined)) : undefined;
    const inputViews = input?.readable?.only
        ? [{ key: 'readable', label: 'Readable', text: input.readable.text, kind: input.readable.kind, language: readableLanguage }]
        : input?.readable
        ? [{ key: 'readable', label: 'Readable', text: input.readable.text, kind: input.readable.kind, language: readableLanguage }, { key: 'original', label: 'Original', text: input.original, language: 'json' }]
        : [{ key: 'original', label: 'Original', text: detail?.args ?? tool.args_preview, language: 'json' }];
    const inputTitle = input?.readable?.label || 'Arguments';

    // A running call has no committed result yet; show its live output.
    const modelText = detail ? detail.output : (running && liveOutput ? liveOutput : tool.output_preview);
    const modelView = { key: 'model', label: 'As seen by model', text: modelText || '', language: detail?.output_language, className: `turn-activity-output${tool.status === 'error' ? ' is-error' : ''}`,
        note: tool.output_lines ? `${tool.output_lines} line${tool.output_lines === 1 ? '' : 's'}` : '',
        footer: detail?.truncated ? more('Load more', () => load((detail.output_offset || 0) + (detail.output || '').length)) : null };
    const emitted = detail?.emitted;
    const outputViews = emitted
        ? [{ key: 'emitted', label: 'As emitted', text: emitted.text, kind: emitted.kind, className: 'turn-activity-output',
            note: emitted.total ? `${formatActivityBytes(emitted.total)}` : '',
            footer: emitted.truncated ? more('Load more', () => loadEmitted(emitted.next_offset)) : null }, modelView]
        : (modelText ? [modelView] : []);
    const duration = formatActivityDuration(tool.duration_ms);
    const apps = !live && Number.isSafeInteger(Number(messageId)) && Number(messageId) > 0 && Array.isArray(detail?.mcp_apps)
        ? detail.mcp_apps.filter((app) => Number.isSafeInteger(app?.entry_id) && app.entry_id > 0).slice(0, 16) : [];
    return html`
        <li class=${`turn-activity-step turn-activity-tool is-${tool.status}${open ? ' is-open' : ''}`}>
            <div class="turn-activity-tool-row">
                <button type="button" class="turn-activity-tool-header" onClick=${toggle} aria-expanded=${open ? 'true' : 'false'} aria-controls=${bodyId}>
                    <span class="turn-activity-toggle" aria-hidden="true">${renderDisclosureTriangle(open ? 'down' : 'right')}</span>
                    <${StatusIcon} status=${tool.status} />
                    <span class="turn-activity-tool-title" title=${tool.title}>${tool.title}</span>
                    ${tool.images > 0 && html`<${ToolImages} chatJid=${chatJid} messageId=${messageId} step=${step} count=${tool.images} limit=${ROW_THUMBNAILS} className="turn-activity-thumbs" />`}
                    ${tool.nested?.length ? html`<span class="turn-activity-badge">${tool.nested.length} call${tool.nested.length === 1 ? '' : 's'}</span>` : null}
                    ${duration && html`<span class="turn-activity-duration">${duration}</span>`}
                </button>
                ${live && running && !optimizer && html`<${ToolStopControl} chatJid=${chatJid} callId=${tool.call_id} title=${tool.title} />`}
            </div>
            <div id=${bodyId} class="turn-activity-tool-body" hidden=${!open}>
                ${open && html`
                    ${!optimizer && html`<${DetailRegion} key=${`input-${input ? 'full' : 'preview'}`} title=${inputTitle} views=${inputViews} className="turn-activity-input-region" />`}
                    ${tool.nested?.length ? html`
                        <div class="turn-activity-section-label">Calls</div>
                        <ol class="turn-activity-nested">
                            ${tool.nested.map((call, index) => html`
                                <li key=${index} class=${`turn-activity-nested-call is-${call.status}`}>
                                    <${StatusIcon} status=${call.status} />
                                    <span class="turn-activity-tool-title" title=${call.title}>${call.title}</span>
                                    ${Number.isFinite(call.duration_ms) && html`<span class="turn-activity-duration">${formatActivityDuration(call.duration_ms)}</span>`}
                                </li>
                            `)}
                        </ol>
                    ` : null}
                    ${live && running && liveHandles.map((handle, index) => html`<button key=${handle} type="button" class="turn-activity-more" onClick=${(event) => {
                        event.currentTarget.ownerDocument.dispatchEvent(new CustomEvent('pane:open-tab', {
                            detail: { path: runningMcpAppTabPath(chatJid, step.id, handle), label: 'MCP App' },
                        }));
                    }}>${liveHandles.length === 1 ? 'Open app' : `Open app ${index + 1}`}</button>`)}
                    ${apps.map((app, index) => html`<button key=${app.entry_id} type="button" class="turn-activity-more" onClick=${(event) => {
                        event.currentTarget.ownerDocument.dispatchEvent(new CustomEvent('pane:open-tab', {
                            detail: { path: mcpAppTabPath(chatJid, Number(messageId), step.id, app.entry_id), label: 'MCP App' },
                        }));
                    }}>${apps.length === 1 ? 'Open app' : `Open app ${index + 1}`}</button>`)}
                    ${optimizer ? html`<${DetailRegion} title="Optimiser activity" views=${[{ key: 'receipt', label: 'Outcome', text: tool.output_preview, className: 'turn-activity-output' }]} className="turn-activity-output-region" />`
                        : outputViews.length > 0 && html`<${DetailRegion} key=${`output-${emitted ? 'emitted' : 'model'}`} title="Output" views=${outputViews} className="turn-activity-output-region" />`}
                    ${tool.images > 0 && html`
                        <div class="turn-activity-section-label">Images</div>
                        <${ToolImages} chatJid=${chatJid} messageId=${messageId} step=${step} count=${tool.images} limit=${CARD_THUMBNAILS} className="turn-activity-images"
                            describe=${(index) => `Image ${index + 1} returned by ${tool.title} (preview)`} />
                        <div class="turn-activity-note">${tool.images} image${tool.images === 1 ? '' : 's'} returned to the model; previews are reduced in size.</div>`}
                    ${loading && html`<span class="turn-activity-note">Loading…</span>`}
                    ${failed && html`<span class="turn-activity-note is-error">Could not load the full detail.</span>`}
                `}
            </div>
        </li>
    `;
}

export function TurnActivity({ post, chatJid }) {
    const messageId = post?.id;
    const jid = chatJid || post?.chat_jid || '';
    const [activity, setActivity] = useState(undefined);
    const [expanded, setExpanded] = useState(false);
    const rootRef = useRef(null);
    const panelRef = useRef(null);
    const anchorRef = useRef(null);

    useEffect(() => {
        const root = rootRef.current;
        if (!root || !messageId) return undefined;
        let cancelled = false;
        const start = () => {
            loadTurnActivity(jid, messageId).then((value) => {
                if (!cancelled) setActivity(value || null);
            });
        };
        if (typeof IntersectionObserver !== 'function') {
            start();
            return () => { cancelled = true; };
        }
        const observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            observer.disconnect();
            start();
        }, { rootMargin: '400px 0px' });
        observer.observe(root);
        return () => { cancelled = true; observer.disconnect(); };
    }, [jid, messageId]);

    // Hold the header still while the log opens or closes (WebKit lacks scroll anchoring).
    useLayoutEffect(() => {
        const scroller = rootRef.current?.closest('.timeline');
        if (!scroller || !panelRef.current) return undefined;
        const anchor = attachHeaderAnchor(scroller, panelRef.current);
        anchorRef.current = anchor;
        return () => { anchor.dispose(); anchorRef.current = null; };
    }, [activity]);
    useLayoutEffect(() => { anchorRef.current?.compensate(); }, [expanded]);

    // A learning checkpoint can commit after the reply was first loaded.
    useEffect(() => {
        if (!expanded || !messageId) return undefined;
        let cancelled = false;
        Promise.resolve().then(() => getTurnActivity(jid, messageId)).then(value => { if (!cancelled && value) setActivity(value); })
            .catch(error => console.debug('[turn-activity] Could not refresh settled activity.', error));
        return () => { cancelled = true; };
    }, [expanded, jid, messageId]);

    const toggle = useCallback((event) => {
        event.stopPropagation();
        anchorRef.current?.mark();
        setExpanded((value) => !value);
    }, []);

    if (activity === null) return null;
    if (activity === undefined) return html`<div class="turn-activity is-pending" ref=${rootRef} aria-hidden="true"></div>`;
    if (!activity.steps?.length && !activity.duration_ms) return null;

    const { label, meta } = summariseTurnActivity(activity);
    const detailId = `turn-activity-${messageId}`.replace(/[^a-zA-Z0-9_-]/g, '-');
    return html`
        <div class=${`turn-activity${expanded ? ' is-expanded' : ''}${activity.errors ? ' has-errors' : ''}`} ref=${rootRef}>
            <button type="button" class="turn-activity-header" onClick=${toggle} aria-expanded=${expanded ? 'true' : 'false'} aria-controls=${detailId}>
                <span class="turn-activity-toggle" aria-hidden="true">${renderDisclosureTriangle(expanded ? 'down' : 'right')}</span>
                <span class="turn-activity-label">${label}</span>
                ${meta && html`<span class="turn-activity-meta">${meta}</span>`}
                ${activity.errors > 0 && html`<span class="turn-activity-badge is-error">${activity.errors} failed</span>`}
            </button>
            <div id=${detailId} class="turn-activity-detail" ref=${panelRef} hidden=${!expanded}>
                ${expanded && html`
                    <ol class="turn-activity-steps">
                        ${activity.steps.map((step) => step.kind === 'tool' || step.kind === 'optimizer'
                            ? html`<${ToolStep} key=${step.id} step=${step} chatJid=${jid} messageId=${messageId} />`
                            : html`<${TextStep} key=${step.id} step=${step} chatJid=${jid} messageId=${messageId} />`)}
                    </ol>
                    ${!activity.steps.length && html`<p class="turn-activity-note">No intermediate activity for this turn.</p>`}
                    ${activity.truncated && html`<p class="turn-activity-note">Showing the most recent activity only.</p>`}
                `}
            </div>
        </div>
    `;
}

// ---------------------------------------------------------------------------
// Running turn: the live "Working · elapsed" block at the end of the timeline.

const previewText = (value) => (typeof value === 'string' ? value : value?.fullText || value?.text || '');

/** A turn is live while the agent status is active, or a draft/thought is still streaming. */
export function isLiveTurnActive(status, draft, thought) {
    if (status && typeof status === 'object' && status.type !== 'done' && status.type !== 'error' && status.state !== 'idle') return true;
    return Boolean(previewText(draft).trim() || previewText(thought).trim());
}

// Expanded/collapsed carries across turns within this page.
let liveExpandedPreference = false;

/**
 * The running turn at the end of the timeline, posted as the agent: its avatar
 * and name, the "Working · elapsed" disclosure and, beneath them, the agent
 * status line (tool icon, git branch, hints and elapsed time) that used to
 * float above the compose box. A pending approval, intent or error keeps the
 * block (and its status line) visible between turns.
 */
export function LiveTurnActivity({ chatJid, status, draft, thought, turnId, statusPane = null, statusVisible = false, agentName = '', agentAvatarUrl = null }) {
    const active = isLiveTurnActive(status, draft, thought);
    const [expanded, setExpanded] = useState(liveExpandedPreference);
    const [activity, setActivity] = useState(null);
    const [readFailed, setReadFailed] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    const refreshActivity = useRef<(() => void) | null>(null);

    useEffect(() => { setActivity(null); setReadFailed(false); }, [turnId, chatJid]);
    useEffect(() => {
        if (!active) return undefined;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [active]);

    // Status changes coalesce into one follow-up read, not cancellation of
    // the current one. Only leaving this open turn ends its request lifetime.
    useEffect(() => {
        if (!active || !expanded) return undefined;
        const lifetime = new AbortController();
        let scheduled: ReturnType<typeof setTimeout> | undefined;
        let inFlight = false, dirty = false;
        const refresh = () => {
            if (lifetime.signal.aborted || scheduled !== undefined) return;
            if (inFlight) { dirty = true; return; }
            scheduled = setTimeout(async () => {
                scheduled = undefined;
                inFlight = true;
                try {
                    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(45000)]);
                    const next = await getTurnActivity(chatJid, null, null, 0, 0, signal);
                    if (!next) throw new Error('Empty live activity response');
                    if (lifetime.signal.aborted) return;
                    setActivity(next);
                    setReadFailed(false);
                } catch (error) {
                    if (lifetime.signal.aborted) return;
                    setReadFailed(true);
                    console.debug('[turn-activity] Could not load live activity.', error);
                } finally {
                    inFlight = false;
                    if (dirty) { dirty = false; refresh(); }
                }
            }, 300);
        };
        refreshActivity.current = refresh;
        return () => {
            refreshActivity.current = null;
            clearTimeout(scheduled);
            lifetime.abort();
        };
    }, [active, expanded, chatJid, turnId]);
    const signature = JSON.stringify([status?.type, status?.tool_call_id, status?.status, status?.phase, status?.activity_entry, status?.optimizer_activity_entry,
        (status?.active_tools || []).map((tool) => [tool?.tool_call_id, tool?.status])]);
    useEffect(() => { refreshActivity.current?.(); }, [active, expanded, chatJid, turnId, signature]);

    const draftText = previewText(draft);
    const renderedDraft = useMemo(() => {
        if (!draftText.trim()) return null;
        try { return { __html: renderMarkdown(draftText.replace(/<\/?internal>/gi, ''), null) }; } catch { return null; }
    }, [draftText]);

    if (!active && !(statusPane && statusVisible)) return null;

    const startedAt = parseStatusStartedAt(status);
    // A missing native timestamp is unknown, never the age of this tab.
    const elapsed = startedAt === null ? null : formatActivityDuration(Math.max(0, now - startedAt));
    // The status line beneath carries the current tool; the header only repeats it without one.
    const current = !statusPane && typeof status?.title === 'string' && status.type !== 'thinking' ? status.title : '';
    const avatar = getAvatarInfo(agentName, agentAvatarUrl, true);
    const liveOutputs = new Map();
    if (status?.tool_call_id && (status?.output_preview || status?.outputPreview)) liveOutputs.set(status.tool_call_id, status.output_preview || status.outputPreview);
    for (const tool of status?.active_tools || []) if (tool?.tool_call_id && tool.output_preview) liveOutputs.set(tool.tool_call_id, tool.output_preview);
    const thinkingText = previewText(thought).replace(/<\/?internal>/gi, '').trim();
    const thinkingTail = thinkingText ? thinkingText.split('\n').slice(-6).join('\n') : '';
    const showThinkingTail = Boolean(thinkingTail) && (status?.type === 'thinking' || status?.phase === 'thinking');
    const toggle = (event) => {
        event.stopPropagation();
        setExpanded((value) => { liveExpandedPreference = !value; return !value; });
    };
    // The running tool's card beneath the Working block carries its own stop button.
    const stoppableCallId = active && (status?.type === 'tool_call' || status?.type === 'tool_status') && status?.status === 'running' && typeof status?.tool_call_id === 'string' ? status.tool_call_id : '';
    const detailId = `turn-activity-live-${String(turnId || 'current').replace(/[^a-zA-Z0-9_-]/g, '-')}`;

    return html`
        <div class=${`post agent-post turn-activity-live${active ? ' is-active' : ''}`} aria-live="off">
            <div class=${`post-avatar agent-avatar turn-activity-live-avatar${avatar.image ? ' has-image' : ''}`} aria-hidden="true" style=${avatar.image ? 'background-color: transparent' : `background-color: ${avatar.color}`}>
                ${avatar.image ? html`<img src=${avatar.image} alt="" />` : avatar.letter}
            </div>
            <div class="post-body">
                ${agentName && html`<div class="post-meta turn-activity-live-meta"><span class="post-author">${agentName}</span></div>`}
                ${active && html`<div class=${`turn-activity is-live${expanded ? ' is-expanded' : ''}${activity?.errors ? ' has-errors' : ''}`}>
                    <button type="button" class="turn-activity-header" onClick=${toggle} aria-expanded=${expanded ? 'true' : 'false'} aria-controls=${detailId}>
                        <span class="turn-activity-toggle" aria-hidden="true">${renderDisclosureTriangle(expanded ? 'down' : 'right')}</span>
                        <span class="turn-activity-label">${elapsed === null ? 'Working' : `Working · ${elapsed}`}</span>
                        ${current && html`<span class="turn-activity-meta" title=${current}>${current}</span>`}
                        ${activity?.errors > 0 && html`<span class="turn-activity-badge is-error">${activity.errors} failed</span>`}
                    </button>
                    <div id=${detailId} class="turn-activity-detail" hidden=${!expanded}>
                        ${expanded && html`
                            <ol class="turn-activity-steps">
                                ${(activity?.steps || []).map((step) => step.kind === 'tool' || step.kind === 'optimizer'
                                    ? html`<${ToolStep} key=${step.id} step=${step} chatJid=${chatJid} messageId=${null} live=${true} liveOutput=${liveOutputs.get(step.tool.call_id) || ''} />`
                                    : html`<${TextStep} key=${step.id} step=${step} chatJid=${chatJid} messageId=${null} />`)}
                                ${showThinkingTail && html`<li class="turn-activity-step turn-activity-thinking turn-activity-live-thinking"><div class="turn-activity-markdown">${thinkingTail}</div></li>`}
                                ${readFailed ? html`<li class="turn-activity-step"><span class="turn-activity-note is-error">Could not load live activity.</span> <button type="button" class="turn-activity-more" onClick=${() => refreshActivity.current?.()}>Retry</button></li>`
                                    : !activity && html`<li class="turn-activity-step"><span class="turn-activity-note">Loading…</span></li>`}
                            </ol>
                        `}
                    </div>
                </div>`}
                ${statusPane && html`<div class=${`turn-activity-live-status${stoppableCallId ? ' has-stop' : ''}`}>
                    ${statusPane}
                    ${stoppableCallId && html`<${ToolStopControl} key=${stoppableCallId} chatJid=${chatJid} callId=${stoppableCallId} title=${status.title || 'this tool'} />`}
                </div>`}
                ${renderedDraft && html`<div class="post-content turn-activity-live-draft" dangerouslySetInnerHTML=${renderedDraft}></div>`}
            </div>
        </div>
    `;
}
