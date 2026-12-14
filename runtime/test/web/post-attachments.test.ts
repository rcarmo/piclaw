import { expect, test } from 'bun:test';

import {
  extractAttachmentRefs,
  filterResolvedAttachmentItems,
  resolveInlineAttachments,
} from '../../web/src/components/post.ts';

test('attachment refs in arbitrary prose do not suppress structured image previews', () => {
  const content = [
    'PNG graphs are ready:',
    '- attachment:14-day-weather.png',
    '- attachment:14-day-weather-2.png',
  ].join('\n');

  const { content: cleaned, attachments } = extractAttachmentRefs(content);
  expect(cleaned).toBe(content);
  expect(attachments).toEqual([]);

  const imageItems = [
    { id: 11, mimeType: 'image/png' },
    { id: 12, mimeType: 'image/png' },
  ];
  const { content: resolved, usedIds } = resolveInlineAttachments(cleaned, [
    { id: 11, name: '14-day-weather.png' },
    { id: 12, name: '14-day-weather-2.png' },
  ]);
  const { filteredImageItems, filteredFileIds } = filterResolvedAttachmentItems(imageItems, [], usedIds);

  expect(resolved).toContain('- 14-day-weather.png');
  expect(resolved).toContain('- 14-day-weather-2.png');
  expect([...usedIds]).toEqual([11, 12]);
  expect(filteredImageItems.map((item) => item.id)).toEqual([11, 12]);
  expect(filteredFileIds).toEqual([]);
});

test('filename refs match native file blocks by name rather than reference order', () => {
  const content = '[CSV](attachment:report.csv)\n\n![Chart](attachment:chart.svg)';
  const entries = [{ id: 11, name: 'chart.svg' }, { id: 12, name: 'report.csv' }];
  expect(resolveInlineAttachments(content, entries).content).toBe('[CSV](/media/12)\n\n![Chart](/media/11)');
  expect(content).toContain('attachment:chart.svg');
  expect(resolveInlineAttachments(content, [{ id: 13, name: 'chart.svg' }, entries[1]]).content).toContain('![Chart](/media/13)');
});

test('inline attachment refs still suppress duplicate file cards', () => {
  const { usedIds } = resolveInlineAttachments('See [report](attachment:report.pdf)', [
    { id: 21, name: 'report.pdf' },
  ]);
  const { filteredImageItems, filteredFileIds } = filterResolvedAttachmentItems([], [21], usedIds);

  expect(filteredImageItems).toEqual([]);
  expect(filteredFileIds).toEqual([]);
});
