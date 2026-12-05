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
for (const engine of [chromium, webkit]) run(`${engine.name()}: Classic restores data views, shares ECharts and preserves stacked bars on hover`, async () => {
  const web = new URL('../../../../web/', import.meta.url).pathname;
  const scratch = await mkdtemp(join(tmpdir(), 'a2ui-data-views-'));
  const message = { version:'1.0', createSurface:{ surfaceId:'sample',catalogId:basic,
    components:[{id:'root',component:'Column',children:['table','chart','views']},
      {id:'table',component:'Table','@catalogId':catalog,label:'Runs',data:{'@path':'/table'}},
      {id:'chart',component:'Chart','@catalogId':catalog,label:'By month',data:{'@path':'/chart'}},
      {id:'views',component:'Tabs',tabs:[{title:'Errors',child:'errors'},{title:'Latency',child:'latency'}]},
      {id:'errors',component:'Chart','@catalogId':catalog,label:'Errors by class',data:{'@path':'/errors'}},
      {id:'latency',component:'Chart','@catalogId':catalog,label:'Latency by window',data:{'@path':'/latency'}}],
    dataModel:{chart:{kind:'area',stacked:true,labels:['Jan','Feb','Mar'],series:[{name:'Reads',values:[1,null,3]},{name:'Writes',values:[2,0,4]}]},
      errors:{kind:'bar',stacked:true,xLabel:'Window start (UTC)',yLabel:'Errors',labels:['00:00','04:00','08:00','12:00','16:00','20:00'],series:[
        {name:'Timeout',values:[1,2,3,7,5,2]},{name:'Dependency',values:[1,1,3,6,5,2]},{name:'Other',values:[1,1,2,4,3,1]}]},
      latency:{kind:'line',xLabel:'Window start (UTC)',yLabel:'Milliseconds',labels:['00:00','04:00','08:00','12:00','16:00','20:00'],series:[{name:'p95',values:[122,131,168,211,188,145]}]},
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
    const page = await browser.newPage({viewport:{width:786,height:1100},deviceScaleFactor:5/3});
    const errors: string[] = [];
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(server.url.href);
    await page.waitForFunction(()=>typeof (window as any).draw==='function');
    await page.evaluate(() => {
      document.body.style.cssText = 'background:#322919;--chart-1:#ffa500;--chart-2:#29b768;--chart-3:#f2b223;--text-primary:#ded9cd;--border-color:#524b3d';
    });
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
    const plot = (label: string) => page.locator('figure').filter({has:page.getByText(label,{exact:true})}).locator('.a2ui-data-plot');
    const bar = plot('Errors by class');
    const readStackPixels = () => bar.evaluate(node => {
      const chart = (window as any).echarts.getInstanceByDom(node);
      const ctx = node.querySelector('canvas')!.getContext('2d')!;
      const dpr = chart.getDevicePixelRatio();
      return [4,10,15].map(value => {
        const [x,y] = chart.convertToPixel({ xAxisIndex:0, yAxisIndex:0 }, [3,value]);
        // Sample inside each segment but off the axis pointer, opposite the tooltip.
        return Array.from(ctx.getImageData(Math.round((x-10)*dpr),Math.round(y*dpr),1,1).data);
      });
    });
    const hoverValue = async (label: string, point: [number,number], expectedText: string[]) => {
      const target = plot(label);
      await target.locator('canvas').first().waitFor();
      await target.scrollIntoViewIfNeeded();
      const pointer = await target.evaluate((node,point) => {
        const chart = (window as any).echarts.getInstanceByDom(node);
        const [x,y] = chart.convertToPixel({ xAxisIndex:0, yAxisIndex:0 }, point);
        const rect = node.getBoundingClientRect();
        return { x:rect.left+x, y:rect.top+y };
      },point);
      await page.mouse.move(pointer.x,pointer.y);
      await page.waitForFunction(({label,expectedText}) => {
        const figure = Array.from(document.querySelectorAll('.a2ui-data-chart')).find(node => node.querySelector('figcaption')?.textContent === label);
        const chart = (window as any).echarts.getInstanceByDom(figure?.querySelector('.a2ui-data-plot'));
        const text = chart?.getZr().storage.getDisplayList().map((el: any) => el.style?.text);
        return expectedText.every(value => text?.includes(value));
      },{label,expectedText},{timeout:5000});
      await target.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    const stack = await readStackPixels();
    expect(stack).toEqual([[255,165,0,255],[41,183,104,255],[242,178,35,255]]);
    await hoverValue('Errors by class',[3,10],['Timeout','7','Dependency','6','Other','4']);
    expect(await readStackPixels()).toEqual(stack);
    await page.getByRole('tab',{name:'Latency'}).click();
    await hoverValue('Latency by window',[3,185],['p95','211']);
    await page.getByRole('tab',{name:'Errors'}).click();
    await hoverValue('Errors by class',[3,10],['Timeout','7','Dependency','6','Other','4']);
    expect(await readStackPixels()).toEqual(stack);
    await hoverValue('By month',[1,2],['Reads','Writes','0']);
    await page.locator('.a2ui-data-chart summary').first().click();
    expect(await page.getByRole('table',{name:'By month data'}).getByRole('row').nth(2).textContent()).toBe('Feb—0');
    await draw(wrap(amended,3));
    await page.getByRole('cell',{name:'13',exact:true}).waitFor();
    expect(await page.locator('canvas').count()).toBe(2);
    expect(echartsRequests).toBe(1);
    // A fresh, narrow viewport reconstructs the last committed revision, not a patch stream.
    await page.setViewportSize({width:390,height:800});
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
