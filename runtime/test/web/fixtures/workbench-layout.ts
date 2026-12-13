import { html, render, useRef, useState, useCallback } from '../../../web/src/vendor/preact-htm.js';
import { ChatSurface } from '../../../web/src/components/chat-surface.js';
import { WorkbenchSidebar } from '../../../web/src/components/workbench-sidebar.js';
import { WorkbenchStatusBar } from '../../../web/src/components/workbench-statusbar.js';
import { TimelineMenu } from '../../../web/src/components/timeline-menu.js';
import { SettingsTabBridge } from '../../../web/src/components/settings-tab-bridge.js';
import { requestOpenSettingsDialog } from '../../../web/src/components/settings-dialog-events.js';
import { useSplitters, setEditorPaneCollapsed } from '../../../web/src/ui/use-splitters.js';
import { useAppShellShortcuts } from '../../../web/src/ui/app-shell-shortcuts.js';
import { buildMainShellClassName } from '../../../web/src/ui/app-main-shell-render.js';
import { useBranchPaneLifecycle } from '../../../web/src/ui/app-branch-pane-lifecycle-actions.js';
import { pruneChatBranch, purgeChatBranch } from '../../../web/src/api.js';
import { applyThemeFromEvent, setThemeModePreference } from '../../../web/src/ui/theme.js';

// Mirrors the structure rendered by app-main-shell-render: activity bar and side bar
// (Sessions or Explorer) | chat | editor and viewer tabs, plus the status bar.
const posts = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, type: 'user', data: { content: `Message ${i + 1} with a path /workspace/example/source-file.ts`, timestamp: '2026-11-10T00:00:00Z' } }));
const params = new URLSearchParams(location.search);
const phaseFixture = params.has('phase');
const model = params.has('long-model') ? 'provider/a-long-model-name-with-a-large-context-window' : 'provider/model';
const services = { fetchCommands: async () => ({ commands: [] }), getAgentModels: async () => ({ current: model, thinking_level: 'high', supports_thinking: true, model_options: [] }) };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const chats = ['default', 'release-notes', 'proxmox', 'tree-eval', 'steering-latency', 'lunch'].map((name, i) => ({
  chat_jid: `web:${name}`, agent_name: name, root_chat_jid: `web:${name}`, is_active: i === 2 || (phaseFixture && i === 1),
  activity_status: i === 2 ? 'working' : 'idle',
  last_activity_at: minutesAgo(i * 7 + 3),
  last_reply: i === 2 ? 'Previous proxmox reply' : `## Summary for ${name}\n\nThe **${name}** session finished its last task.`,
  context_percent: i === 0 ? 42 : null,
}));
// Probes: status polls, list refreshes, new-tab opens and settings requests.
const probes = { statusCalls: [] as string[], refreshes: 0, opened: [] as string[], settings: 0, plans: 0, actions: [] as string[], editors: [] as string[], widthRequests: [] as number[] };
window.addEventListener('piclaw:editor-min-width', (event) => probes.widthRequests.push((event as CustomEvent).detail.width));
(window as any).requestOpenSettingsDialog = requestOpenSettingsDialog;
chats.push({ chat_jid: 'web:attic', agent_name: 'attic', root_chat_jid: 'web:attic', is_active: false, archived_at: '2026-11-01T00:00:00Z' } as any);
const sessionActions = {
  createRoot: async (name: string) => { probes.actions.push(`create:${name}`); },
  fork: async () => { probes.actions.push('fork'); },
  rename: () => { probes.actions.push('rename'); },
  archive: async (jid: string) => { probes.actions.push(`archive:${jid}`); },
  restore: async (jid: string) => { probes.actions.push(`restore:${jid}`); },
  purge: async (jid: string) => { probes.actions.push(`purge:${jid}`); },
};
let peerStatus: any = { status: 'active', chat_jid: 'web:proxmox', data: { type: 'thinking', phase: 'thinking', turn_id: 't1' } };
const slowPeer = Promise.withResolvers<void>();
const loadSessionStatus = async (jid: string) => {
  probes.statusCalls.push(jid);
  if (phaseFixture) {
    if (jid === 'web:release-notes') await slowPeer.promise;
    return peerStatus;
  }
  return { status: 'active', data: { type: 'tool_call', turn_id: 't1', tool_name: 'bash', tool_args: { command: 'make test' } } };
};
window.open = ((url: string) => { probes.opened.push(String(url)); return null; }) as typeof window.open;
// ?running=1: a turn is running a tool, so the agent status line is live.
const runningStatus = params.get('running') === '1'
  ? { type: 'tool_call', title: 'bash: make test', tool_name: 'bash', tool_args: { command: 'cd /workspace/piclaw && make test' }, started_at: new Date(Date.now() - 4000).toISOString(), turn_id: 'turn-1' }
  : null;
