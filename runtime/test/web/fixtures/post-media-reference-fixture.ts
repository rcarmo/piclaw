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
  const structuredOnly = params.has('structured-only');
  const structured = structuredOnly || params.has('structured');
  const capabilities = params.has('passive') ? { mediaActions: false } : null;
  const source = params.has('bounded')
    ? [...Array.from({ length: 12 }, (_, index) => `[Item ${index + 1}](/media/${index + 80})`),
      '[Oversized ID](/media/9007199254740992)', '[Zero ID](/media/0)'].join('\n\n')
    : structuredOnly ? '' : content;
  const post = { id: 42, data: {
    type: 'agent_response', content: source, timestamp: '2026-12-03T10:00:00Z',
    ...(structured ? { media_ids: [1], content_blocks: [{ type: 'file', name: 'clip.mp4' }] } : {}),
  } };
  return html`
    <${Post} post=${post} capabilities=${capabilities} onOpenAttachmentPreview=${setPreview} />
    ${preview && html`<${AttachmentPreviewModal} mediaId=${preview.mediaId} info=${preview.info} onClose=${() => setPreview(null)} />`}
  `;
}

render(html`<${Fixture} />`, document.getElementById('app')!);
