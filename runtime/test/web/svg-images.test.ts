import { expect, test } from 'bun:test';
import { renderSvgFences, escapeSvgSource, encodeSvgSource, decodeSvgSource, restoreEscapedSvgFences } from '../../web/src/utils/svg-images.js';

test('ordinary Markdown is passed through once, without a DOM or external process', () => {
  let calls = 0;
  const source = 'Before [link][ref]\n\n```xml\n<svg/>\n```\n\n[ref]: /local';
  expect(renderSvgFences(source, text => { calls++; return text; }, () => { throw Error('unexpected SVG'); })).toBe(source);
  expect(calls).toBe(1);
});

test('incomplete SVG preserves exact CRLF/entity source without XML parsing', () => {
  const source = '<svg><text>&lt;name&gt;</text>\r\n';
  const result = renderSvgFences('```SVG\r\n' + source, text => text, text => `<pre>${escapeSvgSource(text)}</pre>`);
  expect(result).toContain('&lt;svg&gt;'); expect(result).toContain('&amp;lt;name&amp;gt;');
  expect(result).toContain('\r\n'); expect(result).not.toContain('PICLAWSVG');
  expect(decodeSvgSource(encodeSvgSource(source))).toBe(source);
});

test('legacy web-escaped SVG fences recover one transport layer without changing literal entities', () => {
  const source = '<svg viewBox="0 0 10 10"><text>&lt;name&gt; &amp; value</text></svg>\n';
  const escaped = source.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const markdown = `Before\n\n\`\`\`svg\n${escaped}\`\`\`\n\nAfter`;
  expect(restoreEscapedSvgFences(markdown)).toBe(`Before\n\n\`\`\`svg\n${source}\`\`\`\n\nAfter`);
  expect(restoreEscapedSvgFences(`\`\`\`text\n${escaped}\`\`\``)).toBe(`\`\`\`text\n${escaped}\`\`\``);
  expect(restoreEscapedSvgFences('```svg\n&lt;not-closed&gt;\n```')).toContain('&lt;not-closed&gt;');
});

test('SVG-looking fences inside another fence or YAML frontmatter stay ordinary Markdown', () => {
  for (const source of ['````markdown\n```svg\n<svg/>\n```\n````', '---\nexample: |\n```svg\n<svg/>\n```\n---\nbody']) {
    expect(renderSvgFences(source, text => text, () => { throw Error('nested SVG'); })).toBe(source);
  }
});

test('disabled SVG sanitization restores complete fenced source for inline rendering', () => {
  const source = '<svg viewBox="0 0 10 10" onclick="this.dataset.clicked=\'yes\'"><rect width="10" height="10"/></svg>\n';
  const result = renderSvgFences(`Before\n\n\`\`\`svg\n${source}\`\`\`\n\nAfter`, text => text, () => '<pre>source fallback</pre>', { sanitize: false });
  expect(result).toContain(source);
  expect(result).not.toContain('model-svg-image');
  expect(result).not.toContain('source fallback');
});
