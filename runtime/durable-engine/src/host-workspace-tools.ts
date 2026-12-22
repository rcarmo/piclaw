import { defineTool, type ConversationId, type TaskId } from '@earendil-works/pi-durable';
import type { JsonValue } from '@earendil-works/chord/json';
import { Type } from 'typebox';
import { realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, relative } from 'node:path';
import type { Database } from 'bun:sqlite';
import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import type { HostConversationRuntime } from './host-runtime.js';
import { readAccessConfig } from '../../src/core/config-access.js';
import { getDb, captureHostDatabaseBinding } from '../../src/db/connection.js';
import { admitSqliteWrite } from '../../src/db/sqlite-async-admission.js';
import { getChatProject, updateChatProject } from '../../src/db/chat-project.js';
import { admitEnvironmentOverride, getKeychainEnvNameSet, loadEnvironmentOverrides } from '../../src/environment-overrides.js';
import { createNoteToolDefinitions } from '../../src/extensions/memory-search.js';
import { discoverRuntimeScripts, ListRuntimeScriptsSchema } from '../../src/extensions/runtime-scripts.js';
import { normalizeWorkspaceRelativePath } from '../../src/extensions/open-workspace-file.js';
import { ProviderQuotaSchema, readProviderQuota } from '../../src/extensions/provider-quota.js';
import { refreshWorkspaceIndexing } from '../../src/channels/web/workspace/indexing.js';
import { createHostBrowserTool, type ManagedBrowser } from './host-browser-tool.js';

export type ToolCall = { conversationId: ConversationId; taskId: TaskId; callId: string };
export type CaptureForeground = (api: ToolCall, signal?: AbortSignal) => Promise<{ check(): void; chat: string }>;
const output = (text: string, details?: JsonValue) => ({ output: [{ type: 'text' as const, text }], details });
const wrap = (result: { content: any; details: unknown }) => ({ output: result.content, details: result.details as JsonValue });
const word = (maxLength: number) => Type.String({ minLength: 1, maxLength });
const safeEnvName = (name: string) => /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name)
  && !/^(?:_|PATH$|HOME$|SHELL$|USER$|LOGNAME$|TMP(?:DIR)?$|TEMP$|TZ$|BASH|ENV$|PICLAW|PI_|NODE_|BUN_|LD_|DYLD_|GIT_|SSH_|XDG_|HTTPS?_PROXY$|ALL_PROXY$|NO_PROXY$)/i.test(name)
  && !/(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|API_KEY|ACCESS_KEY|AUTHORIZATION)/i.test(name);

