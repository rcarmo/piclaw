import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { CLASSIC_DATA_VIEW_CATALOG as catalog } from '../../../../src/channels/web/a2ui/data-catalog.js';
import { CLASSIC_A2UI_CATALOG as basic } from '../../../../src/channels/web/a2ui/surface.js';
import { CLASSIC_CONTENT_SECURITY_POLICY } from '../../../../src/channels/web/http/security.js';
import { applyA2uiMessages } from '../../../../src/channels/web/a2ui/express.js';

const run = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1' ? test : test.skip;
for (const engine of [chromium, webkit]) run(`${engine.name()}: Classic restores data views and shares the lazy ECharts loader`, async () => {
  const web = new URL('../../../../web/', import.meta.url).pathname;
  const scratch = await mkdtemp(join(tmpdir(), 'a2ui-data-views-'));
  const message = { version:'1.0', createSurface:{ surfaceId:'sample',catalogId:basic,
    components:[{id:'root',component:'Column',children:['table','chart','second']},
      {id:'table',component:'Table','@catalogId':catalog,label:'Runs',data:{'@path':'/table'}},
      {id:'chart',component:'Chart','@catalogId':catalog,label:'By month',data:{'@path':'/chart'}},
      {id:'second',component:'Chart','@catalogId':catalog,label:'Second plot',data:{'@path':'/chart'}}],
    dataModel:{chart:{kind:'area',stacked:true,labels:['Jan','Feb','Mar'],series:[{name:'Reads',values:[1,null,3]},{name:'Writes',values:[2,0,4]}]},
      table:{columns:[{id:'name',label:'Name',type:'text'},{id:'runs',label:'Runs',type:'number'}],order:['beta','alpha'],rows:{alpha:{name:'Alpha',runs:0},beta:{name:'<b>Beta</b>',runs:null}}}},
  } };
  const surface = applyA2uiMessages('sample',[message],undefined,true)!;
  const amended = applyA2uiMessages('sample',[{version:'1.0',updateDataModel:{surfaceId:'sample',path:'/table/rows/alpha/runs',value:13}}],surface)!;
  const wrap = (value: typeof surface, revision: number) => ({ type:'a2ui_surface',owner:'agent',state:'active',fallback_text:'Analysis',surface:value,revision });
  let echartsRequests = 0, rejectLibrary = false;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let server: ReturnType<typeof Bun.serve> | undefined;
  try {
    const entry = join(scratch,'fixture.ts');
    await Bun.write(entry, `import {html,render} from ${JSON.stringify(join(web,'src/vendor/preact-htm.js'))};
      import {A2uiSurface} from ${JSON.stringify(join(web,'src/components/a2ui-surface.ts'))};
      window.draw=(block)=>render(block ? html\`<\${A2uiSurface} block=\${block} source=\${{chat_jid:'web:default',post_id:3,thread_id:2}} />\` : null,document.querySelector('main'));`);
    const build = await Bun.build({entrypoints:[entry],target:'browser',outdir:scratch});
    expect(build.success).toBe(true);
    server = Bun.serve({hostname:'127.0.0.1',port:0,fetch(req) {
      const path = new URL(req.url).pathname;
      if(path==='/') return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><main></main><script type="module" src="/fixture.js"></script>',{headers:{'content-type':'text/html','content-security-policy':CLASSIC_CONTENT_SECURITY_POLICY}});
      if(path==='/style.css') return new Response(Bun.file(join(web,'static/classic/css/content.css')),{headers:{'content-type':'text/css'}});
      if(path==='/fixture.js') return new Response(Bun.file(join(scratch,'fixture.js')),{headers:{'content-type':'application/javascript'}});
      if(path==='/static/common/js/vendor/echarts/echarts.min.js') {
        echartsRequests++;
        return rejectLibrary ? new Response(null,{status:503}) : new Response(Bun.file(join(web,'static/common/js/vendor/echarts/echarts.min.js')),{headers:{'content-type':'application/javascript'}});
      }
      return new Response(null,{status:404});
    }});
    browser = await engine.launch({headless:true});
    const page = await browser.newPage({viewport:{width:390,height:800}});
    const errors: string[] = [];
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(server.url.href);
    await page.waitForFunction(()=>typeof (window as any).draw==='function');
    const draw = (block: unknown) => page.evaluate(block=>(window as any).draw(block),block);
    const tableBlock = applyA2uiMessages('sample',[{...message,createSurface:{...message.createSurface,
      components:[{...message.createSurface.components[1]!,id:'root'}]}}],undefined,true)!;
    await draw(wrap(tableBlock,1));
    await page.getByRole('table',{name:'Runs',exact:true}).waitFor();
    expect(echartsRequests).toBe(0);
    expect(await page.locator('table tbody tr').allTextContents()).toEqual(['<b>Beta</b>—','Alpha0']);
    await draw(wrap(surface,2));
    await page.locator('canvas').nth(1).waitFor();
    expect(echartsRequests).toBe(1);
    await page.locator('.a2ui-data-chart summary').first().click();
    expect(await page.getByRole('table',{name:'By month data'}).getByRole('row').nth(2).textContent()).toBe('Feb—0');
    await draw(wrap(amended,3));
    await page.getByRole('cell',{name:'13',exact:true}).waitFor();
    expect(await page.locator('canvas').count()).toBe(2);
    expect(echartsRequests).toBe(1);
    // A fresh browser document reconstructs the last committed revision, not a patch stream.
    await page.reload();
    await page.waitForFunction(()=>typeof (window as any).draw==='function');
    await draw(wrap(JSON.parse(JSON.stringify(amended)),3));
    await page.getByRole('cell',{name:'13',exact:true}).waitFor();
    await page.locator('canvas').nth(1).waitFor();
    await draw(null);
    expect(await page.locator('canvas').count()).toBe(0);
    expect(errors).toEqual([]);
    const failure = await browser.newPage();
    rejectLibrary = true;
    await failure.goto(server.url.href);
    await failure.waitForFunction(()=>typeof (window as any).draw==='function');
    await failure.evaluate(block=>(window as any).draw(block),wrap(amended,3));
    await failure.getByRole('status').filter({hasText:'Chart unavailable'}).first().waitFor();
    expect(await failure.getByRole('table',{name:'By month data'}).isVisible()).toBe(true);
    expect(await failure.getByRole('cell',{name:'13',exact:true}).isVisible()).toBe(true);
  } finally { await browser?.close(); server?.stop(true); await rm(scratch,{recursive:true,force:true}); }
}, 30000);
