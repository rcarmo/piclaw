import { html, render, useState } from '../../../web/src/vendor/preact-htm.js';
import { Post } from '../../../web/src/components/post.js';
import { AttachmentPreviewModal } from '../../../web/src/components/attachment-preview-modal.js';
import type { PostMediaInfo } from '../../../web/src/ui/post-media-references.js';

const params = new URLSearchParams(location.search);
const content = [
  '[Watch the clip](/media/1)',
  '![Duplicate video reference](/media/1)',
  '![Voice sample](/media/2)',
  '![Inline photo](/media/3)',
  '[Missing file](/media/4)',
  '[Read the notes](/media/5)',
  '[External file](https://example.invalid/media/71)',
  '[Similar URL](/media/72?download=1)',
  '`[Code example](/media/73)`',
].join('\n\n');

function Fixture() {
  const [preview, setPreview] = useState<{ mediaId: number; info: PostMediaInfo } | null>(null);
  const [replacement, setReplacement] = useState(false);
  const filenameAttachments = params.has('filename-attachments');
  const structuredOnly = params.has('structured-only');
  const structured = structuredOnly || params.has('structured');
  const capabilities = params.has('passive') ? { mediaActions: false } : null;
  const source = filenameAttachments
    ? '[CSV download](attachment:report.csv)\n\n![Token chart](attachment:chart.svg)\n\n![Raster chart](attachment:photo.png)'
    : params.has('bounded')
    ? [...Array.from({ length: 12 }, (_, index) => `[Item ${index + 1}](/media/${index + 80})`),
      '[Oversized ID](/media/9007199254740992)', '[Zero ID](/media/0)'].join('\n\n')
    : structuredOnly ? '' : content;
  const post = { id: 42, data: {
    type: 'agent_response', content: source, timestamp: '2026-12-03T10:00:00Z',
    ...(filenameAttachments ? { media_ids: [replacement ? 7 : 6, 8, 3], content_blocks: [
      { type: 'file', name: 'chart.svg', mime_type: 'image/svg+xml' },
      { type: 'file', name: 'report.csv', mime_type: 'text/csv' },
      { type: 'file', name: 'photo.png', mime_type: 'image/png' },
    ] } : structured ? { media_ids: [1], content_blocks: [{ type: 'file', name: 'clip.mp4' }] } : {}),
  } };
  return html`
    ${filenameAttachments && html`<button onClick=${() => setReplacement(true)}>Replace chart attachment</button>`}
    <${Post} post=${post} capabilities=${capabilities} onOpenAttachmentPreview=${setPreview} />
    ${preview && html`<${AttachmentPreviewModal} mediaId=${preview.mediaId} info=${preview.info} onClose=${() => setPreview(null)} />`}
  `;
}

render(html`<${Fixture} />`, document.getElementById('app')!);
