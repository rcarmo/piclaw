import{t,o,a,n,i,r,e}from"./app-bmr6jnv6.js";import{qe,Ve,p}from"./app-51kdpmdx.js";import{O,X,Wt,s,Ut,T,jt,me,B,zt}from"./app-8ved7hy5.js";import{u}from"./app-a3vq3wah.js";function le(c,m){let h=String(c||"").trim();if(!h)return"";if(h.startsWith("data:")||h.startsWith("blob:"))return h;return m==="agent"||m==="user"?`/avatar/${m}`:""}function ce({value:c,kind:m,label:h,onChange:g}){let{t:x}=s(),b=n(null),[M,C]=t(le(c,m));o(()=>{C(le(c,m))},[m,c]);let R=r((S)=>{let E=S.target.files?.[0];if(!E)return;let P=new FileReader;P.onload=()=>{let D=P.result;C(D),g?.(D)},P.readAsDataURL(E)},[g]);return e`
        <button type="button" class="settings-avatar-inline" data-settings-button="unstyled" onClick=${()=>b.current?.click()}
            title=${x("settings.general.avatarUpload")} aria-label=${`${x("settings.general.avatarUpload")}: ${h}`}>
            ${M?e`<img src=${M} alt="" />`:e`<span class="settings-avatar-placeholder" aria-hidden="true">+</span>`}
        </button>
        <input type="file" accept="image/*" ref=${b} style="display:none" tabindex="-1" aria-hidden="true" onChange=${R} />
    `}function de(c={}){return{userName:c.userName||"",userAvatar:c.userAvatar||"",assistantName:c.assistantName||"",assistantAvatar:c.assistantAvatar||"",workspaceUploadLimitMb:c.workspaceUploadLimitMb??256}}var ye=0;function ie({settingsData:c,setStatus:m,mergeSettingsData:h}){let{t:g}=s(),x=n(null);if(!x.current)x.current=`settings-general-${++ye}`;let b=x.current,M=(v)=>`${b}-general-${v}`,[C,R]=t(""),[S,E]=t(""),[P,D]=t(""),[K,J]=t(""),[j,U]=t(256),[te,H]=t(!1),z=n(""),F=n(null),k=n(!0);o(()=>(k.current=!0,()=>{k.current=!1}),[]);let q=r((v)=>{let L=de(v);R(L.userName),E(L.userAvatar),D(L.assistantName),J(L.assistantAvatar),U(L.workspaceUploadLimitMb),z.current=JSON.stringify(L)},[]);o(()=>{q(c||{})},[c,q]);let _=i(()=>JSON.stringify(de({userName:C,userAvatar:S,assistantName:P,assistantAvatar:K,workspaceUploadLimitMb:j})),[C,S,P,K,j]);o(()=>{if(_===z.current)return;if(F.current)clearTimeout(F.current);return F.current=setTimeout(async()=>{if(!k.current)return;try{let v=await fetch("/agent/settings/general",{method:"POST",headers:{"Content-Type":"application/json"},body:_}),L=await v.json().catch(()=>({}));if(!k.current)return;if(!v.ok||!L?.ok||!L?.settings)throw Error(L?.error||`Failed to save general settings (${v.status})`);z.current=_,h?.(L.settings),m?.(null),H(!0),setTimeout(()=>{if(k.current)H(!1)},4000)}catch(v){if(console.warn("[settings/general] Failed to persist general settings snapshot.",v),k.current)m?.(String(v?.message||v),"error")}},800),()=>{if(F.current)clearTimeout(F.current)}},[_,h,m]);let Q=typeof window<"u"&&window.isSecureContext;return e`
        <div class="settings-section">
            ${te&&e`
                <div class="settings-general-applied-notice" role="status" aria-live="polite">
                    ${g("settings.appliedNotice")}
                </div>
            `}
            <h3>${g("settings.general.identity")}</h3>
            <div class="settings-row">
                <label for=${M("user")}>${g("settings.general.userLabel")}</label>
                <div class="settings-identity-field">
                    <${ce} kind="user" label=${g("settings.general.userLabel")} value=${S} onChange=${E} />
                    <input id=${M("user")} type="text" value=${C} onInput=${(v)=>R(v.target.value)} placeholder=${g("settings.general.yourName")} />
                </div>
            </div>
            <div class="settings-row">
                <label for=${M("agent")}>${g("settings.general.agentLabel")}</label>
                <div class="settings-identity-field">
                    <${ce} kind="agent" label=${g("settings.general.agentLabel")} value=${K} onChange=${J} />
                    <input id=${M("agent")} type="text" value=${P} onInput=${(v)=>D(v.target.value)} placeholder=${g("settings.general.agentName")} />
                </div>
            </div>

            <h3 style="margin-top:20px">${g("settings.general.notifications")}</h3>
            ${Q?e`
                <div class="settings-row">
                    <label>${g("settings.general.browserNotifications")}</label>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span class="settings-hint" style="margin:0">
                            ${g("settings.general.notifSecureHint")}
                        </span>
                    </div>
                </div>
            `:e`
                <div class="settings-row">
                    <label>${g("settings.general.browserNotifications")}</label>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span class="settings-hint" style="margin:0; color: var(--error-color, #e55)">
                            ${g("settings.general.notifInsecureHint")}
                        </span>
                    </div>
                </div>
            `}

            <h3 style="margin-top:20px">${g("settings.general.instanceConfig")}</h3>
            <div class="settings-row">
                <label for=${M("workspace")}>${g("settings.general.uploadLimit")}</label>
                <${p}
                    id=${M("workspace")}
                    label=${g("settings.general.uploadLimit")}
                    value=${j}
                    min=${1}
                    max=${1024}
                    fallback=${256}
                    width="80px"
                    onChange=${U}
                />
                <span class="settings-hint" style="margin:0">${g("settings.general.uploadLimitHint")}</span>
            </div>

            <section class="settings-about" aria-label="About">
                <h3>About</h3>
                <${zt} versions=${c?.runtimeVersions} />
            </section>
        </div>
    `}var W=[];function G(c){W.push({ts:performance.now(),label:c})}function xe(){if(!W.length)return;let c=W[0].ts,m=W.map((h)=>`+${(h.ts-c).toFixed(1)}ms ${h.label}`);console.info(`[settings-dialog perf]
`+m.join(`
`));try{window.__piclawSettingsPerfLog=m}catch(h){}try{fetch("/agent/client-perf",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({label:"settings-dialog",lines:m})}).catch((h)=>{})}catch(h){}W.length=0}var ue=null;G("module-eval-start");G("imports-done");var ee=new Map,V=new Map;ee.set("general",ie);var ve={general:()=>Promise.resolve(ie),authentication:()=>(u("pz8fjgq7"),import("./authentication-pz8fjgq7.js")).then((c)=>c.AuthenticationSection),sessions:()=>(u("hvkec23e"),import("./sessions-hvkec23e.js")).then((c)=>c.SessionsSection),compaction:()=>(u("e0r1s3hj"),import("./compaction-e0r1s3hj.js")).then((c)=>c.CompactionSection),mcp:()=>(u("tmwta9fv"),import("./mcp-tmwta9fv.js")).then((c)=>c.McpSection),keyboard:()=>(u("dks5fstv"),import("./keyboard-dks5fstv.js")).then((c)=>c.KeyboardSection),workspace:()=>(u("kvzex8yf"),import("./workspace-kvzex8yf.js")).then((c)=>c.WorkspaceSection),environment:()=>(u("37v7kvar"),import("./environment-37v7kvar.js")).then((c)=>c.EnvironmentSection),providers:()=>(u("90fp53vx"),import("./providers-90fp53vx.js")).then((c)=>c.ProvidersSection),models:()=>(u("skxkn63k"),import("./models-skxkn63k.js")).then((c)=>c.ModelsSection),theme:()=>(u("mp76sv87"),import("./appearance-mp76sv87.js")).then((c)=>c.ThemeSection),"scheduled-tasks":()=>(u("xfk3hp2m"),import("./scheduled-tasks-xfk3hp2m.js")).then((c)=>c.ScheduledTasksSection),"quick-actions":()=>(u("yrjkmym1"),import("./quick-actions-yrjkmym1.js")).then((c)=>c.QuickActionsSection),keychain:()=>(u("gsj83qvy"),import("./keychain-gsj83qvy.js")).then((c)=>c.KeychainSection),tools:()=>(u("dv67wmqy"),import("./tools-dv67wmqy.js")).then((c)=>c.ToolsSection),addons:()=>(u("hrry6ntk"),import("./addons-hrry6ntk.js")).then((c)=>c.AddonsSection)},Z=[{id:"editor",label:"Editor",icon:qe,order:150,load:()=>(u("84m8cdcq"),import("./editor-settings-84m8cdcq.js"))},{id:"delegate",label:"Delegate",icon:B(),order:30.25,load:()=>import(O("delegate-settings")).then((m)=>m.registerDelegateSettings({html:e,useState:t,useEffect:o,useCallback:r,registerSettingsPane:T,notifySettingsPanesChanged:me}))},{id:"developer",label:"Developer",icon:Ve,order:900,load:()=>(u("23t0vepg"),import("./developer-settings-23t0vepg.js"))}],oe=new Map,ge=(c)=>Object.hasOwn(ve,c)||Z.some((m)=>m.id===c)||jt().some((m)=>m.id===c);function Ce(c){let m=ee.get(c);if(m)return Promise.resolve(m);let h=V.get(c);if(h)return h;let g=ve[c]().then((x)=>(ee.set(c,x),V.delete(c),x)).catch((x)=>{throw V.delete(c),x});return V.set(c,g),g}function Y(c="Loading…"){return e`
        <div class="settings-loading settings-loading-pane" role="status" aria-live="polite">
            <span class="settings-spinner"></span>
            <span>${c}</span>
        </div>
    `}var Me=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M8.5 5.9L9.6 2.3h4.8l1.1 3.6 3.7-.8 2.4 4.1-2.6 2.8 2.6 2.8-2.4 4.1-3.7-.8-1.1 3.6H9.6l-1.1-3.6-3.7.8-2.4-4.1L5 12 2.4 9.2l2.4-4.1z"/></svg>`,Le=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,Ae=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 4 3 10 9 10"/><path d="M12 7v5l3 3"/></svg>`,Ee=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,Pe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/><path d="M8 7v10"/><path d="M16 7v10"/></svg>`,De=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M8 13h.01"/><path d="M12 13h.01"/><path d="M16 13h.01"/><path d="M7 17h10"/></svg>`,pe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>`,Te=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="9" width="14" height="10" rx="2"/><circle cx="9" cy="14" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.5" fill="currentColor" stroke="none"/><line x1="12" y1="9" x2="12" y2="5"/><circle cx="12" cy="4" r="1.5"/></svg>`,Ne=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c1.1 0 2-.9 2-2 0-.53-.21-1.01-.55-1.36-.34-.36-.55-.84-.55-1.37 0-1.1.9-2 2-2h2.36c3.08 0 5.64-2.56 5.64-5.64C22.9 5.85 18.05 2 12 2z"/><circle cx="8" cy="10" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="7" r="1.5" fill="currentColor" stroke="none"/><circle cx="16" cy="10" r="1.5" fill="currentColor" stroke="none"/></svg>`,Be=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M7 3.5 4 6"/><path d="m17 3.5 3 2.5"/></svg>`,Ie=B(),Re=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,he=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="3"/><path d="M11 14h9"/><path d="M16 14v-2"/><path d="M19 14v2"/></svg>`,je=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,fe=[{id:"general",label:"General",icon:Me,searchable:!1,order:10},{id:"sessions",label:"Sessions",icon:Le,searchable:!1,order:12},{id:"compaction",label:"Compaction",icon:Ae,searchable:!1,order:13},{id:"keyboard",label:"Keyboard",icon:De,searchable:!0,placeholder:"Filter shortcuts…",order:14},{id:"workspace",label:"Workspace",icon:Ee,searchable:!1,order:15},{id:"environment",label:"Environment",icon:Pe,searchable:!0,placeholder:"Filter environment…",order:16},{id:"providers",label:"Providers",icon:pe,searchable:!1,order:20},{id:"models",label:"Models",icon:Te,searchable:!0,placeholder:"Filter models…",order:30},{id:"mcp",label:"MCP",icon:pe,searchable:!1,order:30.5},{id:"theme",label:"Appearance",icon:Ne,searchable:!1,order:11},{id:"scheduled-tasks",label:"Scheduled Tasks",icon:Be,searchable:!0,placeholder:"Filter scheduled tasks…",order:65},{id:"quick-actions",label:"Quick Actions",icon:Re,searchable:!0,placeholder:"Filter quick actions…",order:14.5},{id:"authentication",label:"Authentication",icon:he,searchable:!1,order:55},{id:"keychain",label:"Keychain",icon:he,searchable:!0,placeholder:"Filter entries…",order:17},{id:"tools",label:"Tools",icon:Ie,searchable:!0,placeholder:"Filter tools…",order:31},{id:"addons",label:"Add-ons",icon:je,searchable:!0,placeholder:"Filter add-ons…",order:90}];function st({onClose:c=null,variant:m="dialog"}){let h=m==="tab";G("SettingsDialogContent-render-start");let[g,x]=t(()=>{let l=Wt();return l&&ge(l)?l:"general"}),[b,M]=t(ue),[C,R]=t(null),[S,E]=t(""),[,P]=t(0),[D,K]=t(()=>Object.fromEntries(ee.entries())),[J,j]=t(null),[U,te]=t({compact:!1,narrow:!1}),H=n(null),z=n(null),F=n(null),{t:k}=s(),q=(l)=>l?.isExtension?l.label:k(`settings.section.${l.id}`),_=(l)=>l?.isExtension?l.placeholder||k("settings.filter"):k(`settings.placeholder.${l.id}`);o(()=>{G("SettingsDialogContent-mounted"),xe()},[]),o(()=>{if(h||!c)return;let l=(d)=>{if(d.key==="Escape")c()};return window.addEventListener("keydown",l),()=>window.removeEventListener("keydown",l)},[h,c]),o(()=>{let l=(d)=>{let f=X(d?.detail?.section);if(f&&ge(f))x(f),E("")};return window.addEventListener("piclaw:open-settings",l),()=>window.removeEventListener("piclaw:open-settings",l)},[]),o(()=>{let l=()=>P((d)=>d+1);return window.addEventListener("piclaw:settings-panes-changed",l),()=>window.removeEventListener("piclaw:settings-panes-changed",l)},[]),o(()=>{fetch("/agent/settings-data").then((l)=>l.json()).then((l)=>{ue=l,M(l)}).catch(()=>M({}))},[]),o(()=>{let l=z.current;if(!l)return;let d=()=>{let f=l.clientWidth||0;te((y)=>{let I={compact:f>0&&f<=860,narrow:f>0&&f<=720};return y.compact===I.compact&&y.narrow===I.narrow?y:I})};if(d(),typeof ResizeObserver==="function"){let f=new ResizeObserver(()=>d());return f.observe(l),()=>f.disconnect()}return window.addEventListener("resize",d),()=>window.removeEventListener("resize",d)},[]);let Q=jt(),v=(l,d=!1)=>({id:l.id,label:l.label,icon:l.icon,searchable:l.searchable||!1,placeholder:l.searchPlaceholder,order:l.order??500,isExtension:!0,isCore:d,component:l.component}),L=Z.map((l)=>v(Q.find((d)=>d.id===l.id)||l,!0)),$e=[...fe,...L].sort((l,d)=>(l.order??500)-(d.order??500)),be=Q.filter((l)=>!Z.some((d)=>d.id===l.id)).map((l)=>v(l)).sort(Ut),ne=[...$e,...be],w=ne.find((l)=>l.id===g)||fe.find((l)=>l.id===g);o(()=>{if(w?.searchable)requestAnimationFrame(()=>H.current?.focus())},[g]),o(()=>{if(w?.isExtension){j(null);let d=Z.find((f)=>f.id===g);if(d&&!w.component&&!oe.has(d.id)){let f=d.load();oe.set(d.id,f),f.then(()=>P((y)=>y+1)).catch((y)=>{oe.delete(d.id),console.error(`[settings-dialog] Failed to load settings pane "${d.id}".`,y),R({text:`${d.label} settings could not be loaded.`,type:"error"})})}return}let l=!1;if(D[g]){j(null);return}return j(g),Ce(g).then((d)=>{if(l)return;K((f)=>f?.[g]?f:{...f||{},[g]:d})}).catch((d)=>{if(l)return;console.error(`[settings-dialog] Failed to lazy-load section "${g}".`,d)}).finally(()=>{if(!l)j((d)=>d===g?null:d)}),()=>{l=!0}},[g,w?.isExtension,D]);let se=U.narrow&&w?q(w):"";a(()=>{let l=F.current;if(!l)return;let d=()=>{let y=l.querySelector("h3"),I=Boolean(se)&&y?.textContent?.trim().toLowerCase()===se.trim().toLowerCase();for(let ae of l.querySelectorAll(".settings-pane-title-repeat"))if(ae!==y||!I)ae.classList.remove("settings-pane-title-repeat");if(I&&!y.classList.contains("settings-pane-title-repeat"))y.classList.add("settings-pane-title-repeat")};d();let f=typeof MutationObserver==="function"?new MutationObserver(d):null;return f?.observe(l,{childList:!0,subtree:!0}),()=>{f?.disconnect();for(let y of l.querySelectorAll(".settings-pane-title-repeat"))y.classList.remove("settings-pane-title-repeat")}},[se,g]);let A=r((l,d="info")=>{R(l?{text:l,type:d}:null)},[]),we=r((l)=>{x(l),E("")},[]),N=r((l)=>{M((d)=>({...d||{},...l||{}}))},[]),Se=()=>{if(w?.isExtension){if(!w.component)return Y("Loading pane…");let d=w.component;return e`<${d} filter=${S} />`}let l=D[g];if(!l||J===g)return Y(`${k("settings.loading")}`);switch(g){case"authentication":return e`<${l} settingsData=${b} setStatus=${A} mergeSettingsData=${N} />`;case"general":return e`<${l} settingsData=${b} setStatus=${A} mergeSettingsData=${N} />`;case"sessions":return e`<${l} settingsData=${b} setStatus=${A} mergeSettingsData=${N} />`;case"compaction":return e`<${l} settingsData=${b} setStatus=${A} mergeSettingsData=${N} />`;case"mcp":return e`<${l} />`;case"keyboard":return e`<${l} filter=${S} setStatus=${A} />`;case"workspace":return e`<${l} settingsData=${b} setStatus=${A} mergeSettingsData=${N} />`;case"environment":return e`<${l} settingsData=${b} filter=${S} setStatus=${A} mergeSettingsData=${N} />`;case"providers":return e`<${l} providers=${b?.providers} setStatus=${A} />`;case"models":return e`<${l} filter=${S} onFilterChange=${E} />`;case"theme":return e`<${l} themes=${b?.themes} colorKeys=${b?.colorKeys} settingsData=${b} setStatus=${A} mergeSettingsData=${N} />`;case"scheduled-tasks":return e`<${l} filter=${S} setStatus=${A} />`;case"quick-actions":return e`<${l} filter=${S} setStatus=${A} mergeSettingsData=${N} />`;case"keychain":return e`<${l} filter=${S} />`;case"tools":return e`<${l} toolsets=${b?.toolsets} filter=${S} settingsData=${b} mergeSettingsData=${N} />`;case"addons":return e`<${l} setStatus=${A} filter=${S} />`;default:return Y(k("settings.loading"))}},ke=!w;G("SettingsDialogContent-render-end");let re=e`
            <div ref=${z} data-testid="settings-dialog" class=${`settings-dialog${h?" settings-tab":""}${U.compact?" settings-dialog-compact":""}${U.narrow?" settings-dialog-narrow":""}`}>
                <div class="settings-dialog-header">
                    <span class="settings-dialog-title">${U.narrow&&w?q(w):k("settings.title")}</span>
                    ${w?.searchable&&e`
                        <input ref=${H} type="search" class="settings-header-filter"
                            aria-label=${_(w)}
                            placeholder=${_(w)}
                            value=${S} onInput=${(l)=>E(l.target.value)} />
                    `}
                    ${!h&&e`<button class="settings-dialog-close" onClick=${c} title=${k("settings.close")}>✕</button>`}
                </div>
                <div class="settings-dialog-body">
                    <nav class="settings-nav" aria-label=${k("settings.title")}>
                        ${ne.map((l,d)=>{let f=(I)=>I.isExtension&&!I.isCore,y=f(l)&&d>0&&!f(ne[d-1]);return e`
                                ${y&&e`<div class="settings-nav-separator" role="separator"></div>`}
                                <button type="button" class=${`settings-nav-item ${l.id===g?"active":""}`}
                                    aria-label=${q(l)} title=${q(l)}
                                    aria-current=${l.id===g?"page":void 0}
                                    onClick=${()=>we(l.id)}>
                                    <span class="settings-nav-icon">${typeof l.icon==="string"&&l.icon.trim().startsWith("<")?e`<span dangerouslySetInnerHTML=${{__html:l.icon}}></span>`:l.icon}</span>
                                    <span class="settings-nav-label">${q(l)}</span>
                                </button>
                            `})}
                    </nav>
                    <main ref=${F} class=${`settings-content${w?.isExtension&&!w?.isCore?" settings-addon-pane":""}`}>
                        ${ke?Y(k("settings.loading")):Se()}
                    </main>
                </div>
                ${C&&e`
                    <div class=${`settings-status-bar settings-status-bar-${C.type}`} role=${C.type==="error"?"alert":"status"} aria-live=${C.type==="error"?"assertive":"polite"} aria-atomic="true">
                        ${C.type==="info"&&e`<span class="settings-spinner"></span>`}
                        <span>${C.text}</span>
                        ${C.type!=="info"&&e`<button class="settings-status-dismiss" aria-label="Dismiss status message" onClick=${()=>R(null)}>✕</button>`}
                    </div>
                `}
            </div>
    `;if(h)return re;return e`
        <div class="settings-dialog-backdrop" onClick=${(l)=>{if(l.target===l.currentTarget)c?.()}}>
            ${re}
        </div>
    `}export{st as SettingsDialogContent};

//# debugId=453BBDF73F33F12564756E2164756E21
//# sourceMappingURL=settings-dialog-av738407.js.map
