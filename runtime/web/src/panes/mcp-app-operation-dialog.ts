type McpAppOperation = { method: 'tools/call'; name: string; arguments: Record<string, unknown> } |
  { method: 'resources/read'; uri: string };

/** One trusted, host-window confirmation. The inner App cannot reach this DOM,
 * dismiss by posting a message, or supply button text or a different packet. */
export function confirmMcpAppOperation(doc: Document, connection: string, operation: McpAppOperation, signal?: AbortSignal): Promise<boolean> {
  const text = JSON.stringify(operation, null, 2);
  if (!text || new TextEncoder().encode(text).length > 16 * 1024) return Promise.resolve(false);
  return new Promise(resolve => {
    const prior = doc.activeElement instanceof HTMLElement ? doc.activeElement : undefined;
    const dialog = doc.createElement('dialog');
    dialog.className = 'a2ui-surface a2ui-private-dialog mcp-app-operation-dialog';
    dialog.setAttribute('aria-label', 'Allow MCP App action');
    dialog.setAttribute('data-no-session-dashboard-shortcut', '');
    const heading = doc.createElement('h2'); heading.textContent = 'Allow this MCP App action?';
    const explanation = doc.createElement('p');
    explanation.textContent = `The App requested one action on MCP server “${connection}”. Review the complete request before allowing it once.`;
    const code = doc.createElement('pre'); code.textContent = text; code.tabIndex = 0;
    const actions = doc.createElement('div'); actions.className = 'mcp-app-operation-actions';
    const cancel = doc.createElement('button'); cancel.type = 'button'; cancel.className = 'a2ui-button'; cancel.textContent = 'Cancel'; cancel.autofocus = true;
    const approve = doc.createElement('button'); approve.type = 'button'; approve.className = 'a2ui-button a2ui-button-primary'; approve.textContent = 'Allow once';
    actions.append(cancel, approve); dialog.append(heading, explanation, code, actions);
    let settled = false;
    const finish = (allowed: boolean) => {
      if (settled) return;
      settled = true; signal?.removeEventListener('abort', abort);
      if (dialog.open) dialog.close(); dialog.remove();
      if (prior?.isConnected) prior.focus({ preventScroll: true });
      resolve(allowed);
    };
    const abort = () => finish(false);
    cancel.addEventListener('click', () => finish(false));
    approve.addEventListener('click', () => finish(true));
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) finish(false);
    });
    signal?.addEventListener('abort', abort, { once: true });
    doc.body.append(dialog);
    if (signal?.aborted) finish(false); else dialog.showModal();
  });
}
