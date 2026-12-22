import { defineTool } from '@earendil-works/pi-durable';
import { Type } from 'typebox';
import { cdpSend, withConnectedTab } from '../../extensions/browser/cdp-browser/cdp.js';
import type { CaptureForeground } from './host-workspace-tools.js';

export type ManagedBrowser = { readonly port: number; readonly identity: object };
const action = Type.Union([Type.Literal('tabs'), Type.Literal('open'), Type.Literal('navigate'), Type.Literal('inspect'), Type.Literal('click'), Type.Literal('screenshot')]);
const text = (value: string) => ({ output: [{ type: 'text' as const, text: value }] });
const tabId = /^[a-zA-Z0-9_-]{1,128}$/;
function browserUrl(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Expected an HTTP(S) URL without credentials');
  return url;
}

/** Operate only on a running Classic-managed browser. Never start, scan for or
 * connect to an arbitrary debugger/profile on behalf of the model. */
export function createHostBrowserTool(options: { capture: CaptureForeground; browser(): ManagedBrowser | null }) {
  return defineTool({ name: 'cdp_browser', description: 'List, open, navigate, inspect, click or screenshot tabs in the running Classic-managed Browser pane. Open the pane first. Target existing tabs by ID.',
    parameters: Type.Object({ action, tab_id: Type.Optional(Type.String({ pattern: tabId.source })), url: Type.Optional(Type.String({ maxLength: 4096 })),
      selector: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })) }, { additionalProperties: false }), callers: ['model'], replay: 'unsafe', executionMode: 'sequential',
    async execute(args, api, context) {
      const source = await options.capture(api, context.abortSignal);
      if (!source.chat.startsWith('web:')) throw Error('Classic Browser requires a web turn');
      const browser = options.browser();
      if (!browser) throw Error('Open the Classic Browser pane first');
      const signal = AbortSignal.any([AbortSignal.timeout(12000), ...(context.abortSignal ? [context.abortSignal] : [])]);
      const check = () => {
        source.check(); signal.throwIfAborted();
        const current = options.browser();
        if (current?.port !== browser.port || current.identity !== browser.identity) throw Error('Classic Browser changed during the operation');
      };
      const request = async (path: string, method: 'GET' | 'PUT') => {
        check(); const response = await fetch(`http://127.0.0.1:${browser.port}${path}`, { method, redirect: 'error', signal });
        check(); if (!response.ok || !response.body) throw Error('Classic Browser did not accept the request');
        const reader = response.body.getReader(), chunks: Uint8Array[] = [];
        let size = 0;
        try {
          for (;;) {
            const item = await reader.read(); check();
            if (item.done) break;
            size += item.value.length;
            if (size > 256 * 1024) throw Error('Classic Browser response is too large');
            chunks.push(item.value);
          }
        } finally { await reader.cancel().catch(() => {}); }
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
      };
      const list = async () => {
        const tabs = await request('/json/list', 'GET'); check();
        if (!Array.isArray(tabs)) throw Error('Classic Browser did not return tabs');
        return tabs.filter(tab => tab?.type === 'page' && typeof tab.id === 'string' && tabId.test(tab.id));
      };
      if (args.action === 'tabs') {
        return text(JSON.stringify((await list()).slice(0, 40)
          .map(({ id, title, url }) => ({ id, title: String(title ?? '').slice(0, 200), url: String(url ?? '').slice(0, 500) }))));
      }
      if (args.action === 'open' || args.action === 'navigate') {
        if (!args.url) throw Error('url is required');
        const url = browserUrl(args.url);
        if (args.action === 'open') {
          const tab = await request(`/json/new?${encodeURIComponent(url.href)}`, 'PUT'); check();
          if (typeof tab?.id !== 'string' || !tabId.test(tab.id)) throw Error('Classic Browser did not confirm opening a tab');
          return text(`Opened tab ${tab.id}.`);
        }
      }
      if (!args.tab_id || !tabId.test(args.tab_id)) throw Error('Exact tab_id required; use tabs first');
      const id = args.tab_id;
      return withConnectedTab(browser.port, undefined, async (ws, tab) => {
        check();
        if (args.action !== 'navigate') browserUrl(tab.url);
        if (args.action === 'navigate') {
          const result = await cdpSend(ws, 'Page.navigate', { url: browserUrl(args.url!).href }, signal);
          check(); if (result?.errorText) throw Error('Classic Browser navigation failed');
          return text(`Navigation accepted for tab ${id}.`);
        }
        if (args.action === 'screenshot') {
          const result = await cdpSend(ws, 'Page.captureScreenshot', { format: 'png' }, signal);
          check();
          if (typeof result?.data !== 'string' || result.data.length > 1024 * 1024 || !/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(result.data)) throw Error('Screenshot unavailable or too large');
          return { output: [{ type: 'image' as const, mimeType: 'image/png', data: result.data }] };
        }
        if (args.action === 'click' && !args.selector) throw Error('selector is required');
        // Fixed page operations only. Never pass model-provided JavaScript to CDP.
        const expression = args.action === 'click'
          ? `(()=>{if(!['http:','https:'].includes(location.protocol))return false;const el=document.querySelector(${JSON.stringify(args.selector)});if(!el||typeof el.click!=='function')return false;el.click();return true})()`
          : `(()=>['http:','https:'].includes(location.protocol)?{title:document.title.slice(0,300),text:document.body?.innerText.slice(0,16000)||''}:null)()`;
        const result = await cdpSend(ws, 'Runtime.evaluate', { expression, returnByValue: true }, signal);
        check();
        if (result?.exceptionDetails) throw Error('Classic Browser page operation failed');
        if (args.action === 'click') return text(result?.result?.value === true ? 'Clicked matching element.' : 'No clickable element matched.');
        if (!result?.result?.value) throw Error('Classic Browser page is unavailable');
        return text(JSON.stringify(result.result.value).slice(0, 19000));
      }, signal, { tabId: id, check, list });
    },
  });
}
