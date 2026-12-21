import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolveProviderModelPricing, PROVIDER_MODEL_PRICING_REFERENCE_TAG } from '../../../../runtime/skills/operator/token-chart/provider-model-pricing-reference.ts';

const dir = import.meta.dir, id = 'gpt-6.3-astra';
const read = (name: string) => Bun.file(`${dir}/${name}`).json();
const manifest = await read('sources/manifest.json');
const sources = new Map<string, string>();
for (const entry of manifest) {
  assert.equal(entry.status,200);
  const bytes = Bun.gunzipSync(await Bun.file(`${dir}/sources/${entry.file}`).bytes());
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, entry.name);
  sources.set(entry.name, new TextDecoder().decode(bytes));
}
assert.equal(manifest.length,7);
assert.equal(sources.size,7);
const text = (name: string) => { const value = sources.get(name); assert(value,name); return value; };
const data = await read('pricing.json');
assert.equal(data.currency,'USD');
assert.equal(data.nativeLongContextAbove,272000);
assert.equal(data.routes.length,7);
assert.equal(new Set(data.routes.map(r=>`${r.provider}/${r.model}`)).size,7);
const dollars = (line: string) => [...line.matchAll(/\$([\d.]+)/g)].map(m=>Number(m[1]));
const native = (v: number[]) => ({input:v[0], output:v[1], cacheRead:v[2], cacheWrite:v[3], cacheWrite12h:v[4]});
const nativeQuote = text('pricing.md').split('\n').filter(l=>l.startsWith(`| ${id} |`)&&dollars(l).length===10).map(dollars);
assert.equal(nativeQuote.length,3);
const prior = (await read('../../2026-12-11/pricing.json')).references[id];
for (const [i,context] of ['short','long'].entries()) {
  const standard = native(nativeQuote[0].slice(i*5));
  assert.deepEqual(standard,{input:prior[context].input,output:prior[context].output,cacheRead:prior[context].cacheRead,cacheWrite:prior[context].cacheWrite30m,cacheWrite12h:prior[context].cacheWrite12h});
  assert.deepEqual(native(nativeQuote[1].slice(i*5)),Object.fromEntries(Object.entries(standard).map(([k,v])=>[k,v*2])));
  assert.deepEqual(native(nativeQuote[2].slice(i*5)),Object.fromEntries(Object.entries(standard).map(([k,v])=>[k,v/2])));
}
for (const detail of ['1,050,000 context window','922,000','128,000','Above 272,000 input tokens','doesn’t support Ultrafast mode']) assert(text('model.md').includes(detail),detail);
const gh = (v: number[]) => ({input:v[0],cacheRead:v[1],cacheWrite:v[2],output:v[3]});
const ghRows = text('copilot.md').split('\n').filter(l=>l.startsWith('| GPT-6.3 Astra |'));
assert.equal(ghRows.length,2);
assert(ghRows[0].includes('≤ 272K')&&ghRows[1].includes('> 272K'));
const { tiers, ...radiusBase } = JSON.parse(text('radius.json')).models.find(m=>m.id===id).cost;
assert.equal(tiers.length,1);
const { inputTokensAbove,...radiusLong } = tiers[0];
assert.equal(inputTokensAbove,272000);
const or = (p: Record<string,string>) => Object.fromEntries(Object.entries({input:'prompt',output:'completion',cacheRead:'input_cache_read',cacheWrite:'input_cache_write'}).map(([k,f])=>[k,Number((Number(p[f])*1e6).toFixed(10))]));
const catalog = JSON.parse(text('router.json')).data;
const codex = text('codex.md').match(/GPT-6\.2 Astra each cost \$([\d.]+) per million input tokens, \$([\d.]+) per million\s+cached input tokens, and \$([\d.]+) per million output tokens/);
assert(codex);
assert(text('codex.md').includes('GPT-6.3 Astra and'));
assert(text('codex.md').includes('Fast uses the Standard rate through December 31, 2026'));
const expected = new Map([
  [`openai/${id}`,{short:native(nativeQuote[0]),long:native(nativeQuote[0].slice(5))}],
  [`openai/${id}-fast`,{short:native(nativeQuote[1]),long:native(nativeQuote[1].slice(5))}],
  [`openai-codex/${id}`,{short:{input:+codex[1],cacheRead:+codex[2],output:+codex[3],cacheWrite:null},long:null}],
  [`github-copilot/${id}`,{short:gh(dollars(ghRows[0])),long:gh(dollars(ghRows[1]))}],
  [`radius/${id}`,{short:radiusBase,long:radiusLong}],
]);
for(const suffix of ['',':batch']) {
  const name=`openai/${id}${suffix}`, p=catalog.find(m=>m.id===name).pricing;
  assert.equal(p.overrides.length,1);
  assert.equal(p.overrides[0].min_prompt_tokens,272000);
  expected.set(`openrouter/${name}`,{short:or(p),long:or(p.overrides[0])});
}
const snapshot = await Bun.file(`${dir}/../../../../runtime/skills/operator/token-chart/pricing-2026-12-21.json`).json();
assert.equal(snapshot.filter(r=>r.model.includes(id)).length,7);
assert.equal(PROVIDER_MODEL_PRICING_REFERENCE_TAG,'2026-12-21');
for (const row of data.routes) {
  const quote = expected.get(`${row.provider}/${row.model}`);
  assert(quote);
  assert.deepEqual(row.short,quote.short);
  assert.deepEqual(row.long,quote.long);
  assert(sources.has(row.source));
  const ref = resolveProviderModelPricing(row.provider,row.model);
  assert(ref);
  assert.deepEqual([ref.inputPerMTok,ref.cacheReadPerMTok,ref.cacheWritePerMTok,ref.outputPerMTok],[quote.short.input,quote.short.cacheRead,quote.short.cacheWrite??nativeQuote[0][3],quote.short.output]);
  if(row.provider==='openai-codex') assert(ref.notes?.includes('native cache-write assumption'));
}
assert.equal(data.azure.rates,null);
assert(!/gpt[-\s]6\.3[-\s]astra/i.test(text('azure.html')));
for (const provider of ['azure-openai','azure-foundry','openrouter']) assert.equal(resolveProviderModelPricing(provider,id),null);
console.log(JSON.stringify({status:'PASS',sourceHashes:sources.size,verifiedEstimatorRows:expected.size,nativeTiers:3,networkUsed:false}));
