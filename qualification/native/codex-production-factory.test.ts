import {historicalExpenseRows} from '../../runtime/test/fixtures/historical-expense.js';
import { waitForSubmissionProjection } from './src/submission-projection.js';
import { repoRoot } from "./src/repo-root.js";
import { isolatedApplicationTest } from "./src/isolated-application-test.js";
import "./src/test-guard.js";
import { expect, spyOn } from "bun:test";
const applicationTest = isolatedApplicationTest(import.meta.url);
import { cpSync, symlinkSync, realpathSync, mkdirSync, readdirSync, existsSync, writeFileSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { getPiclawAgentDir } from "../../runtime/src/core/agent-dir.js";
import { initDatabase, getDb, closeDatabase } from "../../runtime/src/db/connection.js";
import { acquireRuntimeLock } from "../../runtime/src/runtime/single-instance.js";
import { createDefaultApplicationRuntime } from "../../runtime/durable-engine/src/default-application-runtime.js";
import { inspectAddonInstall } from "../../runtime/durable-engine/src/host-extension-catalog.js";
import { createTestCredentialStore } from "../../runtime/test/model-services-fixture.js";
import { AgentPool } from "../../runtime/src/agent-pool.js";
import { createRuntimeBaseServices } from "../../runtime/src/runtime/composition.js";
import { WebChannel } from "../../runtime/src/channels/web.js";
import { admitWebMessage } from "../../runtime/src/channels/web/messaging/message-store.js";
import type { Model, AssistantMessage, CredentialStore } from "../../node_modules/@earendil-works/pi-ai";
import { HostConversationRuntime } from "../../runtime/durable-engine/src/host-runtime.js";
import { HostCodexModelServices } from "../../runtime/durable-engine/src/host-codex-model-services.js";
const rootUrl = new URL("../../package.json", import.meta.url).href;
const { ModelRuntime } = await import(import.meta.resolve("@earendil-works/pi-coding-agent", rootUrl));
const { createAssistantMessageEventStream, getCurrentTools } = await import(import.meta.resolve("@earendil-works/pi-ai", rootUrl));

for (const scenario of ["write", "model", "sse", "broken-sse"] as const) applicationTest(`Codex production factory ${scenario}: real public dispatch and reopen`, async () => {
  const source = realpathSync(process.env.DURABLE_ADDONS_ROOT!);
  const workspace = process.env.PICLAW_WORKSPACE!;
  const codexName = "@rcarmo/piclaw-addon-codex-conversion";
  const pkg = join(workspace, ".pi/extensions/node_modules", codexName);
  cpSync(join(source, "addons/codex-conversion"), pkg, { recursive: true, filter: p => !p.split("/").includes("node_modules") });
  const codexVersion = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;
  if (scenario === "broken-sse") {
    expect(inspectAddonInstall(codexName, "0.2.5")).toEqual({ supportedVersion: "0.2.5" });
    expect(inspectAddonInstall(codexName, codexVersion, pkg)).toEqual({ supportedVersion: codexVersion });
    const providerSource = join(pkg, "src/native-provider.ts");
    const original = readFileSync(providerSource);
    try {
      writeFileSync(providerSource, Buffer.concat([original, Buffer.from("\n// A compatible package need not match an exact source hash.\n")]));
      expect(inspectAddonInstall(codexName, codexVersion, pkg)).toEqual({ supportedVersion: codexVersion });
      expect(inspectAddonInstall(codexName, "999.0.0", pkg).problem).toContain("package version does not match");
    } finally { writeFileSync(providerSource, original); }
    renameSync(providerSource, `${providerSource}.saved`);
    try {
      expect(inspectAddonInstall(codexName, codexVersion, pkg).problem).toContain("missing the required native source src/native-provider.ts");
    } finally { renameSync(`${providerSource}.saved`, providerSource); }
  }
  // All links belong to this isolated package; neither dependency source is mutated.
  const dependencies = join(pkg, "node_modules");
  mkdirSync(dependencies, {recursive:true});
  for (const sourceModules of [join(repoRoot("CORE"), "node_modules"), process.env.DURABLE_CATALOG_DEPENDENCIES ?? join(source, "node_modules"), join(source, "addons/codex-conversion/node_modules")].filter(path => existsSync(path))) {
    for (const entry of readdirSync(sourceModules)) {
      if (entry.startsWith(".")) continue;
      if (entry.startsWith("@")) {
        mkdirSync(join(dependencies, entry), { recursive: true });
        for (const child of readdirSync(join(sourceModules, entry))) {
          const target = join(dependencies, entry, child);
          if (!existsSync(target)) symlinkSync(join(sourceModules, entry, child), target);
        }
      } else {
        const target = join(dependencies, entry);
        if (!existsSync(target)) symlinkSync(join(sourceModules, entry), target);
      }
    }
  }
  // The production default includes this optional dynamic section. An empty
  // Regrets prompt must not make model switching permanently unavailable.
  if (scenario === "model") {
    const regrets = join(workspace, ".pi/extensions/node_modules/@rcarmo/piclaw-addon-late-night-regrets");
    cpSync(join(source, "addons/late-night-regrets"), regrets, { recursive: true, filter: p => !p.split("/").includes("node_modules") });
    symlinkSync(dependencies, join(regrets, "node_modules"));
  }
  const model: Model<"openai-codex-responses"> = { provider: "openai-codex", id: "synthetic-codex", name: "Synthetic Codex", api: "openai-codex-responses", baseUrl: "https://fixture.invalid", input: ["text", "image"], reasoning: false, contextWindow: 100000, maxTokens: 1000, cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } };
  const credentials: CredentialStore = {
    async read(id) { if (id !== model.provider) throw Error("Ambient credentials forbidden: " + id); return { type: "api_key", key: "synthetic-only" }; },
    async list() { return [{ providerId: model.provider, type: "api_key" }]; },
    async modify(_id, fn) { return fn(undefined); }, async delete() {},
  };
  const runtime = await ModelRuntime.create({ credentials, modelsPath: null, modelsStore: { read: async () => undefined, write: async () => {}, delete: async () => {} }, allowModelNetwork: false, refreshOnCreate: false });
  const alternate = { ...model, id: "synthetic-alternate", name: "Synthetic alternate" };
  let calls = 0;
  const routingTokens: (string | null)[] = [];
  const routingRelease = spyOn(HostCodexModelServices.prototype, "releaseTurn");
  let fixtureError: unknown;
  let bodyFailed = false;
  let bodyPulls = 0;
  let observerBranches = 0;
  let observerReclones = 0;
  let joined = 0;
  const originalClose = HostConversationRuntime.prototype.close;
  const closeSpy = spyOn(HostConversationRuntime.prototype, "close").mockImplementation(async function(this: HostConversationRuntime) {
    await originalClose.call(this);
    joined++;
  });
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    if (scenario === "write") {
      routingTokens.push(new Headers(init?.headers).get("x-codex-turn-state"));
      return new Response("data: [DONE]\n\n", { headers: { "content-type": "text/event-stream", "x-codex-turn-state": "ROUTING_TOKEN_" + routingTokens.length } });
    }
    if (scenario === "broken-sse") {
      const response = new Response(new ReadableStream({
        async pull(controller) {
          bodyPulls++;
          if (bodyPulls === 1) controller.enqueue(new TextEncoder().encode('data: {"type":"response.created","response":{"id":"response-broken-fixture"}}\n\n'));
          else { await new Promise(resolve => setTimeout(resolve, 5)); bodyFailed = true; controller.error(new Error("PRIVATE_SYNTHETIC_CAPTURE_FAILURE")); }
        },
      }), { headers: { "content-type": "text/event-stream" } });
      const clone = response.clone.bind(response);
      response.clone = () => {
        observerBranches++;
        const observer = clone();
        const reclone = observer.clone.bind(observer);
        observer.clone = () => { observerReclones++; return reclone(); };
        return observer;
      };
      return response;
    }
    const events = [{ type: "response.created", response: { id: "response-fixture" } }, { type: "response.output_item.done", item: { type: "image_generation_call", id: "image-fixture", result: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII=", output_format: "png" } }];
    const bytes = new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n");
    return new Response(new ReadableStream({ start(controller) { for (let i=0;i<bytes.length;i+=17) controller.enqueue(bytes.slice(i,i+17)); controller.close(); } }), { headers: { "content-type": "text/event-stream" } });
  });
  const names = ["read", "bash", "edit", "write", "codemode", "set_model", "list_models", "view_image", "web_search", "image_generation"];
  const run: Parameters<typeof runtime.registerNativeProvider>[0]["streamSimple"] = (actual, context, options) => {
    calls++;
    expect(actual.provider).toBe(model.provider); expect(actual.id).toBe(scenario === "model" && calls > 1 ? alternate.id : model.id); expect(actual.api).toBe(model.api);
    const tools = getCurrentTools(context.messages);
    for (const name of names) expect(tools.some(t => t.name === name)).toBe(true);
    for (const name of ["exec_command", "write_stdin", "apply_patch"]) expect(tools.some(t => t.name === name)).toBe(false);
    expect(options?.onPayload).toBeFunction();
    const stream = createAssistantMessageEventStream();
    void (async () => {
      try {
    if (scenario === "write" && calls === 2) {
      const result = context.messages.findLast(m => m.role === "toolResult");
      expect(result).toBeDefined();
      expect((result as any).isError).toBe(false);
      expect(JSON.stringify((result as any).content)).toContain("Successfully wrote");
      expect(context.messages.some(m => m.role === "assistant" && m.content.some((c:any) => c.type === "toolCall" && c.id === "write-fixture"))).toBe(true);
    }

        // Public Root consumes transformHeaders before entering the native provider.
        expect(options?.headers?.["x-fixture"]).toBe("owned");
        const payload = await options!.onPayload!({ model: model.id, input: [], tools: tools.map(t => ({type: "function", name: t.name, description: t.description, parameters: t.parameters})) }, actual);
        expect(payload).toBeDefined();
        if (scenario === "model" && calls === 1) {
          expect(services.modelRegistry.getAvailable().some(candidate => candidate.id === alternate.id)).toBe(false);
          published = [model, alternate];
          // Refresh while the first provider request is already executing. The
          // SDK's next owned set_model call must use its public models getter.
          await runtime.refresh({ allowNetwork: false, providers: [model.provider] });
          expect(services.modelRegistry.getAvailable().some(candidate => candidate.id === alternate.id)).toBe(true);
        }
        if (scenario === "write") {
          const response = await options!.fetch!("https://fixture.invalid/responses", { method: "POST", body: JSON.stringify(payload), headers: options!.headers as HeadersInit });
          await response.text();
        }
        if (scenario !== "write" && scenario !== "model") {
          for (const name of ["image_generation", "web_search"]) {
            const declaration = tools.find(t => t.name === name)!;
            expect(declaration.parameters).toEqual({type: "object", additionalProperties: false});
            const native = (payload as any).tools.find((t:any) => t.type === name);
            expect(native).toBeDefined();
            expect(native.parameters).toBeUndefined();
            expect((payload as any).tools.some((t:any) => t.type === "function" && t.name === name)).toBe(false);
          }
          expect(options?.fetch).toBeFunction();
          const response = await options!.fetch!("https://fixture.invalid/responses", {method: "POST", body: JSON.stringify(payload)});
          expect(await response.text()).toContain("image_generation_call");
        }
        const message: AssistantMessage = { role: "assistant", provider: model.provider, model: actual.id, api: model.api, timestamp: Date.now(), content: [{ type: "text", text: "owned synthetic codex terminal" }], stopReason: "stop", usage: { input: 3, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 5, cost: { input: 0.000003, output: 0.000002, cacheRead: 0, cacheWrite: 0, total: 0.000005 } } };
        if (scenario === "write" && calls === 1) {
          message.content = [{type: "toolCall", id: "write-fixture", name: "write", arguments: {path: "native-factory-proof.txt", content: "native write proof\n"}}];
          message.stopReason = "toolUse";
        }
        if (scenario === "model" && calls === 1) {
          message.content = [{type: "toolCall", id: "owned-model-fixture", name: "set_model", arguments: {model: model.provider + "/" + alternate.id, thinking_level: "off"}}];
          message.stopReason = "toolUse";
        }
        if (scenario === "model" && calls === 2) {
          const result: any = context.messages.findLast(m => m.role === "toolResult");
          expect(result.isError).toBe(false);
          expect(JSON.stringify(result.content)).toContain(alternate.id);
        }
        stream.push({ type: "done", reason: message.stopReason, message }); stream.end(message);
      } catch (error) {
        fixtureError = error;
        const message: AssistantMessage = { role: "assistant", provider: model.provider, model: model.id, api: model.api, timestamp: Date.now(), content: [], stopReason: "error", errorMessage: String(error), usage: { input: 3, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 5, cost: { input: 0.000003, output: 0.000002, cacheRead: 0, cacheWrite: 0, total: 0.000005 } } };
        stream.push({ type: "error", reason: "error", error: message }); stream.end(message);

      }
    })();
    return stream;
  };
  let published = scenario === "model" ? [model] : [model, alternate];
  const provider: Parameters<typeof runtime.registerNativeProvider>[0] = { id: model.provider, name: "Synthetic Codex", getModels: () => published, auth: { apiKey: { name: "Synthetic", resolve: async () => ({ auth: { apiKey: "synthetic-only", headers: { "x-fixture": "owned" } }, source: "fixture" }) } }, stream: run, streamSimple: run };
  runtime.registerNativeProvider(provider);
  expect(runtime.getRegisteredNativeProvider(model.provider)).toBe(provider);
  await runtime.refresh({ allowNetwork: false, providers: [model.provider] });
  const services = { modelRuntime: runtime, modelRegistry: { getAvailable: () => [...published] } };
  mkdirSync(getPiclawAgentDir(), { recursive: true });
  writeFileSync(join(getPiclawAgentDir(), "auth.json"), JSON.stringify({ "openai-codex": { type: "oauth", access: "synthetic-only", refresh: "synthetic-refresh", expires: Date.now() + 3600000, accountId: "synthetic-account" } }));
  process.env.PICLAW_DB_IN_MEMORY = "0"; initDatabase();
  const owner = acquireRuntimeLock({ lockPath: join(workspace, "codex-production-owner.lock"), strictOwnership: true, disabled: false });
  let backend: Awaited<ReturnType<typeof createDefaultApplicationRuntime>> | undefined;
  try {
    backend = await createDefaultApplicationRuntime(owner, async () => services as never);
    expect(calls).toBe(0);
    expect(runtime.getRegisteredNativeProvider(model.provider)).toBe(provider);
    const base = createRuntimeBaseServices({ dataDir: workspace });
    const pool = new AgentPool({ credentialStore: createTestCredentialStore({}), modelRuntime: runtime, modelRegistry: services.modelRegistry, ...backend.sessionOptions } as never);
    const bound = backend.bind({ queue: base.queue, agentPool: pool });
    const channel = new WebChannel(bound);
    const priorReservations = new Set((historicalExpenseRows(getDb(),['budget_request_reservations'])[0] as {id:string}[]).map(r=>r.id));
    const priorBotCount = (getDb().query("SELECT count(*) AS n FROM messages WHERE is_bot_message=1").get() as {n:number}).n;
    const admitted = await admitWebMessage(channel, { chatJid: "web:default", content: "Reply with a short synthetic result", mediaIds: [], isBot: false, agentId: "default", agentName: "Fixture" }, { acceptSource: bound.getInputSourceAdmission!("web:default") }, () => owner.assertCurrentOwner(), new AbortController().signal);
    expect(admitted).not.toBeNull();
    const row = getDb().query("SELECT id FROM messages WHERE rowid=?").get(admitted!.id) as { id: string };
    const beforeReplies=(getDb().query("SELECT count(*) n FROM messages WHERE chat_jid='web:default' AND is_bot_message=1").get() as {n:number}).n;
    const receipt = await bound.dispatchAcceptedInput!("web:default", row.id, admitted!.id)!;
    expect(receipt.queued).toBe(false);
    const outcome = await waitForSubmissionProjection(getDb(),receipt.submission_id,'web:default',beforeReplies);
    if (scenario === "broken-sse") {
      expect(bodyFailed).toBe(true);
      expect(bodyPulls).toBe(2);
      expect(observerBranches).toBe(1);
      // 0.2.5 consumes the dedicated branch and must not retry via capture on rejection.
      // Older versions clone the observer branch exactly once inside legacy capture.
      expect(observerReclones).toBe(codexVersion === "0.2.5" ? 0 : 1);
      expect(calls).toBe(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      // Native model-error settlement consumes the accepted input once and releases the lane.
      expect(outcome).toBe(scenario === "broken-sse" ? "unanswered" : "done");
      const reservations = (historicalExpenseRows(getDb(),['budget_request_reservations'])[0] as any[]).filter(r => !priorReservations.has(r.id));
      expect(reservations).toEqual([]);
      expect(getDb().query("SELECT input_tokens,output_tokens,api_equivalent_cost_microusd FROM token_usage").all()).toEqual([{input_tokens:3,output_tokens:2,api_equivalent_cost_microusd:5}]);
      const financeBefore=historicalExpenseRows(getDb(),['budget_work','budget_request_reservations','budget_usage_events']);
      const tree = JSON.stringify(await backend.sessionOptions.getDurableSession!("web:default")!.readTree!());
      expect(tree).not.toContain("owned synthetic codex terminal");
      expect(tree).not.toContain("PRIVATE_SYNTHETIC_CAPTURE_FAILURE");
      expect(tree).not.toContain("Files:");
      expect(outcome).toBe(scenario === "broken-sse" ? "unanswered" : "done");
      const records = JSON.stringify(getDb().query("SELECT record FROM entries ORDER BY id").all());
      expect(records).toContain("Host model request failed [phase=conversion; category=unknown; evidence=");
      const {parseModelFailure}=await import("../../runtime/durable-engine/src/host-model-failure.js");
      const rows=getDb().query("SELECT record FROM entries ORDER BY id").all() as {record:string}[];
      const messages:{errorMessage?:string}[]=rows.flatMap(row=>JSON.parse(row.record).model??[]);
      const detail=messages.find(message=>message.errorMessage?.startsWith("Host model request failed"))?.errorMessage;
      const failure=parseModelFailure(detail);
      expect(failure).toMatchObject({phase:"conversion",category:"unknown"});
      expect(failure?.evidenceId).toMatch(/^[a-f0-9-]{36}$/);
      const {DATA_DIR}=await import("../../runtime/src/core/config.js");
      const retained=await Bun.file(join(DATA_DIR,"diagnostics","model-failures",failure!.evidenceId+".json")).json();
      expect(retained.failure).toMatchObject({phase:"conversion",category:"unknown"});
      expect(retained.errors.error.message).toBeTypeOf("string");
      expect(records).not.toContain("PRIVATE_SYNTHETIC_CAPTURE_FAILURE");
      expect(records).not.toContain("owned synthetic codex terminal");
      expect(records).not.toContain("Files:");
      expect(getDb().query("SELECT * FROM extension_kv WHERE value LIKE '%openai-codex-images%' OR value LIKE '%image-fixture%'").all()).toHaveLength(0);
      expect(existsSync(join(workspace, ".pi/openai-codex-images"))).toBe(false);
      const bots = getDb().query("SELECT content FROM messages WHERE is_bot_message=1 AND chat_jid=?").all("web:default");
      expect(bots).toHaveLength(priorBotCount + 1);
      expect(JSON.stringify(bots)).toContain("Turn failed");
      expect(JSON.stringify(bots)).not.toContain("PRIVATE_SYNTHETIC_CAPTURE_FAILURE");
      await backend.stop();
      const closing = backend.close();
      const firstError = await closing.catch(error => error);
      expect(joined).toBe(1);
      expect(backend.close()).toBe(closing);
      expect(await backend.close().catch(error => error)).toBe(firstError);
      expect(joined).toBe(1);
      expect(historicalExpenseRows(getDb(),['budget_work','budget_request_reservations','budget_usage_events'])).toEqual(financeBefore);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(reservations).toEqual([]);
      backend = undefined;
      return;
    }
    if (fixtureError) throw fixtureError;
    expect(outcome).toBe(scenario === "broken-sse" ? "unanswered" : "done");
    expect(calls).toBe((scenario === "write" || scenario === "model") ? 2 : 1);
    const reservations = (historicalExpenseRows(getDb(),['budget_request_reservations'])[0] as any[]).filter(r => !priorReservations.has(r.id));
    expect(reservations).toEqual([]);
    const reports=getDb().query("SELECT total_tokens,provider,model FROM token_usage ORDER BY id").all();
    expect(reports).toHaveLength(calls);
    for(const report of reports)expect(report).toMatchObject({total_tokens:5,provider:model.provider});
    if (scenario === "write") {
      expect(readFileSync(join(workspace, "native-factory-proof.txt"), "utf8")).toBe("native write proof\n");
      expect(routingTokens).toEqual([null, "ROUTING_TOKEN_1"]);
      const firstBinding = getDb().query("SELECT conversation_id FROM piclaw_durable_bindings_v1 WHERE chat_jid=? AND submission_id=?").get("web:default",receipt.submission_id) as { conversation_id: number };
      expect(routingRelease).toHaveBeenCalledWith(`sdk-run:${firstBinding.conversation_id}:${receipt.submission_id}`);
      const second = await admitWebMessage(channel, { chatJid: "web:default", content: "A new synthetic user turn", mediaIds: [], isBot: false, agentId: "default", agentName: "Fixture" }, { acceptSource: bound.getInputSourceAdmission!("web:default") }, () => owner.assertCurrentOwner(), new AbortController().signal);
      expect(second).not.toBeNull();
      const next = getDb().query("SELECT id FROM messages WHERE rowid=?").get(second!.id) as { id: string };
      const replyCount=(getDb().query("SELECT count(*) n FROM messages WHERE chat_jid='web:default' AND is_bot_message=1").get() as {n:number}).n;
      const secondReceipt=await bound.dispatchAcceptedInput!("web:default",next.id,second!.id)!;
      expect(await waitForSubmissionProjection(getDb(),secondReceipt.submission_id,'web:default',replyCount)).toBe('done');
      if (fixtureError) throw fixtureError;
      expect(routingTokens).toEqual([null, "ROUTING_TOKEN_1", null]);
      expect(calls).toBe(3);
      expect(JSON.stringify(getDb().query("SELECT record FROM entries").all())).not.toContain("ROUTING_TOKEN_");
      expect(JSON.stringify(getDb().query("SELECT content FROM document_revisions").all())).not.toContain("ROUTING_TOKEN_");
    } else if (scenario !== "model") {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const bots = getDb().query("SELECT content FROM messages WHERE is_bot_message=1 AND chat_jid=?").all("web:default") as {content:string}[];
      expect(bots).toHaveLength(priorBotCount + 1);
      expect(bots.at(-1)!.content).toContain("Files:\n- .pi/openai-codex-images/");
    }
    const position = backend.sessionOptions.getDurableSession!("web:default")!;
    if (scenario === "model") {
      expect(await position.readModel!()).toBe(model.provider + "/" + alternate.id);
      expect(await position.readThinkingLevel!()).toBe("off");
      expect(fetchSpy).toHaveBeenCalledTimes(0);
    }
    const treeBefore = await position.readTree!();
    expect(JSON.stringify(treeBefore)).toContain("owned synthetic codex terminal");
    expect(JSON.stringify(treeBefore)).not.toContain("Files:");
    await backend.close(); backend = undefined;
    backend = await createDefaultApplicationRuntime(owner, async () => services as never);
    expect(calls).toBe(scenario === "write" ? 3 : scenario === "model" ? 2 : 1);
    const reopened = backend.sessionOptions.getDurableSession!("web:default")!;
    if (scenario === "model") {
      expect(await reopened.readModel!()).toBe(model.provider + "/" + alternate.id);
      expect(await reopened.readThinkingLevel!()).toBe("off");
    }
    const treeAfter = await reopened.readTree!();
    expect(treeAfter).toEqual(treeBefore);
    expect(runtime.getRegisteredNativeProvider(model.provider)).toBe(provider);
  } finally { fetchSpy.mockRestore(); try { await backend?.close(); } finally { routingRelease.mockRestore(); closeSpy.mockRestore(); owner.release(); await closeDatabase(); } }
}, 60000);
