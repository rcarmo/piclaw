import type { Socket } from "node:net";
import type { ServerWebSocket } from "bun";

import { createLogger, debugSuppressedError } from "../../../utils/logger.js";

const log = createLogger("web.remote-display.bridge");
const MAX_PENDING_BYTES = 2 * 1024 * 1024;
const DRAIN_TIMEOUT_MS = 30_000;

export interface RemoteDisplayBridgeConnectionRecord<TSocketData = unknown, TTarget = unknown> {
  owner: TSocketData;
  target: TTarget;
  socket: Socket;
  bytesIn: number;
  bytesOut: number;
  createdAt: string;
  ws: ServerWebSocket<TSocketData> | null;
  handoffToken: string | null;
  handoffExpiresAt: string | null;
}

export interface RemoteDisplayBridgeOptions<TSocketData = unknown, TTarget = unknown> {
  createSocket: (target: TTarget, ws: ServerWebSocket<TSocketData>) => Socket;
  onConnect?: (ws: ServerWebSocket<TSocketData>, target: TTarget, record: RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget>) => void;
  onError?: (ws: ServerWebSocket<TSocketData>, target: TTarget, error: Error, record: RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget>) => void;
  onClose?: (ws: ServerWebSocket<TSocketData>, target: TTarget, record: RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget>) => void;
  handleControlMessage?: (
    ws: ServerWebSocket<TSocketData>,
    message: string,
    record: RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget>
  ) => boolean;
}

interface RemoteDisplayBridgeInternalRecord<TSocketData = unknown, TTarget = unknown>
  extends RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget> {
  handoffTimer: ReturnType<typeof setTimeout> | null;
  drainTimer: ReturnType<typeof setTimeout> | null;
  waitingForTcpDrain: boolean;
  waitingForWebSocketDrain: boolean;
}

/**
 * Generic browser-websocket <-> upstream TCP bridge for remote-display transports.
 *
 * Protocol-specific services (VNC today, RDP/SPICE/etc. later) should keep
 * auth/allowlist/session metadata in their own layer and delegate the raw
 * byte bridge to this class.
 */
export class WebSocketTcpBridge<TSocketData = unknown, TTarget = unknown> {
  private readonly connections = new Map<ServerWebSocket<TSocketData>, RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>>();
  private readonly handoffs = new Map<string, RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>>();
  private readonly records = new Set<RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>>();
  private readonly options: RemoteDisplayBridgeOptions<TSocketData, TTarget>;

  constructor(options: RemoteDisplayBridgeOptions<TSocketData, TTarget>) {
    this.options = options;
  }

  attachClient(
    ws: ServerWebSocket<TSocketData>,
    target: TTarget,
    options: { handoffToken?: string | null } = {},
  ): RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget> {
    const handoffToken = String(options.handoffToken || "").trim();
    const existing = handoffToken ? this.handoffs.get(handoffToken) : null;
    if (existing) {
      this.bindClient(existing, ws);
      return existing;
    }

    const socket = this.options.createSocket(target, ws);
    const record: RemoteDisplayBridgeInternalRecord<TSocketData, TTarget> = {
      owner: ws.data,
      target,
      socket,
      bytesIn: 0,
      bytesOut: 0,
      createdAt: new Date().toISOString(),
      ws,
      handoffToken: null,
      handoffExpiresAt: null,
      handoffTimer: null,
      drainTimer: null,
      waitingForTcpDrain: false,
      waitingForWebSocketDrain: false,
    };
    this.records.add(record);
    this.connections.set(ws, record);
    this.attachSocketListeners(record);
    return record;
  }

  prepareHandoff(record: RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget>, token: string, ttlMs: number): boolean {
    const internal = this.asInternalRecord(record);
    const normalizedToken = String(token || "").trim();
    if (!internal || !normalizedToken || !this.records.has(internal) || internal.waitingForWebSocketDrain) return false;

    this.clearHandoff(internal);
    internal.handoffToken = normalizedToken;
    internal.handoffExpiresAt = new Date(Date.now() + Math.max(1, ttlMs)).toISOString();
    this.handoffs.set(normalizedToken, internal);
    internal.handoffTimer = setTimeout(() => {
      if (internal.handoffToken !== normalizedToken) return;
      this.clearHandoff(internal);
      if (!internal.ws) {
        this.closeRecord(internal, true);
      }
    }, Math.max(1, ttlMs));
    return true;
  }

