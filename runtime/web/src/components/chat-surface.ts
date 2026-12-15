import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact-htm.js';
import { canOpenPeerOrigin } from '../ui/app-chat-agents.js';
import { buildChatWindowUrl } from '../ui/chat-window.js';
import { bindTimelineLatest, jumpTimelineToLatest } from '../ui/timeline-latest.js';
import { AttachmentPreviewModal } from './attachment-preview-modal.js';
import { BtwPanel } from './btw-panel.js';
import { ComposeBox } from './compose-box.js';
import { FloatingWidgetPane } from './floating-widget-pane.js';
import { AgentRequestModal, AgentStatus } from './status.js';
import { Timeline } from './timeline.js';
import { LiveTurnActivity } from './turn-activity.js';
import { getAgentAvatarUrl, getAgentName } from '../ui/agent-utils.js';

/** The agent that answers in this timeline: the author of the latest agent post, else the default agent. */
export function resolveLiveAgentId(posts, agents: Record<string, unknown> | null = {}) {
  const list = Array.isArray(posts) ? posts : [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const id = list[index]?.data?.agent_id;
    if (typeof id === 'string' && id) return id;
  }
  return agents && agents.default ? 'default' : null;
}

export interface ChatSurfaceProps {
  [key: string]: any;
}

/**
 * The one production conversation component tree shared by single-user and
 * family modes. Authorization remains in the injected data/action adapters.
 */
