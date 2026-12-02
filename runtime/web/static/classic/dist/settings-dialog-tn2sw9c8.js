import{t,o,a,n,i,r,e}from"./app-bmr6jnv6.js";import{qe,Ve,p}from"./app-51kdpmdx.js";import{I,X,Wt,s,Ut,x,jt,ee,B,zt}from"./app-31m46vyg.js";import{u}from"./app-a3vq3wah.js";function ce(c,h){let m=String(c||"").trim();if(!m)return"";if(m.startsWith("data:")||m.startsWith("blob:"))return m;return h==="agent"||h==="user"?`/avatar/${h}`:""}function de({value:c,kind:h,label:m,onChange:g}){let{t:C}=s(),w=n(null),[L,M]=t(ce(c,h));o(()=>{M(ce(c,h))},[h,c]);let j=r((S)=>{let P=S.target.files?.[0];if(!P)return;let D=new FileReader;D.onload=()=>{let T=D.result;M(T),g?.(T)},D.readAsDataURL(P)},[g]);return e`
        <button type="button" class="settings-avatar-inline" data-settings-button="unstyled" onClick=${()=>w.current?.click()}
            title=${C("settings.general.avatarUpload")} aria-label=${`${C("settings.general.avatarUpload")}: ${m}`}>
            ${L?e`<img src=${L} alt="" />`:e`<span class="settings-avatar-placeholder" aria-hidden="true">+</span>`}
        </button>
        <input type="file" accept="image/*" ref=${w} style="display:none" tabindex="-1" aria-hidden="true" onChange=${j} />
    `}function ue(c={}){return{userName:c.userName||"",userAvatar:c.userAvatar||"",assistantName:c.assistantName||"",assistantAvatar:c.assistantAvatar||"",workspaceUploadLimitMb:c.workspaceUploadLimitMb??256}}var ye=0;function oe({settingsData:c,setStatus:h,mergeSettingsData:m}){let{t:g}=s(),C=n(null);if(!C.current)C.current=`settings-general-${++ye}`;let w=C.current,L=(v)=>`${w}-general-${v}`,[M,j]=t(""),[S,P]=t(""),[D,T]=t(""),[K,J]=t(""),[O,U]=t(256),[ne,H]=t(!1),z=n(""),F=n(null),k=n(!0);o(()=>(k.current=!0,()=>{k.current=!1}),[]);let q=r((v)=>{let A=ue(v);j(A.userName),P(A.userAvatar),T(A.assistantName),J(A.assistantAvatar),U(A.workspaceUploadLimitMb),z.current=JSON.stringify(A)},[]);o(()=>{q(c||{})},[c,q]);let _=i(()=>JSON.stringify(ue({userName:M,userAvatar:S,assistantName:D,assistantAvatar:K,workspaceUploadLimitMb:O})),[M,S,D,K,O]);o(()=>{if(_===z.current)return;if(F.current)clearTimeout(F.current);return F.current=setTimeout(async()=>{if(!k.current)return;try{let v=await fetch("/agent/settings/general",{method:"POST",headers:{"Content-Type":"application/json"},body:_}),A=await v.json().catch(()=>({}));if(!k.current)return;if(!v.ok||!A?.ok||!A?.settings)throw Error(A?.error||`Failed to save general settings (${v.status})`);z.current=_,m?.(A.settings),h?.(null),H(!0),setTimeout(()=>{if(k.current)H(!1)},4000)}catch(v){if(console.warn("[settings/general] Failed to persist general settings snapshot.",v),k.current)h?.(String(v?.message||v),"error")}},800),()=>{if(F.current)clearTimeout(F.current)}},[_,m,h]);let Q=typeof window<"u"&&window.isSecureContext;return e`
        <div class="settings-section">
            ${ne&&e`
                <div class="settings-general-applied-notice" role="status" aria-live="polite">
                    ${g("settings.appliedNotice")}
                </div>
            `}
            <h3>${g("settings.general.identity")}</h3>
            <div class="settings-row">
                <label for=${L("user")}>${g("settings.general.userLabel")}</label>
                <div class="settings-identity-field">
                    <${de} kind="user" label=${g("settings.general.userLabel")} value=${S} onChange=${P} />
                    <input id=${L("user")} type="text" value=${M} onInput=${(v)=>j(v.target.value)} placeholder=${g("settings.general.yourName")} />
                </div>
            </div>
            <div class="settings-row">
                <label for=${L("agent")}>${g("settings.general.agentLabel")}</label>
                <div class="settings-identity-field">
                    <${de} kind="agent" label=${g("settings.general.agentLabel")} value=${K} onChange=${J} />
                    <input id=${L("agent")} type="text" value=${D} onInput=${(v)=>T(v.target.value)} placeholder=${g("settings.general.agentName")} />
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
                <label for=${L("workspace")}>${g("settings.general.uploadLimit")}</label>
                <${p}
                    id=${L("workspace")}
                    label=${g("settings.general.uploadLimit")}
                    value=${O}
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
    `}var W=[];function G(c){W.push({ts:performance.now(),label:c})}function xe(){if(!W.length)return;let c=W[0].ts,h=W.map((m)=>`+${(m.ts-c).toFixed(1)}ms ${m.label}`);console.info(`[settings-dialog perf]
`+h.join(`
`));try{window.__piclawSettingsPerfLog=h}catch(m){}try{fetch("/agent/client-perf",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({label:"settings-dialog",lines:h})}).catch((m)=>{})}catch(m){}W.length=0}var ge=null;G("module-eval-start");G("imports-done");var te=new Map,V=new Map;te.set("general",oe);var ve={general:()=>Promise.resolve(oe),authentication:()=>(u("7s8zs84k"),import("./authentication-7s8zs84k.js")).then((c)=>c.AuthenticationSection),sessions:()=>(u("ae4c4303"),import("./sessions-ae4c4303.js")).then((c)=>c.SessionsSection),compaction:()=>(u("5nnjpge9"),import("./compaction-5nnjpge9.js")).then((c)=>c.CompactionSection),mcp:()=>(u("tmwta9fv"),import("./mcp-tmwta9fv.js")).then((c)=>c.McpSection),keyboard:()=>(u("zc766jw7"),import("./keyboard-zc766jw7.js")).then((c)=>c.KeyboardSection),workspace:()=>(u("1w8fwmcj"),import("./workspace-1w8fwmcj.js")).then((c)=>c.WorkspaceSection),environment:()=>(u("3s9bec2y"),import("./environment-3s9bec2y.js")).then((c)=>c.EnvironmentSection),providers:()=>(u("ygk3q99f"),import("./providers-ygk3q99f.js")).then((c)=>c.ProvidersSection),models:()=>(u("pzf4865m"),import("./models-pzf4865m.js")).then((c)=>c.ModelsSection),theme:()=>(u("bn87sny1"),import("./appearance-bn87sny1.js")).then((c)=>c.ThemeSection),"scheduled-tasks":()=>(u("0d06g489"),import("./scheduled-tasks-0d06g489.js")).then((c)=>c.ScheduledTasksSection),"quick-actions":()=>(u("kzqfgt1q"),import("./quick-actions-kzqfgt1q.js")).then((c)=>c.QuickActionsSection),keychain:()=>(u("7dpy1ms3"),import("./keychain-7dpy1ms3.js")).then((c)=>c.KeychainSection),tools:()=>(u("d0zfkby8"),import("./tools-d0zfkby8.js")).then((c)=>c.ToolsSection),addons:()=>(u("86k0b1vd"),import("./addons-86k0b1vd.js")).then((c)=>c.AddonsSection)},Z=[{id:"editor",label:"Editor",icon:qe,order:150,load:()=>(u("sdvhkcac"),import("./editor-settings-sdvhkcac.js"))},{id:"delegate",label:"Delegate",icon:B(),order:30.25,load:()=>import(I("delegate-settings")).then((h)=>h.registerDelegateSettings({html:e,useState:t,useEffect:o,useCallback:r,registerSettingsPane:x,notifySettingsPanesChanged:ee}))},{id:"goal",label:"Goal",icon:e`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`,order:34,load:()=>import(I("goal-settings")).then((h)=>h.registerGoalSettings({html:e,useState:t,useEffect:o,useCallback:r,useRef:n,registerSettingsPane:x,notifySettingsPanesChanged:ee}))},{id:"developer",label:"Developer",icon:Ve,order:900,load:()=>(u("n8ejgnez"),import("./developer-settings-n8ejgnez.js"))}],re=new Map,pe=(c)=>Object.hasOwn(ve,c)||Z.some((h)=>h.id===c)||jt().some((h)=>h.id===c);function Ce(c){let h=te.get(c);if(h)return Promise.resolve(h);let m=V.get(c);if(m)return m;let g=ve[c]().then((C)=>(te.set(c,C),V.delete(c),C)).catch((C)=>{throw V.delete(c),C});return V.set(c,g),g}function Y(c="Loading…"){return e`
        <div class="settings-loading settings-loading-pane" role="status" aria-live="polite">
            <span class="settings-spinner"></span>
            <span>${c}</span>
        </div>
    `}var Me=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M8.5 5.9L9.6 2.3h4.8l1.1 3.6 3.7-.8 2.4 4.1-2.6 2.8 2.6 2.8-2.4 4.1-3.7-.8-1.1 3.6H9.6l-1.1-3.6-3.7.8-2.4-4.1L5 12 2.4 9.2l2.4-4.1z"/></svg>`,Le=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,Ae=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 4 3 10 9 10"/><path d="M12 7v5l3 3"/></svg>`,Ee=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,Pe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/><path d="M8 7v10"/><path d="M16 7v10"/></svg>`,De=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M8 13h.01"/><path d="M12 13h.01"/><path d="M16 13h.01"/><path d="M7 17h10"/></svg>`,he=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>`,Te=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="9" width="14" height="10" rx="2"/><circle cx="9" cy="14" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.5" fill="currentColor" stroke="none"/><line x1="12" y1="9" x2="12" y2="5"/><circle cx="12" cy="4" r="1.5"/></svg>`,Ne=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c1.1 0 2-.9 2-2 0-.53-.21-1.01-.55-1.36-.34-.36-.55-.84-.55-1.37 0-1.1.9-2 2-2h2.36c3.08 0 5.64-2.56 5.64-5.64C22.9 5.85 18.05 2 12 2z"/><circle cx="8" cy="10" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="7" r="1.5" fill="currentColor" stroke="none"/><circle cx="16" cy="10" r="1.5" fill="currentColor" stroke="none"/></svg>`,Be=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M7 3.5 4 6"/><path d="m17 3.5 3 2.5"/></svg>`,Ie=B(),Re=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,me=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="3"/><path d="M11 14h9"/><path d="M16 14v-2"/><path d="M19 14v2"/></svg>`,je=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,fe=[{id:"general",label:"General",icon:Me,searchable:!1,order:10},{id:"sessions",label:"Sessions",icon:Le,searchable:!1,order:12},{id:"compaction",label:"Compaction",icon:Ae,searchable:!1,order:13},{id:"keyboard",label:"Keyboard",icon:De,searchable:!0,placeholder:"Filter shortcuts…",order:14},{id:"workspace",label:"Workspace",icon:Ee,searchable:!1,order:15},{id:"environment",label:"Environment",icon:Pe,searchable:!0,placeholder:"Filter environment…",order:16},{id:"providers",label:"Providers",icon:he,searchable:!1,order:20},{id:"models",label:"Models",icon:Te,searchable:!0,placeholder:"Filter models…",order:30},{id:"mcp",label:"MCP",icon:he,searchable:!1,order:30.5},{id:"theme",label:"Appearance",icon:Ne,searchable:!1,order:11},{id:"scheduled-tasks",label:"Scheduled Tasks",icon:Be,searchable:!0,placeholder:"Filter scheduled tasks…",order:65},{id:"quick-actions",label:"Quick Actions",icon:Re,searchable:!0,placeholder:"Filter quick actions…",order:14.5},{id:"authentication",label:"Authentication",icon:me,searchable:!1,order:55},{id:"keychain",label:"Keychain",icon:me,searchable:!0,placeholder:"Filter entries…",order:17},{id:"tools",label:"Tools",icon:Ie,searchable:!0,placeholder:"Filter tools…",order:31},{id:"addons",label:"Add-ons",icon:je,searchable:!0,placeholder:"Filter add-ons…",order:90}];function st({onClose:c=null,variant:h="dialog"}){let m=h==="tab";G("SettingsDialogContent-render-start");let[g,C]=t(()=>{let l=Wt();return l&&pe(l)?l:"general"}),[w,L]=t(ge),[M,j]=t(null),[S,P]=t(""),[,D]=t(0),[T,K]=t(()=>Object.fromEntries(te.entries())),[J,O]=t(null),[U,ne]=t({compact:!1,narrow:!1}),H=n(null),z=n(null),F=n(null),{t:k}=s(),q=(l)=>l?.isExtension?l.label:k(`settings.section.${l.id}`),_=(l)=>l?.isExtension?l.placeholder||k("settings.filter"):k(`settings.placeholder.${l.id}`);o(()=>{G("SettingsDialogContent-mounted"),xe()},[]),o(()=>{if(m||!c)return;let l=(d)=>{if(d.key==="Escape")c()};return window.addEventListener("keydown",l),()=>window.removeEventListener("keydown",l)},[m,c]),o(()=>{let l=(d)=>{let f=X(d?.detail?.section);if(f&&pe(f))C(f),P("")};return window.addEventListener("piclaw:open-settings",l),()=>window.removeEventListener("piclaw:open-settings",l)},[]),o(()=>{let l=()=>D((d)=>d+1);return window.addEventListener("piclaw:settings-panes-changed",l),()=>window.removeEventListener("piclaw:settings-panes-changed",l)},[]),o(()=>{fetch("/agent/settings-data").then((l)=>l.json()).then((l)=>{ge=l,L(l)}).catch(()=>L({}))},[]),o(()=>{let l=z.current;if(!l)return;let d=()=>{let f=l.clientWidth||0;ne((y)=>{let R={compact:f>0&&f<=860,narrow:f>0&&f<=720};return y.compact===R.compact&&y.narrow===R.narrow?y:R})};if(d(),typeof ResizeObserver==="function"){let f=new ResizeObserver(()=>d());return f.observe(l),()=>f.disconnect()}return window.addEventListener("resize",d),()=>window.removeEventListener("resize",d)},[]);let Q=jt(),v=(l,d=!1)=>({id:l.id,label:l.label,icon:l.icon,searchable:l.searchable||!1,placeholder:l.searchPlaceholder,order:l.order??500,isExtension:!0,isCore:d,component:l.component}),A=Z.map((l)=>v(Q.find((d)=>d.id===l.id)||l,!0)),$e=[...fe,...A].sort((l,d)=>(l.order??500)-(d.order??500)),we=Q.filter((l)=>!Z.some((d)=>d.id===l.id)).map((l)=>v(l)).sort(Ut),se=[...$e,...we],b=se.find((l)=>l.id===g)||fe.find((l)=>l.id===g);o(()=>{if(b?.searchable)requestAnimationFrame(()=>H.current?.focus())},[g]),o(()=>{if(b?.isExtension){O(null);let d=Z.find((f)=>f.id===g);if(d&&!b.component&&!re.has(d.id)){let f=d.load();re.set(d.id,f),f.then(()=>D((y)=>y+1)).catch((y)=>{re.delete(d.id),console.error(`[settings-dialog] Failed to load settings pane "${d.id}".`,y),j({text:`${d.label} settings could not be loaded.`,type:"error"})})}return}let l=!1;if(T[g]){O(null);return}return O(g),Ce(g).then((d)=>{if(l)return;K((f)=>f?.[g]?f:{...f||{},[g]:d})}).catch((d)=>{if(l)return;console.error(`[settings-dialog] Failed to lazy-load section "${g}".`,d)}).finally(()=>{if(!l)O((d)=>d===g?null:d)}),()=>{l=!0}},[g,b?.isExtension,T]);let ie=U.narrow&&b?q(b):"";a(()=>{let l=F.current;if(!l)return;let d=()=>{let y=l.querySelector("h3"),R=Boolean(ie)&&y?.textContent?.trim().toLowerCase()===ie.trim().toLowerCase();for(let le of l.querySelectorAll(".settings-pane-title-repeat"))if(le!==y||!R)le.classList.remove("settings-pane-title-repeat");if(R&&!y.classList.contains("settings-pane-title-repeat"))y.classList.add("settings-pane-title-repeat")};d();let f=typeof MutationObserver==="function"?new MutationObserver(d):null;return f?.observe(l,{childList:!0,subtree:!0}),()=>{f?.disconnect();for(let y of l.querySelectorAll(".settings-pane-title-repeat"))y.classList.remove("settings-pane-title-repeat")}},[ie,g]);let E=r((l,d="info")=>{j(l?{text:l,type:d}:null)},[]),be=r((l)=>{C(l),P("")},[]),N=r((l)=>{L((d)=>({...d||{},...l||{}}))},[]),Se=()=>{if(b?.isExtension){if(!b.component)return Y("Loading pane…");let d=b.component;return e`<${d} filter=${S} />`}let l=T[g];if(!l||J===g)return Y(`${k("settings.loading")}`);switch(g){case"authentication":return e`<${l} settingsData=${w} setStatus=${E} mergeSettingsData=${N} />`;case"general":return e`<${l} settingsData=${w} setStatus=${E} mergeSettingsData=${N} />`;case"sessions":return e`<${l} settingsData=${w} setStatus=${E} mergeSettingsData=${N} />`;case"compaction":return e`<${l} settingsData=${w} setStatus=${E} mergeSettingsData=${N} />`;case"mcp":return e`<${l} />`;case"keyboard":return e`<${l} filter=${S} setStatus=${E} />`;case"workspace":return e`<${l} settingsData=${w} setStatus=${E} mergeSettingsData=${N} />`;case"environment":return e`<${l} settingsData=${w} filter=${S} setStatus=${E} mergeSettingsData=${N} />`;case"providers":return e`<${l} providers=${w?.providers} setStatus=${E} />`;case"models":return e`<${l} filter=${S} onFilterChange=${P} />`;case"theme":return e`<${l} themes=${w?.themes} colorKeys=${w?.colorKeys} settingsData=${w} setStatus=${E} mergeSettingsData=${N} />`;case"scheduled-tasks":return e`<${l} filter=${S} setStatus=${E} />`;case"quick-actions":return e`<${l} filter=${S} setStatus=${E} mergeSettingsData=${N} />`;case"keychain":return e`<${l} filter=${S} />`;case"tools":return e`<${l} toolsets=${w?.toolsets} filter=${S} settingsData=${w} mergeSettingsData=${N} />`;case"addons":return e`<${l} setStatus=${E} filter=${S} />`;default:return Y(k("settings.loading"))}},ke=!b;G("SettingsDialogContent-render-end");let ae=e`
            <div ref=${z} data-testid="settings-dialog" class=${`settings-dialog${m?" settings-tab":""}${U.compact?" settings-dialog-compact":""}${U.narrow?" settings-dialog-narrow":""}`}>
                <div class="settings-dialog-header">
                    <span class="settings-dialog-title">${U.narrow&&b?q(b):k("settings.title")}</span>
                    ${b?.searchable&&e`
                        <input ref=${H} type="search" class="settings-header-filter"
                            aria-label=${_(b)}
                            placeholder=${_(b)}
                            value=${S} onInput=${(l)=>P(l.target.value)} />
                    `}
                    ${!m&&e`<button class="settings-dialog-close" onClick=${c} title=${k("settings.close")}>✕</button>`}
                </div>
                <div class="settings-dialog-body">
                    <nav class="settings-nav" aria-label=${k("settings.title")}>
                        ${se.map((l,d)=>{let f=(R)=>R.isExtension&&!R.isCore,y=f(l)&&d>0&&!f(se[d-1]);return e`
                                ${y&&e`<div class="settings-nav-separator" role="separator"></div>`}
                                <button type="button" class=${`settings-nav-item ${l.id===g?"active":""}`}
                                    aria-label=${q(l)} title=${q(l)}
                                    aria-current=${l.id===g?"page":void 0}
                                    onClick=${()=>be(l.id)}>
                                    <span class="settings-nav-icon">${typeof l.icon==="string"&&l.icon.trim().startsWith("<")?e`<span dangerouslySetInnerHTML=${{__html:l.icon}}></span>`:l.icon}</span>
                                    <span class="settings-nav-label">${q(l)}</span>
                                </button>
                            `})}
                    </nav>
                    <main ref=${F} class=${`settings-content${b?.isExtension&&!b?.isCore?" settings-addon-pane":""}`}>
                        ${ke?Y(k("settings.loading")):Se()}
                    </main>
                </div>
                ${M&&e`
                    <div class=${`settings-status-bar settings-status-bar-${M.type}`} role=${M.type==="error"?"alert":"status"} aria-live=${M.type==="error"?"assertive":"polite"} aria-atomic="true">
                        ${M.type==="info"&&e`<span class="settings-spinner"></span>`}
                        <span>${M.text}</span>
                        ${M.type!=="info"&&e`<button class="settings-status-dismiss" aria-label="Dismiss status message" onClick=${()=>j(null)}>✕</button>`}
                    </div>
                `}
            </div>
    `;if(m)return ae;return e`
        <div class="settings-dialog-backdrop" onClick=${(l)=>{if(l.target===l.currentTarget)c?.()}}>
            ${ae}
        </div>
    `}export{st as SettingsDialogContent};

//# debugId=5182AAA5D22E9FC664756E2164756E21
//# sourceMappingURL=settings-dialog-tn2sw9c8.js.map