  getHandoffRecord(token: string | null | undefined): RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget> | undefined {
    const normalizedToken = String(token || "").trim();
    if (!normalizedToken) return undefined;
    return this.handoffs.get(normalizedToken);
  }

  findConnection(
    predicate: (record: RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget>) => boolean,
  ): RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget> | undefined {
    for (const record of this.records) {
      if (predicate(record)) return record;
    }
    return undefined;
  }

  handleMessage(ws: ServerWebSocket<TSocketData>, message: string | Buffer | Uint8Array): void {
    const record = this.connections.get(ws);
    if (!record) return;

    if (typeof message === "string") {
      if (!message.trim()) return;
      const handled = this.options.handleControlMessage?.(ws, message, record) || false;
      if (handled) return;
    }

    const chunk = typeof message === "string" || Buffer.isBuffer(message) ? message : Buffer.from(message);
    const size = typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.byteLength;
    // Bun can still deliver frames already read before pause(). Never let them
    // grow the TCP queue beyond the cap, and never retry a queued write.
    if (record.socket.writableLength + size > MAX_PENDING_BYTES) {
      this.closeSlowConnection(record);
      return;
    }
    record.bytesOut += size;
    if (!record.socket.write(chunk) && !record.waitingForTcpDrain) {
      record.waitingForTcpDrain = true;
      ws.pause();
      this.updateDrainTimer(record);
    }
  }

  handleDrain(ws: ServerWebSocket<TSocketData>): void {
    const record = this.connections.get(ws);
    if (!record?.waitingForWebSocketDrain) return;
    record.waitingForWebSocketDrain = false;
    this.updateDrainTimer(record);
    record.socket.resume();
  }

  detachClient(ws: ServerWebSocket<TSocketData>): void {
    this.closeClient(ws);
  }

  shutdown(): void {
    for (const record of Array.from(this.records)) {
      this.closeRecord(record, true);
    }
  }

  getConnection(ws: ServerWebSocket<TSocketData>): RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget> | undefined {
    return this.connections.get(ws);
  }

  private attachSocketListeners(record: RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>): void {
    const { socket, target } = record;

    socket.on("connect", () => {
      const activeWs = record.ws;
      if (!activeWs) return;
      this.options.onConnect?.(activeWs, target, record);
    });

    socket.on("drain", () => {
      if (!record.waitingForTcpDrain) return;
      record.waitingForTcpDrain = false;
      this.updateDrainTimer(record);
      record.ws?.resume();
    });

    socket.on("data", (chunk) => {
      const ws = record.ws;
      if (!ws) return;
      const size = typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.byteLength;
      if (!size) return;
      if (ws.getBufferedAmount() + size > MAX_PENDING_BYTES) {
        this.closeSlowConnection(record);
        return;
      }
      record.bytesIn += size;
      try {
        const sent = ws.send(chunk);
        if (sent === 0) this.closeSlowConnection(record); // Already dropped by Bun.
        else if (sent < 0 && !record.waitingForWebSocketDrain) {
          record.waitingForWebSocketDrain = true; // Bun has already queued the frame.
          socket.pause();
          this.updateDrainTimer(record);
        }
      } catch (err) {
        debugSuppressedError(log, "Failed to forward remote-display bytes to the browser websocket.", err, {
          operation: "remote_display_bridge.socket_data.send",
          createdAt: record.createdAt,
        });
        this.closeSlowConnection(record);
      }
    });

    socket.on("error", (error) => {
      const normalized = error instanceof Error ? error : new Error(String(error || "Unknown upstream error"));
      const activeWs = record.ws;
      if (activeWs) {
        this.options.onError?.(activeWs, target, normalized, record);
        try {
          activeWs.close(1011, "Remote display upstream error");
        } catch (err) {
          debugSuppressedError(log, "Failed to close browser websocket after a remote-display upstream error.", err, {
            operation: "remote_display_bridge.socket_error.close_websocket",
            createdAt: record.createdAt,
            handoffToken: record.handoffToken,
          });
        }
      }
      this.closeRecord(record, true);
    });

    socket.on("close", () => {
      const activeWs = record.ws;
      if (activeWs) {
        this.options.onClose?.(activeWs, target, record);
        try {
          activeWs.close(1000, "Remote display upstream closed");
        } catch (err) {
          debugSuppressedError(log, "Failed to close browser websocket after the remote-display upstream ended.", err, {
            operation: "remote_display_bridge.socket_close.close_websocket",
            createdAt: record.createdAt,
            handoffToken: record.handoffToken,
          });
        }
      }
      this.closeRecord(record, false);
    });
  }

