import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const dir=import.meta.dir,data=await Bun.file(`${dir}/pricing.json`).json();
const manifest=await Bun.file(`${dir}/sources/manifest.json`).json(),texts=new Map<string,string>();
assert.equal(manifest.length,10);assert.equal(new Set(manifest.map(s=>s.name)).size,10);
for(const source of manifest){
  assert.equal(source.status,200);assert.match(source.url,/^https:\/\/(openai\.com|developers\.openai\.com|docs\.github\.com)\//);
  assert.equal(source.retrievedAt.slice(0,10),'2026-12-11');
  const bytes=Bun.gunzipSync(await Bun.file(`${dir}/sources/${source.file}`).bytes());
  assert.equal(createHash('sha256').update(bytes).digest('hex'),source.sha256,source.file);
  texts.set(source.name,new TextDecoder().decode(bytes));
}
const text=(name:string)=>{const t=texts.get(name);assert(t,name);return t;};
const includes=(name:string,value:string)=>assert(text(name).includes(value),`${name}: ${value}`);
const near=(a:number,b:number)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const fields=['input','output','cacheRead','cacheWrite30m','cacheWrite12h'];
function quote(heading:string,model:string){
  const start=text('pricing').indexOf(`### ${heading} pricing data\n`);assert(start>=0,heading);
  const row=text('pricing').slice(start).split(/\n### /)[0].split('\n').find(l=>l.startsWith(`| ${model} |`));assert(row,`${heading}/${model}`);
  const cells=row.split('|').slice(2,-1);assert.equal(cells.length,10);
  const values=cells.map(c=>{assert.match(c,/^\s*\$[\d.]+\s*$/);return Number(c.trim().slice(1));});
  return Object.fromEntries(['short','long'].map((context,i)=>[context,Object.fromEntries(fields.map((f,j)=>[f,values[i*5+j]]))]));
}
assert.equal(data.documentationOnly,true);assert.equal(data.currency,'USD');assert.equal(data.unit,'per million tokens');
const base=quote('Standard','gpt-6.3-astra');
assert.deepEqual(base.short,{input:8,output:40,cacheRead:.4,cacheWrite30m:10,cacheWrite12h:20});
assert.deepEqual(base.long,{input:16,output:60,cacheRead:.8,cacheWrite30m:20,cacheWrite12h:40});
assert.equal(data.model.id,'gpt-6.3-astra');assert.equal(data.model.contextWindow,1050000);assert.equal(data.model.maxInputTokens,922000);assert.equal(data.model.maxOutputTokens,128000);
includes('model','1,050,000 context window');includes('model','Maximum input tokens: 922,000');includes('model','128,000 max output tokens');
for(const s of ['Input | $8','Cached input | $0.4','Cache writes | $10','Output | $40'])includes('model',s);
includes('model','A 12-hour cache write costs $20');includes('model','Above 272,000 input tokens, long-context rates apply to the entire request');
assert.equal(data.contextPricing.thresholdInputTokens,272000);assert.equal(data.contextPricing.longAppliesToWholeRequest,true);
assert.equal(data.contextPricing.inputReadWriteMultiplier,2);assert.equal(data.contextPricing.outputMultiplier,1.5);
const tierAt=(prompt:number)=>prompt>data.contextPricing.thresholdInputTokens?'long':'short';assert.equal(tierAt(272000),'short');assert.equal(tierAt(272001),'long');
for(const f of fields)near(base.long[f],base.short[f]*(f==='output'?1.5:2));
const tiers={standard:['Standard',1],fast:['Fast',2],batch:['Batch',.5],'background-2h':['Standard',.7],'background-8h':['Standard',.6]}as const;
const geos={global:1,regional:1.1,fedramp:1.1,'regional-and-fedramp':1.1,'private-inference':1.4};
assert.equal(data.nativeRates.length,18);assert.equal(new Set(data.nativeRates.map(r=>`${r.tier}/${r.context}/${r.geography}`)).size,18);
for(const row of data.nativeRates){
  assert.equal(row.provider,'openai');assert.equal(row.model,'gpt-6.3-astra');assert(row.tier in tiers);assert(row.geography in geos);assert(['short','long'].includes(row.context));
  if(row.geography!=='global')assert.equal(row.tier,'standard');
  const [heading,multiplier]=tiers[row.tier],q=quote(heading,row.model)[row.context];
  for(const field of fields){near(row.rates[field],base[row.context][field]*multiplier*geos[row.geography]);if(!row.tier.startsWith('background'))near(row.rates[field],q[field]*geos[row.geography]);}
}
includes('pricing','30% below Standard for the 2‑hour completion window');includes('pricing','40% below Standard for the 8‑hour completion window');
includes('background','Discounted windows require Standard processing');includes('background','Leave `stream` unset or');includes('background','Standard requests outside the discounted completion windows can’t reuse prompt');
includes('pricing','the total premium is 10% when both apply');includes('pricing','Private Inference adds 40% to standard token rates');
assert.equal(data.model.ultrafastSupported,false);assert.equal(data.model.flexSupported,false);includes('model','doesn’t support Ultrafast mode');includes('pricing','These models don’t support Flex processing');
assert.deepEqual(data.model.reasoningEfforts,['low','medium','high','xhigh','max']);includes('model','`low`, `medium`, `high`, `xhigh`, or `max`');
includes('persistent','"24h"`, the only supported value');includes('persistent','Include the hosted `clock` tool');includes('persistent','Persistent reasoning can increase token usage and cost');
assert.equal(Object.keys(data.references).length,6);for(const [id,r]of Object.entries(data.references))assert.deepEqual(r,quote('Standard',id));
assert.deepEqual(data.references['gpt-6.3-astra'],data.references['gpt-6.2-astra']);
assert.equal(data.comparisons.length,10);assert.equal(new Set(data.comparisons.map(c=>`${c.reference}/${c.context}`)).size,10);
for(const c of data.comparisons){assert.equal(c.provider,'openai');assert.equal(c.candidate,'gpt-6.3-astra');for(const f of fields)near(c.deltaPercent[f],(base[c.context][f]/data.references[c.reference][c.context][f]-1)*100);}
assert.equal(data.examples.length,3);
for(const e of data.examples){
  assert.equal(e.prompt,e.input+e.cacheRead+e.cacheWrite);assert.equal(e.context,tierAt(e.prompt));assert.equal(Object.keys(e.costUSD).length,6);
  for(const [id,value]of Object.entries(e.costUSD)){const r=data.references[id][e.context];near(Number(value),(e.input*r.input+e.output*r.output+e.cacheRead*r.cacheRead+e.cacheWrite*r.cacheWrite30m)/1e6);}
}
assert.deepEqual(data.examples.map(e=>e.costUSD['gpt-6.3-astra']),[1.2,.526,3.408]);
assert.equal(data.maiReferences.length,4);
for(const row of data.maiReferences){
  assert.equal(row.provider,'github-copilot');assert.equal(row.cacheWrite,null);assert.equal(row.transitionDate,'2027-05-17');
  const paragraph=text('copilot').split('\n').find(l=>l.startsWith(row.model==='MAI Code 2'?'[^mai-code-2-promo]:':'[^mai-code-2-flash-promo]:'));assert(paragraph);
  const amounts=[...paragraph.matchAll(/\$([\d.]+)/g)].map(m=>Number(m[1]));assert.equal(amounts.length,6);
  assert.deepEqual([row.input,row.cacheRead,row.output],amounts.slice(row.phase==='promotion'?0:3,row.phase==='promotion'?3:6));
  for(const f of ['input','cacheRead','output'])near(row.candidateToAstraRatio[f],row[f]/base.short[f]);
}
assert.equal(data.providerQuotes['openai-codex'].input,8);assert.equal(data.providerQuotes['openai-codex'].cacheRead,.4);assert.equal(data.providerQuotes['openai-codex'].output,40);assert.equal(data.providerQuotes['openai-codex'].cacheWrite,null);
includes('codex','GPT-6.3 Astra and');includes('codex','each cost $8 per million input tokens, $0.40 per million');includes('codex','cached input tokens, and $40 per million output tokens');
for(const id of ['github-copilot','openrouter','azure']){assert.equal(data.providerQuotes[id].quoted,false);assert.equal(data.providerQuotes[id].rates,null);}
assert(!/GPT-6\.3 Astra/i.test(text('copilot')));
assert.equal(data.audio.contextTokensPerMinuteApprox,600);assert.equal(data.audio.billedInputTokensPerSecond,20);assert.equal(data.audio.billedInputTokensPerMinute,1200);assert.equal(data.audio.multiplierAlreadyIncluded,true);
includes('audio','**1,200 input tokens per minute**');includes('audio','already includes the 2× audio multiplier');
near(data.audio.standardUncachedShortUSDPerMinute,1200*base.short.input/1e6);near(data.audio.standardUncachedLongUSDPerMinute,1200*base.long.input/1e6);
assert.equal(data.audio.additionalVideoReadFeeUSD,0);includes('video',"There's no separate");includes('video','count both reads');
assert.equal(data.availability.plusProBusinessUsageIncrease,3);includes('announcement-markdown','usage by 3x compared to GPT-6.2 Astra for ChatGPT Plus, Pro, and Business');
assert.equal(data.codexBusinessFastPromotion.validThrough,'2026-12-31');assert.equal(data.codexBusinessFastPromotion.multiplier,1);includes('codex','On ChatGPT Business, Fast uses the Standard rate through December 31, 2026');
const csvRows=async(name:string)=>(await Bun.file(`${dir}/${name}`).text()).trim().split('\n').slice(1).map(l=>[...l.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map(m=>m[1].replaceAll('""','"')));
const rates=await csvRows('rates.csv');assert.equal(rates.length,18);for(const cells of rates){const r=data.nativeRates.find(r=>r.tier===cells[2]&&r.context===cells[3]&&r.geography===cells[4]);assert(r);assert.deepEqual(cells,[r.provider,r.model,r.tier,r.context,r.geography,...fields.map(f=>r.rates[f])].map(String));}
const comparisons=await csvRows('comparisons.csv');assert.equal(comparisons.length,10);for(const cells of comparisons){const r=data.comparisons.find(r=>r.reference===cells[1]&&r.context===cells[3]);assert(r);assert.deepEqual(cells,[r.candidate,r.reference,r.provider,r.context,...fields.map(f=>r.deltaPercent[f])].map(String));}
const report=await Bun.file(`${dir}/README.md`).text();for(const fragment of ['$0.0096/minute','$0.0192/minute','$0.5260','$3.4080','neither Ultrafast nor Flex','CI is intentionally skipped'])assert(report.includes(fragment),fragment);
console.log(JSON.stringify({status:'PASS',sourceHashes:manifest.length,nativeCards:data.nativeRates.length,comparisons:data.comparisons.length,examples:data.examples.length,maiQuotes:data.maiReferences.length,documentationOnly:true,networkUsed:false}));
