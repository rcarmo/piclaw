import{t,o,a,n,i,r,e}from"./app-863dk79s.js";import{O,$n,x,En,pe,V,In}from"./app-v0srsd8d.js";import{u}from"./app-ah7jc83j.js";import{Ee,Yn,s}from"./app-a8q8a9jw.js";var Ct=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,Tt=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`;function ae(l,p){if(l===""||l===null||l===void 0)return p;let g=Number(l);return Number.isFinite(g)?g:p}function le(l,{min:p=-1/0,max:g=1/0}={}){let d=Number.isFinite(Number(p))?Number(p):-1/0,v=Number.isFinite(Number(g))?Number(g):1/0;return Math.min(v,Math.max(d,Number(l)))}function Re(l,{fallback:p=0,min:g=-1/0,max:d=1/0}={}){let v=ae(l,p);return le(v,{min:g,max:d})}function xe(l,{direction:p=1,step:g=1,fallback:d=0,min:v=-1/0,max:b=1/0}={}){let k=Re(l,{fallback:d,min:v,max:b}),w=Math.abs(ae(g,1))||1,P=Number(p)<0?-1:1;return le(k+P*w,{min:v,max:b})}function m({value:l,min:p,max:g,step:d=1,fallback:v,width:b="80px",disabled:k=!1,label:w,id:P,onChange:S}){let C=Number.isFinite(Number(v))?Number(v):Re(l,{fallback:0,min:p,max:g}),[N,D]=t(String(l??C)),T=n(!1);o(()=>{if(!T.current)D(String(l??C))},[l,C]);let _=r((y)=>{T.current=!1;let R=Re(y,{fallback:C,min:p,max:g});D(String(R)),S?.(R)},[C,p,g,S]),F=r((y)=>{T.current=!1;let R=xe(l,{direction:y,step:d,fallback:C,min:p,max:g});D(String(R)),S?.(R)},[C,g,p,S,d,l]);return e`
        <span class="settings-number-stepper">
            <button
                type="button"
                class="settings-number-step-btn"
                aria-label=${`Decrease ${w||"value"}`}
                title=${`Decrease ${w||"value"}`}
                disabled=${k}
                onClick=${()=>F(-1)}
            >−</button>
            <input
                id=${P}
                aria-label=${w||void 0}
                aria-invalid=${T.current&&(N.trim()===""||!Number.isFinite(Number(N))||p!=null&&Number(N)<p||g!=null&&Number(N)>g)?"true":void 0}
                class="settings-number-input"
                type="text"
                inputmode="numeric"
                pattern="[0-9]*"
                value=${N}
                disabled=${k}
                style=${`width:${b}`}
                onInput=${(y)=>{T.current=!0,D(y.target.value)}}
                onBlur=${(y)=>_(y.target.value)}
                onKeyDown=${(y)=>{if(y.key==="Enter")y.preventDefault(),_(y.target.value),y.target.blur()}}
            />
            <button
                type="button"
                class="settings-number-step-btn"
                aria-label=${`Increase ${w||"value"}`}
                title=${`Increase ${w||"value"}`}
                disabled=${k}
                onClick=${()=>F(1)}
            >+</button>
        </span>
    `}function ce(l,p){let g=String(l||"").trim();if(!g)return"";if(g.startsWith("data:")||g.startsWith("blob:"))return g;return p==="agent"||p==="user"?`/avatar/${p}`:""}function de({value:l,kind:p,label:g,onChange:d}){let{t:v}=s(),b=n(null),[k,w]=t(ce(l,p));o(()=>{w(ce(l,p))},[p,l]);let P=r((S)=>{let C=S.target.files?.[0];if(!C)return;let N=new FileReader;N.onload=()=>{let D=N.result;w(D),d?.(D)},N.readAsDataURL(C)},[d]);return e`
        <button type="button" class="settings-avatar-inline" data-settings-button="unstyled" onClick=${()=>b.current?.click()}
            title=${v("settings.general.avatarUpload")} aria-label=${`${v("settings.general.avatarUpload")}: ${g}`}>
            ${k?e`<img src=${k} alt="" />`:e`<span class="settings-avatar-placeholder" aria-hidden="true">+</span>`}
        </button>
        <input type="file" accept="image/*" ref=${b} style="display:none" tabindex="-1" aria-hidden="true" onChange=${P} />
    `}function ue(l={}){return{userName:l.userName||"",userAvatar:l.userAvatar||"",assistantName:l.assistantName||"",assistantAvatar:l.assistantAvatar||"",workspaceUploadLimitMb:l.workspaceUploadLimitMb??256}}var Ce=0;function se({settingsData:l,setStatus:p,mergeSettingsData:g}){let{t:d}=s(),v=n(null);if(!v.current)v.current=`settings-general-${++Ce}`;let b=v.current,k=(M)=>`${b}-general-${M}`,[w,P]=t(""),[S,C]=t(""),[N,D]=t(""),[T,_]=t(""),[F,y]=t(256),[R,W]=t(!1),H=n(""),z=n(null),A=n(!0);o(()=>(A.current=!0,()=>{A.current=!1}),[]);let U=r((M)=>{let I=ue(M);P(I.userName),C(I.userAvatar),D(I.assistantName),_(I.assistantAvatar),y(I.workspaceUploadLimitMb),H.current=JSON.stringify(I)},[]);o(()=>{U(l||{})},[l,U]);let K=i(()=>JSON.stringify(ue({userName:w,userAvatar:S,assistantName:N,assistantAvatar:T,workspaceUploadLimitMb:F})),[w,S,N,T,F]);o(()=>{if(K===H.current)return;if(z.current)clearTimeout(z.current);return z.current=setTimeout(async()=>{if(!A.current)return;try{let M=await fetch("/agent/settings/general",{method:"POST",headers:{"Content-Type":"application/json"},body:K}),I=await M.json().catch(()=>({}));if(!A.current)return;if(!M.ok||!I?.ok||!I?.settings)throw Error(I?.error||`Failed to save general settings (${M.status})`);H.current=K,g?.(I.settings),p?.(null),W(!0),setTimeout(()=>{if(A.current)W(!1)},4000)}catch(M){if(console.warn("[settings/general] Failed to persist general settings snapshot.",M),A.current)p?.(String(M?.message||M),"error")}},800),()=>{if(z.current)clearTimeout(z.current)}},[K,g,p]);let Q=typeof window<"u"&&window.isSecureContext;return e`
        <div class="settings-section">
            ${R&&e`
                <div class="settings-general-applied-notice" role="status" aria-live="polite">
                    ${d("settings.appliedNotice")}
                </div>
            `}
            <h3>${d("settings.general.identity")}</h3>
            <div class="settings-row">
                <label for=${k("user")}>${d("settings.general.userLabel")}</label>
                <div class="settings-identity-field">
                    <${de} kind="user" label=${d("settings.general.userLabel")} value=${S} onChange=${C} />
                    <input id=${k("user")} type="text" value=${w} onInput=${(M)=>P(M.target.value)} placeholder=${d("settings.general.yourName")} />
                </div>
            </div>
            <div class="settings-row">
                <label for=${k("agent")}>${d("settings.general.agentLabel")}</label>
                <div class="settings-identity-field">
                    <${de} kind="agent" label=${d("settings.general.agentLabel")} value=${T} onChange=${_} />
                    <input id=${k("agent")} type="text" value=${N} onInput=${(M)=>D(M.target.value)} placeholder=${d("settings.general.agentName")} />
                </div>
            </div>

            <h3 style="margin-top:20px">${d("settings.general.notifications")}</h3>
            ${Q?e`
                <div class="settings-row">
                    <label>${d("settings.general.browserNotifications")}</label>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span class="settings-hint" style="margin:0">
                            ${d("settings.general.notifSecureHint")}
                        </span>
                    </div>
                </div>
            `:e`
                <div class="settings-row">
                    <label>${d("settings.general.browserNotifications")}</label>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span class="settings-hint" style="margin:0; color: var(--error-color, #e55)">
                            ${d("settings.general.notifInsecureHint")}
                        </span>
                    </div>
                </div>
            `}

            <h3 style="margin-top:20px">${d("settings.general.instanceConfig")}</h3>
            <div class="settings-row">
                <label for=${k("workspace")}>${d("settings.general.uploadLimit")}</label>
                <${m}
                    id=${k("workspace")}
                    label=${d("settings.general.uploadLimit")}
                    value=${F}
                    min=${1}
                    max=${1024}
                    fallback=${256}
                    width="80px"
                    onChange=${y}
                />
                <span class="settings-hint" style="margin:0">${d("settings.general.uploadLimitHint")}</span>
            </div>

            <section class="settings-about" aria-label="About">
                <h3>About</h3>
                <${In} versions=${l?.runtimeVersions} />
            </section>
        </div>
    `}var G=[];function J(l){G.push({ts:performance.now(),label:l})}function Me(){if(!G.length)return;let l=G[0].ts,p=G.map((g)=>`+${(g.ts-l).toFixed(1)}ms ${g.label}`);console.info(`[settings-dialog perf]