export function createHostWorkspaceTools(options: {
  root: Database;
  cwd: string;
  runtime(): Pick<HostConversationRuntime, 'captureToolSource' | 'assertCapturedSourceCurrent'>;
  assertOwner(): void;
  models: Pick<ModelRuntime, 'getAuth'>;
  opener(): ((chat: string, path: string, label: string) => Promise<unknown>) | undefined;
  browser(): ManagedBrowser | null;
}) {
  const database = captureHostDatabaseBinding(options.root);
  const capture: CaptureForeground = async (api, signal) => {
    const checkOwner = () => {
      options.assertOwner(); signal?.throwIfAborted(); database();
      if (readAccessConfig().mode !== 'single-user' || getDb() !== options.root) throw Error('Workspace tool unavailable');
    };
    checkOwner();
    const runtime = options.runtime();
    const found = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
    const native = found.native;
    if (!native || found.delegateModel || !found.inputs.length) throw Error('Workspace tool requires an accepted foreground turn');
    const chat = found.operation.chatJid;
    const check = () => {
      checkOwner(); native.assertCurrent(); runtime.assertCapturedSourceCurrent(found.inputs);
      if (found.inputs.some(input => input.conversationId !== api.conversationId || input.chatJid !== chat ||
          !options.root.query("SELECT 1 FROM service_effect_s01_sources WHERE chat_jid=? AND source_seq=? AND kind='message'").get(chat, input.sourceSeq)))
        throw Error('Workspace tool requires an accepted message');
    };
    check(); return { check, chat };
  };
  const noteSchemas = createNoteToolDefinitions(() => { throw Error('Note access requires a foreground source'); }, false);
  const note = <K extends 'query' | 'get'>(kind: K) => defineTool({
    name: `memory_${kind}`, description: noteSchemas[kind].description, parameters: noteSchemas[kind].parameters,
    callers: ['model'], replay: 'unsafe',
    async execute(args, api, context) {
      const { check } = await capture(api, context.abortSignal);
      const tools = createNoteToolDefinitions(() => ({ check }), false);
      const result = await tools[kind].run(args, context.abortSignal);
      check(); return wrap(result);
    },
  });
  return [note('query'), note('get'), createHostBrowserTool({ capture, browser: options.browser }),
    defineTool({ name: 'chat_project', description: 'Get, set, clear or inherit the current chat repository for numeric issue links. Does not contact the repository.',
      parameters: Type.Object({ action: Type.Union([Type.Literal('get'), Type.Literal('set'), Type.Literal('clear'), Type.Literal('inherit')]), repository_url: Type.Optional(word(2048)) }, { additionalProperties: false }),
      callers: ['model'], replay: 'unsafe', executionMode: 'sequential',
      async execute(args, api, context) {
        const { check, chat } = await capture(api, context.abortSignal);
        if ((args.action === 'set') !== Boolean(args.repository_url)) throw Error('repository_url is required for set and only accepted for set');
        const action = args.action;
        const result = action === 'get' ? getChatProject(chat) : await admitSqliteWrite(options.root,
          () => updateChatProject(chat, action, args.repository_url), check, context.abortSignal);
        check(); return output(result.repository_url ? `Numeric references link to ${result.repository_url}/issues/<number> (${result.mode}).` : `Numeric references remain plain text (${result.mode}).`, { ...result });
      },
    }),
    defineTool({ name: 'env', description: 'List, set or clear non-secret workspace environment overrides in Settings. Get reports names and whether they are set, never values. Use Keychain for secrets. Do not copy ambient variables.',
      parameters: Type.Object({ action: Type.Union([Type.Literal('get'), Type.Literal('set'), Type.Literal('clear')]), name: Type.Optional(word(128)), value: Type.Optional(Type.String({ maxLength: 4096 })), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })) }, { additionalProperties: false }),
      callers: ['model'], replay: 'unsafe', executionMode: 'sequential',
      async execute(args, api, context) {
        const { check } = await capture(api, context.abortSignal);
        const { action, name, value } = args;
        const checkName = () => { check(); if (name && (!safeEnvName(name) || getKeychainEnvNameSet().has(name))) throw Error('Environment name is reserved; use Settings or Keychain'); };
        checkName();
        if (action === 'get' && value === undefined) {
          const overrides = loadEnvironmentOverrides();
          if (name) return output(Object.hasOwn(overrides, name) ? `${name} is set.` : `${name} has no managed override.`);
          const names = Object.keys(overrides).filter(safeEnvName).slice(0, args.limit ?? 100);
          return output(names.join('\n') || 'No managed workspace environment variables.', { names });
        }
        if (!name || (action === 'set' ? value === undefined || /^(?:keychain:|\$)/i.test(value) || value.includes('\0') : action !== 'clear' || value !== undefined))
          throw Error('Supply a name and a literal non-secret value for set, or a name for clear');
        await admitEnvironmentOverride(name, action === 'set' ? value! : null, checkName, context.abortSignal);
        check(); return output(`${name} ${action === 'set' ? 'set' : 'cleared'}.`);
      },
    }),
    defineTool({ name: 'list_scripts', description: 'Find packaged and workspace scripts and their Bun invocation hints. Does not run scripts.',
      parameters: ListRuntimeScriptsSchema, callers: ['model'], replay: 'unsafe',
      async execute(args, api, context) {
        const { check } = await capture(api, context.abortSignal);
        const result = discoverRuntimeScripts(args, options.cwd);
        check(); return wrap(result);
      },
    }),
    defineTool({ name: 'provider_quota', description: 'Read credential-bound cached provider quota. Optionally request a bounded wait for the existing shared usage warmer.',
      parameters: ProviderQuotaSchema, callers: ['model'], replay: 'unsafe',
      async execute(args, api, context) {
        const { check } = await capture(api, context.abortSignal);
        const provider = args.provider ?? (await api.agent(context)).model?.provider;
        check(); const result = await readProviderQuota(args, provider, options.models, context.abortSignal, undefined, check);
        check(); return wrap(result);
      },
    }),
    defineTool({ name: 'open_workspace_file', description: 'Open an existing workspace file in an editor or viewer tab in the current Classic chat.',
      parameters: Type.Object({ path: word(4096), label: Type.Optional(word(120)), target: Type.Optional(Type.Literal('tab')) }, { additionalProperties: false }),
      callers: ['model'], replay: 'unsafe',
      async execute(args, api, context) {
        const { check, chat } = await capture(api, context.abortSignal);
        const opener = options.opener();
        if (!opener || !chat.startsWith('web:')) throw Error('Classic editor unavailable');
        const cwd = realpathSync(options.cwd);
        const path = normalizeWorkspaceRelativePath(args.path, cwd);
        if (!path) throw Error('Expected a workspace-relative file path');
        const canonical = relative(cwd, realpathSync(path.absolutePath));
        if (isAbsolute(canonical) || canonical === '..' || canonical.startsWith('../') || !statSync(path.absolutePath).isFile()) throw Error('File is outside the workspace or not a regular file');
        check(); const result = await opener(chat, path.relativePath, args.label?.trim() || basename(path.relativePath)) as { opened?: boolean; ok?: boolean } | undefined;
        check();
        if (!result || result.opened === false || result.ok === false || (!result.opened && !result.ok)) return { ...output('Classic did not confirm opening the file.'), isError: true };
        return output(`Opened ${path.relativePath} in Classic.`);
      },
    }),
    defineTool({ name: 'refresh_workspace_index', description: 'Queue an explicit rebuild of the workspace search index. Indexing continues in the existing workspace worker.',
      parameters: Type.Object({}, { additionalProperties: false }), callers: ['model'], replay: 'unsafe',
      async execute(_args, api, context) {
        const { check } = await capture(api, context.abortSignal);
        await refreshWorkspaceIndexing({ authorise: check, signal: context.abortSignal });
        check(); return output('Workspace index refresh queued.');
      },
    }),
  ];
}
