/**
 * session-activity.ts — per-session activity summaries for the Classic
 * sessions pane (#1987). Ported from the session-dashboard add-on: activity
 * state, live draft/thinking/tool preview, latest reply and context use.
 */

const PREVIEW_MAX_LENGTH = 220;
const TOOL_DETAIL_MAX_LENGTH = 120;

export interface SessionLivePreview {
  kind: 'draft' | 'thinking' | 'tool';
  label: string;
  text: string;
  turnId?: string;
}

const ACTIVITY_LABELS: Record<string, string> = {
  streaming: 'Streaming',
  working: 'Working',
  compacting: 'Compacting',
  retrying: 'Retrying',
  bash_running: 'Running shell',
};

/** Short activity label for an active session row, or an empty string when idle. */
export function formatSessionActivityStatus(chat: any): string {
  if (!chat?.is_active) return '';
  const status = String(chat.activity_status || '').trim();
  return ACTIVITY_LABELS[status] || 'Working';
}

/** Collapse Markdown and whitespace into one readable line. */
export function cleanSessionPreviewText(value: unknown, maxLength = PREVIEW_MAX_LENGTH): string {
  const text = String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/```+/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_~]{1,3}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function extractToolArgs(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'string') {
    try { return extractToolArgs(JSON.parse(value)); } catch { return null; /* expected: tool args are often plain text. */ }
  }
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const object = value as Record<string, any>;
  const nested = object.arguments ?? object.input ?? object.params ?? object.parameters ?? object.args ?? object.payload;
  return nested && typeof nested === 'object' && !Array.isArray(nested) ? nested : object;
}

function resolveToolTitle(data: any): string {
  const title = cleanSessionPreviewText(data?.title, PREVIEW_MAX_LENGTH);
  if (title) return title;
  const toolName = cleanSessionPreviewText(data?.tool_name ?? data?.toolName, PREVIEW_MAX_LENGTH);
  if (!toolName) return '';
  const args: any = extractToolArgs(data?.tool_args ?? data?.toolArgs);
  if (!args) return toolName;
  const candidates = [
    args.command,
    Array.isArray(args.commands) ? args.commands.filter((item) => typeof item === 'string').join(' && ') : '',
    args.path ?? args.filePath ?? args.target,
    Array.isArray(args.paths) ? args.paths.filter((item) => typeof item === 'string').join(', ') : '',
    args.fileName ?? args.filename ?? args.file,
    args.url,
    args.query,
  ];
  const detail = candidates
    .map((candidate) => (typeof candidate === 'string' ? cleanSessionPreviewText(candidate, TOOL_DETAIL_MAX_LENGTH) : ''))
    .filter(Boolean)
    .sort((left, right) => right.length - left.length)[0];
  return detail ? `${toolName}: ${detail}` : toolName;
}

function isFinishedTool(data: any): boolean {
  return /^(done|failed|cancelled|canceled|aborted)$/i.test(String(data?.status ?? data?.tool_status ?? data?.toolStatus ?? '').trim());
}

function resolveRunningTool(data: any): any {
  if (Array.isArray(data?.active_tools)) return data.active_tools.findLast(tool => tool && !isFinishedTool(tool)) ?? null;
  return !data?.last_activity && (data?.type === 'tool_call' || data?.type === 'tool_status') && !isFinishedTool(data) ? data : null;
}

function resolveToolPreview(tool: any): SessionLivePreview | null {
  if (!tool) return null;
  const status = cleanSessionPreviewText(tool.status ?? tool.tool_status ?? tool.toolStatus, TOOL_DETAIL_MAX_LENGTH);
  const suffix = status && !/^(?:working|running|pending|starting)(?:\.{3}|…)?$/i.test(status) ? status : '';
  const text = [resolveToolTitle(tool), suffix].filter(Boolean).join(' — ');
  return text ? { kind: 'tool', label: 'Tool', text: cleanSessionPreviewText(text) } : null;
}

/** A short phase, independent of previews and output text. Native can keep
 * the last tool's type/title in a newer phase to preserve its Output pane. */
function resolveSessionPhase(data: any, runningTool: any): string {
  if (!data || ['done', 'error', 'idle', 'context_usage'].includes(data.type) || data.state === 'idle') return '';
  switch (data.phase) {
    case 'retry': return 'Retrying';
    case 'compaction': return 'Compacting';
    case 'drafting': return 'Writing';
    case 'thinking': return 'Thinking';
    case 'waiting': return 'Waiting';
  }
  if (data.intent_key === 'compaction' || data.type === 'compaction') return 'Compacting';
  if (data.type === 'retry') return 'Retrying';
  if (data.type === 'bash') return 'Running shell';
  if (runningTool) return 'Running tool';
  if (data.type === 'thinking') return 'Thinking';
  if (data.type === 'draft') return 'Writing';
  if (data.type === 'waiting') return 'Waiting';
  return 'Working';
}

function resolveTextPreview(kind: 'draft' | 'thinking', value: any): SessionLivePreview | null {
  const text = cleanSessionPreviewText(typeof value === 'string' ? value : value?.text);
  return text ? { kind, label: kind === 'thinking' ? 'Thinking' : 'Draft', text } : null;
}

/**
 * Project an active row from the same status that drives the chat. A running
 * tool takes precedence over accumulated text; after it finishes we can keep
 * the same turn's text under the new phase.
 */
export function resolveSessionLivePreview(status: any, retained: SessionLivePreview | null = null): {
  activity: string;
  preview: SessionLivePreview | null;
  retained: SessionLivePreview | null;
} {
  if (!status || status.status !== 'active') return { activity: '', preview: null, retained: null };
  const runningTool = resolveRunningTool(status.data);
  const activity = status.data ? resolveSessionPhase(status.data, runningTool) : 'Working';
  if (!activity) return { activity: '', preview: null, retained: null };
  const turnValue = status.data?.turn_id ?? status.data?.turnId;
  const turnId = typeof turnValue === 'string' ? turnValue.trim() : '';
  const sameTurn = turnId && retained?.turnId === turnId ? retained : null;
  const live = resolveTextPreview('draft', status.draft) || resolveTextPreview('thinking', status.thought);
  const nextRetained = live && turnId ? { ...live, turnId } : sameTurn;
  const tool = activity === 'Running tool' ? resolveToolPreview(runningTool) : null;
  return { activity, preview: tool || live || nextRetained, retained: nextRetained };
}

function activityTime(value: unknown): number {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : -Infinity;
}

/** Latest message first; unknown times last, with archive date breaking archived ties. */
export function compareSessionActivity(a: Record<string, unknown>, b: Record<string, unknown>): number {
  const first = activityTime(a.last_activity_at), second = activityTime(b.last_activity_at);
  if (first !== second) return second - first;
  const archivedFirst = activityTime(a.archived_at), archivedSecond = activityTime(b.archived_at);
  return archivedFirst === archivedSecond ? 0 : archivedSecond - archivedFirst;
}

/** Compact age such as "now", "5m", "3h", "2d" or a short date. */
export function formatSessionActivityAge(value: unknown, now = Date.now()): string {
  const time = Date.parse(String(value ?? ''));
  if (!Number.isFinite(time)) return '';
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) return 'now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Context use in percent (0–100), or null when unknown. */
export function resolveSessionContextPercent(chat: any): number | null {
  const raw = Number(chat?.context_percent ?? chat?.contextPercent ?? chat?.context_usage?.percent);
  if (Number.isFinite(raw) && raw >= 0) return Math.min(100, raw);
  const tokens = Number(chat?.context_tokens);
  const contextWindow = Number(chat?.context_window);
  if (Number.isFinite(tokens) && Number.isFinite(contextWindow) && contextWindow > 0 && tokens >= 0) {
    return Math.min(100, (tokens / contextWindow) * 100);
  }
  return null;
}

/** Ctrl/Cmd-click and middle-click open a session in a new tab. */
export function isNewTabSessionClick(event: { ctrlKey?: boolean; metaKey?: boolean; button?: number } | null | undefined): boolean {
  return Boolean(event?.ctrlKey || event?.metaKey || event?.button === 1);
}