`+p.join(`
`));try{window.__piclawSettingsPerfLog=p}catch(g){}try{fetch("/agent/client-perf",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({label:"settings-dialog",lines:p})}).catch((g)=>{})}catch(g){}G.length=0}var ge=null;J("module-eval-start");J("imports-done");var ee=new Map,X=new Map;ee.set("general",se);var $e={general:()=>Promise.resolve(se),authentication:()=>(u("g7wcc4d2"),import("./authentication-g7wcc4d2.js")).then((l)=>l.AuthenticationSection),sessions:()=>(u("1w40vz3y"),import("./sessions-1w40vz3y.js")).then((l)=>l.SessionsSection),compaction:()=>(u("82m1ar6w"),import("./compaction-82m1ar6w.js")).then((l)=>l.CompactionSection),mcp:()=>(u("s7yg9rck"),import("./mcp-s7yg9rck.js")).then((l)=>l.McpSection),keyboard:()=>(u("a7zgqs6c"),import("./keyboard-a7zgqs6c.js")).then((l)=>l.KeyboardSection),workspace:()=>(u("cp1zhkp7"),import("./workspace-cp1zhkp7.js")).then((l)=>l.WorkspaceSection),environment:()=>(u("jbh8w5f8"),import("./environment-jbh8w5f8.js")).then((l)=>l.EnvironmentSection),providers:()=>(u("8d9v684j"),import("./providers-8d9v684j.js")).then((l)=>l.ProvidersSection),models:()=>(u("s2x30rch"),import("./models-s2x30rch.js")).then((l)=>l.ModelsSection),theme:()=>(u("rgnvdbv2"),import("./appearance-rgnvdbv2.js")).then((l)=>l.ThemeSection),"scheduled-tasks":()=>(u("ew7x783a"),import("./scheduled-tasks-ew7x783a.js")).then((l)=>l.ScheduledTasksSection),"quick-actions":()=>(u("d92amgfz"),import("./quick-actions-d92amgfz.js")).then((l)=>l.QuickActionsSection),keychain:()=>(u("gdsbajg0"),import("./keychain-gdsbajg0.js")).then((l)=>l.KeychainSection),tools:()=>(u("9rkkzb4r"),import("./tools-9rkkzb4r.js")).then((l)=>l.ToolsSection),addons:()=>(u("6k44e03z"),import("./addons-6k44e03z.js")).then((l)=>l.AddonsSection)},Z=[{id:"editor",label:"Editor",icon:Ct,order:150,load:()=>(u("qnerggpb"),import("./editor-settings-qnerggpb.js"))},{id:"delegate",label:"Delegate",icon:V(),order:30.25,load:()=>import(O("delegate-settings")).then((p)=>p.registerDelegateSettings({html:e,useState:t,useEffect:o,useCallback:r,registerSettingsPane:x,notifySettingsPanesChanged:pe}))},{id:"goal",label:"Goal",icon:e`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`,order:34,load:()=>import(O("goal-settings")).then((p)=>p.registerGoalSettings({html:e,useState:t,useEffect:o,useCallback:r,useRef:n,registerSettingsPane:x,notifySettingsPanesChanged:pe}))},{id:"developer",label:"Developer",icon:Tt,order:900,load:()=>(u("62zgkavx"),import("./developer-settings-62zgkavx.js"))}],ie=new Map,he=(l)=>Object.hasOwn($e,l)||Z.some((p)=>p.id===l)||En().some((p)=>p.id===l);function Le(l){let p=ee.get(l);if(p)return Promise.resolve(p);let g=X.get(l);if(g)return g;let d=$e[l]().then((v)=>(ee.set(l,v),X.delete(l),v)).catch((v)=>{throw X.delete(l),v});return X.set(l,d),d}function Y(l="Loading…"){return e`
        <div class="settings-loading settings-loading-pane" role="status" aria-live="polite">
            <span class="settings-spinner"></span>
            <span>${l}</span>
        </div>
    `}var Ne=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M8.5 5.9L9.6 2.3h4.8l1.1 3.6 3.7-.8 2.4 4.1-2.6 2.8 2.6 2.8-2.4 4.1-3.7-.8-1.1 3.6H9.6l-1.1-3.6-3.7.8-2.4-4.1L5 12 2.4 9.2l2.4-4.1z"/></svg>`,Ae=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,De=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 4 3 10 9 10"/><path d="M12 7v5l3 3"/></svg>`,Ie=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,Pe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/><path d="M8 7v10"/><path d="M16 7v10"/></svg>`,Be=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M8 13h.01"/><path d="M12 13h.01"/><path d="M16 13h.01"/><path d="M7 17h10"/></svg>`,fe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>`,Te=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="9" width="14" height="10" rx="2"/><circle cx="9" cy="14" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.5" fill="currentColor" stroke="none"/><line x1="12" y1="9" x2="12" y2="5"/><circle cx="12" cy="4" r="1.5"/></svg>`,Fe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c1.1 0 2-.9 2-2 0-.53-.21-1.01-.55-1.36-.34-.36-.55-.84-.55-1.37 0-1.1.9-2 2-2h2.36c3.08 0 5.64-2.56 5.64-5.64C22.9 5.85 18.05 2 12 2z"/><circle cx="8" cy="10" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="7" r="1.5" fill="currentColor" stroke="none"/><circle cx="16" cy="10" r="1.5" fill="currentColor" stroke="none"/></svg>`,je=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M7 3.5 4 6"/><path d="m17 3.5 3 2.5"/></svg>`,Oe=V(),qe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,me=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="3"/><path d="M11 14h9"/><path d="M16 14v-2"/><path d="M19 14v2"/></svg>`,ze=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,ve=[{id:"general",label:"General",icon:Ne,searchable:!1,order:10},{id:"sessions",label:"Sessions",icon:Ae,searchable:!1,order:12},{id:"compaction",label:"Compaction",icon:De,searchable:!1,order:13},{id:"keyboard",label:"Keyboard",icon:Be,searchable:!0,placeholder:"Filter shortcuts…",order:14},{id:"workspace",label:"Workspace",icon:Ie,searchable:!1,order:15},{id:"environment",label:"Environment",icon:Pe,searchable:!0,placeholder:"Filter environment…",order:16},{id:"providers",label:"Providers",icon:fe,searchable:!1,order:20},{id:"models",label:"Models",icon:Te,searchable:!0,placeholder:"Filter models…",order:30},{id:"mcp",label:"MCP",icon:fe,searchable:!1,order:30.5},{id:"theme",label:"Appearance",icon:Fe,searchable:!1,order:11},{id:"scheduled-tasks",label:"Scheduled Tasks",icon:je,searchable:!0,placeholder:"Filter scheduled tasks…",order:65},{id:"quick-actions",label:"Quick Actions",icon:qe,searchable:!0,placeholder:"Filter quick actions…",order:14.5},{id:"authentication",label:"Authentication",icon:me,searchable:!1,order:55},{id:"keychain",label:"Keychain",icon:me,searchable:!0,placeholder:"Filter entries…",order:17},{id:"tools",label:"Tools",icon:Oe,searchable:!0,placeholder:"Filter tools…",order:31},{id:"addons",label:"Add-ons",icon:ze,searchable:!0,placeholder:"Filter add-ons…",order:90}];function Cn({onClose:l=null,variant:p="dialog"}){let g=p==="tab";J("SettingsDialogContent-render-start");let[d,v]=t(()=>{let c=Yn();return c&&he(c)?c:"general"}),[b,k]=t(ge),[w,P]=t(null),[S,C]=t(""),[,N]=t(0),[D,T]=t(()=>Object.fromEntries(ee.entries())),[_,F]=t(null),[y,R]=t({compact:!1,narrow:!1}),W=n(null),H=n(null),z=n(null),{t:A}=s(),U=(c)=>c?.isExtension?c.label:A(`settings.section.${c.id}`),K=(c)=>c?.isExtension?c.placeholder||A("settings.filter"):A(`settings.placeholder.${c.id}`);o(()=>{J("SettingsDialogContent-mounted"),Me()},[]),o(()=>{if(g||!l)return;let c=(h)=>{if(h.key==="Escape")l()};return window.addEventListener("keydown",c),()=>window.removeEventListener("keydown",c)},[g,l]),o(()=>{let c=(h)=>{let f=Ee(h?.detail?.section);if(f&&he(f))v(f),C("")};return window.addEventListener("piclaw:open-settings",c),()=>window.removeEventListener("piclaw:open-settings",c)},[]),o(()=>{let c=()=>N((h)=>h+1);return window.addEventListener("piclaw:settings-panes-changed",c),()=>window.removeEventListener("piclaw:settings-panes-changed",c)},[]),o(()=>{fetch("/agent/settings-data").then((c)=>c.json()).then((c)=>{ge=c,k(c)}).catch(()=>k({}))},[]),o(()=>{let c=H.current;if(!c)return;let h=()=>{let f=c.clientWidth||0;R((E)=>{let q={compact:f>0&&f<=860,narrow:f>0&&f<=720};return E.compact===q.compact&&E.narrow===q.narrow?E:q})};if(h(),typeof ResizeObserver==="function"){let f=new ResizeObserver(()=>h());return f.observe(c),()=>f.disconnect()}return window.addEventListener("resize",h),()=>window.removeEventListener("resize",h)},[]);let Q=En(),M=(c,h=!1)=>({id:c.id,label:c.label,icon:c.icon,searchable:c.searchable||!1,placeholder:c.searchPlaceholder,order:c.order??500,isExtension:!0,isCore:h,component:c.component}),I=Z.map((c)=>M(Q.find((h)=>h.id===c.id)||c,!0)),be=[...ve,...I].sort((c,h)=>(c.order??500)-(h.order??500)),we=Q.filter((c)=>!Z.some((h)=>h.id===c.id)).map((c)=>M(c)).sort($n),te=[...be,...we],L=te.find((c)=>c.id===d)||ve.find((c)=>c.id===d);o(()=>{if(L?.searchable)requestAnimationFrame(()=>W.current?.focus())},[d]),o(()=>{if(L?.isExtension){F(null);let h=Z.find((f)=>f.id===d);if(h&&!L.component&&!ie.has(h.id)){let f=h.load();ie.set(h.id,f),f.then(()=>N((E)=>E+1)).catch((E)=>{ie.delete(h.id),console.error(`[settings-dialog] Failed to load settings pane "${h.id}".`,E),P({text:`${h.label} settings could not be loaded.`,type:"error"})})}return}let c=!1;if(D[d]){F(null);return}return F(d),Le(d).then((h)=>{if(c)return;T((f)=>f?.[d]?f:{...f||{},[d]:h})}).catch((h)=>{if(c)return;console.error(`[settings-dialog] Failed to lazy-load section "${d}".`,h)}).finally(()=>{if(!c)F((h)=>h===d?null:h)}),()=>{c=!0}},[d,L?.isExtension,D]);let ne=y.narrow&&L?U(L):"";a(()=>{let c=z.current;if(!c)return;let h=()=>{let E=c.querySelector("h3"),q=Boolean(ne)&&E?.textContent?.trim().toLowerCase()===ne.trim().toLowerCase();for(let re of c.querySelectorAll(".settings-pane-title-repeat"))if(re!==E||!q)re.classList.remove("settings-pane-title-repeat");if(q&&!E.classList.contains("settings-pane-title-repeat"))E.classList.add("settings-pane-title-repeat")};h();let f=typeof MutationObserver==="function"?new MutationObserver(h):null;return f?.observe(c,{childList:!0,subtree:!0}),()=>{f?.disconnect();for(let E of c.querySelectorAll(".settings-pane-title-repeat"))E.classList.remove("settings-pane-title-repeat")}},[ne,d]);let B=r((c,h="info")=>{P(c?{text:c,type:h}:null)},[]),Se=r((c)=>{v(c),C("")},[]),j=r((c)=>{k((h)=>({...h||{},...c||{}}))},[]),ye=()=>{if(L?.isExtension){if(!L.component)return Y("Loading pane…");let h=L.component;return e`<${h} filter=${S} />`}let c=D[d];if(!c||_===d)return Y(`${A("settings.loading")}`);switch(d){case"authentication":return e`<${c} settingsData=${b} setStatus=${B} mergeSettingsData=${j} />`;case"general":return e`<${c} settingsData=${b} setStatus=${B} mergeSettingsData=${j} />`;case"sessions":return e`<${c} settingsData=${b} setStatus=${B} mergeSettingsData=${j} />`;case"compaction":return e`<${c} settingsData=${b} setStatus=${B} mergeSettingsData=${j} />`;case"mcp":return e`<${c} />`;case"keyboard":return e`<${c} filter=${S} setStatus=${B} />`;case"workspace":return e`<${c} settingsData=${b} setStatus=${B} mergeSettingsData=${j} />`;case"environment":return e`<${c} settingsData=${b} filter=${S} setStatus=${B} mergeSettingsData=${j} />`;case"providers":return e`<${c} providers=${b?.providers} setStatus=${B} />`;case"models":return e`<${c} filter=${S} onFilterChange=${C} />`;case"theme":return e`<${c} themes=${b?.themes} colorKeys=${b?.colorKeys} settingsData=${b} setStatus=${B} mergeSettingsData=${j} />`;case"scheduled-tasks":return e`<${c} filter=${S} setStatus=${B} />`;case"quick-actions":return e`<${c} filter=${S} setStatus=${B} mergeSettingsData=${j} />`;case"keychain":return e`<${c} filter=${S} />`;case"tools":return e`<${c} toolsets=${b?.toolsets} filter=${S} settingsData=${b} mergeSettingsData=${j} />`;case"addons":return e`<${c} setStatus=${B} filter=${S} />`;default:return Y(A("settings.loading"))}},ke=!L;J("SettingsDialogContent-render-end");let oe=e`
            <div ref=${H} data-testid="settings-dialog" class=${`settings-dialog${g?" settings-tab":""}${y.compact?" settings-dialog-compact":""}${y.narrow?" settings-dialog-narrow":""}`}>
                <div class="settings-dialog-header">
                    <span class="settings-dialog-title">${y.narrow&&L?U(L):A("settings.title")}</span>
                    ${L?.searchable&&e`
                        <input ref=${W} type="search" class="settings-header-filter"
                            aria-label=${K(L)}
                            placeholder=${K(L)}
                            value=${S} onInput=${(c)=>C(c.target.value)} />
                    `}
                    ${!g&&e`<button class="settings-dialog-close" onClick=${l} title=${A("settings.close")}>✕</button>`}
                </div>
                <div class="settings-dialog-body">
                    <nav class="settings-nav" aria-label=${A("settings.title")}>
                        ${te.map((c,h)=>{let f=(q)=>q.isExtension&&!q.isCore,E=f(c)&&h>0&&!f(te[h-1]);return e`
                                ${E&&e`<div class="settings-nav-separator" role="separator"></div>`}
                                <button type="button" class=${`settings-nav-item ${c.id===d?"active":""}`}
                                    aria-label=${U(c)} title=${U(c)}
                                    aria-current=${c.id===d?"page":void 0}
                                    onClick=${()=>Se(c.id)}>
                                    <span class="settings-nav-icon">${typeof c.icon==="string"&&c.icon.trim().startsWith("<")?e`<span dangerouslySetInnerHTML=${{__html:c.icon}}></span>`:c.icon}</span>
                                    <span class="settings-nav-label">${U(c)}</span>
                                </button>
                            `})}
                    </nav>
                    <main ref=${z} class=${`settings-content${L?.isExtension&&!L?.isCore?" settings-addon-pane":""}`}>
                        ${ke?Y(A("settings.loading")):ye()}
                    </main>
                </div>
                ${w&&e`
                    <div class=${`settings-status-bar settings-status-bar-${w.type}`} role=${w.type==="error"?"alert":"status"} aria-live=${w.type==="error"?"assertive":"polite"} aria-atomic="true">
                        ${w.type==="info"&&e`<span class="settings-spinner"></span>`}
                        <span>${w.text}</span>
                        ${w.type!=="info"&&e`<button class="settings-status-dismiss" aria-label="Dismiss status message" onClick=${()=>P(null)}>✕</button>`}
                    </div>
                `}
            </div>
    `;if(g)return oe;return e`
        <div class="settings-dialog-backdrop" onClick=${(c)=>{if(c.target===c.currentTarget)l?.()}}>
            ${oe}
        </div>
    `}export{Ct,Tt,Re,m,Cn};

//# debugId=0E2717368A61EAFB64756E2164756E21
//# sourceMappingURL=app-xqrmq48q.js.map
