import{expect,test}from'bun:test';import{existsSync,readFileSync}from'node:fs';import{resolve}from'node:path';import{createHash}from'node:crypto';
const root=resolve(import.meta.dir,'../../..');
const manifestPath='docs/development/receipts/expense-final-retention-1875.json';
const manifestBytes=readFileSync(resolve(root,manifestPath));
const manifest=JSON.parse(manifestBytes.toString('utf8'));
const overlayBytes=readFileSync(resolve(root,'docs/development/receipts/kintsugi-cutover-retention-overlay.json'));
const overlay=JSON.parse(overlayBytes.toString('utf8'));
const removalBytes=readFileSync(resolve(root,'docs/development/receipts/optimizer-removal-retention-overlay.json'));
const removal=JSON.parse(removalBytes.toString('utf8'));
const mcpAuditPath='docs/development/receipts/mcp-audit-retention-overlay.json';
const mcpAuditBytes=readFileSync(resolve(root,mcpAuditPath));
const mcpAudit=JSON.parse(mcpAuditBytes.toString('utf8'));
const a2uiBytes=readFileSync(resolve(root,'docs/development/receipts/a2ui-v1-retention-overlay.json'));
const a2ui=JSON.parse(a2uiBytes.toString('utf8'));
const delegatePath='docs/development/receipts/delegate-whitelist-retention-overlay.json';
const delegateBytes=readFileSync(resolve(root,delegatePath));
const delegate=JSON.parse(delegateBytes.toString('utf8'));
const rssPath='docs/development/receipts/native-turn-rss-retention-overlay.json';
const rssBytes=readFileSync(resolve(root,rssPath));
const rss=JSON.parse(rssBytes.toString('utf8'));
const outputPath='docs/development/receipts/native-output-rss-retention-overlay.json';
const outputBytes=readFileSync(resolve(root,outputPath));
const output=JSON.parse(outputBytes.toString('utf8'));
const correlationPath='docs/development/receipts/native-input-correlation-retention-overlay.json';
const correlationBytes=readFileSync(resolve(root,correlationPath));
const correlation=JSON.parse(correlationBytes.toString('utf8'));
const contextPath='docs/development/receipts/native-context-rss-retention-overlay.json';
const contextBytes=readFileSync(resolve(root,contextPath));
const context=JSON.parse(contextBytes.toString('utf8'));
const scopedContextPath='docs/development/receipts/scoped-context-rss-retention-overlay.json';
const scopedContextBytes=readFileSync(resolve(root,scopedContextPath));
const scopedContext=JSON.parse(scopedContextBytes.toString('utf8'));
const modelDemandPath='docs/development/receipts/model-demand-rss-retention-overlay.json';
const modelDemandBytes=readFileSync(resolve(root,modelDemandPath));
const modelDemand=JSON.parse(modelDemandBytes.toString('utf8'));
const transportPath='docs/development/receipts/a2ui-prompt-transport-removal-retention-overlay.json';
const transportBytes=readFileSync(resolve(root,transportPath));
const transport=JSON.parse(transportBytes.toString('utf8'));
const mergePath='docs/development/receipts/context-demand-a2ui-merge-overlay.json';
const mergeBytes=readFileSync(resolve(root,mergePath));
const merge=JSON.parse(mergeBytes.toString('utf8'));
const selectionPath='docs/development/receipts/delegate-selection-retention-overlay.json';
const selectionBytes=readFileSync(resolve(root,selectionPath));
const selection=JSON.parse(selectionBytes.toString('utf8'));
const guidancePath='docs/development/receipts/delegate-selection-guidance-retention-overlay.json';
const guidanceBytes=readFileSync(resolve(root,guidancePath));
const guidance=JSON.parse(guidanceBytes.toString('utf8'));
const delegateMergePath='docs/development/receipts/context-demand-delegate-merge-overlay.json';
const delegateMergeBytes=readFileSync(resolve(root,delegateMergePath));
const delegateMerge=JSON.parse(delegateMergeBytes.toString('utf8'));
const ownedPath='docs/development/receipts/codex-owned-response-retention-overlay.json';
const ownedBytes=readFileSync(resolve(root,ownedPath));
const owned=JSON.parse(ownedBytes.toString('utf8'));
const generationContextPath='docs/development/receipts/core-generation-context-retention-overlay.json';
const generationContextBytes=readFileSync(resolve(root,generationContextPath));
const generationContext=JSON.parse(generationContextBytes.toString('utf8'));
const planRequestPath='docs/development/receipts/plan-request-only-retention-overlay.json';
const planRequestBytes=readFileSync(resolve(root,planRequestPath));
const planRequest=JSON.parse(planRequestBytes.toString('utf8'));
const erasurePath='docs/development/receipts/online-session-erasure-retention-overlay.json';
const erasure=JSON.parse(readFileSync(resolve(root,erasurePath),'utf8'));
const terminalProjection=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/terminal-publication-projection-retention-overlay.json'),'utf8'));
const startupDocument=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/startup-document-iteration-retention-overlay.json'),'utf8'));
const coldStartup=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/cold-startup-reply-recovery-retention-overlay.json'),'utf8'));
const goalRevocation=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/goal-revocation-origin-retention-overlay.json'),'utf8'));
const toolFilterResetPath='docs/development/receipts/stale-tool-filter-reset-retention-overlay.json';
const toolFilterResetBytes=readFileSync(resolve(root,toolFilterResetPath));
const toolFilterReset=JSON.parse(toolFilterResetBytes.toString('utf8'));
const scheduledSourceIsolationPath='docs/development/receipts/scheduled-source-isolation-retention-overlay.json';
const scheduledSourceIsolationBytes=readFileSync(resolve(root,scheduledSourceIsolationPath));
const scheduledSourceIsolation=JSON.parse(scheduledSourceIsolationBytes.toString('utf8'));
const classicSessionListPath='docs/development/receipts/classic-session-list-retention-overlay.json';
const classicSessionListBytes=readFileSync(resolve(root,classicSessionListPath));
const classicSessionList=JSON.parse(classicSessionListBytes.toString('utf8'));
const unconfiguredStartupPath='docs/development/receipts/unconfigured-startup-retention-overlay.json';
const unconfiguredStartupBytes=readFileSync(resolve(root,unconfiguredStartupPath));
const unconfiguredStartup=JSON.parse(unconfiguredStartupBytes.toString('utf8'));
const copilotGeminiPath='docs/development/receipts/copilot-gemini-tool-schema-retention-overlay.json';
const copilotGeminiBytes=readFileSync(resolve(root,copilotGeminiPath));
const copilotGemini=JSON.parse(copilotGeminiBytes.toString('utf8'));
const releasedAddonAdmissionBytes=readFileSync(resolve(root,'docs/development/receipts/released-addon-admission-retention-overlay.json'));
const releasedAddonAdmission=JSON.parse(releasedAddonAdmissionBytes.toString('utf8'));
const legacyToolFactoryBytes=readFileSync(resolve(root,'docs/development/receipts/legacy-tool-factory-retention-overlay.json'));
const legacyToolFactory=JSON.parse(legacyToolFactoryBytes.toString('utf8'));
const batchImportPath='docs/development/receipts/batch-session-import-retention-overlay.json';
const batchImport=JSON.parse(readFileSync(resolve(root,batchImportPath),'utf8'));
const importNamesPath='docs/development/receipts/session-import-names-retention-overlay.json';
const importNamesBytes=readFileSync(resolve(root,importNamesPath));
const importNames=JSON.parse(importNamesBytes.toString('utf8'));
const goalCorePath='docs/development/receipts/goal-core-retention-overlay.json';
const goalCoreBytes=readFileSync(resolve(root,goalCorePath));
const goalCore=JSON.parse(goalCoreBytes.toString('utf8'));
const durableChat=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/durable-chat-tool-retention-overlay.json'),'utf8'));
const classicMissingModelPath='docs/development/receipts/classic-missing-model-retention-overlay.json';
const classicMissingModelBytes=readFileSync(resolve(root,classicMissingModelPath));
const classicMissingModel=JSON.parse(classicMissingModelBytes.toString('utf8'));
const nativeAnswerAttachmentsPath='docs/development/receipts/native-answer-attachments-retention-overlay.json';
const nativeAnswerAttachmentsBytes=readFileSync(resolve(root,nativeAnswerAttachmentsPath));
const nativeAnswerAttachments=JSON.parse(nativeAnswerAttachmentsBytes.toString('utf8'));
const classicAttachmentPillsPath='docs/development/receipts/classic-attachment-pills-retention-overlay.json';
const classicAttachmentPillsBytes=readFileSync(resolve(root,classicAttachmentPillsPath));
const classicAttachmentPills=JSON.parse(classicAttachmentPillsBytes.toString('utf8'));
const nativeAddonCompatibilityPath='docs/development/receipts/native-addon-compatibility-retention-overlay.json';
const nativeAddonCompatibilityBytes=readFileSync(resolve(root,nativeAddonCompatibilityPath));
const nativeAddonCompatibility=JSON.parse(nativeAddonCompatibilityBytes.toString('utf8'));
const nativeGoalCancellationPath='docs/development/receipts/native-goal-cancellation-retention-overlay.json';
const nativeGoalCancellationBytes=readFileSync(resolve(root,nativeGoalCancellationPath));
const nativeGoalCancellation=JSON.parse(nativeGoalCancellationBytes.toString('utf8'));
const compactHistoryBytes=readFileSync(resolve(root,'docs/development/receipts/compact-history-retention-overlay.json'));
const compactHistory=JSON.parse(compactHistoryBytes.toString('utf8'));
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
type Change={path:string;beforeSha256:string;afterSha256:string;purpose:string};
test('removal/retention witness binds every original Core path through explicit later source transformations',()=>{
 expect(sha(manifestBytes)).toBe(overlay.baseManifestSha256);
 expect(sha(overlayBytes)).toBe(removal.previousOverlaySha256);
 expect(removal.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(removal.rows).toHaveLength(8);
 expect(sha(removalBytes)).toBe(mcpAudit.previousOverlaySha256);
 expect(mcpAudit.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(mcpAudit.rows.map((row:{path:string})=>row.path)).toEqual(['runtime/scripts/schema-ownership.json']);
 expect(a2ui.previousOverlay).toBe(mcpAuditPath);
 expect(a2ui.previousOverlaySha256).toBe(sha(mcpAuditBytes));
 expect(a2ui.baseManifestSha256).toBe(mcpAudit.baseManifestSha256);
 expect(delegate.previousOverlaySha256).toBe(sha(a2uiBytes));
 expect(delegate.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(rss.previousOverlay).toBe(delegatePath);
 expect(rss.previousOverlaySha256).toBe(sha(delegateBytes));
 expect(rss.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(rss.rows.map((row:{path:string})=>row.path)).toEqual([
  'runtime/durable-engine/src/host-models.ts', 'runtime/durable-engine/src/host-plan-context.ts',
 ]);
 expect(output.previousOverlay).toBe(rssPath);
 expect(output.previousOverlaySha256).toBe(sha(rssBytes));
 expect(output.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(output.rows.map((row:{path:string})=>row.path)).toEqual(['runtime/durable-engine/src/host-models.ts']);
 expect(correlation.previousOverlay).toBe(outputPath);
 expect(correlation.previousOverlaySha256).toBe(sha(outputBytes));
 expect(correlation.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(correlation.rows.map((row:{path:string})=>row.path)).toEqual([
  'runtime/durable-engine/src/application-bootstrap.ts','runtime/durable-engine/src/host-bindings.ts',
 ]);
 expect(context.previousOverlay).toBe(correlationPath);
 expect(context.previousOverlaySha256).toBe(sha(correlationBytes));
 expect(context.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(context.rows.map((row:{path:string})=>row.path)).toEqual([
  'runtime/durable-engine/src/host-models.ts','runtime/durable-engine/src/host-runtime.ts',
 ]);
 expect(scopedContext.previousOverlay).toBe(contextPath);
 expect(scopedContext.previousOverlaySha256).toBe(sha(contextBytes));
 expect(scopedContext.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(scopedContext.rows.map((row:{path:string})=>row.path)).toEqual([
  'runtime/durable-engine/src/host-runtime.ts',
  'runtime/src/agent-pool.ts',
  'runtime/src/agent-pool/runtime-facade.ts',
  'runtime/src/channels/web/agent/agent-status.ts',
  'runtime/src/channels/web/core/web-channel-contracts.ts',
  'runtime/src/channels/web/endpoints/channel-endpoint-context-factory.ts',
  'runtime/web/src/api.ts',
 ]);
 expect(modelDemand.sourceParent).toBe('9689ff533cfe6264580b7abf8b91eb7f507433e7');
 expect(modelDemand.baseManifest).toBe('docs/development/receipts/expense-final-retention-1875.json');
 expect(modelDemand.baseManifestSha256).toBe('9fb13a721eddd67160bb9e0df21265414f19fb936304c6c1cd9c3f1d47757aac');
 expect(modelDemand.previousOverlay).toBe(scopedContextPath);
 expect(modelDemand.previousOverlaySha256).toBe(sha(scopedContextBytes));
 expect(sha(scopedContextBytes)).toBe('aab3e25a6c5efaa7c52a86a0d995a23a990a18d6b236a54bd941a27eebb4ddc9');
 expect(modelDemand.rows).toEqual([
  {
   path:'runtime/durable-engine/src/host-runtime.ts',
   beforeSha256:'713e5f92c88100d88d5b761e33e55b94eafbe302c1ec70ef44e5bd69b13cc844',
   afterSha256:'addd0115b08378c5ae93a9d27ba837aed7311847fdea2a5f56771a1e0f56a490',
   purpose:'Read the persisted agent model reference with the committed tail so passive context usage and revision reads avoid composing the full agent loadout.',
  },
  {
   path:'runtime/web/src/api.ts',
   beforeSha256:'c53d0ce67648f2968d594db0a9cc739989ed9154ff5a83ba8aeff0fddcba6039',
   afterSha256:'f64dbcd712f6acb0535201e3f0c9ac9702e23d628ddf32f7f9572a110d6c59c1',
   purpose:'Fence periodic Classic context polling to its current visible scope and reuse a successful full snapshot when its context revision still matches.',
  },
 ]);
 expect(transport.previousOverlay).toBe(correlationPath);
 expect(transport.previousOverlaySha256).toBe(sha(correlationBytes));
 expect(transport.baseManifestSha256).toBe(overlay.baseManifestSha256);
 const bootstrapPath='runtime/durable-engine/src/application-bootstrap.ts';
 const mergedPaths=[bootstrapPath,'runtime/durable-engine/src/host-models.ts','runtime/durable-engine/src/host-runtime.ts'];
 expect(transport.rows.map((row:Change)=>row.path)).toEqual(mergedPaths);
 expect(merge.rows.map((row:Change)=>row.path)).toEqual(mergedPaths);
 expect(merge.baseManifest).toBe(manifestPath);
 expect(merge.baseManifestSha256).toBe(sha(manifestBytes));
 expect(merge.common).toEqual({
  commit:'fe5da86167ea7b066383ec6c3804a7a13a02fbc7',
  overlay:correlationPath,overlaySha256:sha(correlationBytes),
 });
 expect(context.sourceParent).toBe(merge.common.commit);
 expect(transport.sourceParent).toBe(merge.common.commit);
 expect(merge.parents).toEqual({
  rss:{commit:'ddebd90bb6ea6fc833d9c4c7ca3d32c79e43a60d',overlay:modelDemandPath,overlaySha256:sha(modelDemandBytes)},
  incoming:{commit:'d0a55b9e1abb880285f27ce1f2aeab4cd70859e1',overlay:transportPath,overlaySha256:sha(transportBytes)},
 });
 expect(selection.previousOverlay).toBe(transportPath);
 expect(selection.previousOverlaySha256).toBe(sha(transportBytes));
 expect(selection.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(selection.rows.map((row:{path:string})=>row.path)).toEqual([
  'runtime/durable-engine/src/default-application-runtime.ts','runtime/durable-engine/src/host-runtime.ts',
 ]);
 expect(guidance.previousOverlay).toBe(selectionPath);
 expect(guidance.previousOverlaySha256).toBe(sha(selectionBytes));
 expect(guidance.baseManifestSha256).toBe(overlay.baseManifestSha256);
 expect(guidance.rows.map((row:{path:string})=>row.path)).toEqual(['runtime/durable-engine/src/default-application-runtime.ts']);
 const defaultRuntimePath='runtime/durable-engine/src/default-application-runtime.ts';
 const hostRuntimePath='runtime/durable-engine/src/host-runtime.ts';
 expect(delegateMerge.rows.map((row:Change)=>row.path)).toEqual([defaultRuntimePath,hostRuntimePath]);
 expect(delegateMerge.baseManifest).toBe(manifestPath);
 expect(delegateMerge.baseManifestSha256).toBe(sha(manifestBytes));
 expect(delegateMerge.common).toEqual({
  commit:'d0a55b9e1abb880285f27ce1f2aeab4cd70859e1',
  overlay:transportPath,overlaySha256:sha(transportBytes),
 });
 expect(delegateMerge.parents).toEqual({
  rss:{commit:'7c82459a9c601d7aa6c5fc72c22e48a3a29b2e54',overlay:mergePath,overlaySha256:sha(mergeBytes)},
  incoming:{commit:'92e2cc0b4a1f23ce0f75f71c07d6707a687e7ed7',overlay:guidancePath,overlaySha256:sha(guidanceBytes)},
 });
 expect(owned.sourceParent).toBe('6552e82f438187dd9cdbc1df02e7e2a666e932b0');
 expect(owned.baseManifest).toBe(manifestPath);
 expect(owned.baseManifestSha256).toBe(sha(manifestBytes));
 expect(sha(manifestBytes)).toBe('9fb13a721eddd67160bb9e0df21265414f19fb936304c6c1cd9c3f1d47757aac');
 expect(owned.previousOverlay).toBe(delegateMergePath);
 expect(owned.previousOverlaySha256).toBe(sha(delegateMergeBytes));
 expect(sha(delegateMergeBytes)).toBe('9d497d6e167f93b4170ad65bd722bd12c6361130dd89a4f1d31fc3b233796bf0');
 expect(owned.rows).toEqual([
  {
   path:'runtime/durable-engine/src/default-application-runtime.ts',
   beforeSha256:'609f6fcacdb6fe41296011bc7578418b6806aac0b87f25662effe3b0ed919536',
   afterSha256:'48158f541586b4273f2300d2483e3e35a14907487abaa1bcff87ae10ce0216d0',
   purpose:'Capture Codex responses with the dedicated observer clone supplied by the host model service, retaining legacy capture as a fallback.',
  },
  {
   path:'runtime/durable-engine/src/host-extension-catalog.ts',
   beforeSha256:'708747e48e821f32e6b3db52a729c5e23e626b05a3ccde6c9daf8757bd35686b',
   afterSha256:'2a4241da41e5bddb18764b76bec6327b735d972de5016f77e07be061fe310b12',
   purpose:'Approve the 0.2.5 extension successor fingerprints for the package, native provider and owned Codex output observer.',
  },
 ]);
 expect(generationContext.sourceParent).toBe('f69ddce63271b3f75fd8ffa837f88af94c48b503');
 expect(generationContext.baseManifest).toBe(manifestPath);
 expect(generationContext.baseManifestSha256).toBe(sha(manifestBytes));
 expect(generationContext.previousOverlay).toBe(ownedPath);
 expect(generationContext.previousOverlaySha256).toBe(sha(ownedBytes));
 expect(sha(ownedBytes)).toBe('ed5489a0f56455ac79b21dd448c9eee2c0e8c086f01dd0becb8df4fd977608b8');
 expect(generationContext.rows).toEqual([{
  path:hostRuntimePath,
  beforeSha256:'6ded5d01217debcc5b6634d57e32fbc0f8ff4500a7cd2ccce86f0193b1f09c48',
  afterSha256:'7011a5ccfd9adff32833e655fabc38856035cbb47094f51a52d263282c6d87d7',
  purpose:'Warm the existing bounded scalar cache for observed conversations at a strictly newer exact raw generation tail without retaining a context view.',
 }]);
 expect(planRequest.sourceParent).toBe('046a42df4994de33711ad7835d887c0415a33fcc');
 expect(planRequest.baseManifest).toBe(manifestPath);
 expect(planRequest.baseManifestSha256).toBe(sha(manifestBytes));
 expect(planRequest.previousOverlay).toBe(generationContextPath);
 expect(planRequest.previousOverlaySha256).toBe(sha(generationContextBytes));
 expect(sha(generationContextBytes)).toBe('3f18376729bd3ac5bbb2b06e0396944cd6d529eff8d5eb27f7c380b923d3f851');
 expect(planRequest.rows).toEqual([
  {
   path:'runtime/durable-engine/src/host-plan-context.ts',
   beforeSha256:'ec02d622e3407da76dbf0ea8c958aab4618e9f334a2c9cfafac7beeefa1b5904',
   afterSha256:'811ee5c492e091abcd625a4b55acda5ab7e706d2e3d5507e4f1f57f70f89dc16',
   purpose:'Expose request-local Goal instruction separation so Plan prompt composition can preserve accepted steering without materializing durable conversation state.',
  },
  {
   path:hostRuntimePath,
   beforeSha256:'7011a5ccfd9adff32833e655fabc38856035cbb47094f51a52d263282c6d87d7',
   afterSha256:'2ec62ba764d36eedd6877091241158dc0adcd93ca82de7d5517eca2d827e2be4',
   purpose:'Remove durable Plan context preparation while retaining request-local Plan composition and the distinct Goal context path.',
  },
 ]);
 expect(manifest.rows.some((prior:any)=>prior.repo==='core'&&prior.path==='runtime/durable-engine/src/host-plan-prompt.ts')).toBe(false);
 expect(erasure.sourceParent).toBe('39329d3c6eddd89867815ac5139bbdc4a5b13a61');
 expect(erasure.baseManifest).toBe(manifestPath);
 expect(erasure.baseManifestSha256).toBe(sha(manifestBytes));
 expect(erasure.previousOverlay).toBe(planRequestPath);
 expect(erasure.previousOverlaySha256).toBe(sha(planRequestBytes));
 expect(sha(planRequestBytes)).toBe('42fd9d2b860735ece08831d1d9316ad986e02c9f5b7bd96115e3c40e9f2806ef');
 expect(erasure.rows.map((row:Change)=>row.path)).toEqual([
  bootstrapPath,defaultRuntimePath,'runtime/src/agent-pool.ts','runtime/src/agent-pool/contracts.ts',
  'runtime/src/channels/web/http/dispatch-agent.ts','runtime/src/db.ts',
 ]);
 expect(terminalProjection.sourceParent).toBe('f72b893f86dad8d90425bc08d2f4e524469e5db2');
 expect(terminalProjection.baseManifest).toBe(manifestPath);
 expect(terminalProjection.baseManifestSha256).toBe(sha(manifestBytes));
 expect(terminalProjection.previousOverlay).toBe('docs/development/receipts/online-session-erasure-retention-overlay.json');
 expect(terminalProjection.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,'docs/development/receipts/online-session-erasure-retention-overlay.json'))));
 expect(terminalProjection.rows).toEqual([
  {
    "path": "runtime/durable-engine/src/application-bootstrap.ts",
    "beforeSha256": "fbcf66869f9d1a538c6e2bd718192e83bd8413f930a0b21b525f433f125f9b3a",
    "afterSha256": "c12d72de1b40c226369b80cdb810bcb7e09d510f6211e3b36d7a0176c692983a",
    "purpose": "Project only the exact committed terminal answer and verified grouped input metadata for the application publication callback."
  },
  {
    "path": "runtime/durable-engine/src/host-goal-settlement.ts",
    "beforeSha256": "e1ba47c9d8f6817ff2a5a3c0b9671c4f48d7076ed05c8cbf323e656f4698d452",
    "afterSha256": "22609ca6873718c48d3e3b3540b60ddb3f65088fcd1441848e0dc9cb3e821804",
    "purpose": "Accept the publication metadata type while preserving separate native Goal usage, tool activity and terminal-window checks."
  },
  {
    "path": "runtime/durable-engine/src/host-runtime.ts",
    "beforeSha256": "2ec62ba764d36eedd6877091241158dc0adcd93ca82de7d5517eca2d827e2be4",
    "afterSha256": "548c17870ba3551d97a6e491faddf95ae4ee5b050c69ad910edc5fcc22b22ba9",
    "purpose": "Use a fork-aware one-entry seek only for reply publication; retain full windows and exact SDK process-exit receipt validation."
  }
]);
 expect(startupDocument.sourceParent).toBe('7989fc00c7341c6d6d61e9fe9b7eae1ae3fbfa58');
 expect(startupDocument.baseManifest).toBe(manifestPath);
 expect(startupDocument.baseManifestSha256).toBe(sha(manifestBytes));
 expect(startupDocument.previousOverlay).toBe('docs/development/receipts/terminal-publication-projection-retention-overlay.json');
 expect(startupDocument.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,'docs/development/receipts/terminal-publication-projection-retention-overlay.json'))));
 expect(startupDocument.rows).toEqual([
  {
    "path": "runtime/durable-engine/src/default-application-runtime.ts",
    "beforeSha256": "e4360f91c688a6fd91e92e6b7192234f1756223aebb8d17c42d19f478d2c1fb9",
    "afterSha256": "3f81aa9025e6379f54c0d0ac41c7f03738e95dc31dcfa7c78ef110996fde860d",
    "purpose": "Iterate startup document revisions in their existing SQL order, keeping every historical version and JSON check and current owner and recovery behaviour."
  }
]);
 expect(coldStartup.sourceParent).toBe('faaa62e6d097b7a3d720b1506c2333aa84bf2645');
 expect(coldStartup.baseManifest).toBe(manifestPath);
 expect(coldStartup.baseManifestSha256).toBe(sha(manifestBytes));
 expect(coldStartup.previousOverlay).toBe('docs/development/receipts/startup-document-iteration-retention-overlay.json');
 expect(coldStartup.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,'docs/development/receipts/startup-document-iteration-retention-overlay.json'))));
 expect(coldStartup.rows).toEqual([
  {
    "path": "runtime/durable-engine/src/default-application-runtime.ts",
    "beforeSha256": "3f81aa9025e6379f54c0d0ac41c7f03738e95dc31dcfa7c78ef110996fde860d",
    "afterSha256": "0ad3965593625c4ff725e38a8916123bc0f547e66c1393784ae95f74e5f25029",
    "purpose": "Skip redispatch of proved cold historical replies without losing pre-attachment or in-process reattachment notifications."
  }
]);
 expect(toolFilterReset.sourceParent).toBe('481861ba517aa9859cdb9bd2e6a8d5b0f1858ccc');
 expect(toolFilterReset.baseManifest).toBe(manifestPath);
 expect(toolFilterReset.baseManifestSha256).toBe(sha(manifestBytes));
 expect(toolFilterReset.previousOverlay).toBe('docs/development/receipts/goal-revocation-origin-retention-overlay.json');
 expect(toolFilterReset.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,'docs/development/receipts/goal-revocation-origin-retention-overlay.json'))));
 expect(toolFilterReset.rows).toEqual([
  {
    "path": "runtime/durable-engine/src/default-application-runtime.ts",
    "beforeSha256": "5ead299722b99b20cba6794fd2485c6e56e5a0d625ace0001e60b4bbbe2eac61",
    "afterSha256": "4c76e2b8767407a520d8d2247d12b5023b74a0b96bf6e55e41951cec2ce94248",
    "purpose": "Clear stale pre-cutover chat tool filters once at idle startup so enabled MCP tools remain visible."
  }
]);
 expect(goalRevocation.sourceParent).toBe('91f7f2d1d4bf3fe22d9a3f9357505bf92e78e65d');
 expect(goalRevocation.baseManifest).toBe(manifestPath);
 expect(goalRevocation.baseManifestSha256).toBe(sha(manifestBytes));
 expect(goalRevocation.previousOverlay).toBe('docs/development/receipts/cold-startup-reply-recovery-retention-overlay.json');
 expect(goalRevocation.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,'docs/development/receipts/cold-startup-reply-recovery-retention-overlay.json'))));
 expect(goalRevocation.rows).toEqual([
  {
    "path": "runtime/durable-engine/src/default-application-runtime.ts",
    "beforeSha256": "0ad3965593625c4ff725e38a8916123bc0f547e66c1393784ae95f74e5f25029",
    "afterSha256": "5ead299722b99b20cba6794fd2485c6e56e5a0d625ace0001e60b4bbbe2eac61",
    "purpose": "Translate the pinned Goal input lifecycle assertion into an invocation-owned local denial."
  },
  {
    "path": "runtime/durable-engine/src/host-model-failure.ts",
    "beforeSha256": "625b85e236f0d2827d30521d9b9ec0e5494f8c9603862a72fc989eff567fd09f",
    "afterSha256": "26979288eea6ce9b94a1641afe4ed5482423601ba242dfc268ff0b20bfea0cbe",
    "purpose": "Explain expected local Goal revocation without blaming an upstream model provider."
  },
  {
    "path": "runtime/durable-engine/src/host-models.ts",
    "beforeSha256": "411217628e8cdac9c3239d7385a32aae8fb4ef3abf8ad9467118b0c3207cf745",
    "afterSha256": "bdea4551fe6ad7d2d78c5e723ab5991e63b9cc6a1193b92dbec57c6ccb3b91fb",
    "purpose": "Carry host-proven Goal denial through provider callback error flattening while preserving usage and private diagnostics."
  }
]);
 expect(scheduledSourceIsolation.sourceParent).toBe('fe6818ab5f04c95ca073597684bf1cbbcac27830');
 expect(scheduledSourceIsolation.baseManifest).toBe(manifestPath);
 expect(scheduledSourceIsolation.baseManifestSha256).toBe(sha(manifestBytes));
 expect(scheduledSourceIsolation.previousOverlay).toBe(toolFilterResetPath);
 expect(scheduledSourceIsolation.previousOverlaySha256).toBe(sha(toolFilterResetBytes));
 expect(scheduledSourceIsolation.rows.map((row:Change)=>row.path)).toEqual([
   defaultRuntimePath,
   'runtime/durable-engine/src/host-bindings.ts',
   'runtime/durable-engine/src/host-model-failure.ts',
   'runtime/durable-engine/src/host-models.ts',
   hostRuntimePath,
 ]);
 expect(classicSessionList.sourceParent).toBe('a65002ba28f5087e04cdc512e68dd7c304ebccaf');
 expect(classicSessionList.baseManifest).toBe(manifestPath);
 expect(classicSessionList.baseManifestSha256).toBe(sha(manifestBytes));
 expect(classicSessionList.previousOverlay).toBe(scheduledSourceIsolationPath);
 expect(classicSessionList.previousOverlaySha256).toBe(sha(scheduledSourceIsolationBytes));
 expect(sha(scheduledSourceIsolationBytes)).toBe('00eb4358682f7cccb7e27ed679e6bf971b3aae09752861b103745a887259237a');
 expect(classicSessionList.rows.map((row:Change)=>row.path)).toEqual(['runtime/web/src/api.ts']);
 expect(unconfiguredStartup.sourceParent).toBe('32050a255e93fcf72fb625d0e6590f46f16043d1');
 expect(unconfiguredStartup.baseManifest).toBe(manifestPath);
 expect(unconfiguredStartup.baseManifestSha256).toBe(sha(manifestBytes));
 expect(unconfiguredStartup.previousOverlay).toBe(classicSessionListPath);
 expect(unconfiguredStartup.previousOverlaySha256).toBe(sha(classicSessionListBytes));
 expect(unconfiguredStartup.rows.map((row:Change)=>row.path)).toEqual([bootstrapPath,defaultRuntimePath]);
 expect(copilotGemini.sourceParent).toBe('c9c61428175c06d6dd2a3ca01888465004ea7ec5');
 expect(copilotGemini.baseManifest).toBe(manifestPath);
 expect(copilotGemini.baseManifestSha256).toBe(sha(manifestBytes));
 expect(copilotGemini.previousOverlay).toBe(unconfiguredStartupPath);
 expect(copilotGemini.previousOverlaySha256).toBe(sha(unconfiguredStartupBytes));
 expect(copilotGemini.rows.map((row:Change)=>row.path)).toEqual(['runtime/durable-engine/src/host-models.ts']);
 expect(releasedAddonAdmission.sourceParent).toBe('4c87ec346427f89e5509edb77f79c585b79ca65b');
 expect(releasedAddonAdmission.baseManifest).toBe(manifestPath);
 expect(releasedAddonAdmission.baseManifestSha256).toBe(sha(manifestBytes));
 expect(releasedAddonAdmission.previousOverlay).toBe(copilotGeminiPath);
 expect(releasedAddonAdmission.previousOverlaySha256).toBe(sha(copilotGeminiBytes));
 expect(sha(copilotGeminiBytes)).toBe('75c011e3cea62112506461b1bfa351b7670629c449692a69ba192b9e17a0086b');
 expect(releasedAddonAdmission.rows).toEqual([{
  path:'runtime/durable-engine/src/host-extension-catalog.ts',
  purpose:'Admit the released Proxmox 0.1.15 and Portainer 0.1.14 successors by exact archive-file fingerprints.',
  beforeSha256:'2a4241da41e5bddb18764b76bec6327b735d972de5016f77e07be061fe310b12',
  afterSha256:'334337cf0aa75bb166ddae3c2fc23732f29a71689d565e7ffcdb94c268a7756d',
 }]);
 expect(legacyToolFactory.sourceParent).toBe('bbe49ed5f3eb8e639dde0f58a157f2017ba12623');
 expect(legacyToolFactory.baseManifest).toBe(manifestPath);
 expect(legacyToolFactory.baseManifestSha256).toBe(sha(manifestBytes));
 expect(legacyToolFactory.previousOverlay).toBe('docs/development/receipts/released-addon-admission-retention-overlay.json');
 expect(legacyToolFactory.previousOverlaySha256).toBe(sha(releasedAddonAdmissionBytes));
 expect(sha(releasedAddonAdmissionBytes)).toBe('daff36383edcc23d50dfccef7cd07bcc0a6666e16b78889341fc1f36ea680ee6');
 expect(legacyToolFactory.rows).toEqual([{
  path:'runtime/src/service-effects/tool-preparation/manifest.ts',
  purpose:'Retire the reviewed legacy tool override factory and attribute surviving built-in tool preparation to the durable host implementation.',
  beforeSha256:'86ffbb8ec412a70add0c1dad1c7c8ca9611903a0d5441972cf67f52fd1fd56cd',
  afterSha256:'8f3e97389093cd1cf1112c6f80fa90f41499cf413893a39bad19701a76e0e550',
 }]);
 expect(batchImport.sourceParent).toBe('c9c61428175c06d6dd2a3ca01888465004ea7ec5');
 expect(batchImport.baseManifest).toBe(manifestPath);
 expect(batchImport.baseManifestSha256).toBe(sha(manifestBytes));
 expect(batchImport.previousOverlay).toBe('docs/development/receipts/unconfigured-startup-retention-overlay.json');
 expect(batchImport.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,batchImport.previousOverlay))));
 expect(batchImport.rows.map((row:Change)=>row.path)).toEqual([defaultRuntimePath]);
 expect(importNames.sourceParent).toBe('6bd876d630d240dae47a839037a364dbda2cb5b1');
 expect(importNames.baseManifest).toBe(manifestPath);
 expect(importNames.baseManifestSha256).toBe(sha(manifestBytes));
 expect(importNames.previousOverlay).toBe(batchImportPath);
 expect(importNames.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,batchImportPath))));
 expect(importNames.rows.map((row:Change)=>row.path)).toEqual([defaultRuntimePath]);
 const indexRows=<Row extends Change>(layer:{version:number;rows:Row[]})=>{
  expect(layer.version).toBe(1);
  const rows=new Map(layer.rows.map(row=>[row.path,row] as const));
  expect(rows.size).toBe(layer.rows.length);
  for(const path of rows.keys())expect(manifest.rows.some((prior:any)=>prior.repo==='core'&&prior.path===path&&prior.state!=='deleted')).toBe(true);
  return rows;
 };
 const commonLayers=[overlay,removal,mcpAudit,a2ui,delegate,rss,output,correlation].map(layer=>indexRows<Change>(layer));
 const rssLayers=[context,scopedContext,modelDemand].map(layer=>indexRows<Change>(layer));
 const a2uiLayers=[indexRows<Change>(transport)];
 const delegateLayers=[selection,guidance].map(layer=>indexRows<Change>(layer));
 const mergeRows=indexRows<Change&{incomingSha256:string}>(merge);
 const delegateMergeRows=indexRows<Change&{incomingSha256:string}>(delegateMerge);
 const ownedRows=indexRows<Change>(owned);
 const generationContextRows=indexRows<Change>(generationContext);
 const planRequestRows=indexRows<Change>(planRequest);
 const erasureRows=indexRows<Change>(erasure);
 const terminalProjectionRows=indexRows<Change>(terminalProjection);
 const startupDocumentRows=indexRows<Change>(startupDocument);
 const coldStartupRows=indexRows<Change>(coldStartup);
 const goalRevocationRows=indexRows<Change>(goalRevocation);
 const toolFilterResetRows=indexRows<Change>(toolFilterReset);
 const scheduledSourceIsolationRows=indexRows<Change>(scheduledSourceIsolation);
 const classicSessionListRows=indexRows<Change>(classicSessionList);
 const unconfiguredStartupRows=indexRows<Change>(unconfiguredStartup);
 const copilotGeminiRows=indexRows<Change>(copilotGemini);
 const releasedAddonAdmissionRows=indexRows<Change>(releasedAddonAdmission);
 const legacyToolFactoryRows=indexRows<Change>(legacyToolFactory);
 const batchImportRows=indexRows<Change>(batchImport);
 const importNamesRows=indexRows<Change>(importNames);
 const goalCoreRows=indexRows<Change>(goalCore);
 const durableChatRows=indexRows<Change>(durableChat);
 const classicMissingModelRows=indexRows<Change>(classicMissingModel);
 expect(durableChat.sourceParent).toBe('75dda71be636d2ea72f29cd4149702644539f7ec');
 expect(durableChat.previousOverlay).toBe(goalCorePath);
 expect(durableChat.previousOverlaySha256).toBe(sha(goalCoreBytes));
 expect(durableChat.baseManifestSha256).toBe(sha(manifestBytes));
 expect(classicMissingModel.sourceParent).toBe('4527213b5189d8dea78e3fdc8f623bbbf9474959');
 expect(classicMissingModel.previousOverlay).toBe('docs/development/receipts/durable-chat-tool-retention-overlay.json');
 expect(classicMissingModel.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,classicMissingModel.previousOverlay))));
 expect(classicMissingModel.baseManifestSha256).toBe(sha(manifestBytes));
 const nativeAnswerAttachmentRows=indexRows<Change>(nativeAnswerAttachments);
 expect(nativeAnswerAttachments.sourceParent).toBe('edcb15b556c7f9bf82a50a76d10673f10c64a38f');
 expect(nativeAnswerAttachments.previousOverlay).toBe(classicMissingModelPath);
 expect(nativeAnswerAttachments.previousOverlaySha256).toBe(sha(classicMissingModelBytes));
 expect(nativeAnswerAttachments.baseManifestSha256).toBe(sha(manifestBytes));
 const classicAttachmentPillRows=indexRows<Change>(classicAttachmentPills);
 expect(classicAttachmentPills.sourceParent).toBe('51f6558dc66edba761cc3c05fa9f786e63cee1d7');
 expect(classicAttachmentPills.previousOverlay).toBe(nativeAnswerAttachmentsPath);
 expect(classicAttachmentPills.previousOverlaySha256).toBe(sha(nativeAnswerAttachmentsBytes));
 expect(classicAttachmentPills.baseManifestSha256).toBe(sha(manifestBytes));
 const nativeAddonCompatibilityRows=indexRows<Change>(nativeAddonCompatibility);
 expect(nativeAddonCompatibility.sourceParent).toBe('4d086f7b3ba5d7481d89b155cdabaef36ecccca5');
 expect(nativeAddonCompatibility.previousOverlay).toBe(classicAttachmentPillsPath);
 expect(nativeAddonCompatibility.previousOverlaySha256).toBe(sha(classicAttachmentPillsBytes));
 expect(nativeAddonCompatibility.baseManifestSha256).toBe(sha(manifestBytes));
 const nativeGoalCancellationRows=indexRows<Change>(nativeGoalCancellation);
 expect(nativeGoalCancellation.sourceParent).toBe('34af1b65f5fe746a465adfba4358b5b38be80453');
 expect(nativeGoalCancellation.previousOverlay).toBe(nativeAddonCompatibilityPath);
 expect(nativeGoalCancellation.previousOverlaySha256).toBe(sha(nativeAddonCompatibilityBytes));
 expect(nativeGoalCancellation.baseManifestSha256).toBe(sha(manifestBytes));
 const compactHistoryRows=indexRows<Change>(compactHistory);
 expect(compactHistory.sourceParent).toBe('e27543c1664ee497159c63a37946b47abb5340ca');
 expect(compactHistory.baseManifest).toBe(manifestPath);
 expect(compactHistory.baseManifestSha256).toBe(sha(manifestBytes));
 expect(compactHistory.previousOverlay).toBe(nativeGoalCancellationPath);
 expect(compactHistory.previousOverlaySha256).toBe(sha(nativeGoalCancellationBytes));
 expect(sha(compactHistoryBytes)).toBe('991a54239c854e2d1a65f86b8c3f198a8ea8130196711978c2530566b3c13dfe');
 expect([...compactHistoryRows.keys()]).toEqual([bootstrapPath,hostRuntimePath,'runtime/scripts/schema-ownership.json']);
 const a2uiDataViewsPath='docs/development/receipts/a2ui-data-views-retention-overlay.json';
 const a2uiDataViewsBytes=readFileSync(resolve(root,a2uiDataViewsPath));
 const a2uiDataViews=JSON.parse(a2uiDataViewsBytes.toString('utf8'));
 expect(a2uiDataViews.sourceParent).toBe('24cf6ae827a5d33410469cbd7f09ec56c8a3c8bf');
 expect(a2uiDataViews.baseManifest).toBe(manifestPath);
 expect(a2uiDataViews.baseManifestSha256).toBe(sha(manifestBytes));
 expect(a2uiDataViews.previousOverlay).toBe('docs/development/receipts/compact-history-retention-overlay.json');
 expect(a2uiDataViews.previousOverlaySha256).toBe(sha(compactHistoryBytes));
 const a2uiDataViewsRows=indexRows<Change>(a2uiDataViews);
 expect([...a2uiDataViewsRows.keys()]).toEqual(['docs/runtime-flows.md']);
 const v3ContinuityPath='docs/development/receipts/v3-session-continuity-retention-overlay.json';
 const v3ContinuityBytes=readFileSync(resolve(root,v3ContinuityPath));
 const v3Continuity=JSON.parse(v3ContinuityBytes.toString('utf8'));
 expect(v3Continuity.sourceParent).toBe('2f31d977b9f8718b6375ede7ccd41b0c742967de');
 expect(v3Continuity.baseManifest).toBe(manifestPath);
 expect(v3Continuity.baseManifestSha256).toBe(sha(manifestBytes));
 expect(v3Continuity.previousOverlay).toBe(a2uiDataViewsPath);
 expect(v3Continuity.previousOverlaySha256).toBe(sha(a2uiDataViewsBytes));
 const v3ContinuityRows=indexRows<Change>(v3Continuity);
 expect([...v3ContinuityRows.keys()]).toEqual([defaultRuntimePath]);
 const sdk180=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/earendil-180-retention-overlay.json'),'utf8'));
 expect(sdk180.sourceParent).toBe('cce09148961ab224f9cfa9fab3a0f48425a5d4fc');
 expect(sdk180.baseManifest).toBe(manifestPath);
 expect(sdk180.baseManifestSha256).toBe(sha(manifestBytes));
 expect(sdk180.previousOverlay).toBe(v3ContinuityPath);
 expect(sdk180.previousOverlaySha256).toBe(sha(v3ContinuityBytes));
 const sdk180Rows=indexRows<Change>(sdk180);
 expect([...sdk180Rows.keys()]).toEqual([defaultRuntimePath,'runtime/src/db/native-routing-policy.ts']);
 const modelThinkingPath='docs/development/receipts/model-thinking-admission-retention-overlay.json';
 const modelThinkingBytes=readFileSync(resolve(root,modelThinkingPath));
 const modelThinking=JSON.parse(modelThinkingBytes.toString('utf8'));
 expect(modelThinking.sourceParent).toBe('752ad0bece40417dca196d18b0175a45669324ec');
 expect(modelThinking.baseManifest).toBe(manifestPath);
 expect(modelThinking.baseManifestSha256).toBe(sha(manifestBytes));
 expect(modelThinking.previousOverlay).toBe('docs/development/receipts/earendil-180-retention-overlay.json');
 expect(modelThinking.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,modelThinking.previousOverlay))));
 const modelThinkingRows=indexRows<Change>(modelThinking);
 expect([...modelThinkingRows.keys()]).toEqual([hostRuntimePath]);
 const nativeRetryDefaultPath='docs/development/receipts/native-retry-default-retention-overlay.json';
 const nativeRetryDefaultBytes=readFileSync(resolve(root,nativeRetryDefaultPath));
 const nativeRetryDefault=JSON.parse(nativeRetryDefaultBytes.toString('utf8'));
 expect(nativeRetryDefault.sourceParent).toBe('4b0af6c5ae4979bd9f6a50359977f6a4bc9a6446');
 expect(nativeRetryDefault.baseManifest).toBe(manifestPath);
 expect(nativeRetryDefault.baseManifestSha256).toBe(sha(manifestBytes));
 expect(nativeRetryDefault.previousOverlay).toBe(modelThinkingPath);
 expect(nativeRetryDefault.previousOverlaySha256).toBe(sha(modelThinkingBytes));
 const nativeRetryDefaultRows=indexRows<Change>(nativeRetryDefault);
 expect([...nativeRetryDefaultRows.keys()]).toEqual(['runtime/durable-engine/src/host-model-failure.ts']);
 const hudGpuRefresh=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/hud-gpu-refresh-retention-overlay.json'),'utf8'));
 expect(hudGpuRefresh.sourceParent).toBe('b58cf1f7b771e9e59bad96207f9a13e8b74e379c');
 expect(hudGpuRefresh.baseManifest).toBe(manifestPath);
 expect(hudGpuRefresh.baseManifestSha256).toBe(sha(manifestBytes));
 expect(hudGpuRefresh.previousOverlay).toBe(nativeRetryDefaultPath);
 expect(hudGpuRefresh.previousOverlaySha256).toBe(sha(nativeRetryDefaultBytes));
 const hudGpuRefreshRows=indexRows<Change>(hudGpuRefresh);
 expect([...hudGpuRefreshRows.keys()]).toEqual(['runtime/src/channels/web/core/web-channel-contracts.ts']);

 const unsubmittedPreviousPath='docs/development/receipts/hud-gpu-refresh-retention-overlay.json';
 const scheduledUnsubmitted=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/scheduled-unsubmitted-retention-overlay.json'),'utf8'));
 expect(scheduledUnsubmitted.sourceParent).toBe('0eb9b20a077fecb75ea2be1ce17a17da6d35aeeb');
 expect(scheduledUnsubmitted.baseManifest).toBe(manifestPath);
 expect(scheduledUnsubmitted.baseManifestSha256).toBe(sha(manifestBytes));
 expect(scheduledUnsubmitted.previousOverlay).toBe(unsubmittedPreviousPath);
 expect(scheduledUnsubmitted.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,unsubmittedPreviousPath))));
 const scheduledUnsubmittedRows=indexRows<Change>(scheduledUnsubmitted);
 expect([...scheduledUnsubmittedRows.keys()]).toEqual(['runtime/src/service-effects/current-piclaw/scheduled-run-store.ts','runtime/src/task-scheduler.ts']);
 const allowancePreviousPath='docs/development/receipts/scheduled-unsubmitted-retention-overlay.json';
 const allowances=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/subscription-allowances-retention-overlay.json'),'utf8'));
 expect(allowances.sourceParent).toBe('e214e47b29e30334dd045b3c4ca5d1712ee0dffe');
 expect(allowances.baseManifest).toBe(manifestPath);
 expect(allowances.baseManifestSha256).toBe(sha(manifestBytes));
 expect(allowances.previousOverlay).toBe(allowancePreviousPath);
 expect(allowances.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,allowancePreviousPath))));
 const allowanceRows=indexRows<Change>(allowances);
 expect([...allowanceRows.keys()]).toEqual(["runtime/src/agent-pool.ts", "runtime/src/agent-pool/runtime-facade.ts", "runtime/src/channels/web/http/dispatch-agent.ts"]);
 const babylonPreviousPath='docs/development/receipts/subscription-allowances-retention-overlay.json';
 const babylonRemoval=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/babylon-vendor-removal-retention-overlay.json'),'utf8'));
 expect(babylonRemoval.sourceParent).toBe('8a944a2037994d584624543cc4e058c50131b56e');
 expect(babylonRemoval.baseManifest).toBe(manifestPath);
 expect(babylonRemoval.baseManifestSha256).toBe(sha(manifestBytes));
 expect(babylonRemoval.previousOverlay).toBe(babylonPreviousPath);
 expect(babylonRemoval.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,babylonPreviousPath))));
 const babylonRemovalRows=indexRows<Change>(babylonRemoval);
 expect([...babylonRemovalRows.keys()]).toEqual(['docs/tools-and-skills.md']);

 const addonRangesPreviousPath='docs/development/receipts/babylon-vendor-removal-retention-overlay.json';
 const addonRanges=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/addon-compatibility-ranges-retention-overlay.json'),'utf8'));
 expect(addonRanges.sourceParent).toBe('130c86787d9f5c387ef6b5c843fdfd82b00ddbcc');
 expect(addonRanges.baseManifest).toBe(manifestPath);
 expect(addonRanges.baseManifestSha256).toBe(sha(manifestBytes));
 expect(addonRanges.previousOverlay).toBe(addonRangesPreviousPath);
 expect(addonRanges.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,addonRangesPreviousPath))));
 const addonRangesRows=indexRows<Change>(addonRanges);
 expect([...addonRangesRows.keys()]).toEqual(['runtime/durable-engine/src/host-extension-catalog.ts','runtime/scripts/lib/native-recovery-unit.ts','runtime/src/channels/web/core/web-channel-contracts.ts']);

 const schedulingPreviousPath='docs/development/receipts/addon-compatibility-ranges-retention-overlay.json';
 const nativeScheduling=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/native-scheduling-tools-retention-overlay.json'),'utf8'));
 expect(nativeScheduling.sourceParent).toBe('42e71eaaa3ff225fffc5a9591da2ee448b70dc8d');
 expect(nativeScheduling.baseManifest).toBe(manifestPath);
 expect(nativeScheduling.baseManifestSha256).toBe(sha(manifestBytes));
 expect(nativeScheduling.previousOverlay).toBe(schedulingPreviousPath);
 expect(nativeScheduling.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,schedulingPreviousPath))));
 const nativeSchedulingRows=indexRows<Change>(nativeScheduling);
 expect([...nativeSchedulingRows.keys()]).toEqual([
  'docs/architecture.md',
  'docs/tools-and-skills.md',
  'runtime/durable-engine/src/default-application-runtime.ts',
  'runtime/durable-engine/src/host-runtime.ts',
  'runtime/src/extensions/scheduled-tasks.ts',
  'runtime/src/scheduled-task-query-service.ts',
  'runtime/src/service-effects/tool-preparation/manifest.ts',
  'runtime/src/task-scheduler.ts',
 ]);

 const workersPreviousPath='docs/development/receipts/native-scheduling-tools-retention-overlay.json';
 const workers=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/compiled-core-workers-retention-overlay.json'),'utf8'));
 expect(workers.sourceParent).toBe('37600618e3b765a3947abfd6408abc532a65a4c2');
 expect(workers.baseManifest).toBe(manifestPath);
 expect(workers.baseManifestSha256).toBe(sha(manifestBytes));
 expect(workers.previousOverlay).toBe(workersPreviousPath);
 expect(workers.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,workersPreviousPath))));
 const workersRows=indexRows<Change>(workers);
 expect([...workersRows.keys()]).toEqual([defaultRuntimePath]);

 const compiledAddonsPreviousPath='docs/development/receipts/compiled-core-workers-retention-overlay.json';
 const compiledAddons=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/compiled-core-addons-retention-overlay.json'),'utf8'));
 expect(compiledAddons.sourceParent).toBe('e8bea958dad19331f1e2d8ec979b08342e491289');
 expect(compiledAddons.baseManifest).toBe(manifestPath);
 expect(compiledAddons.baseManifestSha256).toBe(sha(manifestBytes));
 expect(compiledAddons.previousOverlay).toBe(compiledAddonsPreviousPath);
 expect(compiledAddons.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,compiledAddonsPreviousPath))));
 const compiledAddonRows=indexRows<Change>(compiledAddons);
 expect([...compiledAddonRows.keys()]).toEqual([defaultRuntimePath,'runtime/durable-engine/src/host-extension-catalog.ts','runtime/src/addons/runtime-contributions.ts']);

 const composeAdmissionPreviousPath='docs/development/receipts/compiled-core-addons-retention-overlay.json';
 const composeAdmission=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/compose-admission-retention-overlay.json'),'utf8'));
 expect(composeAdmission.sourceParent).toBe('95f7699ca1ce8ce7b186d0ac35053edccf2cc8e8');
 expect(composeAdmission.baseManifest).toBe(manifestPath);
 expect(composeAdmission.baseManifestSha256).toBe(sha(manifestBytes));
 expect(composeAdmission.previousOverlay).toBe(composeAdmissionPreviousPath);
 expect(composeAdmission.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,composeAdmissionPreviousPath))));
 const composeAdmissionRows=indexRows<Change>(composeAdmission);
 expect([...composeAdmissionRows.keys()]).toEqual([bootstrapPath]);

 const nativeForkPreviousPath='docs/development/receipts/compiled-core-addons-retention-overlay.json';
 const nativeFork=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/native-chat-fork-retention-overlay.json'),'utf8'));
 expect(nativeFork.sourceParent).toBe('e908d81856e9a053080ca18ebd0f76492518b1d2');
 expect(nativeFork.baseManifest).toBe(manifestPath);
 expect(nativeFork.baseManifestSha256).toBe(sha(manifestBytes));
 expect(nativeFork.previousOverlay).toBe(nativeForkPreviousPath);
 expect(nativeFork.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,nativeForkPreviousPath))));
 const nativeForkRows=indexRows<Change>(nativeFork);
 expect([...nativeForkRows.keys()]).toEqual([bootstrapPath,defaultRuntimePath,'runtime/src/agent-pool.ts','runtime/src/agent-pool/contracts.ts']);

 const forkMerge=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/native-chat-fork-compose-merge-retention-overlay.json'),'utf8'));
 expect(forkMerge.sourceParent).toBe('3d854bd8dff83b5d6824b83b969d4c6e18e04829');
 expect(forkMerge.incomingParent).toBe('47a2a8c0d473b80251726ccbee6e0c2a26964c3a');
 expect(forkMerge.baseManifest).toBe(manifestPath);
 expect(forkMerge.baseManifestSha256).toBe(sha(manifestBytes));
 expect(forkMerge.previousOverlay).toBe('docs/development/receipts/compose-admission-retention-overlay.json');
 expect(forkMerge.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,forkMerge.previousOverlay))));
 expect(forkMerge.incomingOverlay).toBe('docs/development/receipts/native-chat-fork-retention-overlay.json');
 expect(forkMerge.incomingOverlaySha256).toBe(sha(readFileSync(resolve(root,forkMerge.incomingOverlay))));
 const forkMergeRows=indexRows<Change&{incomingSha256:string}>(forkMerge);
 expect([...forkMergeRows.keys()]).toEqual([bootstrapPath]);
 const forkMergeRow=forkMergeRows.get(bootstrapPath)!;
 const nativeBootstrapRow=nativeForkRows.get(bootstrapPath)!;
 const composeBootstrapRow=composeAdmissionRows.get(bootstrapPath)!;
 expect(nativeBootstrapRow.beforeSha256).toBe(composeBootstrapRow.beforeSha256);
 expect(forkMergeRow.incomingSha256).toBe(nativeBootstrapRow.afterSha256);
 expect(forkMergeRow.afterSha256).not.toBe(forkMergeRow.incomingSha256);
 expect(forkMergeRow.afterSha256).not.toBe(forkMergeRow.beforeSha256);
 const nativeForkLinearRows=new Map([...nativeForkRows].filter(([path])=>path!==bootstrapPath));

 const branchLoaderPreviousPath='docs/development/receipts/native-chat-fork-compose-merge-retention-overlay.json';
 const branchLoader=JSON.parse(readFileSync(resolve(root,'docs/development/receipts/classic-branch-loader-retention-overlay.json'),'utf8'));
 expect(branchLoader.sourceParent).toBe('fb940796a400d8970793d887c6781f5a3aedd883');
 expect(branchLoader.baseManifest).toBe(manifestPath);
 expect(branchLoader.baseManifestSha256).toBe(sha(manifestBytes));
 expect(branchLoader.previousOverlay).toBe(branchLoaderPreviousPath);
 expect(branchLoader.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,branchLoaderPreviousPath))));
 const branchLoaderRows=indexRows<Change>(branchLoader);
 expect([...branchLoaderRows.keys()]).toEqual(['runtime/web/src/api.ts']);

 const diskFull=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-disk-full-retention-overlay.json"),"utf8"));
 expect(diskFull.sourceParent).toBe("d49ae4758e97f2332ea0b7f71c02befc4d552b32");
 expect(diskFull.baseManifest).toBe(manifestPath);
 expect(diskFull.baseManifestSha256).toBe(sha(manifestBytes));
 expect(diskFull.previousOverlay).toBe("docs/development/receipts/classic-branch-loader-retention-overlay.json");
 expect(diskFull.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,diskFull.previousOverlay))));
 const diskFullRows=indexRows<Change>(diskFull);
 expect([...diskFullRows.keys()]).toEqual(["runtime/durable-engine/src/host-model-failure.ts","runtime/durable-engine/src/host-models.ts"]);
 const messageSource=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-message-source-isolation-retention-overlay.json"),"utf8"));
 expect(messageSource.sourceParent).toBe("cabdae19bbec9b4555012347847391310b0211f6");
 expect(messageSource.baseManifest).toBe(manifestPath);
 expect(messageSource.baseManifestSha256).toBe(sha(manifestBytes));
 expect(messageSource.previousOverlay).toBe("docs/development/receipts/native-disk-full-retention-overlay.json");
 expect(messageSource.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,messageSource.previousOverlay))));
 const messageSourceRows=indexRows<Change>(messageSource);
 const entryReader=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-entry-reader-retention-overlay.json"),"utf8"));
 expect(entryReader.sourceParent).toBe("77e2acfb000d3c59fb728d18e6a0b6ea1cae7b82");
 expect(entryReader.baseManifest).toBe(manifestPath);
 expect(entryReader.baseManifestSha256).toBe(sha(manifestBytes));
 expect(entryReader.previousOverlay).toBe("docs/development/receipts/native-message-source-isolation-retention-overlay.json");
 expect(entryReader.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,entryReader.previousOverlay))));
 const entryReaderRows=indexRows<Change>(entryReader);
 const inboundAttachments=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-inbound-attachments-retention-overlay.json"),"utf8"));
 expect(inboundAttachments.sourceParent).toBe("f0f30cce05300088523b06ae877a0f530acc75fe");
 expect(inboundAttachments.baseManifest).toBe(manifestPath);
 expect(inboundAttachments.baseManifestSha256).toBe(sha(manifestBytes));
 expect(inboundAttachments.previousOverlay).toBe("docs/development/receipts/native-entry-reader-retention-overlay.json");
 expect(inboundAttachments.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,inboundAttachments.previousOverlay))));
 const inboundAttachmentRows=indexRows<Change>(inboundAttachments);
 const classicPicker=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/classic-model-picker-retention-overlay.json"),"utf8"));
 expect(classicPicker.sourceParent).toBe("20744738e694a31750689fcf8f54892ac850923b");
 expect(classicPicker.baseManifest).toBe(manifestPath);
 expect(classicPicker.baseManifestSha256).toBe(sha(manifestBytes));
 expect(classicPicker.previousOverlay).toBe("docs/development/receipts/native-inbound-attachments-retention-overlay.json");
 expect(classicPicker.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,classicPicker.previousOverlay))));
 const classicPickerRows=indexRows<Change>(classicPicker);
 const modelTools=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/model-tools-standardization-retention-overlay.json"),"utf8"));
 expect(modelTools.sourceParent).toBe("be9d04829d8f0ea4769730f17c798d48b3b9f40c");
 expect(modelTools.baseManifest).toBe(manifestPath);
 expect(modelTools.baseManifestSha256).toBe(sha(manifestBytes));
 expect(modelTools.previousOverlay).toBe("docs/development/receipts/classic-model-picker-retention-overlay.json");
 expect(modelTools.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,modelTools.previousOverlay))));
 const modelToolsRows=indexRows<Change>(modelTools);
 const newSessionControls=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-new-session-controls-retention-overlay.json"),"utf8"));
 expect(newSessionControls.sourceParent).toBe("c8aa24597099fcdab2cf174509f45164132ead60");
 expect(newSessionControls.baseManifest).toBe(manifestPath);
 expect(newSessionControls.baseManifestSha256).toBe(sha(manifestBytes));
 expect(newSessionControls.previousOverlay).toBe("docs/development/receipts/model-tools-standardization-retention-overlay.json");
 expect(newSessionControls.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,newSessionControls.previousOverlay))));
 const newSessionControlRows=indexRows<Change>(newSessionControls);
 const darwinOwnership=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-darwin-ownership-retention-overlay.json"),"utf8"));
 expect(darwinOwnership.sourceParent).toBe("ba0564ebf131a5e7b676bd1ed3d020e824511f92");
 expect(darwinOwnership.baseManifest).toBe(manifestPath);
 expect(darwinOwnership.baseManifestSha256).toBe(sha(manifestBytes));
 expect(darwinOwnership.previousOverlay).toBe("docs/development/receipts/native-new-session-controls-retention-overlay.json");
 expect(darwinOwnership.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,darwinOwnership.previousOverlay))));
 const darwinOwnershipRows=indexRows<Change>(darwinOwnership);
 const installedExtensions=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-installed-extension-retention-overlay.json"),"utf8"));
 expect(installedExtensions.sourceParent).toBe("713afc44c900301ca802de7983e8670473ac39e2");
 expect(installedExtensions.baseManifest).toBe(manifestPath);
 expect(installedExtensions.baseManifestSha256).toBe(sha(manifestBytes));
 expect(installedExtensions.previousOverlay).toBe("docs/development/receipts/native-darwin-ownership-retention-overlay.json");
 expect(installedExtensions.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,installedExtensions.previousOverlay))));
 const installedExtensionRows=indexRows<Change>(installedExtensions);
 const submitCorrelation=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/classic-submit-correlation-retention-overlay.json"),"utf8"));
 expect(submitCorrelation.sourceParent).toBe("a0bc533e57d6f49ff7e17fa1d882b8e62d7ba59f");
 expect(submitCorrelation.baseManifest).toBe(manifestPath);
 expect(submitCorrelation.baseManifestSha256).toBe(sha(manifestBytes));
 expect(submitCorrelation.previousOverlay).toBe("docs/development/receipts/native-installed-extension-retention-overlay.json");
 expect(submitCorrelation.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,submitCorrelation.previousOverlay))));
 const submitCorrelationRows=indexRows<Change>(submitCorrelation);
 const mcpAppsPreview=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-mcp-apps-preview-retention-overlay.json"),"utf8"));
 expect(mcpAppsPreview.sourceParent).toBe("bd979ff6fd9bdb40433b4bad175d4baf2a19293c");
 expect(mcpAppsPreview.baseManifest).toBe(manifestPath);
 expect(mcpAppsPreview.baseManifestSha256).toBe(sha(manifestBytes));
 expect(mcpAppsPreview.previousOverlay).toBe("docs/development/receipts/classic-submit-correlation-retention-overlay.json");
 expect(mcpAppsPreview.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,mcpAppsPreview.previousOverlay))));
 const mcpAppsPreviewRows=indexRows<Change>(mcpAppsPreview);
 const connectionInfo=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/classic-connection-info-retention-overlay.json"),"utf8"));
 expect(connectionInfo.sourceParent).toBe("d794521eaf406a24e82bface316389a3d239acb8");
 expect(connectionInfo.baseManifest).toBe(manifestPath);
 expect(connectionInfo.baseManifestSha256).toBe(sha(manifestBytes));
 expect(connectionInfo.previousOverlay).toBe("docs/development/receipts/native-mcp-apps-preview-retention-overlay.json");
 expect(connectionInfo.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,connectionInfo.previousOverlay))));
 const connectionInfoRows=indexRows<Change>(connectionInfo);
 const bunMaintenance=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/bun-1.5-maintenance-retention-overlay.json"),"utf8"));
 expect(bunMaintenance.sourceParent).toBe("756ee6c767e3eb10d504c8e4d63d929bf8226d9c");
 expect(bunMaintenance.baseManifest).toBe(manifestPath);
 expect(bunMaintenance.baseManifestSha256).toBe(sha(manifestBytes));
 expect(bunMaintenance.previousOverlay).toBe("docs/development/receipts/classic-connection-info-retention-overlay.json");
 expect(bunMaintenance.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,bunMaintenance.previousOverlay))));
 const bunMaintenanceRows=indexRows<Change>(bunMaintenance);
 const mountedView=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/mcp-app-mounted-view-retention-overlay.json"),"utf8"));
 expect(mountedView.sourceParent).toBe("c7f9cb7bc551527f85df4ee1aeedacbd0329e649");
 expect(mountedView.baseManifest).toBe(manifestPath);
 expect(mountedView.baseManifestSha256).toBe(sha(manifestBytes));
 expect(mountedView.previousOverlay).toBe("docs/development/receipts/bun-1.5-maintenance-retention-overlay.json");
 expect(mountedView.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,mountedView.previousOverlay))));
 const mountedViewRows=indexRows<Change>(mountedView);
 const mcpAppCsp=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/mcp-app-resource-csp-retention-overlay.json"),"utf8"));
 expect(mcpAppCsp.sourceParent).toBe("b8ccd52c6ba1bf7f9360cd5737f72c5c4d5e709d");
 expect(mcpAppCsp.baseManifest).toBe(manifestPath);
 expect(mcpAppCsp.baseManifestSha256).toBe(sha(manifestBytes));
 expect(mcpAppCsp.previousOverlay).toBe("docs/development/receipts/mcp-app-mounted-view-retention-overlay.json");
 expect(mcpAppCsp.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,mcpAppCsp.previousOverlay))));
 const mcpAppCspRows=indexRows<Change>(mcpAppCsp);
 const mcpAppLive=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/mcp-app-live-open-retention-overlay.json"),"utf8"));
 expect(mcpAppLive.sourceParent).toBe("23ffc75a268b078e0583b318bb519635fb15ef4c");
 expect(mcpAppLive.baseManifest).toBe(manifestPath);
 expect(mcpAppLive.baseManifestSha256).toBe(sha(manifestBytes));
 expect(mcpAppLive.previousOverlay).toBe("docs/development/receipts/mcp-app-resource-csp-retention-overlay.json");
 expect(mcpAppLive.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,mcpAppLive.previousOverlay))));
 const mcpAppLiveRows=indexRows<Change>(mcpAppLive);
 const mcpAppConsent=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/mcp-app-consent-retention-overlay.json"),"utf8"));
 expect(mcpAppConsent.sourceParent).toBe("31341c91962601aecc0586528046fbce39388ad0");
 expect(mcpAppConsent.baseManifest).toBe(manifestPath);
 expect(mcpAppConsent.baseManifestSha256).toBe(sha(manifestBytes));
 expect(mcpAppConsent.previousOverlay).toBe("docs/development/receipts/mcp-app-live-open-retention-overlay.json");
 expect(mcpAppConsent.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,mcpAppConsent.previousOverlay))));
 const mcpAppConsentRows=indexRows<Change>(mcpAppConsent);
 const bunNetwork=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/bun-1.5-network-retention-overlay.json"),"utf8"));
 expect(bunNetwork.baseManifest).toBe(manifestPath);
 expect(bunNetwork.baseManifestSha256).toBe(sha(manifestBytes));
 expect(bunNetwork.previousOverlay).toBe("docs/development/receipts/mcp-app-consent-retention-overlay.json");
 expect(bunNetwork.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,bunNetwork.previousOverlay))));
 const bunNetworkRows=indexRows<Change>(bunNetwork);
 const bunLatency=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/bun-1.5-latency-retention-overlay.json"),"utf8"));
 expect(bunLatency.baseManifest).toBe(manifestPath);
 expect(bunLatency.baseManifestSha256).toBe(sha(manifestBytes));
 expect(bunLatency.previousOverlay).toBe("docs/development/receipts/bun-1.5-network-retention-overlay.json");
 expect(bunLatency.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,bunLatency.previousOverlay))));
 const bunLatencyRows=indexRows<Change>(bunLatency);
 const imageTools=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-image-tools-retention-overlay.json"),"utf8"));
 expect(imageTools.baseManifest).toBe(manifestPath);
 expect(imageTools.baseManifestSha256).toBe(sha(manifestBytes));
 expect(imageTools.previousOverlay).toBe("docs/development/receipts/bun-1.5-latency-retention-overlay.json");
 expect(imageTools.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,imageTools.previousOverlay))));
 const imageToolsRows=indexRows<Change>(imageTools);
 expect([...imageToolsRows.keys()]).toEqual(["docs/tools-and-skills.md",defaultRuntimePath,"runtime/src/extensions/tool-capabilities.ts"]);
 const deepZoom=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/deep-zoom-retention-overlay.json"),"utf8"));
 expect(deepZoom.baseManifest).toBe(manifestPath);
 expect(deepZoom.baseManifestSha256).toBe(sha(manifestBytes));
 expect(deepZoom.previousOverlay).toBe("docs/development/receipts/native-image-tools-retention-overlay.json");
 expect(deepZoom.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,deepZoom.previousOverlay))));
 const deepZoomRows=indexRows<Change>(deepZoom);
 expect([...deepZoomRows.keys()]).toEqual(["runtime/src/extensions/tool-capabilities.ts"]);
 const sharpRetirement=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/sharp-retirement-retention-overlay.json"),"utf8"));
 expect(sharpRetirement.baseManifest).toBe(manifestPath);
 expect(sharpRetirement.baseManifestSha256).toBe(sha(manifestBytes));
 expect(sharpRetirement.previousOverlay).toBe("docs/development/receipts/deep-zoom-retention-overlay.json");
 expect(sharpRetirement.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,sharpRetirement.previousOverlay))));
 const sharpRetirementRows=indexRows<Change>(sharpRetirement);
 expect([...sharpRetirementRows.keys()]).toEqual(["docs/architecture.md","docs/tools-and-skills.md"]);
 const liveActivity=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/classic-live-activity-retention-overlay.json"),"utf8"));
 expect(liveActivity.sourceParent).toBe("abf98ae5277a27182ae520c5fd1279a1421be119");
 expect(liveActivity.baseManifest).toBe(manifestPath);
 expect(liveActivity.baseManifestSha256).toBe(sha(manifestBytes));
 expect(liveActivity.previousOverlay).toBe("docs/development/receipts/sharp-retirement-retention-overlay.json");
 expect(liveActivity.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,liveActivity.previousOverlay))));
 const liveActivityRows=indexRows<Change>(liveActivity);
 expect([...liveActivityRows.keys()]).toEqual(["runtime/web/src/api.ts"]);
 const compiledAddonLoader=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/compiled-addon-loader-retention-overlay.json"),"utf8"));
 expect(compiledAddonLoader.baseManifest).toBe(manifestPath);
 expect(compiledAddonLoader.baseManifestSha256).toBe(sha(manifestBytes));
 expect(compiledAddonLoader.previousOverlay).toBe("docs/development/receipts/classic-live-activity-retention-overlay.json");
 expect(compiledAddonLoader.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,compiledAddonLoader.previousOverlay))));
 const compiledAddonLoaderRows=indexRows<Change>(compiledAddonLoader);
 expect([...compiledAddonLoaderRows.keys()]).toEqual(["runtime/durable-engine/src/host-extension-catalog.ts"]);
 const nativeSsh=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-ssh-retention-overlay.json"),"utf8"));
 expect(nativeSsh.baseManifest).toBe(manifestPath);
 expect(nativeSsh.baseManifestSha256).toBe(sha(manifestBytes));
 expect(nativeSsh.previousOverlay).toBe("docs/development/receipts/compiled-addon-loader-retention-overlay.json");
 expect(nativeSsh.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,nativeSsh.previousOverlay))));
 const nativeSshRows=indexRows<Change>(nativeSsh);
 expect([...nativeSshRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts","runtime/src/service-effects/tool-preparation/manifest.ts"]);
 const workspaceTools=JSON.parse(readFileSync(resolve(root,"docs/development/receipts/native-workspace-tools-retention-overlay.json"),"utf8"));
 expect(workspaceTools.baseManifest).toBe(manifestPath);
 expect(workspaceTools.baseManifestSha256).toBe(sha(manifestBytes));
 expect(workspaceTools.previousOverlay).toBe("docs/development/receipts/native-ssh-retention-overlay.json");
 expect(workspaceTools.previousOverlaySha256).toBe(sha(readFileSync(resolve(root,workspaceTools.previousOverlay))));
 const workspaceToolsRows=indexRows<Change>(workspaceTools);
 expect([...workspaceToolsRows.keys()]).toEqual(["docs/tools-and-skills.md","runtime/durable-engine/src/default-application-runtime.ts"]);
 expect([...bunLatencyRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts","runtime/durable-engine/src/host-extension-catalog.ts","runtime/durable-engine/src/host-models.ts"]);
 expect([...bunNetworkRows.keys()]).toEqual(["runtime/durable-engine/src/host-model-failure.ts"]);
 expect([...mcpAppConsentRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts"]);
 expect([...mcpAppLiveRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts"]);
 expect([...mcpAppCspRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts"]);
 expect([...mountedViewRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts"]);
 expect([...bunMaintenanceRows.keys()]).toEqual(["runtime/durable-engine/src/host-runtime.ts"]);
 expect([...connectionInfoRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts","runtime/src/extensions/tool-capabilities.ts"]);
 expect([...mcpAppsPreviewRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts","runtime/src/channels/web/http/dispatch-agent.ts"]);
 expect([...submitCorrelationRows.keys()]).toEqual(["runtime/scripts/schema-ownership.json","runtime/src/db/connection.ts","runtime/web/src/api.ts"]);
 expect([...installedExtensionRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts","runtime/durable-engine/src/host-extension-catalog.ts","runtime/src/channels/web/core/web-channel-contracts.ts"]);
 expect([...darwinOwnershipRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts"]);
 expect([...newSessionControlRows.keys()]).toEqual(["runtime/durable-engine/src/application-bootstrap.ts","runtime/durable-engine/src/default-application-runtime.ts","runtime/src/agent-pool.ts","runtime/src/agent-pool/contracts.ts"]);
 expect([...modelToolsRows.keys()].sort()).toEqual(["docs/architecture.md","docs/tools-and-skills.md","runtime/src/agent-pool/runtime-facade.ts","runtime/src/channels/web/agent/agent-status.ts","runtime/src/extensions/index.ts","runtime/src/extensions/tool-capabilities.ts","runtime/src/service-effects/tool-preparation/manifest.ts","runtime/src/service-effects/tool-preparation/policy.ts"]);
 expect([...classicPickerRows.keys()].sort()).toEqual(["runtime/src/agent-pool.ts","runtime/src/agent-pool/runtime-facade.ts","runtime/src/channels/web/agent/agent-status.ts","runtime/src/channels/web/http/dispatch-agent.ts","runtime/web/src/api.ts","runtime/web/src/ui/model-catalogue.ts","runtime/web/static/classic/css/settings.css"]);
 expect([...inboundAttachmentRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts"]);
 expect([...entryReaderRows.keys()]).toEqual(["runtime/durable-engine/src/application-bootstrap.ts"]);
 expect([...messageSourceRows.keys()]).toEqual(["runtime/durable-engine/src/default-application-runtime.ts","runtime/durable-engine/src/host-bindings.ts","runtime/durable-engine/src/host-model-failure.ts","runtime/durable-engine/src/host-models.ts"]);

 expect(goalCore.sourceParent).toBe('6859b3e6a53b8a0f13f362ad169041f3318d1643');
 expect(goalCore.previousOverlay).toBe(importNamesPath);
 expect(goalCore.previousOverlaySha256).toBe(sha(importNamesBytes));
 expect(goalCore.baseManifestSha256).toBe(sha(manifestBytes));
 const advance=(path:string,expected:string,layers:ReadonlyMap<string,Change>[])=>{
  for(const layer of layers){
   const change=layer.get(path);
   if(!change)continue;
   expect(change.beforeSha256,path).toBe(expected);
   expect(change.purpose.length).toBeGreaterThan(20);
   expected=change.afterSha256;
  }
  return expected;
 };
 expect(manifest.baselineEntries).toBe(105);expect(manifest.rows).toHaveLength(105);expect(manifest.deletedPaths).toBe(37);
 expect(new Set(manifest.rows.map((r:{repo:string;path:string})=>r.repo+':'+r.path)).size).toBe(105);
 for(const row of manifest.rows){if(row.repo!=='core')continue;const path=resolve(root,row.path);
  if(row.state==='deleted'){
   expect([...commonLayers,...rssLayers,...a2uiLayers,...delegateLayers,mergeRows,delegateMergeRows,ownedRows,generationContextRows,planRequestRows,erasureRows,terminalProjectionRows,startupDocumentRows,coldStartupRows,goalRevocationRows,toolFilterResetRows,scheduledSourceIsolationRows,classicSessionListRows,unconfiguredStartupRows,copilotGeminiRows,releasedAddonAdmissionRows,legacyToolFactoryRows,batchImportRows,importNamesRows,nativeSchedulingRows,workersRows,compiledAddonRows,composeAdmissionRows,nativeForkLinearRows,forkMergeRows,branchLoaderRows,diskFullRows,messageSourceRows,entryReaderRows,inboundAttachmentRows,classicPickerRows,modelToolsRows,newSessionControlRows,darwinOwnershipRows,installedExtensionRows,submitCorrelationRows,mcpAppsPreviewRows,connectionInfoRows,bunMaintenanceRows,mountedViewRows,mcpAppCspRows,mcpAppLiveRows,mcpAppConsentRows,bunNetworkRows,bunLatencyRows,imageToolsRows,deepZoomRows,sharpRetirementRows,liveActivityRows,compiledAddonLoaderRows,nativeSshRows,workspaceToolsRows].some(layer=>layer.has(row.path))).toBe(false);
   expect(existsSync(path),row.path).toBe(false);
  }else{
   // Both merge parents start at their stated common tip, not at each other's tip.
   const commonTip=advance(row.path,row.currentSha256,commonLayers);
   const rssTip=advance(row.path,commonTip,rssLayers);
   const a2uiIncomingTip=advance(row.path,commonTip,a2uiLayers);
   const incomingTip=advance(row.path,a2uiIncomingTip,delegateLayers);
   const resolution=mergeRows.get(row.path);
   if(resolution){
    expect(resolution.incomingSha256,row.path).toBe(a2uiIncomingTip);
    expect(a2uiIncomingTip,row.path).not.toBe(commonTip);
    expect(resolution.afterSha256,row.path).not.toBe(rssTip);
    if(row.path===bootstrapPath){
     expect(rssTip,row.path).toBe(commonTip);
     expect(resolution.afterSha256,row.path).toBe(a2uiIncomingTip);
    }else{
     expect(rssTip,row.path).not.toBe(commonTip);
     expect(resolution.afterSha256,row.path).not.toBe(a2uiIncomingTip);
    }
   }
   let mergedTip=advance(row.path,rssTip,[mergeRows]);
   const delegateResolution=delegateMergeRows.get(row.path);
   if(delegateResolution){
    expect(delegateResolution.incomingSha256,row.path).toBe(incomingTip);
    if(row.path===defaultRuntimePath){
     expect(mergedTip,row.path).toBe(commonTip);
     expect(delegateResolution.afterSha256,row.path).toBe(incomingTip);
    }else if(row.path===hostRuntimePath){
     expect(mergedTip,row.path).not.toBe(incomingTip);
     expect(delegateResolution.afterSha256,row.path).not.toBe(mergedTip);
     expect(delegateResolution.afterSha256,row.path).not.toBe(incomingTip);
    }
   }
   mergedTip=advance(row.path,mergedTip,[delegateMergeRows,ownedRows,generationContextRows,planRequestRows,erasureRows,terminalProjectionRows,startupDocumentRows,coldStartupRows,goalRevocationRows,toolFilterResetRows,scheduledSourceIsolationRows,classicSessionListRows,unconfiguredStartupRows,copilotGeminiRows,releasedAddonAdmissionRows,legacyToolFactoryRows,batchImportRows,importNamesRows,goalCoreRows,durableChatRows,classicMissingModelRows,nativeAnswerAttachmentRows,classicAttachmentPillRows,nativeAddonCompatibilityRows,nativeGoalCancellationRows,compactHistoryRows,a2uiDataViewsRows,v3ContinuityRows,sdk180Rows,modelThinkingRows,nativeRetryDefaultRows,hudGpuRefreshRows,scheduledUnsubmittedRows,allowanceRows,babylonRemovalRows,addonRangesRows,nativeSchedulingRows,workersRows,compiledAddonRows,composeAdmissionRows,nativeForkLinearRows,forkMergeRows,branchLoaderRows,diskFullRows,messageSourceRows,entryReaderRows,inboundAttachmentRows,classicPickerRows,modelToolsRows,newSessionControlRows,darwinOwnershipRows,installedExtensionRows,submitCorrelationRows,mcpAppsPreviewRows,connectionInfoRows,bunMaintenanceRows,mountedViewRows,mcpAppCspRows,mcpAppLiveRows,mcpAppConsentRows,bunNetworkRows,bunLatencyRows,imageToolsRows,deepZoomRows,sharpRetirementRows,liveActivityRows,compiledAddonLoaderRows,nativeSshRows,workspaceToolsRows]);
   expect(sha(readFileSync(path)),row.path).toBe(mergedTip);
   expect(row.currentPurpose.length).toBeGreaterThan(20);
  }
 }
});
test('retirement accounting charges current additions and does not credit unrelated/generated/test changes',()=>{
 const r=manifest.reduction;expect(r.conservativeAttributedNet).toBe(r.accepted1881.physical+r.accepted1878.physical+r.currentCoreHandwrittenProduction.net+r.addon236Runtime.net);
 expect(r.currentCoreHandwrittenProduction.net).toBe(29);expect(r.addon236Runtime.net).toBe(20);
 expect(r.accounting).toContain('credited once');expect(r.accounting).toContain('no backend deletion credit');
 expect(manifest.scopeExclusion).toContain('Cheapskate explicitly deferred');
});