  private updateDrainTimer(record: RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>): void {
    if (!record.waitingForTcpDrain && !record.waitingForWebSocketDrain) {
      if (record.drainTimer) clearTimeout(record.drainTimer);
      record.drainTimer = null;
    } else if (!record.drainTimer) {
      record.drainTimer = setTimeout(() => this.closeSlowConnection(record), DRAIN_TIMEOUT_MS);
      record.drainTimer.unref?.();
    }
  }

  private closeSlowConnection(record: RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>): void {
    const ws = record.ws;
    this.closeRecord(record);
    try {
      ws?.close(1013, "Remote display connection could not keep up.");
    } catch (err) {
      debugSuppressedError(log, "Failed to close stalled remote display websocket.", err);
    }
  }

  private bindClient(record: RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>, ws: ServerWebSocket<TSocketData>): void {
    // Data already queued on a stalled browser socket cannot move to another tab.
    if (record.waitingForWebSocketDrain) {
      this.clearHandoff(record);
      ws.close(1013, "Wait for the other remote display tab to catch up.");
      return;
    }
    const previousWs = record.ws;
    if (previousWs && previousWs !== ws) {
      this.connections.delete(previousWs);
      try {
        previousWs.close(1000, "Remote display session moved to another window");
      } catch (err) {
        debugSuppressedError(log, "Failed to close the previous browser websocket during remote-display handoff.", err, {
          operation: "remote_display_bridge.bind_client.close_previous_websocket",
          createdAt: record.createdAt,
          handoffToken: record.handoffToken,
        });
      }
    }
    record.owner = ws.data;
    record.ws = ws;
    this.connections.set(ws, record);
    this.clearHandoff(record);
    if (record.waitingForTcpDrain) ws.pause();
    this.options.onConnect?.(ws, record.target, record);
    record.socket.resume();
  }

  private clearHandoff(record: RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>): void {
    if (record.handoffToken) {
      this.handoffs.delete(record.handoffToken);
    }
    if (record.handoffTimer) {
      clearTimeout(record.handoffTimer);
      record.handoffTimer = null;
    }
    record.handoffToken = null;
    record.handoffExpiresAt = null;
  }

  private closeClient(ws: ServerWebSocket<TSocketData>, closeSocket = true): void {
    const record = this.connections.get(ws);
    if (!record) return;
    this.connections.delete(ws);
    if (record.ws === ws) {
      record.ws = null;
    }
    if (record.handoffToken && !record.waitingForWebSocketDrain && !record.socket.destroyed) {
      // Let TCP retain unread bytes until the replacement client is attached.
      record.socket.pause();
      return;
    }
    this.closeRecord(record, closeSocket);
  }

  private closeRecord(record: RemoteDisplayBridgeInternalRecord<TSocketData, TTarget>, closeSocket = true): void {
    if (!this.records.has(record)) return;
    this.records.delete(record);
    record.waitingForTcpDrain = false;
    record.waitingForWebSocketDrain = false;
    this.updateDrainTimer(record);
    if (record.ws) {
      this.connections.delete(record.ws);
      record.ws = null;
    }
    this.clearHandoff(record);
    if (closeSocket) {
      try {
        record.socket.destroy();
      } catch (err) {
        debugSuppressedError(log, "Failed to destroy the remote-display upstream socket.", err, {
          operation: "remote_display_bridge.close_record.destroy_socket",
          createdAt: record.createdAt,
          handoffToken: record.handoffToken,
        });
      }
    }
  }

  private asInternalRecord(
    record: RemoteDisplayBridgeConnectionRecord<TSocketData, TTarget>,
  ): RemoteDisplayBridgeInternalRecord<TSocketData, TTarget> | null {
    return record as RemoteDisplayBridgeInternalRecord<TSocketData, TTarget> | null;
  }
}
