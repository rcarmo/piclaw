import { html } from '../vendor/preact-htm.js';
import { OobePanel } from '../components/oobe-panel.js';
import { SettingsTabBridge } from '../components/settings-tab-bridge.js';
import { ChatSurface } from '../components/chat-surface.js';
import { TimelineQuickActions } from '../components/timeline-quick-actions.js';
import { TimelineMenu } from '../components/timeline-menu.js';
import { WorkspaceExplorer } from '../components/workspace-explorer.js';
import { TabStrip } from '../components/tab-strip.js';
import { MarkdownPreview } from '../components/markdown-preview.js';
import { WorkbenchSidebar } from '../components/workbench-sidebar.js';
import { WorkbenchStatusBar } from '../components/workbench-statusbar.js';
import { requestOpenSettingsDialog } from '../components/settings-dialog-events.js';
import { setEditorPaneCollapsed } from './use-splitters.js';
import { jumpTimelineToLatest } from './timeline-latest.js';

export interface MainShellRenderOptions {
  [key: string]: any;
}

export function buildMainShellClassName(options: {
  workspaceOpen: boolean;
  editorOpen: boolean;
  zenMode: boolean;
}): string {
  const { workspaceOpen, editorOpen, zenMode } = options;
  return `app-shell${workspaceOpen ? '' : ' workspace-collapsed'}${editorOpen ? ' editor-open' : ''}${zenMode ? ' zen-mode' : ''}`;
}

export function extractPostedUserMessageId(response: unknown): number | null {
  const rawId = (response as any)?.user_message?.id ?? (response as any)?.row_id;
  if (rawId === null || rawId === undefined || rawId === '') return null;
  const id = Number(rawId);
  return Number.isFinite(id) ? id : null;
}

/**
 * After the user's own submission: show the latest end of the timeline, then
 * mark the posted row once it renders. The acknowledgement can precede the
 * realtime row; staying at the latest end lets that row mount and stay in view
 * whenever it arrives. The row is highlighted in place, never centred, so the
 * timeline keeps following the reply that comes after it.
 */
export function revealSubmittedTimelineMessage(options: {
  id: string | number;
  jumpToLatest: () => void;
  getElementById?: (id: string) => HTMLElement | null;
  scheduleRaf?: (callback: () => void) => void;
  scheduleTimeout?: (callback: () => void, delayMs: number) => void;
  maxAttempts?: number;
}): void {
  const {
    id,
    jumpToLatest,
    getElementById = (value) => document.getElementById(value),
    scheduleRaf = (callback) => requestAnimationFrame(callback),
    scheduleTimeout = (callback, delayMs) => { setTimeout(callback, delayMs); },
    maxAttempts = 12,
  } = options;

  jumpToLatest();
  const tryHighlight = (attemptsRemaining: number) => {
    const element = getElementById(`post-${id}`);
    if (element) {
      jumpToLatest();
      element.classList.add('post-highlight');
      scheduleTimeout(() => element.classList.remove('post-highlight'), 2000);
      return;
    }
    if (attemptsRemaining <= 0) return;
    scheduleRaf(() => {
      scheduleTimeout(() => tryHighlight(attemptsRemaining - 1), 40);
    });
  };
  tryHighlight(maxAttempts);
}

export function handleComposePost(options: {
  response?: unknown;
  viewStateRef: { current: Record<string, unknown> | null | undefined };
  scrollToBottom: () => void;
  jumpToLatest?: () => void;
  scrollPostedMessage?: (id: string | number) => void;
}): void {
  const {
    response,
    viewStateRef,
    scrollToBottom,
    jumpToLatest = scrollToBottom,
    scrollPostedMessage = (id) => revealSubmittedTimelineMessage({ id, jumpToLatest }),
  } = options;

  const { searchQuery: sq, searchOpen: so } = viewStateRef.current || {};
  if (sq || so) return;

  const postedMessageId = extractPostedUserMessageId(response);
  if (postedMessageId) {
    scrollPostedMessage(postedMessageId);
    return;
  }

  // Queued follow-ups and commands have no timeline row yet; the sender still
  // expects to see the latest end of the conversation.
  jumpToLatest();
}

