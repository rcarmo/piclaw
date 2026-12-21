import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolveProviderModelPricing, PROVIDER_MODEL_PRICING_REFERENCE_TAG } from '../../../runtime/skills/operator/token-chart/provider-model-pricing-reference.ts';

const dir = import.meta.dir;
const read = (name: string) => Bun.file(`${dir}/${name}`).json();
const manifest = await read('sources/manifest.json');
const texts = new Map<string, string>();
for (const entry of manifest) {
  assert.equal(entry.status, 200);
  const bytes = Bun.gunzipSync(await Bun.file(`${dir}/sources/${entry.file}`).bytes());
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, entry.name);
  texts.set(entry.name, new TextDecoder().decode(bytes));
}
assert.equal(manifest.length, 12);
assert.equal(texts.size, 12);
const text = (name: string) => { const s = texts.get(name); assert(s, name); return s; };
const data = await read('pricing.json');
const fields = ['input', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h', 'output'];
const models = ['Claude Opus 5.6', 'Claude Sonnet 5.6'];
const values = (model: string, pricing = text('pricing.md')) => {
  const line = pricing.split('\n').find(s => s.startsWith(`| ${model} |`));
  assert(line, model);
  const [input,w5,w1,read,output] = [...line.matchAll(/\$([\d.]+) \/ MTok/g)].map(m => Number(m[1]));
  return [input,read,w5,w1,output];
};
const eq = (actual: number, expected: number) => assert(Math.abs(actual-expected) < 1e-9, `${actual} != ${expected}`);
const or = JSON.parse(text('router.json')).data;
assert.equal(data.cards.length, 12);
assert.equal(data.maxOutput, 128000);
assert.equal(data.contextWindow, 1000000);
assert.equal(new Set(data.cards.map(r => [r.provider,r.model,r.tier,r.geography].join('/'))).size, 12);
for (const model of models) {
  assert.deepEqual(values(model), values(model.replace('5.6', '5.5')));
  const source = model.includes('Opus') ? 'opus.md' : 'sonnet.md';
  assert(text(source).includes('Context window: 1M tokens · Max output: 128K tokens'));
  const native = values(model);
  const fastRow = text('fast.md').split('\n').find(l => l.startsWith('| Claude Opus 5.6 | $'));
  assert(fastRow?.includes('$8 USD / MTok | $40 USD / MTok'));
  for (const card of data.cards.filter(r=>r.model===model)) {
    let expected = native;
    if (card.provider === 'openrouter') {
      assert.equal(card.tier,'catalogue');
      const q = or.find(m=>m.id===card.apiId);
      assert(q);
      expected = ['prompt','input_cache_read','input_cache_write','input_cache_write_1h','completion'].map(f=>Number(q.pricing[f])*1e6);
    } else {
      const geo = card.geography === 'us-only' ? 1.1 : 1;
      if (card.tier === 'fast') {
        assert.equal(card.provider,'claude-on-google-cloud-anthropic-managed');
        assert.equal(model,models[0]);
      } else {
        assert.equal(card.provider,'anthropic');
        assert(['standard','batch'].includes(card.tier));
      }
      expected = native.map(v=>v*geo*(card.tier==='fast'?2:card.tier==='batch'?.5:1));
    }
    fields.forEach((k,i)=>eq(card.rates[k],expected[i]));
    if (card.tier==='catalogue'||(card.tier==='standard'&&card.geography==='global')) {
      const ref = resolveProviderModelPricing(card.provider,card.apiId);
      assert(ref);
      assert.deepEqual([ref.inputPerMTok,ref.cacheReadPerMTok,ref.cacheWritePerMTok,ref.outputPerMTok],[expected[0],expected[1],expected[2],expected[4]].map(v=>Number(v.toFixed(10))));
      assert(ref.notes?.includes(`1h writes $${Number(expected[3].toFixed(10))}`));
    }
  }
}
assert.equal(PROVIDER_MODEL_PRICING_REFERENCE_TAG,'2026-12-21');
const snapshot = (await Bun.file(`${dir}/../../../runtime/skills/operator/token-chart/pricing-2026-12-21.json`).json()).filter(row => /^claude-(opus|sonnet)-5[-.]6$/.test(row.model.replace(/^anthropic\//, '')));
assert.equal(snapshot.length,4);
for (const family of ['opus','sonnet']) {
  const id = `claude-${family}-5-6`;
  assert(!JSON.parse(text('radius.json')).models.some(m=>m.id===id));
  assert(!text('copilot.md').includes(`Claude ${family==='opus'?'Opus':'Sonnet'} 5.6`));
  for (const provider of ['github-copilot','radius','azure-foundry','amazon-bedrock','google-vertex']) assert.equal(resolveProviderModelPricing(provider,id),null);
  assert.equal(resolveProviderModelPricing('anthropic',`${id}-fast`),null);
}
assert(text('pricing.md').includes('include the full [1M token context window]'));
assert(text('pricing.md').includes('Cache multipliers stack with other pricing modifiers'));
assert(text('pricing.md').includes('1.1x multiplier on all token pricing categories'));
assert(text('holiday.html').includes('January 3, 2027 at 4pm PT'));
assert.equal(data.googleManaged.fast,null);
assert.equal(data.googleManaged.standard,null);
const rows = [];
for (const region of ['us-east-1','eu-west-1']) {
  const source = `bedrock-${region}.json`, feed = JSON.parse(text(source));
  for (const product of Object.values(feed.products) as any[]) {
    if (!models.includes(product.attributes.model)) continue;
    for (const offer of Object.values(feed.terms.OnDemand[product.sku]) as any[]) for (const dim of Object.values(offer.priceDimensions) as any[]) {
      assert.equal(dim.unit,'1M tokens');
      rows.push({region,model:product.attributes.model,sku:product.sku,usage:product.attributes.usagetype,unit:dim.unit,usd:Number(dim.pricePerUnit.USD),effectiveDate:offer.effectiveDate,source});
    }
  }
}
rows.sort((a,b)=>(a.region+a.model+a.usage).localeCompare(b.region+b.model+b.usage));
assert.equal(rows.length,42);
assert.deepEqual(data.bedrock, rows);
const prior = (await Bun.file(`${dir}/../2026-12-11/pricing.json`).json()).references;
for (const s of data.scenarios) {
  assert.equal(Object.keys(s.costUSD).length,5);
  for (const [id,cost] of Object.entries(s.costUSD)) {
    const card = data.cards.find(r=>r.apiId===id&&r.provider==='anthropic'&&r.tier==='standard'&&r.geography==='global');
    const r = card?.rates ?? (id==='claude-fable-5-2' ? {input:8,cacheRead:.2,cacheWrite5m:10,output:40} : prior[id][s.input+s.cacheRead+s.cacheWrite>272000?'long':'short']);
    eq(Number(cost),(s.input*r.input+s.cacheRead*r.cacheRead+s.cacheWrite*(r.cacheWrite5m??r.cacheWrite30m)+s.output*r.output)/1e6);
  }
}
assert.deepEqual(data.scenarios.map(s=>s.costUSD['claude-sonnet-5-6']),[.3,.1315,.526]);
const csv = (rows: unknown[][]) => rows.map(r=>r.map(x=>`"${String(x??'').replaceAll('"','""')}"`).join(',')).join('\n')+'\n';
assert.equal(await Bun.file(`${dir}/rates.csv`).text(),csv([['provider','model','tier','geography',...fields],...data.cards.map(r=>[r.provider,r.model,r.tier,r.geography,...fields.map(f=>r.rates[f])])]));
assert.equal(await Bun.file(`${dir}/bedrock-sampled-rates.csv`).text(),csv([['region','model','sku','usage','unit','usd','effectiveDate'],...rows.map(r=>[r.region,r.model,r.sku,r.usage,r.unit,r.usd,r.effectiveDate])]));
console.log(JSON.stringify({status:'PASS',sourceHashes:texts.size,rateCards:data.cards.length,bedrockSampledSKUs:rows.length,estimatorRows:snapshot.length,scenarios:data.scenarios.length,networkUsed:false}));
