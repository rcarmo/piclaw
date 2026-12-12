/**
 * cli.ts – Command-line interface for piclaw sub-commands.
 *
 * Handles --help, --version, and the `keychain` sub-command family
 * (set, get, list, delete). If a CLI sub-command is detected,
 * handleCliOptions() processes it and returns true so index.ts can
 * exit without starting the runtime.
 *
 * Consumers:
 *   - index.ts calls handleCliOptions() before main().
 */

import { readFileSync } from "fs";
import { join } from "path";
import { getDb, initDatabase, storeMessage } from "./db.js";
import { stripInternalTags } from "./router.js";
import {
  deleteKeychainEntry,
  getKeychainEntry,
  listKeychainEntries,
  setKeychainEntry,
} from "./secure/keychain.js";
import { createUuid } from "./utils/ids.js";
import { compiledBuildIdentity } from "./runtime/compiled-build-identity.js";

const HELP_TEXT = `piclaw - Pi Coding Agent Assistant

Usage:
  piclaw [options]
  piclaw --post <chat_jid> <message>
  piclaw keychain <command> [args]
  piclaw session-import --source <v3.jsonl> --destination <fresh-v4.sqlite> [--name <name>] [--leaf <entry-id>] [--source <v3.jsonl> ...] [--avatar-config <v3-config.json>] [--history-only]

Options:
  -h, --help                 Show this help
  -v, --version              Show version
  -w, --workspace <path>     Workspace root (also relocates .piclaw state under it)
  -p, --port <number>        Web UI port (default: 8080)
      --host <addr>          Web UI host (default: 0.0.0.0)
      --idle-timeout <secs>  Web idle timeout in seconds (default: 0 = disabled)
      --post                 Write a timeline entry as web-agent, using the target's last agent display name
                             (or Smith). Does not wake the session or perform a cross-session hand-off.

Keychain commands:
  piclaw keychain set <name> --secret <value> [--type token|password|basic|secret] [--username <value>]
  piclaw keychain set <name> --secret-file <path> [--type token|password|basic|secret] [--username <value>]
  piclaw keychain get <name>
  piclaw keychain list
  piclaw keychain delete <name>

`;

/** Report the embedded build version or the installed source package version. */
export function getVersion(): string {
  const compiled = compiledBuildIdentity();
  if (compiled) return compiled.version;
  try {
    const packagePath = join(import.meta.dir, "..", "..", "package.json");
    const data = JSON.parse(readFileSync(packagePath, "utf-8"));
    return data.version || "unknown";
  } catch {
    return "unknown";
  }
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("-")) return undefined;
  return value;
}

const CLI_SUBCOMMANDS = new Set(["keychain", "session-import"]);
const RUNTIME_FLAGS_WITH_VALUES = new Set([
  "-w",
  "--workspace",
  "-p",
  "--port",
  "--host",
  "--idle-timeout",
  "--tls-cert",
  "--tls-key",
]);

function isCliSubcommand(value: string | undefined): boolean {
  return typeof value === "string" && CLI_SUBCOMMANDS.has(value);
}

function runtimeArgError(args: string[]): string | null {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg || arg === "--") return null;

    if (RUNTIME_FLAGS_WITH_VALUES.has(arg)) {
      const value = args[i + 1];
      if (!value || value.startsWith("-")) return `Missing value for option: ${arg}`;
      i += 1;
      continue;
    }

    const equalsIndex = arg.indexOf("=");
    if (equalsIndex > 0 && RUNTIME_FLAGS_WITH_VALUES.has(arg.slice(0, equalsIndex))) {
      if (!arg.slice(equalsIndex + 1)) return `Missing value for option: ${arg.slice(0, equalsIndex)}`;
      continue;
    }

    if (arg.startsWith("-")) return `Unknown option: ${arg}`;
    return `Unknown command: ${arg}`;
  }
  return null;
}

function consumeLeadingGlobalOptions(args: string[]): string[] {
  const remaining = [...args];
  while (remaining.length > 0) {
    const [current] = remaining;
    if (!current) break;
    if (current === "--") {
      remaining.shift();
      break;
    }
    if (current === "-w" || current === "--workspace" || current === "-p" || current === "--port" || current === "--host" || current === "--idle-timeout" || current === "--tls-cert" || current === "--tls-key") {
      remaining.shift();
      if (remaining.length > 0 && !remaining[0]?.startsWith("-") && !isCliSubcommand(remaining[0])) {
        remaining.shift();
      }
      continue;
    }
    if (current.startsWith("--workspace=") || current.startsWith("--port=") || current.startsWith("--host=") || current.startsWith("--idle-timeout=") || current.startsWith("--tls-cert=") || current.startsWith("--tls-key=")) {
      remaining.shift();
      continue;
    }
    break;
  }
  return remaining;
}

function getLatestAgentSenderName(chatJid: string): string {
  const row = getDb()
    .prepare(
      `SELECT sender_name
         FROM messages
        WHERE chat_jid = ? AND sender = 'web-agent' AND sender_name IS NOT NULL AND trim(sender_name) <> ''
        ORDER BY rowid DESC
        LIMIT 1`,
    )
    .get(chatJid) as { sender_name?: string } | undefined;
  return row?.sender_name?.trim() || "Smith";
}

