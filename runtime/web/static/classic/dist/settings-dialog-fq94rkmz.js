import{t,o,a,n,i,r,e}from"./app-e1412673.js";import{qe,Ve,p}from"./app-p2rtkn5s.js";import{M,ee,jt,s,zt,S,qt,te,B,Vt}from"./app-gjz8m8fh.js";import{u}from"./app-h2bytw11.js";function ce(c,h){let m=String(c||"").trim();if(!m)return"";if(m.startsWith("data:")||m.startsWith("blob:"))return m;return h==="agent"||h==="user"?`/avatar/${h}`:""}function de({value:c,kind:h,label:m,onChange:g}){let{t:C}=s(),w=n(null),[A,L]=t(ce(c,h));o(()=>{L(ce(c,h))},[h,c]);let j=r((k)=>{let D=k.target.files?.[0];if(!D)return;let T=new FileReader;T.onload=()=>{let N=T.result;L(N),g?.(N)},T.readAsDataURL(D)},[g]);return e`
        <button type="button" class="settings-avatar-inline" data-settings-button="unstyled" onClick=${()=>w.current?.click()}
            title=${C("settings.general.avatarUpload")} aria-label=${`${C("settings.general.avatarUpload")}: ${m}`}>
            ${A?e`<img src=${A} alt="" />`:e`<span class="settings-avatar-placeholder" aria-hidden="true">+</span>`}
        </button>
        <input type="file" accept="image/*" ref=${w} style="display:none" tabindex="-1" aria-hidden="true" onChange=${j} />
    `}function ue(c={}){return{userName:c.userName||"",userAvatar:c.userAvatar||"",assistantName:c.assistantName||"",assistantAvatar:c.assistantAvatar||"",workspaceUploadLimitMb:c.workspaceUploadLimitMb??256}}var ye=0;function oe({settingsData:c,setStatus:h,mergeSettingsData:m}){let{t:g}=s(),C=n(null);if(!C.current)C.current=`settings-general-${++ye}`;let w=C.current,A=(v)=>`${w}-general-${v}`,[L,j]=t(""),[k,D]=t(""),[T,N]=t(""),[K,J]=t(""),[O,U]=t(256),[ne,H]=t(!1),z=n(""),F=n(null),y=n(!0);o(()=>(y.current=!0,()=>{y.current=!1}),[]);let q=r((v)=>{let E=ue(v);j(E.userName),D(E.userAvatar),N(E.assistantName),J(E.assistantAvatar),U(E.workspaceUploadLimitMb),z.current=JSON.stringify(E)},[]);o(()=>{q(c||{})},[c,q]);let _=i(()=>JSON.stringify(ue({userName:L,userAvatar:k,assistantName:T,assistantAvatar:K,workspaceUploadLimitMb:O})),[L,k,T,K,O]);o(()=>{if(_===z.current)return;if(F.current)clearTimeout(F.current);return F.current=setTimeout(async()=>{if(!y.current)return;try{let v=await fetch("/agent/settings/general",{method:"POST",headers:{"Content-Type":"application/json"},body:_}),E=await v.json().catch(()=>({}));if(!y.current)return;if(!v.ok||!E?.ok||!E?.settings)throw Error(E?.error||`Failed to save general settings (${v.status})`);z.current=_,m?.(E.settings),h?.(null),H(!0),setTimeout(()=>{if(y.current)H(!1)},4000)}catch(v){if(console.warn("[settings/general] Failed to persist general settings snapshot.",v),y.current)h?.(String(v?.message||v),"error")}},800),()=>{if(F.current)clearTimeout(F.current)}},[_,m,h]);let Q=typeof window<"u"&&window.isSecureContext;return e`
        <div class="settings-section">
            ${ne&&e`
                <div class="settings-general-applied-notice" role="status" aria-live="polite">
                    ${g("settings.appliedNotice")}
                </div>
            `}
            <h3>${g("settings.general.identity")}</h3>
            <div class="settings-row">
                <label for=${A("user")}>${g("settings.general.userLabel")}</label>
                <div class="settings-identity-field">
                    <${de} kind="user" label=${g("settings.general.userLabel")} value=${k} onChange=${D} />
                    <input id=${A("user")} type="text" value=${L} onInput=${(v)=>j(v.target.value)} placeholder=${g("settings.general.yourName")} />
                </div>
            </div>
            <div class="settings-row">
                <label for=${A("agent")}>${g("settings.general.agentLabel")}</label>
                <div class="settings-identity-field">
                    <${de} kind="agent" label=${g("settings.general.agentLabel")} value=${K} onChange=${J} />
                    <input id=${A("agent")} type="text" value=${T} onInput=${(v)=>N(v.target.value)} placeholder=${g("settings.general.agentName")} />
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
                <label for=${A("workspace")}>${g("settings.general.uploadLimit")}</label>
                <${p}
                    id=${A("workspace")}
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
                <${Vt} versions=${c?.runtimeVersions} />
            </section>
        </div>
    `}var W=[];function G(c){W.push({ts:performance.now(),label:c})}function xe(){if(!W.length)return;let c=W[0].ts,h=W.map((m)=>`+${(m.ts-c).toFixed(1)}ms ${m.label}`);console.info(`[settings-dialog perf]
`+h.join(`
`));try{window.__piclawSettingsPerfLog=h}catch(m){}try{fetch("/agent/client-perf",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({label:"settings-dialog",lines:h})}).catch((m)=>{})}catch(m){}W.length=0}var ge=null;G("module-eval-start");G("imports-done");var Z=new Map,V=new Map;Z.set("general",oe);var ve={general:()=>Promise.resolve(oe),authentication:()=>(u("pczf2fa7"),import("./authentication-pczf2fa7.js")).then((c)=>c.AuthenticationSection),sessions:()=>(u("y53q78ew"),import("./sessions-y53q78ew.js")).then((c)=>c.SessionsSection),compaction:()=>(u("xkm1t119"),import("./compaction-xkm1t119.js")).then((c)=>c.CompactionSection),mcp:()=>(u("w4pgp2gz"),import("./mcp-w4pgp2gz.js")).then((c)=>c.McpSection),keyboard:()=>(u("pcyqrp95"),import("./keyboard-pcyqrp95.js")).then((c)=>c.KeyboardSection),workspace:()=>(u("3cknhjpq"),import("./workspace-3cknhjpq.js")).then((c)=>c.WorkspaceSection),environment:()=>(u("erxtezhe"),import("./environment-erxtezhe.js")).then((c)=>c.EnvironmentSection),providers:()=>(u("ebmhmpvp"),import("./providers-ebmhmpvp.js")).then((c)=>c.ProvidersSection),models:()=>(u("93mzyqga"),import("./models-93mzyqga.js")).then((c)=>c.ModelsSection),theme:()=>(u("j1wmm5r0"),import("./appearance-j1wmm5r0.js")).then((c)=>c.ThemeSection),"scheduled-tasks":()=>(u("fd7c5csw"),import("./scheduled-tasks-fd7c5csw.js")).then((c)=>c.ScheduledTasksSection),"quick-actions":()=>(u("h0bmdqxn"),import("./quick-actions-h0bmdqxn.js")).then((c)=>c.QuickActionsSection),keychain:()=>(u("y3x2j9n9"),import("./keychain-y3x2j9n9.js")).then((c)=>c.KeychainSection),tools:()=>(u("vt2ds4k6"),import("./tools-vt2ds4k6.js")).then((c)=>c.ToolsSection),addons:()=>(u("hhhjpga0"),import("./addons-hhhjpga0.js")).then((c)=>c.AddonsSection)},Y=[{id:"editor",label:"Editor",icon:qe,order:150,load:()=>(u("m9gs3ktb"),import("./editor-settings-m9gs3ktb.js"))},{id:"delegate",label:"Delegate",icon:B(),order:30.25,load:()=>import(M("delegate-settings")).then((h)=>h.registerDelegateSettings({html:e,useState:t,useEffect:o,useCallback:r,registerSettingsPane:S,notifySettingsPanesChanged:te}))},{id:"goal",label:"Goal",icon:e`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`,order:34,load:()=>import(M("goal-settings")).then((h)=>h.registerGoalSettings({html:e,useState:t,useEffect:o,useCallback:r,useRef:n,registerSettingsPane:S,notifySettingsPanesChanged:te}))},{id:"developer",label:"Developer",icon:Ve,order:900,load:()=>(u("zr977v7t"),import("./developer-settings-zr977v7t.js"))}],re=new Map,pe=(c)=>Object.hasOwn(ve,c)||Y.some((h)=>h.id===c)||qt().some((h)=>h.id===c);function Ce(c){let h=Z.get(c);if(h)return Promise.resolve(h);let m=V.get(c);if(m)return m;let g=ve[c]().then((C)=>(Z.set(c,C),V.delete(c),C)).catch((C)=>{throw V.delete(c),C});return V.set(c,g),g}function X(c="Loading…"){return e`
        <div class="settings-loading settings-loading-pane" role="status" aria-live="polite">
            <span class="settings-spinner"></span>
            <span>${c}</span>
        </div>
    `}var Me=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M8.5 5.9L9.6 2.3h4.8l1.1 3.6 3.7-.8 2.4 4.1-2.6 2.8 2.6 2.8-2.4 4.1-3.7-.8-1.1 3.6H9.6l-1.1-3.6-3.7.8-2.4-4.1L5 12 2.4 9.2l2.4-4.1z"/></svg>`,Le=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,Ae=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 4 3 10 9 10"/><path d="M12 7v5l3 3"/></svg>`,Ee=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,Pe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/><path d="M8 7v10"/><path d="M16 7v10"/></svg>`,De=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M8 13h.01"/><path d="M12 13h.01"/><path d="M16 13h.01"/><path d="M7 17h10"/></svg>`,he=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>`,Te=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="9" width="14" height="10" rx="2"/><circle cx="9" cy="14" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.5" fill="currentColor" stroke="none"/><line x1="12" y1="9" x2="12" y2="5"/><circle cx="12" cy="4" r="1.5"/></svg>`,Ne=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c1.1 0 2-.9 2-2 0-.53-.21-1.01-.55-1.36-.34-.36-.55-.84-.55-1.37 0-1.1.9-2 2-2h2.36c3.08 0 5.64-2.56 5.64-5.64C22.9 5.85 18.05 2 12 2z"/><circle cx="8" cy="10" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="7" r="1.5" fill="currentColor" stroke="none"/><circle cx="16" cy="10" r="1.5" fill="currentColor" stroke="none"/></svg>`,Be=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M7 3.5 4 6"/><path d="m17 3.5 3 2.5"/></svg>`,Ie=B(),Re=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,me=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="3"/><path d="M11 14h9"/><path d="M16 14v-2"/><path d="M19 14v2"/></svg>`,je=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,fe=[{id:"general",label:"General",icon:Me,searchable:!1,order:10},{id:"sessions",label:"Sessions",icon:Le,searchable:!1,order:12},{id:"compaction",label:"Compaction",icon:Ae,searchable:!1,order:13},{id:"keyboard",label:"Keyboard",icon:De,searchable:!0,placeholder:"Filter shortcuts…",order:14},{id:"workspace",label:"Workspace",icon:Ee,searchable:!1,order:15},{id:"environment",label:"Environment",icon:Pe,searchable:!0,placeholder:"Filter environment…",order:16},{id:"providers",label:"Providers",icon:he,searchable:!1,order:20},{id:"models",label:"Models",icon:Te,searchable:!0,placeholder:"Filter models…",order:30},{id:"mcp",label:"MCP",icon:he,searchable:!1,order:30.5},{id:"theme",label:"Appearance",icon:Ne,searchable:!1,order:11},{id:"scheduled-tasks",label:"Scheduled Tasks",icon:Be,searchable:!0,placeholder:"Filter scheduled tasks…",order:65},{id:"quick-actions",label:"Quick Actions",icon:Re,searchable:!0,placeholder:"Filter quick actions…",order:14.5},{id:"authentication",label:"Authentication",icon:me,searchable:!1,order:55},{id:"keychain",label:"Keychain",icon:me,searchable:!0,placeholder:"Filter entries…",order:17},{id:"tools",label:"Tools",icon:Ie,searchable:!0,placeholder:"Filter tools…",order:31},{id:"addons",label:"Add-ons",icon:je,searchable:!0,placeholder:"Filter add-ons…",order:90}];function st({onClose:c=null,variant:h="dialog"}){let m=h==="tab";G("SettingsDialogContent-render-start");let[g,C]=t(()=>{let l=jt();return l&&pe(l)?l:"general"}),[w,A]=t(ge),[L,j]=t(null),[k,D]=t(""),[,T]=t(0),[N,K]=t(()=>Object.fromEntries(Z.entries())),[J,O]=t(null),[U,ne]=t({compact:!1,narrow:!1}),H=n(null),z=n(null),F=n(null),{t:y}=s(),q=(l)=>l?.isExtension?l.label:y(`settings.section.${l.id}`),_=(l)=>l?.isExtension?l.placeholder||y("settings.filter"):y(`settings.placeholder.${l.id}`);o(()=>{G("SettingsDialogContent-mounted"),xe()},[]),o(()=>{if(m||!c)return;let l=(d)=>{if(d.key==="Escape")c()};return window.addEventListener("keydown",l),()=>window.removeEventListener("keydown",l)},[m,c]),o(()=>{let l=(d)=>{let f=ee(d?.detail?.section);if(f&&pe(f))C(f),D("")};return window.addEventListener("piclaw:open-settings",l),()=>window.removeEventListener("piclaw:open-settings",l)},[]),o(()=>{let l=()=>T((d)=>d+1);return window.addEventListener("piclaw:settings-panes-changed",l),()=>window.removeEventListener("piclaw:settings-panes-changed",l)},[]),o(()=>{fetch("/agent/settings-data").then((l)=>l.json()).then((l)=>{ge=l,A(l)}).catch(()=>A({}))},[]),o(()=>{let l=z.current;if(!l)return;let d=()=>{let f=l.clientWidth||0;ne((x)=>{let R={compact:f>0&&f<=860,narrow:f>0&&f<=720};return x.compact===R.compact&&x.narrow===R.narrow?x:R})};if(d(),typeof ResizeObserver==="function"){let f=new ResizeObserver(()=>d());return f.observe(l),()=>f.disconnect()}return window.addEventListener("resize",d),()=>window.removeEventListener("resize",d)},[]);let Q=qt(),v=(l,d=!1)=>({id:l.id,label:l.label,icon:l.icon,searchable:l.searchable||!1,placeholder:l.searchPlaceholder,order:l.order??500,isExtension:!0,isCore:d,component:l.component}),E=Y.map((l)=>v(Q.find((d)=>d.id===l.id)||l,!0)),$e=[...fe,...E].sort((l,d)=>(l.order??500)-(d.order??500)),we=Q.filter((l)=>!Y.some((d)=>d.id===l.id)).map((l)=>v(l)).sort(zt),se=[...$e,...we],b=se.find((l)=>l.id===g)||fe.find((l)=>l.id===g);o(()=>{if(b?.searchable)requestAnimationFrame(()=>H.current?.focus())},[g]),o(()=>{if(b?.isExtension){O(null);let d=Y.find((f)=>f.id===g);if(d&&!b.component&&!re.has(d.id)){let f=d.load();re.set(d.id,f),f.then(()=>T((x)=>x+1)).catch((x)=>{re.delete(d.id),console.error(`[settings-dialog] Failed to load settings pane "${d.id}".`,x),j({text:`${d.label} settings could not be loaded.`,type:"error"})})}return}let l=!1;if(N[g]){O(null);return}return O(g),Ce(g).then((d)=>{if(l)return;K((f)=>f?.[g]?f:{...f||{},[g]:d})}).catch((d)=>{if(l)return;console.error(`[settings-dialog] Failed to lazy-load section "${g}".`,d)}).finally(()=>{if(!l)O((d)=>d===g?null:d)}),()=>{l=!0}},[g,b?.isExtension,N]);let ie=U.narrow&&b?q(b):"";a(()=>{let l=F.current;if(!l)return;let d=()=>{let x=l.querySelector("h3"),R=Boolean(ie)&&x?.textContent?.trim().toLowerCase()===ie.trim().toLowerCase();for(let le of l.querySelectorAll(".settings-pane-title-repeat"))if(le!==x||!R)le.classList.remove("settings-pane-title-repeat");if(R&&!x.classList.contains("settings-pane-title-repeat"))x.classList.add("settings-pane-title-repeat")};d();let f=typeof MutationObserver==="function"?new MutationObserver(d):null;return f?.observe(l,{childList:!0,subtree:!0}),()=>{f?.disconnect();for(let x of l.querySelectorAll(".settings-pane-title-repeat"))x.classList.remove("settings-pane-title-repeat")}},[ie,g]);let P=r((l,d="info")=>{j(l?{text:l,type:d}:null)},[]),be=r((l)=>{C(l),D("")},[]),I=r((l)=>{A((d)=>({...d||{},...l||{}}))},[]),Se=()=>{if(b?.isExtension){if(!b.component)return X("Loading pane…");let d=b.component;return e`<${d} filter=${k} />`}let l=N[g];if(!l||J===g)return X(`${y("settings.loading")}`);switch(g){case"authentication":return e`<${l} settingsData=${w} setStatus=${P} mergeSettingsData=${I} />`;case"general":return e`<${l} settingsData=${w} setStatus=${P} mergeSettingsData=${I} />`;case"sessions":return e`<${l} settingsData=${w} setStatus=${P} mergeSettingsData=${I} />`;case"compaction":return e`<${l} settingsData=${w} setStatus=${P} mergeSettingsData=${I} />`;case"mcp":return e`<${l} />`;case"keyboard":return e`<${l} filter=${k} setStatus=${P} />`;case"workspace":return e`<${l} settingsData=${w} setStatus=${P} mergeSettingsData=${I} />`;case"environment":return e`<${l} settingsData=${w} filter=${k} setStatus=${P} mergeSettingsData=${I} />`;case"providers":return e`<${l} providers=${w?.providers} setStatus=${P} />`;case"models":return e`<${l} filter=${k} onFilterChange=${D} />`;case"theme":return e`<${l} themes=${w?.themes} colorKeys=${w?.colorKeys} settingsData=${w} setStatus=${P} mergeSettingsData=${I} />`;case"scheduled-tasks":return e`<${l} filter=${k} setStatus=${P} />`;case"quick-actions":return e`<${l} filter=${k} setStatus=${P} mergeSettingsData=${I} />`;case"keychain":return e`<${l} filter=${k} />`;case"tools":return e`<${l} toolsets=${w?.toolsets} filter=${k} settingsData=${w} mergeSettingsData=${I} />`;case"addons":return e`<${l} setStatus=${P} filter=${k} />`;default:return X(y("settings.loading"))}},ke=!b;G("SettingsDialogContent-render-end");let ae=e`
            <div ref=${z} data-testid="settings-dialog" class=${`settings-dialog${m?" settings-tab":""}${U.compact?" settings-dialog-compact":""}${U.narrow?" settings-dialog-narrow":""}`}>
                <div class="settings-dialog-header">
                    <span class="settings-dialog-title">${U.narrow&&b?q(b):y("settings.title")}</span>
                    ${b?.searchable&&e`
                        <input ref=${H} type="search" class="settings-header-filter"
                            aria-label=${_(b)}
                            placeholder=${_(b)}
                            value=${k} onInput=${(l)=>D(l.target.value)} />
                    `}
                    ${!m&&e`<button class="settings-dialog-close" onClick=${c} title=${y("settings.close")}>✕</button>`}
                </div>
                <div class="settings-dialog-body">
                    <nav class="settings-nav" aria-label=${y("settings.title")}>
                        ${se.map((l,d)=>{let f=(R)=>R.isExtension&&!R.isCore,x=f(l)&&d>0&&!f(se[d-1]);return e`
                                ${x&&e`<div class="settings-nav-separator" role="separator"></div>`}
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
                        ${ke?X(y("settings.loading")):Se()}
                    </main>
                </div>
                ${L&&e`
                    <div class=${`settings-status-bar settings-status-bar-${L.type}`} role=${L.type==="error"?"alert":"status"} aria-live=${L.type==="error"?"assertive":"polite"} aria-atomic="true">
                        ${L.type==="info"&&e`<span class="settings-spinner"></span>`}
                        <span>${L.text}</span>
                        ${L.type!=="info"&&e`<button class="settings-status-dismiss" aria-label="Dismiss status message" onClick=${()=>j(null)}>✕</button>`}
                    </div>
                `}
            </div>
    `;if(m)return ae;return e`
        <div class="settings-dialog-backdrop" onClick=${(l)=>{if(l.target===l.currentTarget)c?.()}}>
            ${ae}
        </div>
    `}export{st as SettingsDialogContent};

//# debugId=F5C598C5F647725264756E2164756E21
//# sourceMappingURL=settings-dialog-fq94rkmz.js.map
