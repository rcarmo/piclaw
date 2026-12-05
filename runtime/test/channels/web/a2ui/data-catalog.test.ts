import '../../../helpers.ts';
import { expect, test } from 'bun:test';
import { getDb, getMessageByRowId, initDatabase, storeMessage } from '../../../../src/db.js';
import { CLASSIC_DATA_VIEW_CATALOG as DATA, readA2uiChartData, readA2uiTableData } from '../../../../src/channels/web/a2ui/data-catalog.js';
import { CLASSIC_A2UI_CATALOG as BASIC } from '../../../../src/channels/web/a2ui/surface.js';
import { applyA2uiMessages, compileA2uiExpress } from '../../../../src/channels/web/a2ui/express.js';
import { publishAgentA2ui } from '../../../../src/channels/web/a2ui/publish.js';
import { hasA2uiRendererOffer, storeA2uiInputMetadata } from '../../../../src/channels/web/a2ui/input-metadata.js';
import { negotiateClassicA2ui } from '../../../../src/channels/web/a2ui/capabilities.js';
import { validateA2uiDraftEdits } from '../../../../src/channels/web/a2ui/action.js';

const chart = { kind: 'area', labels: ['December', 'January', 'February'], series: [
  { name: 'Reads', values: [1, null, 3] }, { name: 'Writes', values: [2, 0, 4] },
], stacked: true, xLabel: 'Month', yLabel: 'Runs' };
const table = { columns: [{ id: 'name', label: 'Name', type: 'text' }, { id: 'runs', label: 'Runs', type: 'number' }],
  order: ['beta', 'alpha'], rows: { alpha: { name: 'Alpha', runs: 0 }, beta: { name: '<b>Beta</b>', runs: null } } };
const create = () => [{ version: '1.0', createSurface: { surfaceId: 'draft', catalogId: BASIC,
  dataModel: { chart, table }, components: [{ id: 'root', component: 'Column', children: ['chart', 'table'] },
    { id: 'chart', component: 'Chart', '@catalogId': DATA, label: 'Runs by month', data: { '@path': '/chart' } },
    { id: 'table', component: 'Table', '@catalogId': DATA, label: 'Latest totals', data: { '@path': '/table' } }] } }];
const apply = (messages = create()) => applyA2uiMessages('draft', messages, undefined, true);

test('registered chart/table payloads coexist with Basic, survive snapshot rehydration and use ID-addressed model updates', () => {
  const initial = apply()!;
  expect(initial.components.map(x => x['@catalogId'])).toEqual([undefined, DATA, DATA]);
  const edited = applyA2uiMessages('draft', [{ version: '1.0', updateDataModel:{ surfaceId:'draft', path:'/table/rows/alpha/runs', value: 7 } }],
    JSON.parse(JSON.stringify(initial)))!;
  expect(readA2uiTableData(edited.dataModel.table)?.rows.alpha?.runs).toBe(7);
  expect(readA2uiTableData(edited.dataModel.table)?.order).toEqual(['beta', 'alpha']);
  expect(readA2uiTableData(initial.dataModel.table)?.rows.alpha?.runs).toBe(0);
  expect(readA2uiChartData(edited.dataModel.chart)?.series[0]?.values).toEqual([1, null, 3]);
  expect(() => validateA2uiDraftEdits(initial, [{ component_id:'table', path:'/table/rows/alpha/runs', value:7 }])).toThrow();
});

test('rejects unsolicited catalogues, chart code/options, binding functions, invalid cells and duplicate IDs', () => {
  for (const patch of [{ '@catalogId': BASIC }, { '@catalogId': 'urn:unregistered' }, { '@catalogId': undefined },
    { data:{'@call':'readSecret'} }, { options:{tooltip:{formatter:'anything'}} }, { label:'' }]) {
    const messages = structuredClone(create());
    Object.assign(messages[0]!.createSurface.components[1]!, patch);
    if (Object.hasOwn(patch, '@catalogId') && patch['@catalogId'] === undefined) Reflect.deleteProperty(messages[0]!.createSurface.components[1]!, '@catalogId');
    expect(() => apply(messages)).toThrow();
  }
  expect(() => compileA2uiExpress('root = Chart("Chart", $/chart)', 'draft')).toThrow();
  expect(readA2uiChartData({ ...chart, stacked:'true' })).toBeUndefined();
  expect(readA2uiChartData({ ...chart, series:[{name:'A', values:[1,Infinity,2]}] })).toBeUndefined();
  expect(readA2uiTableData({ ...table, order:['alpha','alpha'] })).toBeUndefined();
  expect(readA2uiTableData({ ...table, columns:[{id:'constructor',label:'Invalid',type:'text'}] })).toBeUndefined();
  const initial = apply()!;
  expect(() => applyA2uiMessages('draft', [{ version:'1.0', updateDataModel:{surfaceId:'draft',path:'/table/rows/alpha/runs',value:'seven'} }],initial)).toThrow();
});

test('publication requires an accepted-turn data catalogue grant and checks it again before commit', async () => {
  initDatabase();
  const db = getDb(), chatJid = 'web:a2ui-dataviews', sourceId = 'source', conversationId = 53;
  const thread = storeMessage({id:sourceId,chat_jid:chatJid,sender:'user',content:'Chart and table',timestamp:new Date().toISOString(),is_from_me:false});
  const scope = { root:db, chatJid, conversationId, thread:() => thread, authorise:() => {} };
  const recipient = { chatJid, sourceId, conversationId };
  const messages = create(), fallback = 'Chart and table';
  const count = () => db.query<{n:number},[string]>('SELECT count(*) AS n FROM messages WHERE chat_jid=?').get(chatJid)!.n;
  const before = count();
  await expect(publishAgentA2ui(scope,{messages,fallback})).rejects.toThrow(/did not negotiate/);
  expect(count()).toBe(before);
  const capabilities = negotiateClassicA2ui({a2uiRendererCapabilities:{'1.0':{supportedCatalogIds:[BASIC,DATA]}}});
  db.transaction(() => storeA2uiInputMetadata(db,recipient,undefined,capabilities)).immediate();
  const offered = () => hasA2uiRendererOffer(db,recipient,DATA);
  expect(offered()).toBe(true);
  expect(hasA2uiRendererOffer(db,{...recipient,conversationId:54},DATA)).toBe(false);
  let checks = 0;
  await expect(publishAgentA2ui({...scope,offersDataCatalogue:() => offered() && ++checks < 3},{messages,fallback})).rejects.toThrow(/did not negotiate/);
  expect(count()).toBe(before);
  const { rowId, surfaceId } = await publishAgentA2ui({...scope,offersDataCatalogue:offered},{messages,fallback});
  expect(getMessageByRowId(chatJid,rowId)?.data?.content_blocks?.[0]).toMatchObject({revision:1,surface:{surfaceId,components:expect.arrayContaining([{id:'chart',component:'Chart','@catalogId':DATA,label:'Runs by month',data:{'@path':'/chart'}}])}});
});
