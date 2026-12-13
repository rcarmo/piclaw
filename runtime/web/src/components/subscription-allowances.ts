import { html, useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact-htm.js';
import { createVisibleInterval } from '../ui/visible-interval.js';
import { estimatedTimeToHitLimitSeconds, selectPacingWindow, usageWindowTiming } from '../../../src/agent-pool/subscription-allowances/usage-window.js';
import type { AllowanceAccount, AllowanceProvider } from '../../../src/agent-pool/subscription-allowances/index.js';
import type { ReportedAllowance, SubscriptionUsage } from '../../../src/agent-pool/subscription-allowances/subscription-usage.js';

type Window = SubscriptionUsage['windows'][number];
type Fact = [string, string];
const providers = {
  'github-copilot': ['GitHub Copilot', 'Subscription'],
  'openai-codex': ['ChatGPT / Codex', 'Subscription'],
  anthropic: ['Anthropic', 'Subscription OAuth'],
  xai: ['xAI', 'Subscription OAuth'],
  radius: ['Radius', 'Prepaid credits'],
  'opencode-go': ['OpenCode Go', 'Subscription API key'],
} satisfies Record<AllowanceProvider, [string, string]>;

export const GENERIC_ALLOWANCE_GAUGE = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 15v-3m4 3V9m4 6v-5"/></svg>`;
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const percent = (n: number) => `${number.format(n)}%`;
const money = (currency: string, value: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value);
const timestamp = (at: string) => date.format(Date.parse(at));

function duration(seconds: number) {
  if (seconds < 60) return '<1m';
  const minutes = Math.floor(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  return days ? `${days}d${hours ? ` ${hours}h` : ''}` : hours ? `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
}

function windowText(window: Window) {
  const seconds = window.durationSeconds;
  const length = seconds === null ? '' : seconds % 86400 === 0 ? `${seconds / 86400}d` : seconds % 3600 === 0 ? `${seconds / 3600}h` : duration(seconds);
  const short = window.limitName === 'AI credits' ? 'AI' : length || window.limitName.slice(0, 2);
  return { short, label: `${window.limitName}${length ? ` · ${length}${window.periodBasis ? ' (estimated)' : ''}` : ''}` };
}

function windowView(window: Window, now: number) {
  const timing = usageWindowTiming(window, new Date(now));
  const elapsed = timing.elapsedPercent;
  const diff = timing.paceDifferenceSeconds;
  const reset = window.resetsAt === null ? null : Date.parse(window.resetsAt) - now;
  const estimate = estimatedTimeToHitLimitSeconds({ reported: window, timing });
  const resetText = reset === null ? 'Reset not reported' : reset <= 0 ? 'Reset due' : `Resets in ${duration(reset / 1000)}`;
  const elapsedText = elapsed === null ? 'Elapsed not reported' : `${percent(elapsed)} elapsed${window.periodBasis ? ' (est.)' : ''}`;
  const pace = diff === null ? 'Pace unavailable' : Math.abs(diff) < 60 ? 'On pace' : `${duration(Math.abs(diff))} ${diff > 0 ? 'ahead of' : 'behind'} pace`;
  const forecast = timing.state !== 'active' ? 'Exhaustion estimate unavailable' : window.limitReached || window.usedPercent >= 100 ? 'Limit reached' : Number.isFinite(estimate) ? `Est. runs out in ${duration(estimate)}` : 'Not before reset';
  const { short, label } = windowText(window);
  const used = clamp(window.usedPercent);
  const reference = clamp(elapsed ?? used);
  const style = {
    '--allow-shared-end': `${Math.min(used, reference)}%`, '--allow-gap-end': `${Math.max(used, reference)}%`,
    '--allow-elapsed': `${reference}%`, '--allow-gap': used > reference ? 'var(--allow-ahead)' : 'var(--allow-behind)',
  };
  const tooltip = `${label}: ${percent(window.usedPercent)} used; ${elapsedText}\n${resetText}${window.resetsAt ? ` (${timestamp(window.resetsAt)})` : ''}\n${pace} · ${forecast}`;
  return { short, label, style, elapsed, diff, resetText, elapsedText, pace, forecast, tooltip };
}

export function activeAllowanceProvider(model: string | null): AllowanceProvider | null {
  const provider = model?.split('/', 1)[0];
  return provider && Object.hasOwn(providers, provider) ? provider as AllowanceProvider : null;
}

/** Feature buckets only apply to the model that draws on them; a code review is not an ordinary Codex turn. */
export function selectActiveAllowance(account: AllowanceAccount | undefined, model: string | null, now: number): Window | undefined {
  const provider = activeAllowanceProvider(model);
  if (provider !== account?.provider) return undefined;
  const modelId = model?.slice(model.indexOf('/') + 1).toLowerCase().replace(/[^a-z0-9]+/g, '_') ?? '';
  const matches = (window: Window) => {
    const feature = window.meteredFeature?.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const name = window.limitName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return !feature || provider === 'github-copilot' || feature === 'credits' || `_${modelId}_`.includes(`_${feature}_`) || `_${modelId}_`.includes(`_${name}_`);
  };
  const eligible = (account?.usage?.windows ?? []).filter(matches).map((reported) => ({ reported, timing: usageWindowTiming(reported, new Date(now)) }));
  const freshest = eligible.filter(({ reported, timing }) => timing.state !== 'not-started' && (!reported.resetsAt || Date.parse(reported.resetsAt) > now));
  const exhausted = freshest.find(({ reported }) => reported.limitReached || reported.usedPercent >= 100);
  return exhausted?.reported ?? selectPacingWindow(freshest)?.reported
    ?? freshest.reduce<Window | undefined>((top, { reported }) => !top || reported.usedPercent > top.usedPercent ? reported : top, undefined);
}

function Ring({ view, icon = false }: { view: ReturnType<typeof windowView>; icon?: boolean }) {
  return html`<span class=${`allowance-ring${icon ? ' allowance-icon-ring' : ''}`} role=${icon ? undefined : 'img'}
    aria-hidden=${icon ? 'true' : undefined} aria-label=${icon ? undefined : view.tooltip} title=${icon ? undefined : view.tooltip}
    style=${view.style}>${view.short}</span>`;
}

export function allowanceIcon(account: AllowanceAccount | undefined, model: string | null, now: number) {
  const window = selectActiveAllowance(account, model, now);
  const balance = account?.usage?.balance;
  const detail = window ? windowView(window, now) : null;
  const text = detail ? `${providers[account!.provider][0]} — ${detail.tooltip}`
    : balance && account ? `${providers[account.provider][0]} — ${money(balance.currency, balance.available)} available; no percentage gauge reported`
    : account?.error ?? 'No allowance gauge for the active session';
  const checked = account?.usage?.checkedAt;
  const fresh = checked && (account?.stale ? `Stale · last checked ${timestamp(checked)}` : `Checked ${timestamp(checked)}`);
  return { graphic: detail ? html`<${Ring} view=${detail} icon=${true} />` : GENERIC_ALLOWANCE_GAUGE,
    text: `${text}${fresh ? `\n${fresh}` : ''}` };
}

function facts(entries: Fact[]) {
  return entries.length ? html`<dl class="allowance-facts">${entries.map(([key, value]) => html`<dt>${key}</dt><dd>${value}</dd>`)}</dl>` : null;
}

function quotaFacts(quota: ReportedAllowance): Fact[] {
  const entries: Fact[] = [];
  if (quota.unlimited) entries.push(['Allowance', 'Unlimited']);
  else if (quota.remaining !== null || (quota.entitlement !== null && quota.entitlement > 0)) {
    const count = quota.remaining === null ? 'Not reported' : number.format(quota.remaining);
    const total = quota.entitlement === null || quota.entitlement <= 0 ? '' : ` of ${number.format(quota.entitlement)}`;
    entries.push(['Remaining', `${count}${total}${quota.unit === 'unknown' ? '' : ` ${quota.unit}`}`]);
  } else if (quota.remainingPercent === null) entries.push(['Usage', 'Not reported']);
  if (quota.remainingPercent !== null) entries.push(['Remaining %', `${percent(quota.remainingPercent)}${quota.remainingPercentSource === 'quantity-estimate' ? ' (derived)' : ''}`]);
  if (quota.creditsUsed !== null) entries.push(['Credits used this period', number.format(quota.creditsUsed)]);
  if (quota.overagePermitted !== null || quota.overageCount !== null) {
    entries.push(['Overage', [quota.overagePermitted === null ? null : quota.overagePermitted ? 'Permitted' : 'Not permitted', quota.overageCount === null ? null : number.format(quota.overageCount)].filter(Boolean).join(' · ')]);
  }
  return entries;
}

function WindowDetail({ window, now, allowance }: { window: Window; now: number; allowance?: ReportedAllowance }) {
  const detail = windowView(window, now);
  return html`<div class="allowance-window">
    <div class="allowance-window-title"><b>${detail.label}</b><span>${percent(window.usedPercent)} used</span></div>
    <div class="allowance-bar" role="img" aria-label=${detail.tooltip} style=${detail.style}>${detail.elapsed !== null && html`<i aria-hidden="true"></i>`}</div>
    <div class="allowance-parts">
      <span>${detail.elapsedText}</span><span title=${window.resetsAt ? timestamp(window.resetsAt) : undefined}>${detail.resetText}</span>
      <span class=${detail.diff === null || Math.abs(detail.diff) < 60 ? '' : detail.diff > 0 ? 'allowance-ahead' : 'allowance-behind'} title="Distance from an even spending schedule, not time left">${detail.pace}</span>
      <span title="Forecast at the average rate so far, ending at reset">${detail.forecast}</span>
    </div>
    ${allowance && facts(quotaFacts(allowance))}
  </div>`;
}

function Account({ account, activeChatJid, now }: { account: AllowanceAccount; activeChatJid: string | null; now: number }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  // Reopen on session changes, including when both sessions use the same provider.
  // Keep native disclosure state untouched on refreshes and clock ticks.
  useLayoutEffect(() => {
    if (activeChatJid !== null && disclosure.current) disclosure.current.open = true;
  }, [activeChatJid]);
  const [name, subtitle] = providers[account.provider];
  const { usage } = account;
  const windows = usage?.windows ?? [];
  const shown = windows.filter(window => window.usedPercent > 0 || !window.meteredFeature || window.limitReached);
  if (!shown.length && windows[0]) shown.push(windows[0]);
  const unused = windows.filter(window => !shown.includes(window));
  const other = usage?.allowances?.filter(entry => !windows.some(window => window.meteredFeature === entry.quotaId)) ?? [];
  const info: Fact[] = usage?.details?.map(({ label, value }) => [label, value]) ?? [];
  const balance = usage?.balance;
  if (usage?.credits?.unlimited) info.push(['Credit balance', 'Unlimited']);
  else if (usage?.credits?.balance != null) info.push(['Credit balance', usage.credits.balance]);
  if (usage?.resets) info.push(['Available resets', number.format(usage.resets.available)]);
  if (balance) info.push(['Available credit', money(balance.currency, balance.available)]);
  if (balance && balance.monthSpend !== null) info.push(['Spent this month', money(balance.currency, balance.monthSpend)]);
  if (usage?.limitReached) info.push(['Account status', 'Limit reached']);
  const quotaFor = (window: Window) => usage?.allowances?.find(entry => entry.quotaId === window.meteredFeature);
  return html`<details class="allowance-account" ref=${disclosure} open=${activeChatJid !== null}>
    <summary><span class="allowance-name">${name} <small>· ${usage?.plan || subtitle}</small></span>
      <span class="allowance-indicators">${shown.slice(0, 3).map(window => html`<${Ring} view=${windowView(window, now)} />`)}
      ${shown.length > 3 && html`<small>+${shown.length - 3}</small>`}
      ${!shown.length && balance && html`<small>${money(balance.currency, balance.available)} left</small>`}
      ${account.error && html`<small>${account.stale ? 'Stale' : 'Unavailable'}</small>`}</span>
    </summary>
    <div class="allowance-account-body">
      ${usage && html`<small>${account.stale ? 'Last checked' : 'Checked'} ${timestamp(usage.checkedAt)}</small>`}
      ${account.error && html`<p>${account.error}</p>`}
      ${shown.map(window => html`<${WindowDetail} window=${window} now=${now} allowance=${quotaFor(window)} />`)}
      ${facts(info)}
      ${unused.length > 0 && html`<details><summary>Unused limits (${unused.length})</summary>${unused.map(window => html`<${WindowDetail} window=${window} now=${now} allowance=${quotaFor(window)} />`)}</details>`}
      ${other.length > 0 && html`<details><summary>Other reported allowances</summary>${other.map(quota => html`<div class="allowance-window"><b>${quota.label}</b>${facts(quotaFacts(quota))}${quota.resetsAt && html`<small>Reset: ${timestamp(quota.resetsAt)}</small>`}</div>`)}</details>`}
      ${usage && !windows.length && !info.length && !other.length && html`<p>No metered allowance reported.</p>`}
    </div>
  </details>`;
}

export function useSubscriptionAllowances(panelVisible: boolean, model: string | null) {
  const provider = activeAllowanceProvider(model);
  const scope = panelVisible ? 'all' : provider;
  const [state, setState] = useState<{ accounts: AllowanceAccount[]; error: boolean; denied: boolean }>({ accounts: [], error: false, denied: false });
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [manual, setManual] = useState(0);
  const usedManual = useRef(0);
  useEffect(() => {
    if (!scope || state.denied) return;
    let controller: AbortController | null = null;
    const load = (refresh = false) => {
      if (controller || document.visibilityState === 'hidden') return;
      const request = new AbortController();
      controller = request;
      const params = new URLSearchParams();
      if (scope !== 'all') params.set('provider', scope);
      if (refresh) params.set('refresh', '1');
      setLoading(true);
      void (async () => {
        try {
          const response = await fetch(`/agent/subscription-allowances?${params}`, {
            credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
          });
          if (request.signal.aborted) return;
          if (response.status === 401 || response.status === 403 || response.status === 404) {
            setState({ accounts: [], error: false, denied: true });
            return;
          }
          if (!response.ok) throw new Error('Allowances unavailable');
          const { accounts } = await response.json() as { accounts: AllowanceAccount[] };
          if (!request.signal.aborted) setState(prior => ({ accounts: scope === 'all' ? accounts : prior.accounts.filter(account => account.provider !== scope).concat(accounts), error: false, denied: false }));
        } catch {
          if (!request.signal.aborted) setState(prior => ({ ...prior, error: true, accounts: prior.accounts.map(account => account.usage ? { ...account, stale: true } : account) }));
        } finally {
          controller = null;
          if (!request.signal.aborted) { setLoading(false); setNow(Date.now()); }
        }
      })();
    };
    load(manual !== usedManual.current);
    usedManual.current = manual;
    const stopReading = createVisibleInterval(load, 60_000);
    const stopClock = createVisibleInterval(() => setNow(Date.now()), 15_000);
    return () => { controller?.abort(); stopReading(); stopClock(); setLoading(false); };
  }, [scope, manual, state.denied]);
  return { ...state, loading, now, refresh: () => setManual(value => value + 1), active: state.accounts.find(account => account.provider === provider) };
}

export function SubscriptionAllowances({ state, chatJid }: { state: ReturnType<typeof useSubscriptionAllowances>; chatJid: string }) {
  const active = state.active;
  const accounts = active ? [active, ...state.accounts.filter(account => account.provider !== active.provider)] : state.accounts;
  const stack = useRef<HTMLDivElement>(null);
  const activeProvider = active?.provider;
  useLayoutEffect(() => {
    if (activeProvider && stack.current) stack.current.scrollTop = 0;
  }, [activeProvider, chatJid]);
  return html`<section class="allowances-panel" id="workbench-allowances" aria-labelledby="workbench-allowances-title">
    <header class="allowances-header"><h2 id="workbench-allowances-title">Allowances</h2>
      <div class="allowances-actions"><small role="status">${state.loading ? 'Checking…' : state.error ? 'Unavailable' : ''}</small>
        <button type="button" class="sessions-sidebar-tool" title="Refresh allowances" aria-label="Refresh allowances" disabled=${state.loading} onClick=${state.refresh}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" /></svg>
        </button>
      </div>
    </header>
    <div class="allowances-stack" ref=${stack} tabindex="0" aria-label="Account allowances" aria-busy=${state.loading ? 'true' : 'false'}>
      ${accounts.map(account => html`<${Account} key=${account.provider} account=${account} activeChatJid=${account.provider === activeProvider ? chatJid : null} now=${state.now} />`)}
      ${!accounts.length && html`<p>${state.loading ? 'Checking connected accounts…' : state.error ? 'Could not check allowances.' : 'No supported accounts connected.'}</p>`}
    </div>
    <div class="allowances-legend">Coloured gap: <span class="allowance-ahead">ahead of pace</span> · <span class="allowance-behind">behind pace</span></div>
  </section>`;
}
