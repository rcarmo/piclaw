import { describe, expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";

import { WebSocketTcpBridge } from "../../../src/channels/web/remote-display/websocket-tcp-bridge.ts";

class FakeSocket extends EventEmitter {
  writes: Array<string | Buffer> = [];
  destroyed = false;
  writableLength = 0;
  writable = true;
  pause = mock(() => this);
  resume = mock(() => this);

  write(chunk: string | Buffer) {
    this.writes.push(chunk);
    return this.writable;
  }

  destroy() {
    this.destroyed = true;
  }
}

function fakeWebSocket(sendResult = 1) {
  return {
    data: { kind: "vnc", targetId: "lab" },
    send: mock((_chunk: string | Buffer) => sendResult),
    close: mock((_code?: number, _message?: string) => {}),
    getBufferedAmount: mock(() => 0),
    pause: mock(() => {}),
    resume: mock(() => {}),
  };
}

describe("WebSocketTcpBridge", () => {
  test("bridges binary payloads and handles control messages generically", () => {
    const socket = new FakeSocket();
    const ws = fakeWebSocket() as any;

    const bridge = new WebSocketTcpBridge<any, { id: string }>({
      createSocket: () => socket as any,
      onConnect: (client, target) => {
        client.send(JSON.stringify({ type: "connected", target }));
      },
      onError: (client, _target, error) => {
        client.send(JSON.stringify({ type: "error", error: error.message }));
      },
      handleControlMessage: (client, message) => {
        if (message !== '{"type":"ping"}') return false;
        client.send(JSON.stringify({ type: "pong" }));
        return true;
      },
    });

    bridge.attachClient(ws, { id: "lab" });
    socket.emit("connect");
    expect(ws.send).toHaveBeenCalledWith(JSON.stringify({ type: "connected", target: { id: "lab" } }));

    bridge.handleMessage(ws, '{"type":"ping"}');
    expect(ws.send).toHaveBeenCalledWith(JSON.stringify({ type: "pong" }));
    expect(socket.writes).toHaveLength(0);

    bridge.handleMessage(ws, Buffer.from([1, 2, 3]));
    expect(socket.writes).toHaveLength(1);
    expect(Buffer.isBuffer(socket.writes[0])).toBe(true);

    socket.emit("data", Buffer.from([4, 5]));
    expect(ws.send).toHaveBeenCalledWith(Buffer.from([4, 5]));

    socket.emit("error", new Error("boom"));
    expect(ws.send).toHaveBeenCalledWith(JSON.stringify({ type: "error", error: "boom" }));
    expect(ws.close).toHaveBeenCalled();
  });

  test("pauses each producer until its consumer drains without writing any payload twice", () => {
    const socket = new FakeSocket();
    const ws = fakeWebSocket(-1);
    const bridge = new WebSocketTcpBridge({ createSocket: () => socket as any });
    bridge.attachClient(ws as any, "lab");
    socket.writable = false;
    bridge.handleMessage(ws as any, Buffer.of(1));
    socket.emit("data", Buffer.of(2));
    expect(ws.pause).toHaveBeenCalledTimes(1);
    expect(socket.pause).toHaveBeenCalledTimes(1);

    socket.emit("drain");
    expect(ws.resume).toHaveBeenCalledTimes(1);
    expect(socket.resume).not.toHaveBeenCalled();
    bridge.handleDrain(ws as any);
    expect(socket.resume).toHaveBeenCalledTimes(1);
    expect(socket.writes).toEqual([Buffer.of(1)]);
    expect(ws.send).toHaveBeenCalledTimes(1);
    bridge.detachClient(ws as any);
    socket.emit("drain");
    bridge.handleDrain(ws as any);
    expect(ws.resume).toHaveBeenCalledTimes(1);
    expect(socket.resume).toHaveBeenCalledTimes(1);
  });

  test("bounds queued TCP writes even if Bun delivers a frame after pause", () => {
    const socket = new FakeSocket();
    const ws = fakeWebSocket();
    const bridge = new WebSocketTcpBridge({ createSocket: () => socket as any });
    bridge.attachClient(ws as any, "lab");
    socket.writable = false;
    bridge.handleMessage(ws as any, Buffer.of(1));
    socket.writableLength = 2 * 1024 * 1024;
    bridge.handleMessage(ws as any, Buffer.of(2));
    expect(socket.writes).toEqual([Buffer.of(1)]);
    expect(socket.destroyed).toBe(true);
    expect(ws.close).toHaveBeenCalledWith(1013, expect.any(String));
    expect(bridge.getConnection(ws as any)).toBeUndefined();
  });

  test("does not continue a stream after Bun drops an outbound frame", () => {
    const socket = new FakeSocket();
    const ws = fakeWebSocket(0);
    const bridge = new WebSocketTcpBridge({ createSocket: () => socket as any });
    bridge.attachClient(ws as any, "lab");
    socket.emit("data", Buffer.of(1));
    expect(socket.destroyed).toBe(true);
    expect(ws.close).toHaveBeenCalledWith(1013, expect.any(String));
    expect(bridge.getConnection(ws as any)).toBeUndefined();
  });

  test("keeps unread TCP data during handoff and ignores drain from the old tab", () => {
    const socket = new FakeSocket();
    const ws = fakeWebSocket();
    const next = fakeWebSocket(-1);
    const bridge = new WebSocketTcpBridge({ createSocket: () => socket as any });
    const record = bridge.attachClient(ws as any, "lab");
    expect(bridge.prepareHandoff(record, "handoff", 1000)).toBe(true);
    bridge.detachClient(ws as any);
    expect(socket.destroyed).toBe(false);
    expect(socket.pause).toHaveBeenCalledTimes(1);
    expect(bridge.attachClient(next as any, "lab", { handoffToken: "handoff" })).toBe(record);
    expect(socket.resume).toHaveBeenCalledTimes(1);
    socket.emit("data", Buffer.of(1));
    bridge.handleDrain(ws as any);
    expect(socket.resume).toHaveBeenCalledTimes(1);
    expect(bridge.prepareHandoff(record, "stalled", 1000)).toBe(false);
    bridge.handleDrain(next as any);
    expect(socket.resume).toHaveBeenCalledTimes(2);
    bridge.detachClient(next as any);
  });
});