async function handlePostCommand(args: string[]): Promise<void> {
  const [chatJid, ...messageParts] = args;
  initDatabase();

  if (!chatJid?.trim()) {
    throw new Error("Chat JID is required for --post.");
  }

  const rawMessage = messageParts.join(" ");
  const content = stripInternalTags(rawMessage).trim();
  if (!content) {
    throw new Error("Message content is required for --post.");
  }

  const senderName = getLatestAgentSenderName(chatJid.trim());
  const rowId = storeMessage({
    id: createUuid("msg"),
    chat_jid: chatJid.trim(),
    sender: "web-agent",
    sender_name: senderName,
    content,
    timestamp: new Date().toISOString(),
    is_from_me: false,
    is_bot_message: true,
    content_blocks: undefined,
    link_previews: undefined,
    thread_id: null,
  });

  if (rowId <= 0) {
    throw new Error("Failed to post message.");
  }

  console.log(`Posted message ${rowId} to ${chatJid.trim()}.`);
}

async function handleKeychainCommand(args: string[]): Promise<void> {
  const [subcommand, name] = args;
  initDatabase();

  switch (subcommand) {
    case "set": {
      if (!name) throw new Error("Keychain name is required.");
      const type = (getFlagValue(args, "--type") || "secret") as
        | "token"
        | "password"
        | "basic"
        | "secret";
      const username = getFlagValue(args, "--username") || null;
      const secret = getFlagValue(args, "--secret");
      const secretFile = getFlagValue(args, "--secret-file");
      let resolvedSecret = secret || "";
      if (!resolvedSecret && secretFile) {
        resolvedSecret = readFileSync(secretFile, "utf8").trim();
      }
      if (!resolvedSecret) throw new Error("Keychain secret is required.");

      await setKeychainEntry({ name, type, secret: resolvedSecret, username });
      console.log(`Stored keychain entry ${name}.`);
      return;
    }
    case "get": {
      if (!name) throw new Error("Keychain name is required.");
      const entry = await getKeychainEntry(name);
      console.log(JSON.stringify(entry, null, 2));
      return;
    }
    case "list": {
      const entries = listKeychainEntries();
      console.log(JSON.stringify(entries, null, 2));
      return;
    }
    case "delete": {
      if (!name) throw new Error("Keychain name is required.");
      const removed = await deleteKeychainEntry(name);
      if (!removed) {
        console.log(`Keychain entry not found: ${name}`);
      } else {
        console.log(`Deleted keychain entry ${name}.`);
      }
      return;
    }
    default: {
      throw new Error("Unknown keychain command.");
    }
  }
}

/** Explicit offline session history only; never starts the product runtime or
 * selects a resident store. The importer exclusively creates the destination. */
async function handleSessionImportCommand(args: string[]): Promise<void> {
  let destinationFile: string | undefined, avatarConfigFile: string | undefined;
  const sources: { sourceFile: string; name?: string; leaves?: string[] }[] = [];
  let historyOnly = false;
  for (let i = 0; i < args.length;) {
    const flag = args[i++];
    if (flag === '--history-only' && !historyOnly) { historyOnly = true; continue; }
    const value = args[i++];
    if (!value || value.startsWith('--')) throw Error(`Missing session-import value: ${flag}`);
    const source = sources.at(-1);
    if (flag === '--source') sources.push({ sourceFile: value });
    else if (flag === '--destination' && destinationFile === undefined) destinationFile = value;
    else if (flag === '--avatar-config' && avatarConfigFile === undefined) avatarConfigFile = value;
    else if (flag === '--leaf' && source) (source.leaves ??= []).push(value);
    else if (flag === '--name' && source && source.name === undefined) source.name = value;
    else throw Error('Unknown, misplaced or duplicate session-import option');
  }
  if (!sources.length || !destinationFile) throw Error('session-import requires explicit --source and --destination');
  const modulePath = new URL('../durable-engine/src/session-history-import.ts', import.meta.url).href;
  const importer = await import(modulePath);
  const results = await importer.importSessionHistories({ sources, destinationFile, historyOnly, avatarConfigFile });
  console.log(JSON.stringify(results.length === 1 ? results[0] : results));
}

/** Parse CLI args for sub-commands. Returns true if a sub-command was handled. */
export async function handleCliOptions(args = process.argv.slice(2)): Promise<boolean> {
  if (args.includes("-h") || args.includes("--help")) {
    console.log(HELP_TEXT.trim());
    return true;
  }
  if (args.includes("-v") || args.includes("--version")) {
    console.log(getVersion());
    return true;
  }

  const commandArgs = consumeLeadingGlobalOptions(args);


  if (commandArgs[0] === "--post") {
    try {
      await handlePostCommand(commandArgs.slice(1));
    } catch (error) {
      console.error((error as Error).message);
      process.exitCode = 1;
    }
    return true;
  }
  if (commandArgs[0] === 'session-import') {
    try { await handleSessionImportCommand(commandArgs.slice(1)); }
    catch (error) { console.error((error as Error).message); process.exitCode = 1; }
    return true;
  }
  if (commandArgs[0] === "keychain") {
    try {
      await handleKeychainCommand(commandArgs.slice(1));
    } catch (error) {
      console.error((error as Error).message);
      process.exitCode = 1;
    }
    return true;
  }

  const validationError = runtimeArgError(args);
  if (validationError) {
    console.error(`${validationError}\nRun \`piclaw --help\` for usage.`);
    process.exitCode = 1;
    return true;
  }

  return false;
}