export function renderMainShell(options: MainShellRenderOptions): any {
  const {
    appShellRef,
    workspaceOpen,
    editorOpen,
    zenMode,
    isRenameBranchFormOpen,
    closeRenameCurrentBranchForm,
    handleRenameCurrentBranch,
    renameBranchNameDraft,
    renameBranchNameInputRef,
    setRenameBranchNameDraft,
    renameBranchDraftState,
    isRenamingBranch,
    addFileRef,
    addFolderRef,
    openEditor,
    openTerminalTab,
    openVncTab,
    openCdpTab,
    openPlanTab,
    hasDockPanes,
    toggleDock,
    dockVisible,
    showEditorPaneContainer,
    tabStripTabs,
    tabStripActiveId,
    handleTabActivate,
    handleTabClose,
    handleTabCloseOthers,
    handleTabCloseAll,
    handleTabTogglePin,
    handleTabTogglePreview,
    handleTabToggleDiff,
    handleTabEditSource,
    handleReattachPane,
    previewTabs,
    diffTabs,
    tabPaneOverrides,
    toggleZenMode,
    handlePopOutPane,
    isWebAppMode,
    editorContainerRef,
    editorInstanceRef,
    detachedTabs,
    activeDetachedTab,
    detachedDockPane,
    handleDockSplitterMouseDown,
    handleDockSplitterTouchStart,
    TERMINAL_TAB_PATH,
    dockContainerRef,
    handleEditorSplitterMouseDown,
    handleEditorSplitterTouchStart,
    handleEditorSplitterKeyDown,
    handleEditorSplitterDoubleClick,
    searchQuery,
    isIOSDevice,
    currentBranchRecord,
    currentChatJid,
    currentChatBranches,
    handleBranchPickerChange,
    formatBranchPickerLabel,
    openRenameCurrentBranchForm,
    handlePruneCurrentBranch,
    handlePurgeArchivedBranch,
    currentHashtag,
    handleBackToTimeline,
    activeSearchScopeLabel,
    oobePanelState,
    composePrefillRequest,
    requestComposePrefill,
    handleOobeSetupProvider,
    handleOobeShowModelPicker,
    handleOobeOpenWorkspace,
    handleDismissProviderMissingOobe,
    handleCompleteProviderReadyOobe,
    posts,
    isMainTimelineView,
    hasMore,
    loadMore,
    timelineRef,
    handleHashtagClick,
    addMessageRef,
    scrollToMessage,
    openFileFromPill,
    openTimelineFileFromPill,
    handleDeletePost,
    handleOpenFloatingWidget,
    agents,
    userProfile,
    removingPostIds,
    agentStatus,
    isCompactionStatus,
    agentDraft,
    agentPlan,
    agentThought,
    pendingRequest,
    intentToast,
    currentTurnId,
    steerQueued,
    handlePanelToggle,
    btwSession,
    closeBtwPanel,
    handleBtwRetry,
    handleBtwInject,
    floatingWidget,
    handleCloseFloatingWidget,
    handleFloatingWidgetEvent,
    attachmentPreview,
    setAttachmentPreview,
    extensionStatusPanels,
    pendingExtensionPanelActions,
    handleExtensionPanelAction,
    searchOpen,
    followupQueueItems,
    handleInjectQueuedFollowup,
    handleRemoveQueuedFollowup,
    handleMoveQueuedFollowup,
    viewStateRef,
    loadPosts,
    scrollToBottom,
    searchFailed,
    searchScope,
    handleSearch,
    handleSearchScopeChange,
    setSearchScope,
    enterSearchMode,
    exitSearchMode,
    fileRefs,
    removeFileRef,
    clearFileRefs,
    setFileRefsFromCompose,
    folderRefs,
    removeFolderRef,
    clearFolderRefs,
    setFolderRefsFromCompose,
    messageRefs,
    removeMessageRef,
    clearMessageRefs,
    setMessageRefsFromCompose,
    handleCreateSessionFromCompose,
    handleCreateRootSessionFromCompose,
    handleRestoreBranch,
    attachActiveEditorFile,
    followupQueueCount,
    handleBtwIntercept,
    handleMessageResponse,
    handleComposeSubmitError,
    isComposeBoxAgentActive,
    activeChatAgents,
    refreshActiveChatAgents,
    sessionInventoryStatus,
    setWorkspaceVisible,
    connectionStatus,
    stateAccessFailed,
    activeModel,
    agentModelsPayload,
    activeModelUsage,
    activeThinkingLevel,
    supportsThinking,
    contextUsage,
    extensionWorkingState,
    notificationsEnabled,
    notificationPermission,
    handleToggleNotifications,
    setActiveModel,
    applyModelState,
    setPendingRequest,
    pendingRequestRef,
    toggleWorkspace,
  } = options;

  const handleComposeFocus = () => {
    if (isIOSDevice()) return;
    scrollToBottom();
  };

  return html`
    <div class=${buildMainShellClassName({ workspaceOpen, editorOpen, zenMode })} ref=${appShellRef}>
      ${isRenameBranchFormOpen && html`
        <div class="rename-branch-overlay" onPointerDown=${(event: any) => {
          if (event.target === event.currentTarget) {
            closeRenameCurrentBranchForm();
          }
        }}>
          <form
            class="rename-branch-panel"
            onSubmit=${(event: any) => {
              event.preventDefault();
              void handleRenameCurrentBranch(renameBranchNameDraft);
            }}
          >
            <div class="rename-branch-title">Rename session</div>
            <input
              ref=${renameBranchNameInputRef}
              value=${renameBranchNameDraft}
              onInput=${(event: any) => {
                const next = event.currentTarget?.value ?? '';
                setRenameBranchNameDraft(String(next));
              }}
              onKeyDown=${(event: any) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  closeRenameCurrentBranchForm();
                }
              }}
              autocomplete="off"
              placeholder="Session handle (letters, numbers, - and _ only)"
            />
            <div class=${`rename-branch-help ${renameBranchDraftState.kind || 'info'}`}>
              ${renameBranchDraftState.message}
            </div>
            <div class="rename-branch-actions">
              <button type="submit" class="compose-model-popup-btn primary" disabled=${isRenamingBranch || !renameBranchDraftState.canSubmit}>
                ${isRenamingBranch ? 'Renaming…' : 'Save'}
              </button>
              <button
                type="button"
                class="compose-model-popup-btn"
                onClick=${closeRenameCurrentBranchForm}
                disabled=${isRenamingBranch}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      `}
      ${!zenMode && html`
        <${WorkbenchSidebar}
          activeChatAgents=${activeChatAgents}
          sessionInventoryStatus=${sessionInventoryStatus}
          currentChatJid=${currentChatJid}
          currentAgentStatus=${agentStatus}
          currentModel=${activeModel}
          onSwitchChat=${handleBranchPickerChange}
          appShellRef=${appShellRef}
          onRefreshSessions=${refreshActiveChatAgents}
          workspaceOpen=${workspaceOpen}
          setWorkspaceVisible=${setWorkspaceVisible}
          onOpenSettings=${requestOpenSettingsDialog}
          onOpenTerminalTab=${openTerminalTab}
          onOpenPlan=${openPlanTab}
          sessionActions=${{
            createRoot: handleCreateRootSessionFromCompose,
            fork: handleCreateSessionFromCompose,
            rename: openRenameCurrentBranchForm,
            archive: handlePruneCurrentBranch,
            restore: handleRestoreBranch,
            purge: handlePurgeArchivedBranch,
          }}
          explorer=${html`
            <${WorkspaceExplorer}
              onFileSelect=${addFileRef}
              onFolderSelect=${addFolderRef}
              visible=${workspaceOpen}
              active=${workspaceOpen || editorOpen}
              onOpenEditor=${openEditor}
              onOpenTerminalTab=${openTerminalTab}
              onOpenCdpTab=${openCdpTab}
              onOpenVncTab=${openVncTab}
            />
          `}
        />
      `}
      <${TimelineMenu}
        workspaceOpen=${workspaceOpen}
        toggleWorkspace=${toggleWorkspace}
        openEditor=${openEditor}
        onOpenTerminalTab=${openTerminalTab}
        onOpenCdpTab=${openCdpTab}
          onOpenVncTab=${openVncTab}
      />
      <${TimelineQuickActions}
        activeChatAgents=${activeChatAgents}
        currentChatJid=${currentChatJid}
        workspaceOpen=${workspaceOpen}
        onSwitchChat=${handleBranchPickerChange}
        onToggleWorkspace=${toggleWorkspace}
        onOpenTerminalTab=${openTerminalTab}
        onOpenCdpTab=${openCdpTab}
          onOpenVncTab=${openVncTab}
        onPrefillCompose=${requestComposePrefill}
      />
      <div class="container">
        ${searchQuery && isIOSDevice() && html`<div class="search-results-spacer"></div>`}
        ${(currentHashtag || searchQuery) && html`
          <div class="hashtag-header">
            <button type="button" class="back-btn" aria-label="Back to timeline" onClick=${handleBackToTimeline}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            </button>
            <span>${currentHashtag ? `#${currentHashtag}` : `Search: ${searchQuery} · ${activeSearchScopeLabel}`}</span>
          </div>
        `}
        ${oobePanelState?.kind && oobePanelState.kind !== 'hidden' && html`
          <${OobePanel}
            kind=${oobePanelState.kind}
            onSetupProvider=${handleOobeSetupProvider}
            onShowModelPicker=${handleOobeShowModelPicker}
            onOpenWorkspace=${handleOobeOpenWorkspace}
            onDismiss=${oobePanelState.kind === 'provider-missing' ? handleDismissProviderMissingOobe : handleCompleteProviderReadyOobe}
          />
        `}
        <${SettingsTabBridge} openEditor=${openEditor} />
        <${ChatSurface}
          currentChatJid=${currentChatJid}
          posts=${posts}
          peerOriginChats=${sessionInventoryStatus === 'ready' && !stateAccessFailed ? activeChatAgents : undefined}
          onOpenPeerOrigin=${handleBranchPickerChange}
          hasMore=${isMainTimelineView ? hasMore : false}
          onLoadMore=${isMainTimelineView ? loadMore : undefined}
          timelineRef=${timelineRef}
          onHashtagClick=${handleHashtagClick}
          onMessageRef=${addMessageRef}
          onScrollToMessage=${scrollToMessage}
          onFileRef=${openTimelineFileFromPill || openFileFromPill}
          onDeletePost=${handleDeletePost}
          onOpenWidget=${handleOpenFloatingWidget}
          onOpenAttachmentPreview=${setAttachmentPreview}
          emptyMessage=${currentHashtag ? `No posts with #${currentHashtag}` : searchQuery ? (searchFailed ? 'Search unavailable. Try again.' : `No results for "${searchQuery}"`) : searchOpen ? 'Enter a query to search messages.' : undefined}
          agents=${agents}
          user=${userProfile}
          reverse=${isMainTimelineView}
          removingPostIds=${removingPostIds}
          searchQuery=${searchQuery}
          agentStatus=${agentStatus}
          isCompactionStatus=${isCompactionStatus}
          agentDraft=${agentDraft}
          agentPlan=${agentPlan}
          agentThought=${agentThought}
          pendingRequest=${pendingRequest}
          intent=${intentToast}
          currentTurnId=${currentTurnId}
          steerQueued=${steerQueued}
          onPanelToggle=${handlePanelToggle}
          extensionPanels=${extensionStatusPanels.values()}
          pendingExtensionPanelActions=${pendingExtensionPanelActions}
          onExtensionPanelAction=${handleExtensionPanelAction}
          btwSession=${btwSession}
          onCloseBtw=${closeBtwPanel}
          onRetryBtw=${handleBtwRetry}
          onInjectBtw=${handleBtwInject}
          floatingWidget=${floatingWidget}
          onCloseWidget=${handleCloseFloatingWidget}
          onWidgetEvent=${handleFloatingWidgetEvent}
          attachmentPreview=${attachmentPreview}
          onCloseAttachmentPreview=${() => setAttachmentPreview(null)}
          composeProps=${{
            onPost: (response) => handleComposePost({ response, viewStateRef, scrollToBottom, jumpToLatest: () => jumpTimelineToLatest(timelineRef.current) }),
            onFocus: handleComposeFocus,
            searchMode: searchOpen,
            searchScope,
            onSearch: handleSearch,
            onSearchScopeChange: handleSearchScopeChange || setSearchScope,
            onEnterSearch: enterSearchMode,
            onExitSearch: exitSearchMode,
            fileRefs,
            onRemoveFileRef: removeFileRef,
            onClearFileRefs: clearFileRefs,
            onSetFileRefs: setFileRefsFromCompose,
            folderRefs,
            onRemoveFolderRef: removeFolderRef,
            onClearFolderRefs: clearFolderRefs,
            onSetFolderRefs: setFolderRefsFromCompose,
            messageRefs,
            onRemoveMessageRef: removeMessageRef,
            onClearMessageRefs: clearMessageRefs,
            onSetMessageRefs: setMessageRefsFromCompose,
            onSwitchChat: handleBranchPickerChange,
            onRenameSession: handleRenameCurrentBranch,
            isRenameSessionInProgress: isRenamingBranch,
            onCreateSession: handleCreateSessionFromCompose,
            onCreateRootSession: handleCreateRootSessionFromCompose,
            onDeleteSession: handlePruneCurrentBranch,
            onPurgeArchivedSession: handlePurgeArchivedBranch,
            onRestoreSession: handleRestoreBranch,
            activeEditorPath: tabStripActiveId,
            onAttachEditorFile: attachActiveEditorFile,
            onOpenFilePill: openFileFromPill,
            followupQueueCount,
            followupQueueItems,
            onInjectQueuedFollowup: handleInjectQueuedFollowup,
            onRemoveQueuedFollowup: handleRemoveQueuedFollowup,
            onMoveQueuedFollowup: handleMoveQueuedFollowup,
            onSubmitIntercept: handleBtwIntercept,
            onMessageResponse: handleMessageResponse,
            onSubmitError: handleComposeSubmitError,
            isAgentActive: isComposeBoxAgentActive,
            activeChatAgents,
            sessionInventoryStatus,
            currentChatJid,
            connectionStatus,
            stateAccessFailed,
            activeModel,
            agentModelsPayload,
            modelUsage: activeModelUsage,
            thinkingLevel: activeThinkingLevel,
            supportsThinking,
            contextUsage,
            notificationsEnabled,
            notificationPermission,
            onToggleNotifications: handleToggleNotifications,
            onModelChange: setActiveModel,
            onModelStateChange: applyModelState,
            statusNotice: isCompactionStatus(agentStatus) ? agentStatus : null,
            extensionWorkingState,
            prefillRequest: composePrefillRequest,
          }}
          onPendingRequestRespond=${() => {
            setPendingRequest(null);
            pendingRequestRef.current = null;
          }}
        />
      </div>
      ${showEditorPaneContainer && html`
        <div class="editor-splitter" onMouseDown=${handleEditorSplitterMouseDown} onTouchStart=${handleEditorSplitterTouchStart} onKeyDown=${handleEditorSplitterKeyDown} onDblClick=${handleEditorSplitterDoubleClick} role="separator" aria-orientation="vertical" aria-label="Resize editor" tabIndex="0"></div>
      `}
        <div class="editor-pane-container" hidden=${!showEditorPaneContainer}>
          ${zenMode && html`<div class="zen-hover-zone"></div>`}
          ${editorOpen && html`
            <${TabStrip}
              tabs=${tabStripTabs}
              activeId=${tabStripActiveId}
              onActivate=${handleTabActivate}
              onClose=${handleTabClose}
              onCloseOthers=${handleTabCloseOthers}
              onCloseAll=${handleTabCloseAll}
              onTogglePin=${handleTabTogglePin}
              onTogglePreview=${handleTabTogglePreview}
              onToggleDiff=${handleTabToggleDiff}
              onEditSource=${handleTabEditSource}
              previewTabs=${previewTabs}
              diffTabs=${diffTabs}
              paneOverrides=${tabPaneOverrides}
              detachedTabs=${detachedTabs}
              onReattachTab=${handleReattachPane}
              onToggleDock=${hasDockPanes ? toggleDock : undefined}
              dockVisible=${hasDockPanes && dockVisible}
              onToggleZen=${toggleZenMode}
              zenMode=${zenMode}
              onPopOutTab=${isWebAppMode ? undefined : handlePopOutPane}
            />
          `}
          ${editorOpen && activeDetachedTab && html`
            <div class="editor-pane-host editor-pane-detached-host">
              <div class="editor-empty-state">
                <div class="editor-empty-state-title">${activeDetachedTab.label || activeDetachedTab.panePath || 'Detached pane'}</div>
                <div class="editor-empty-state-body">This pane is detached into another window.</div>
                <div class="editor-empty-state-actions">
                  <button class="editor-empty-state-button" onClick=${() => handleReattachPane(activeDetachedTab.panePath)}>Reattach here</button>
                </div>
              </div>
            </div>
          `}
          <div class="editor-pane-host" ref=${editorContainerRef} hidden=${!editorOpen || !!activeDetachedTab}></div>
          ${editorOpen && !activeDetachedTab && tabStripActiveId && previewTabs.has(tabStripActiveId) && html`
            <${MarkdownPreview}
              getContent=${() => editorInstanceRef.current?.getContent?.()}
              subscribeContentChange=${(cb) => editorInstanceRef.current?.onContentChange?.(cb)}
              path=${tabStripActiveId}
              onClose=${() => handleTabTogglePreview(tabStripActiveId)}
            />
          `}
          ${hasDockPanes && dockVisible && html`<div class="dock-splitter" onMouseDown=${handleDockSplitterMouseDown} onTouchStart=${handleDockSplitterTouchStart}></div>`}
          ${hasDockPanes && html`<div class=${`dock-panel${dockVisible ? '' : ' hidden'}${editorOpen ? '' : ' standalone'}`}>
            <div class="dock-panel-header">
              <span class="dock-panel-title">Terminal</span>
              <div class="dock-panel-actions">
                ${!isWebAppMode && !detachedDockPane && html`
                  <button class="dock-panel-action" onClick=${() => handlePopOutPane(TERMINAL_TAB_PATH, 'Terminal')} title="Open terminal in window" aria-label="Open terminal in window">
                    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="2.25" y="2.25" width="8.5" height="8.5" rx="1.5"/>
                      <path d="M8.5 2.25h5.25v5.25"/>
                      <path d="M13.75 2.25 7.75 8.25"/>
                    </svg>
                  </button>
                `}
                ${detachedDockPane && html`
                  <button class="dock-panel-action" onClick=${() => handleReattachPane(TERMINAL_TAB_PATH)} title="Reattach terminal" aria-label="Reattach terminal">
                    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="1.5"/>
                      <path d="M5.25 8h5.5"/>
                      <path d="M8 5.25v5.5"/>
                    </svg>
                  </button>
                `}
                <button class="dock-panel-close" onClick=${toggleDock} title="Hide terminal (Ctrl+\`)" aria-label="Hide terminal">
                  <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
                    <line x1="4" y1="4" x2="12" y2="12"/>
                    <line x1="12" y1="4" x2="4" y2="12"/>
                  </svg>
                </button>
              </div>
            </div>
            ${detachedDockPane
              ? html`
                <div class="dock-panel-body dock-panel-body-detached">
                  <div class="editor-empty-state">
                    <div class="editor-empty-state-title">Terminal detached</div>
                    <div class="editor-empty-state-body">The terminal is open in another window.</div>
                    <div class="editor-empty-state-actions">
                      <button class="editor-empty-state-button" onClick=${() => handleReattachPane(TERMINAL_TAB_PATH)}>Reattach here</button>
                    </div>
                  </div>
                </div>
              `
              : html`<div class="dock-panel-body" ref=${dockContainerRef}></div>`}
          </div>`}
        </div>
        ${editorOpen && html`
          <button type="button" class="editor-pane-back" onClick=${() => setEditorPaneCollapsed(appShellRef.current, true)} title="Back to chat" aria-label="Back to chat">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="10 3 5 8 10 13" /></svg>
            <span>Chat</span>
          </button>
          <button type="button" class="editor-pane-restore" onClick=${() => setEditorPaneCollapsed(appShellRef.current, false)} title="Show editor" aria-label="Show editor">
            <span>Editor</span>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 3 11 8 6 13" /></svg>
          </button>
        `}
      ${!zenMode && html`<${WorkbenchStatusBar} />`}
    </div>
  `;
}
