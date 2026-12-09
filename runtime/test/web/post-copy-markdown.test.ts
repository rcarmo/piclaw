import { expect, test } from 'bun:test';
import { buildPostMarkdownCopyPayload } from '../../web/src/utils/post-copy-markdown.ts';

test('buildPostMarkdownCopyPayload preserves original markdown text when present', () => {
  const payload = buildPostMarkdownCopyPayload({
    data: {
      content: 'Hello\n\n```js\nconst answer = 42;\n```\n\n- item',
      content_blocks: [],
      media_ids: [],
    },
  });

  expect(payload).toBe('Hello\n\n```js\nconst answer = 42;\n```\n\n- item');
});

test('buildPostMarkdownCopyPayload restores legacy escaped agent SVG while preserving user entities', () => {
  const source = '<svg viewBox="0 0 10 10"><text>&lt;name&gt;</text></svg>\n';
  const escaped = source.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const content = `Agent source\n\n\`\`\`svg\n${escaped}\`\`\``;
  expect(buildPostMarkdownCopyPayload({ data: { type: 'agent_response', content } })).toBe(`Agent source\n\n\`\`\`svg\n${source}\`\`\``);
  expect(buildPostMarkdownCopyPayload({ data: { type: 'user_message', content } })).toBe(content);
});

test('buildPostMarkdownCopyPayload falls back to structured blocks when raw text is absent', () => {
  const payload = buildPostMarkdownCopyPayload({
    data: {
      content: '',
      media_ids: [11, 12],
      content_blocks: [
        { type: 'text', text: 'Primary text' },
        { type: 'resource_link', title: 'Docs', uri: 'https://example.com/docs' },
        { type: 'file', name: 'report.csv' },
        { type: 'image', title: 'chart.png' },
      ],
    },
  });

  expect(payload).toContain('Primary text');
  expect(payload).toContain('[Docs](https://example.com/docs)');
  expect(payload).toContain('Attachments:\n- report.csv');
  expect(payload).toContain('Images:\n- chart.png');
});

test('buildPostMarkdownCopyPayload formats embedded resources as fenced code blocks', () => {
  const payload = buildPostMarkdownCopyPayload({
    data: {
      content: null,
      media_ids: [],
      content_blocks: [
        { type: 'resource', uri: 'notes/debug.txt', text: 'line one\nline two' },
      ],
    },
  });

  expect(payload).toContain('### notes/debug.txt');
  expect(payload).toContain('```\nline one\nline two\n```');
});

test('copy includes only normal text and current A2UI fallback, not retired card bytes or receipts', () => {
  const legacy = [
    { type: 'adaptive_card', fallback_text: 'Private legacy fallback', payload: { secret: 'Legacy hidden body' } },
    { type: 'adaptive_card_submission', title:'Private legacy receipt', data:{ code:'Legacy code' } },
  ];
  const a2ui = { type: 'a2ui_surface', fallback_text: 'Current form summary', surface: { dataModel: { value: 'Current form draft' } } };
  expect(buildPostMarkdownCopyPayload({ data:{content:'Normal post text',content_blocks:legacy} })).toBe('Normal post text');
  expect(buildPostMarkdownCopyPayload({ data:{content_blocks:legacy} })).toBe('');
  expect(buildPostMarkdownCopyPayload({ data:{content_blocks:[...legacy,a2ui]} })).toBe('Current form summary');
});
