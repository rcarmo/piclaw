import { appendFileSync } from "node:fs";
import { join } from "node:path";

// A deterministic provider on the isolated loopback. Never a real model or host tool target.
const out = Bun.argv[2]!;
const cases: Record<string, { tool?: string; args?: object; receipt?: string }> = {
  none: {},
  timeout: { tool: "codemode", args: { code: '// @options: {"timeout_ms": 1200}\nfor (;;) {}' }, receipt: "Script timed out:" },
  quickjs: { tool: "codemode", args: { code: 'text("installed-aot-" + String.fromCodePoint(0x2713));' }, receipt: "installed-aot-✓" },
  install: { tool: "editable_table", args: { markdown: "| Fruit | Count |\n| --- | --- |\n| Plum | 2 |" }, receipt: "Opened the editable table widget." },
  update: { tool: "editable_table", args: { markdown: "| Fruit | Count |\n| --- | --- |\n| Apple | 3 |" }, receipt: "Opened the editable table widget." },
  remove: {},
};
const counts = new Map<string, number>();
Bun.serve({ hostname: "127.0.0.1", port: 18150, async fetch(request) {
  const path = new URL(request.url).pathname;
  if (path === "/alive") return new Response("fixture");
  if (path !== "/v1/chat/completions" || request.method !== "POST") return new Response("unexpected request", { status: 404 });
  const body = await request.json() as { messages: { role: string; content?: string }[]; tools?: { function: { name: string } }[] };
  const input = body.messages.findLastIndex(message => message.role === "user");
  const name = /^Installed AOT fixture: ([a-z]+)$/.exec(body.messages[input]?.content ?? "")?.[1];
  if (!name || !Object.hasOwn(cases, name)) return new Response("unexpected fixture input", { status: 400 });
  const scenario = cases[name]!;
  const ordinal = (counts.get(name) ?? 0) + 1;
  counts.set(name, ordinal);
  const tools = body.tools?.map(row => row.function.name) ?? [];
  const result = body.messages.slice(input + 1).filter(message => message.role === "tool");
  const receipt = result.length === 1 && typeof result[0]?.content === "string" && !!scenario.receipt && result[0].content.includes(scenario.receipt);
  const addonOffered = tools.includes("editable_table");
  const requestedToolOffered = !scenario.tool || tools.includes(scenario.tool);
  const isAddonCase = scenario.tool === "editable_table";
  const call = ordinal === 1 && !!scenario.tool;
  const passed = addonOffered === isAddonCase && requestedToolOffered && (ordinal === 1 ? result.length === 0 : ordinal === 2 && !!scenario.tool && receipt);
  appendFileSync(join(out, "provider.ndjson"), `${JSON.stringify({ name, ordinal, addonOffered, requestedToolOffered, receipt, passed })}\n`);
  if (!passed) return new Response("unexpected tool list or tool result", { status: 400 });
  const delta = call ? { role: "assistant", tool_calls: [{ index: 0, id: `installed-aot-${name}`, type: "function", function: { name: scenario.tool, arguments: JSON.stringify(scenario.args) } }] }
    : { role: "assistant", content: `Installed AOT verified: ${name}` };
  const chunk = (value: object, finish_reason: string | null, tail = {}) => ({ id: `chatcmpl-aot-${name}-${ordinal}`, object: "chat.completion.chunk", model: "offline", created: 1, choices: [{ index: 0, delta: value, finish_reason }], ...tail });
  const events = [chunk(delta, null), chunk({}, call ? "tool_calls" : "stop", { usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } })];
  return new Response(`${events.map(row => `data: ${JSON.stringify(row)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
} });