export function ChatSurface(props: ChatSurfaceProps) {
  const [latestState, setLatestState] = useState({ away: false, hasNew: false });
  const latestController = useRef<ReturnType<typeof bindTimelineLatest> | null>(null);
  useEffect(() => {
    setLatestState({ away: false, hasNew: false });
    const root = props.timelineRef?.current;
    if (root && props.reverse !== false) {
      const binding = bindTimelineLatest(root, setLatestState); latestController.current = binding;
      binding.noteLatest(Math.max(0, ...(props.posts || []).map(post => Number(post.id) || 0)));
      return () => { binding.dispose(); if (latestController.current === binding) latestController.current = null; };
    }
  }, [props.currentChatJid, props.posts === null, props.reverse]);
  useEffect(() => { latestController.current?.noteLatest(Math.max(0, ...(props.posts || []).map(post => Number(post.id) || 0))); }, [props.posts]);
  const {
    posts,
    currentChatJid,
    hasMore = false,
    onLoadMore,
    timelineRef,
    timelineId,
    onHashtagClick,
    onMessageRef,
    onScrollToMessage,
    onFileRef,
    onPostClick,
    onDeletePost,
    onOpenWidget,
    onOpenAttachmentPreview,
    onSaveAnnotations,
    onSubmitA2uiAction,
    renderPostAccessory,
    postCapabilities,
    peerOriginChats,
    onOpenPeerOrigin,
    emptyMessage,
    agents,
    user,
    reverse = true,
    removingPostIds,
    searchQuery,
    agentStatus,
    isCompactionStatus = () => false,
    agentDraft,
    agentPlan,
    agentThought,
    pendingRequest,
    intent,
    currentTurnId,
    steerQueued = false,
    onPanelToggle,
    extensionPanels = [],
    pendingExtensionPanelActions = new Set(),
    onExtensionPanelAction,
    btwSession,
    onCloseBtw,
    onRetryBtw,
    onInjectBtw,
    floatingWidget,
    onCloseWidget,
    onWidgetEvent,
    attachmentPreview,
    onCloseAttachmentPreview,
    composeProps = {},
    composeKey,
    composeId,
    onPendingRequestRespond,
    loadStatusWorkspaceBranch,
  } = props;

  const timelineCapabilities = useMemo(() => peerOriginChats ? {
    ...postCapabilities,
    resolvePeerOriginHref: (chatJid: string) => canOpenPeerOrigin(chatJid, peerOriginChats)
      ? buildChatWindowUrl(window.location.href, chatJid)
      : null,
    onOpenPeerOrigin,
  } : postCapabilities, [onOpenPeerOrigin, peerOriginChats, postCapabilities]);

  // The running turn lives in the timeline (Kintsugi-style), posted as the
  // agent: the status line with its tool icons and git indicators sits under
  // the agent's avatar instead of floating above the compose box. Search and
  // hashtag views have no live end of the timeline, so they keep it above.
  const liveStatus = isCompactionStatus(agentStatus) ? null : agentStatus;
  const statusPane = html`
    <${AgentStatus}
      status=${liveStatus}
      showLivePanels=${false}
      draft=${agentDraft}
      plan=${agentPlan}
      thought=${agentThought}
      pendingRequest=${pendingRequest}
      intent=${intent}
      turnId=${currentTurnId}
      steerQueued=${steerQueued}
      onPanelToggle=${onPanelToggle}
      showExtensionPanels=${false}
      loadWorkspaceBranch=${loadStatusWorkspaceBranch}
    />
  `;
  const timelineHostsStatus = reverse !== false && !searchQuery;
  const statusVisible = Boolean(pendingRequest || intent || liveStatus?.type === 'intent' || liveStatus?.type === 'error');
  const liveAgentId = resolveLiveAgentId(posts, agents);
  const liveTurn = timelineHostsStatus
    ? html`<${LiveTurnActivity} chatJid=${currentChatJid} status=${liveStatus} draft=${agentDraft} thought=${agentThought} turnId=${currentTurnId}
        statusPane=${statusPane} statusVisible=${statusVisible}
        agentName=${getAgentName(liveAgentId, agents || {})} agentAvatarUrl=${getAgentAvatarUrl(liveAgentId, agents || {})} />`
    : null;

  return html`
    <${Timeline}
      key=${currentChatJid}
      footer=${liveTurn}
      posts=${posts}
      hasMore=${hasMore}
      onLoadMore=${onLoadMore}
      timelineRef=${timelineRef}
      timelineId=${timelineId}
      onHashtagClick=${onHashtagClick}
      onMessageRef=${onMessageRef}
      onScrollToMessage=${onScrollToMessage}
      onFileRef=${onFileRef}
      onPostClick=${onPostClick}
      onDeletePost=${onDeletePost}
      onOpenWidget=${onOpenWidget}
      onOpenAttachmentPreview=${onOpenAttachmentPreview}
      onSaveAnnotations=${onSaveAnnotations}
      onSubmitA2uiAction=${onSubmitA2uiAction}
      renderPostAccessory=${renderPostAccessory}
      postCapabilities=${timelineCapabilities}
      emptyMessage=${emptyMessage}
      agents=${agents}
      user=${user}
      reverse=${reverse}
      removingPostIds=${removingPostIds}
      searchQuery=${searchQuery}
    />
    ${!timelineHostsStatus && statusPane}
    <${BtwPanel}
      session=${btwSession}
      onClose=${onCloseBtw}
      onRetry=${onRetryBtw}
      onInject=${onInjectBtw}
    />
    <${FloatingWidgetPane}
      widget=${floatingWidget}
      onClose=${onCloseWidget}
      onWidgetEvent=${onWidgetEvent}
    />
    ${attachmentPreview && html`
      <${AttachmentPreviewModal}
        mediaId=${attachmentPreview.mediaId}
        info=${attachmentPreview.info}
        onClose=${onCloseAttachmentPreview}
      />
    `}
    <${AgentStatus}
      extensionPanels=${Array.from(extensionPanels)}
      pendingPanelActions=${pendingExtensionPanelActions}
      onExtensionPanelAction=${onExtensionPanelAction}
      turnId=${currentTurnId}
      steerQueued=${steerQueued}
      onPanelToggle=${onPanelToggle}
      showCorePanels=${false}
      loadWorkspaceBranch=${loadStatusWorkspaceBranch}
    />
    <div id=${composeId} class="chat-surface-compose">
      <${ComposeBox} key=${composeKey} ...${composeProps} onJumpToLatest=${reverse ? () => jumpTimelineToLatest(timelineRef?.current) : undefined} timelineAway=${latestState.away} timelineHasNew=${latestState.hasNew} />
    </div>
    <${AgentRequestModal}
      request=${pendingRequest}
      onRespond=${onPendingRequestRespond}
    />
  `;
}
