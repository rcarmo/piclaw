import { html, render } from '../../../web/src/vendor/preact-htm.js';
import { Post } from '../../../web/src/components/post.js';

// The response is produced by a real native SDK turn in the parent fixture.
const { thread } = await fetch('/fixture-timeline').then(response => response.json());
render(html`<${Post} post=${thread[0]} />`, document.getElementById('app')!);
