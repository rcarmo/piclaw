import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const out = Bun.argv[2]!;
const callName = 'schedule_task';
const marker = 'compiled-recovery-single-effect';
let calls = 0;
const server = Bun.serve({ hostname: '127.0.0.1', port: 18150, async fetch(request) {
  const url = new URL(request.url);
  if (url.pathname === '/alive') return new Response('fixture');
  if (url.pathname !== '/v1/chat/completions' || request.method !== 'POST') return new Response('unexpected fixture request', { status: 404 });
  const body = await request.json() as { messages: { role: string; content?: string }[]; tools?: { function: { name: string } }[] };
  const toolResult = body.messages.some(message => message.role === 'tool' && typeof message.content === 'string' && message.content.includes('Scheduled agent task task-'));
  const phase = existsSync(join(out, 'fresh')) ? 'fresh' : 'recovery';
  const offered = !!body.tools?.some(tool => tool.function.name === callName);
  const cancel = existsSync(join(out, 'codemode-timeout'));
  const stage = cancel || existsSync(join(out, 'codemode'));
  const expectedToolText = cancel ? 'Script timed out:' : 'compiled-quickjs-✓';
  const codemodeResult = body.messages.some(message => message.role === 'tool' && typeof message.content === 'string' && message.content.includes(expectedToolText));
  const codemodeOffered = !!body.tools?.some(tool => tool.function.name === 'codemode');
  const ordinal = ++calls;
  if (stage) appendFileSync(join(out, cancel ? 'codemode-timeout.ndjson' : 'codemode.ndjson'), `${JSON.stringify({ codemodeOffered, codemodeResult })}\n`);
  appendFileSync(join(out, 'provider.ndjson'), `${JSON.stringify({ ordinal, offered, toolResult, phase })}\n`);
  if (phase === 'recovery' && (!offered || (ordinal > 1 && !toolResult))) return new Response('fixture expected exact tool receipt', { status: 400 });
  if (ordinal === 2) {
    // Record a pending generation only after seeing the previous tool result.
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode(': pause after tool receipt\n\n'));
    } }), { headers: { 'content-type': 'text/event-stream' } });
  }
  if (ordinal > 2 && !existsSync(join(out, 'restart'))) return new Response('unexpected duplicate generation', { status: 409 });
  if (stage && !codemodeOffered) return new Response('fixture expected native Code Mode tool', { status: 400 });
  const callCodemode = stage && !codemodeResult;
  const delta = callCodemode ? { role: 'assistant', tool_calls: [{ index: 0, id: cancel ? 'compiled-quickjs-timeout-tool' : 'compiled-quickjs-tool', type: 'function', function: {
    name: 'codemode', arguments: JSON.stringify({ code: cancel ? '// @options: {"timeout_ms": 1200}\nfor (;;) {}' : 'text("compiled-quickjs-" + String.fromCodePoint(0x2713));' }),
  } }] } : stage ? { role:'assistant', content: cancel ? 'Compiled QuickJS cancelled reply' : 'Compiled QuickJS tool reply' } : ordinal === 1 ? { role: 'assistant', tool_calls: [{ index: 0, id: 'compiled-fixture-tool-1', type: 'function', function: {
    name: callName, arguments: JSON.stringify({ schedule_type: 'once', schedule_value: '2099-01-01T00:00:00Z', prompt: marker }),
  } }] } : { role: 'assistant', content: phase === 'fresh' ? 'Compiled follow-up reply' : 'Recovered compiled turn' };
  const chunk = (value: object, finish_reason: string | null, tail = {}) => ({ id: 'chatcmpl-fixture-' + ordinal, object: 'chat.completion.chunk', model: 'offline', created: 1, choices: [{ index: 0, delta: value, finish_reason }], ...tail });
  const chunks = [chunk(delta, null), chunk({}, ordinal === 1 || callCodemode ? 'tool_calls' : 'stop', { usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } })];
  return new Response(`${chunks.map(row => `data: ${JSON.stringify(row)}\n\n`).join('')}data: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
} });
process.on('SIGTERM', () => server.stop(true));