const contextUsage = { tokens: 42000, contextWindow: 100000, percent: 42,
  ...(params.has('usage') ? { cacheUsage: { latest: { provider: 'provider', model: model.slice('provider/'.length), totalTokens: 12000,
    inputTokens: 1000, cacheReadTokens: 3000, cacheReadReported: true, costTotal: 0.01, costProvenance: 'provider_reported', providerCostCurrency: 'USD' } } } : {}),
};

function Fixture() {
  const shell = useRef(null), timeline = useRef(null), sidebar = useRef(280), editor = useRef(320), dock = useRef(200);
  const [workspaceOpen, setWorkspaceOpen] = useState(params.get('tree') === '1');
  const [editorOpen] = useState(params.get('editor') === '1');
  const [menuMounted, setMenuMounted] = useState(true);
  const [current, setCurrent] = useState('web:default');
  const [allowanceModel, setAllowanceModel] = useState(params.has('allowances') ? 'openai-codex/gpt-fixture' : null);
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [sessionRows, setActiveChatAgents] = useState(chats);
  const [currentChatBranches, setCurrentChatBranches] = useState<any[]>([]);
  const renameBranchInFlightRef = useRef(false), renameBranchLockUntilRef = useRef(0);
  const noop = () => {}, unused = async () => null;
  const branchActions = useBranchPaneLifecycle({
    currentChatJid: current, currentRootChatJid: current, currentBranchRecord: sessionRows.find(row => row.chat_jid === current) ?? null,
    navigate: url => probes.actions.push(`navigate:${url}`), setWorkspaceOpen, activeChatAgents: sessionRows,
    currentChatBranches, setActiveChatAgents, setCurrentChatBranches,
    pruneChatBranch, purgeChatBranch, showIntentToast: title => probes.actions.push(title),
    // Leave reconciliation pending to prove that rendering does not wait for a read or a poll.
    refreshActiveChatAgents: opts => { if (opts?.fresh) probes.refreshes++; return new Promise(() => {}); },
    refreshCurrentChatBranches: () => new Promise(() => {}),
    renameBranchInFlightRef, renameBranchLockUntilRef, getFormLock: () => 0,
    setRenameBranchNameDraft: noop, setIsRenameBranchFormOpen: noop, setIsRenamingBranch: noop, renameChatBranch: unused,
    restoreChatBranch: unused, branchLoaderMode: false, branchLoaderSourceChatJid: '', forkChatBranch: unused,
    createRootChatSession: unused, setBranchLoaderState: noop, isWebAppMode: false, getActiveChatAgents: unused, getChatBranches: unused,
    openEditor: noop, activateTab: noop, tabStripActiveId: null, editorInstanceRef: { current: null }, dockInstanceRef: { current: null },
    terminalTabPath: '', tabPaneOverrides: null, buildPaneDetachTransfer: () => null, registerDetachedPaneWindow: noop,
    dockVisible: false, resolveTab: () => null, closeTab: noop, setDockVisible: noop, editorOpen: false, shellElement: null,
    editorWidthRef: editor, dockHeightRef: dock, sidebarWidthRef: sidebar, readStoredNumber: () => null,
  });
  const mutations = params.has('session-mutations');
  const toggleWorkspace = useCallback(() => setWorkspaceOpen((open) => !open), []);
  const setWorkspaceVisible = useCallback((next: boolean) => setWorkspaceOpen(Boolean(next)), []);
  const splitters = useSplitters({ appShellRef: shell, sidebarWidthRef: sidebar, editorWidthRef: editor, dockHeightRef: dock });
  useAppShellShortcuts({ hasDockPanes: false, toggleDock: () => {}, toggleZenMode: () => {}, exitZenMode: () => {}, zenMode: false, toggleWorkspace });
  (window as any).workbench = { shell: () => shell.current, current: () => current, workspaceOpen: () => workspaceOpen, setMenuMounted, probes,
    setStatus, setAllowanceModel, setPeerStatus: (value: any) => { peerStatus = value; }, releaseSlowPeer: () => slowPeer.resolve(),
    setAllowanceTheme(mode: 'light' | 'dark', tint: string | null) {
      setThemeModePreference(mode);
      applyThemeFromEvent({ theme: 'default', tint });
    },
  };
  return html`<div class=${buildMainShellClassName({ workspaceOpen, editorOpen, zenMode: false })} ref=${shell} style="--editor-width:320px;--sidebar-width:280px">
    <${WorkbenchSidebar} activeChatAgents=${sessionRows} currentChatJid=${current} currentAgentStatus=${status} currentModel=${allowanceModel} onSwitchChat=${setCurrent} appShellRef=${shell}
      loadSessionStatus=${loadSessionStatus} onRefreshSessions=${() => { if (!mutations) probes.refreshes += 1; }}
      workspaceOpen=${workspaceOpen} setWorkspaceVisible=${setWorkspaceVisible} onOpenSettings=${() => { probes.settings += 1; }} onOpenPlan=${() => { probes.plans += 1; }} sessionActions=${mutations ? { archive: branchActions.handlePruneCurrentBranch, purge: branchActions.handlePurgeArchivedBranch } : sessionActions}
      explorer=${html`<aside class="workspace-sidebar"><div class="workspace-header"><div class="workspace-header-left"><span>Workspace</span></div></div><div class="workspace-tree">notes.md</div></aside>`} />
    ${menuMounted && html`<${TimelineMenu} workspaceOpen=${workspaceOpen} toggleWorkspace=${toggleWorkspace} openEditor=${(path: string) => probes.editors.push(path)}
      onOpenTerminalTab=${() => probes.actions.push('terminal')} />`}
    <div class="container"><${ChatSurface} currentChatJid=${current} posts=${posts} timelineRef=${timeline} hasMore=${false}
      agentStatus=${runningStatus} currentTurnId=${runningStatus ? 'turn-1' : null} loadStatusWorkspaceBranch=${async () => ({ branch: 'main', repo_path: 'piclaw' })}
      composeProps=${{ currentChatJid: current, onPost: () => {}, services, activeChatAgents: sessionRows, ...(mutations ? { onSwitchChat: setCurrent, onRestoreSession: unused, onPurgeArchivedSession: branchActions.handlePurgeArchivedBranch, onDeleteSession: branchActions.handlePruneCurrentBranch } : {}), activeModel: model, contextUsage, modelUsage: params.has('quota') ? { hint_short: '5h 92% · weekly 86% · resets in 4h 25m' } : null, agentModels: { current: model, thinking_level: 'high' }, ...(params.has('routed') ? { thinkingLevel: 'high', supportsThinking: true, agentModelsPayload: { current: model, thinking_level: 'high', supports_thinking: true, latest_requested_model: model, latest_response_model: 'provider/routed-target' } } : {}), capabilities: { speech: true, media: true, location: false, notifications: false, modelPicker: true, commands: false } }} /></div>
    ${editorOpen && html`
      <div class="editor-splitter" onMouseDown=${splitters.handleEditorSplitterMouseDown} onTouchStart=${splitters.handleEditorSplitterTouchStart} onKeyDown=${splitters.handleEditorSplitterKeyDown} onDblClick=${splitters.handleEditorSplitterDoubleClick} role="separator" aria-orientation="vertical" aria-label="Resize editor" tabIndex="0"></div>
      <div class="editor-pane-container"><div class="tab-strip"><button class="tab-item active">notes.md</button></div><div class="editor-pane-host"><pre>Editor content</pre></div></div>
      <button type="button" class="editor-pane-back" onClick=${() => setEditorPaneCollapsed(shell.current, true)} aria-label="Back to chat"><span>Chat</span></button>
      <button type="button" class="editor-pane-restore" onClick=${() => setEditorPaneCollapsed(shell.current, false)} aria-label="Show editor"><span>Editor</span></button>
    `}
    <${WorkbenchStatusBar} />
    <${SettingsTabBridge} openEditor=${(path: string) => probes.editors.push(path)} />
  </div>`;
}
render(html`<${Fixture} />`, document.getElementById('app')!);
