import{t,o,n,i,r,e}from"./app-bmr6jnv6.js";import{k,St,Y}from"./app-8k25p8b6.js";import{b}from"./app-8ved7hy5.js";import{te,I,g,ne,Me,be,Sn,R,P,K,re,qt,Vt,S}from"./app-0bcqdx96.js";var $e=100;function Q(s){return Array.from(new Set(Array.from(s).filter(Boolean))).sort(R)}function ye(s){let f=new Set;for(let l of s){if(l.variants.length===0||!l.variants.some((y)=>["preview","batch","free","fast"].includes(y)))f.add("stable");l.variants.forEach((y)=>f.add(y))}return{providers:Q(s.map((l)=>l.provider||"unknown")),publishers:Q(s.map((l)=>l.publisher??"")),families:Q(s.map((l)=>l.family??"")),variants:Q(f)}}function we(s,f={},l=null,y=$e){let c=qt(s,f),_=Math.max(1,Math.min($e,Math.floor(y))),p=c.slice(0,_),E=c.find((w)=>w.key===l)??c.find((w)=>w.current)??c[0]??null,v=[c.find((w)=>w.current)??null,E].filter((w,L,T)=>Boolean(w)&&T.findIndex((q)=>q?.key===w?.key)===L);if(v.filter((w)=>!p.some((L)=>L.key===w.key)).length>0){let w=new Set(v.map((L)=>L.key));p=[...p.filter((L)=>!w.has(L.key)).slice(0,Math.max(0,_-v.length)),...v]}return{groups:Vt(p),renderedEntries:p,totalMatches:c.length,hiddenCount:Math.max(0,c.length-p.length),selectedEntry:E}}function _e(s,f,l,y=8){if(s.length===0)return null;let c=s.findIndex((E)=>E.key===f),_=Math.max(1,Math.floor(y)),p=c;if(l==="first")p=0;if(l==="last")p=s.length-1;if(l==="next")p=c<0?0:Math.min(s.length-1,c+1);if(l==="previous")p=c<0?s.length-1:Math.max(0,c-1);if(l==="page-next")p=c<0?0:Math.min(s.length-1,c+_);if(l==="page-previous")p=c<0?s.length-1:Math.max(0,c-_);return s[p]?.key??null}function j(s){if(s==null)return"Unknown";let f=s>=1?2:4;return`$${s.toFixed(f).replace(/0+$/,"").replace(/\.$/,"")}`}function Ce(s){if(!s||!Number.isFinite(Date.parse(s)))return"Never";return new Intl.DateTimeFormat(void 0,{dateStyle:"medium",timeStyle:"short"}).format(new Date(s))}function ke(s=typeof window<"u"?window:null){let f=typeof s?.__piclawCurrentChatJid==="string"?s.__piclawCurrentChatJid.trim():"";if(f)return f;try{let l=new URL(s?.location?.href||"http://localhost/").searchParams.get("chat_jid");return l&&l.trim()?l.trim():"web:default"}catch{return"web:default"}}async function ie(s,f,l=k){return l("default",s,null,[],null,f)}function Ie(s){let f=(s?.failed||[]).map((p)=>p.provider?`${p.provider}: ${p.message}`:p.message),l=(s?.skipped||[]).map((p)=>`${p.provider} (log in again)`),y=[f.length?`Failed: ${f.join("; ")}.`:"",l.length?`Skipped: ${l.join(", ")}.`:""].filter(Boolean).join(" ");if(s?.status==="timed_out")return{type:"error",text:"Model catalogue update timed out. The previous catalogues are still in use."};if(s?.status==="failed")return{type:"error",text:`Model catalogues could not be updated. ${y}`.trim()};if(s?.status==="partial")return{type:"warning",text:`Model catalogues updated with problems. ${y}`};let c=Array.isArray(s?.providers)&&s.providers.length?` for ${s.providers.join(", ")}`:"",_=s?.models?` (${s.models.before} → ${s.models.after} models)`:"";return{type:l.length?"warning":"success",text:`Model catalogues updated${c}${_}.${y?` ${y}`:""}`}}async function je(s,f={},l=1e4){let y=new AbortController,c=setTimeout(()=>y.abort(),l);try{let _=await fetch(s,{credentials:"same-origin",...f,signal:y.signal}),p=await _.json().catch(()=>({}));if(!_.ok)throw Error(p?.error||`Request failed (HTTP ${_.status})`);return p}finally{clearTimeout(c)}}function le(s){return`settings-model-option-${encodeURIComponent(s)}`}function qe(s){if(!s||typeof s!=="object")return null;return[s.plan,s.availability,s.hint_short].filter(Boolean).join(" · ")||null}function xe(s="recommended"){return{provider:"",publisher:"",family:"",reasoning:"all",variant:"",sort:s}}function ze({filter:s="",onFilterChange:f=null}){let[l,y]=t(()=>ke()),[c,_]=t(null),[p,E]=t(()=>g()),[v,X]=t(()=>xe(g().sort)),[w,L]=t(!1),[T,q]=t(""),[Z,de]=t(!0),[ce,ee]=t(null),[ue,pe]=t(null),[U,N]=t(""),[W,C]=t(null),[ge,me]=t(!1),Ee=n(null),V=n(0),A=n(0),J=n(l);J.current=l;let x=r(async({quiet:a=!1}={})=>{let d=l,m=++V.current;if(!a||!c)de(!0);if(!a)ee(null);try{let h=await Y(d);if(m!==V.current||d!==J.current)return null;let F=g(),G=P(h,{...ne(F)});return _(h),E(F),q((z)=>G.some((se)=>se.key===z)?z:G.find((se)=>se.current)?.key??G[0]?.key??""),ee(null),pe(null),{payload:h,catalogue:G}}catch(h){if(m!==V.current||d!==J.current)return null;let F=h?.name==="AbortError"?"Models request timed out.":h?.message||"Failed to load models.";if(c)pe(`${F} Showing the last loaded catalogue.`);else ee(F);return null}finally{if(m===V.current)de(!1)}},[l,c]);o(()=>{A.current+=1,N(""),C(null),x()},[l]);let Se=r(async()=>{let a=++A.current;N("catalogues"),C(null);try{let d=await St();if(a!==A.current)return;if(await x({quiet:!0}),a!==A.current)return;C(Ie(d))}catch(d){if(a===A.current)C({type:"error",text:d?.message||"Model catalogues could not be updated."})}finally{if(a===A.current)N("")}},[x]);o(()=>{let a=(d)=>{let m=typeof d?.detail?.chatJid==="string"?d.detail.chatJid.trim():ke();if(m)y(m)};return window.addEventListener("piclaw:current-chat-changed",a),()=>window.removeEventListener("piclaw:current-chat-changed",a)},[]),o(()=>{let a=(m)=>E(m?.detail||g()),d=(m)=>{if(!m?.key||m.key==="piclaw:model-catalogue-preferences:v1")E(g())};return window.addEventListener(te,a),window.addEventListener("storage",d),()=>{window.removeEventListener(te,a),window.removeEventListener("storage",d)}},[]),o(()=>{let a=(h)=>{let F=h?.detail?.chatJid;if(!F||F===l)x({quiet:!0})},d=()=>void x({quiet:!0}),m=S(d,15000);return window.addEventListener("piclaw:model-state-changed",a),window.addEventListener("piclaw:sse-connected",a),window.addEventListener("focus",d),()=>{m(),window.removeEventListener("piclaw:model-state-changed",a),window.removeEventListener("piclaw:sse-connected",a),window.removeEventListener("focus",d)}},[l,x]);let D=i(()=>P(c,{...ne(p)}),[c,p]),H=i(()=>ye(D),[D]),M=i(()=>we(D,{query:s,providers:v.provider||null,publishers:v.publisher||null,families:v.family||null,reasoning:v.reasoning==="all"?null:v.reasoning==="yes",variants:v.variant||null,sort:v.sort},T),[D,s,v,T]),u=M.selectedEntry;o(()=>{if(!M.renderedEntries.some((a)=>a.key===T))q(M.renderedEntries[0]?.key??"")},[M.renderedEntries,T]);let B=(a,d)=>{if(X((m)=>({...m,[a]:d})),a==="sort")E(Sn(d))},Pe=()=>{X(xe(p.sort)),f?.("")},Te=(a)=>{let m={ArrowDown:"next",ArrowUp:"previous",Home:"first",End:"last",PageDown:"page-next",PageUp:"page-previous"}[a.key];if(!m)return;a.preventDefault();let h=_e(M.renderedEntries,T,m);q(h),requestAnimationFrame(()=>{(h?document.getElementById(le(h)):null)?.scrollIntoView?.({block:"nearest"})})},Ae=async()=>{if(!u||U)return;let a=l,d=++A.current;N("switch"),C(null);try{let m=await ie(`/model ${u.key}`,a);if(d!==A.current||a!==J.current)return;if(m?.command===!1||m?.error||m?.command?.status==="error")throw Error(m?.error||m?.command?.message||"Model switch failed.");let h=await Y(a);if(d!==A.current||a!==J.current)return;if((P(h,{...ne(p)}).find((z)=>z.current)?.key??I(h?.current??h?.model))!==u.key)throw Error("The server did not confirm the model switch.");V.current+=1,_(h),E(be(u.key)),C({type:"success",text:`Using ${u.key} for ${a}.`}),window.dispatchEvent(new CustomEvent("piclaw:model-state-changed",{detail:{chatJid:a,payload:h,source:"settings"}})),x({quiet:!0})}catch(m){if(d===A.current&&a===J.current)C({type:"error",text:m?.message||"Model switch failed."}),await x({quiet:!0})}finally{if(d===A.current)N("")}},Fe=async(a)=>{if(!u?.current||U)return;N("thinking"),C(null);try{let d=await ie(`/thinking ${a}`,l);if(d?.command===!1||d?.error||d?.command?.status==="error")throw Error(d?.error||d?.command?.message||"Thinking level change failed.");await x({quiet:!0}),C({type:"success",text:"Thinking level updated."})}catch(d){C({type:"error",text:d?.message||"Thinking level change failed."}),await x({quiet:!0})}finally{N("")}},Le=async()=>{if(U)return;N("compact");try{let a=await ie("/compact",l);if(a?.command===!1||a?.error||a?.command?.status==="error")throw Error(a?.error||a?.command?.message||"Compaction request failed.");C({type:"success",text:"Context compaction requested. Switch after compaction completes."})}catch(a){C({type:"error",text:a?.message||"Compaction request failed."})}finally{N("")}},Re=async(a)=>{if(ge)return;me(!0);try{let d=await je("/agent/settings/general",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scopedModelsOnly:Boolean(a)})});if(!d?.ok)throw Error(d?.error||"Failed to save scoped model setting.");await x({quiet:!0})}catch(d){C({type:"error",text:d?.message||"Failed to save scoped model setting."})}finally{me(!1)}},fe=(a=u?.key)=>{if(!a)return;E(Me(a))},ve=(a)=>e`
        <div
            id=${le(a.key)}
            key=${a.key}
            role="option"
            aria-selected=${a.key===T?"true":"false"}
            aria-current=${a.current?"true":void 0}
            class=${`model-catalogue-settings__row${a.key===T?" selected":""}${a.current?" current":""}`}
            onClick=${()=>q(a.key)}
        >
            <button
                type="button"
                class="model-catalogue-settings__pin"
                aria-label=${a.pinned?`Unpin ${a.displayName}`:`Pin ${a.displayName}`}
                aria-pressed=${a.pinned?"true":"false"}
                title=${a.pinned?"Unpin model":"Pin model"}
                onClick=${(d)=>{d.stopPropagation(),fe(a.key)}}
            >${a.pinned?"★":"☆"}</button>
            <span class="model-catalogue-settings__row-main">
                <strong>${a.displayName}</strong>
                <code>${a.key}</code>
                <span class="model-catalogue-settings__row-mobile-meta">
                    <span>${K(a.contextWindow)||"Unknown context"}</span>
                    <span>${a.reasoning?"Reasoning":"Standard"}</span>
                    ${re(a.pricing)&&e`<span>${re(a.pricing)}</span>`}
                </span>
            </span>
            <span class="model-catalogue-settings__row-family">${a.family||a.publisher||"—"}</span>
            <span class="model-catalogue-settings__row-context">${K(a.contextWindow)||"Unknown"}</span>
            <span class="model-catalogue-settings__row-mode">${a.reasoning?"Reasoning":"Standard"}</span>
            <span class="model-catalogue-settings__row-input-price">${j(a.pricing?.inputPerMillion??null)}</span>
            <span class="model-catalogue-settings__row-output-price">${j(a.pricing?.outputPerMillion??null)}</span>
        </div>
    `,Ue=(a)=>e`
        <div class="model-catalogue-settings__group" key=${a.key} role="group" aria-label=${a.label}>
            <div class="model-catalogue-settings__group-heading"><span>${a.label}</span><span>${a.totalCount}</span></div>
            ${a.entries.map(ve)}
        </div>
    `,O=c?.provider_diagnostics?.providers?.find((a)=>a.provider===u?.provider),he=u?.current?qe(c?.provider_usage):null,oe=u?.thinkingLevels??[],Ne=c?.thinking_level??"",ae=Array.isArray(c?.enabled_model_patterns)?c.enabled_model_patterns:[];if(Z&&!c)return e`<div class="settings-loading" role="status">Loading model catalogue…</div>`;return e`
        <div class="model-catalogue-settings">
            <div class="model-catalogue-settings__header">
                <div>
                    <strong>Models for ${l}</strong>
                    <span>${D.length} available · ${M.totalMatches} matched${M.hiddenCount?` · ${M.renderedEntries.length} shown`:""}</span>
                </div>
                <span class="model-catalogue-settings__header-actions">
                    <button type="button" class="settings-btn" onClick=${()=>x()} disabled=${Z}>${Z?"Refreshing…":"Refresh"}</button>
                    <button type="button" class="settings-btn" title="Fetch the latest model lists from every provider (pi update --models)" onClick=${Se} disabled=${U==="catalogues"}>${U==="catalogues"?"Updating…":"Update catalogues"}</button>
                </span>
            </div>
            ${ce&&e`<div class="model-catalogue-settings__notice error" role="alert">${ce} <button type="button" onClick=${()=>x()}>Retry</button></div>`}
            ${ue&&e`<div class="model-catalogue-settings__notice warning" role="status">${ue}</div>`}
            ${W&&e`<div class=${`model-catalogue-settings__notice ${W.type}`} role=${W.type==="error"?"alert":"status"}>${W.text}</div>`}

            <div class="model-catalogue-settings__scope">
                <label><input type="checkbox" checked=${Boolean(c?.scoped_models_only)} disabled=${ge} onChange=${(a)=>Re(a.currentTarget.checked)} /> Use <code>enabledModels</code> to scope the catalogue and picker</label>
                <span>${c?.scoped_models_only?c?.scoped_model_filter_active?"enabledModels filter active":"Scope enabled, but no enabledModels patterns are available":"Showing the full provider catalogue"}</span>
            </div>
            <div class=${`model-catalogue-settings__enabled-models${c?.scoped_model_filter_active?" active":""}`}>
                <strong>enabledModels</strong>
                <span>${ae.length?ae.join(", "):"No patterns reported by the active Pi settings manager."}</span>
                <small>${ae.length?`${D.length} catalogue entries after applying the configured patterns.`:"Configure enabledModels in Pi settings; this toggle only chooses whether Piclaw applies those patterns outside the TUI."}</small>
            </div>

            <div class="model-catalogue-settings__filter-disclosure">
                <button
                    type="button"
                    class="model-catalogue-settings__filter-toggle settings-btn"
                    aria-expanded=${w?"true":"false"}
                    aria-controls="classic-model-catalogue-filters"
                    onClick=${()=>L((a)=>!a)}
                >Filters and sorting</button>
                <div id="classic-model-catalogue-filters" class=${`model-catalogue-settings__filters${w?" expanded":""}`} aria-label="Model catalogue filters">
                    <select aria-label="Provider" value=${v.provider} onChange=${(a)=>B("provider",a.currentTarget.value)}><option value="">All providers</option>${H.providers.map((a)=>e`<option value=${a}>${a}</option>`)}</select>
                    <select aria-label="Publisher" value=${v.publisher} onChange=${(a)=>B("publisher",a.currentTarget.value)}><option value="">All publishers</option>${H.publishers.map((a)=>e`<option value=${a}>${a}</option>`)}</select>
                    <select aria-label="Family" value=${v.family} onChange=${(a)=>B("family",a.currentTarget.value)}><option value="">All families</option>${H.families.map((a)=>e`<option value=${a}>${a}</option>`)}</select>
                    <select aria-label="Reasoning" value=${v.reasoning} onChange=${(a)=>B("reasoning",a.currentTarget.value)}><option value="all">Any reasoning</option><option value="yes">Reasoning</option><option value="no">Non-reasoning</option></select>
                    <select aria-label="Variant" value=${v.variant} onChange=${(a)=>B("variant",a.currentTarget.value)}><option value="">All variants</option>${H.variants.map((a)=>e`<option value=${a}>${a}</option>`)}</select>
                    <select aria-label="Sort models" value=${v.sort} onChange=${(a)=>B("sort",a.currentTarget.value)}><option value="recommended">Recommended</option><option value="name">Name</option><option value="context">Context window</option><option value="input-price">Input price</option><option value="output-price">Output price</option></select>
                    <button type="button" class="settings-btn" onClick=${Pe}>Reset filters</button>
                </div>
            </div>

            <div class="model-catalogue-settings__workspace">
                <div
                    ref=${Ee}
                    class="model-catalogue-settings__list"
                    role="listbox"
                    tabIndex="0"
                    aria-label="Model catalogue"
                    aria-activedescendant=${M.renderedEntries.some((a)=>a.key===T)?le(T):void 0}
                    onKeyDown=${Te}
                >
                    <div class="model-catalogue-settings__columns" aria-hidden="true"><span>Pin</span><span>Model</span><span class="model-catalogue-settings__row-family">Family</span><span class="model-catalogue-settings__row-context">Context</span><span class="model-catalogue-settings__row-mode">Mode</span><span class="model-catalogue-settings__row-input-price">Input / 1M</span><span class="model-catalogue-settings__row-output-price">Output / 1M</span></div>
                    ${M.groups.map((a)=>e`
                        <div class="model-catalogue-settings__provider" key=${a.key} role="group" aria-label=${a.label}>
                            <div class="model-catalogue-settings__provider-heading"><span>${a.label}</span><span>${a.totalCount}</span></div>
                            ${a.entries.map(ve)}
                            ${a.publisherGroups.map(Ue)}
                        </div>
                    `)}
                    ${M.totalMatches===0&&e`<div class="settings-empty">No models match the current search and filters.</div>`}
                    ${M.hiddenCount>0&&e`<div class="model-catalogue-settings__limit">Showing ${M.renderedEntries.length} of ${M.totalMatches}. Refine the search or filters to see the rest.</div>`}
                </div>

                <aside class="model-catalogue-settings__detail" aria-live="polite">
                    ${u?e`
                        <div class="model-catalogue-settings__detail-title">
                            <div><h3>${u.displayName}</h3><code>${u.key}</code></div>
                            <button type="button" class="settings-btn" onClick=${()=>fe()}>${u.pinned?"Unpin":"Pin"}</button>
                        </div>
                        <dl class="model-catalogue-settings__facts">
                            <div><dt>Access provider</dt><dd>${u.provider||"Unknown"}</dd></div>
                            <div><dt>Publisher</dt><dd>${u.publisher||"Unknown"}</dd></div>
                            <div><dt>Family</dt><dd>${u.family||"Unknown"}</dd></div>
                            <div><dt>Context window</dt><dd>${K(u.contextWindow)||"Unknown"}</dd></div>
                            <div><dt>Context fit</dt><dd>Unknown until the backend checks the model switch.</dd></div>
                            <div><dt>Reasoning</dt><dd>${u.reasoning?"Supported":"Not advertised"}</dd></div>
                            <div><dt>Variants</dt><dd>${u.variants.length?u.variants.join(", "):"Stable"}</dd></div>
                            <div><dt>Input / 1M</dt><dd>${j(u.pricing?.inputPerMillion??null)}</dd></div>
                            <div><dt>Output / 1M</dt><dd>${j(u.pricing?.outputPerMillion??null)}</dd></div>
                            <div><dt>Cache read / 1M</dt><dd>${j(u.pricing?.cacheReadPerMillion??null)}</dd></div>
                            <div><dt>Cache write / 1M</dt><dd>${j(u.pricing?.cacheWritePerMillion??null)}</dd></div>
                            <div><dt>Last used</dt><dd>${Ce(u.lastUsedAt)}</dd></div>
                            <div><dt>Status</dt><dd>${u.current?"Current model":u.pinned?"Pinned":"Available"}</dd></div>
                        </dl>
                        <div class="model-catalogue-settings__thinking">
                            <strong>Thinking levels</strong>
                            ${oe.length?e`
                                <select aria-label="Thinking level" disabled=${!u.current||U} value=${u.current?Ne:""} onChange=${(a)=>Fe(a.currentTarget.value)}>
                                    ${!u.current&&e`<option value="">Switch to this model to change thinking</option>`}
                                    ${oe.map((a)=>e`<option value=${a.id}>${a.label}</option>`)}
                                </select>
                                <span>${oe.map((a)=>a.label).join(", ")}</span>
                            `:e`<span>No server-provided thinking levels.</span>`}
                        </div>
                        <div class="model-catalogue-settings__diagnostics">
                            <strong>Provider diagnostics</strong>
                            ${O?e`<span>${O.auth_configured?"Authenticated":"Credentials not configured"} · ${O.available_model_count} available of ${O.model_count} advertised${O.auth_source?` · ${O.auth_source}`:""}</span>`:e`<span>No provider diagnostics available.</span>`}
                            ${c?.provider_diagnostics?.composition_error&&e`<span class="error">${c.provider_diagnostics.composition_error}</span>`}
                            ${he&&e`<span>${he}</span>`}
                        </div>
                        <div class="model-catalogue-settings__actions">
                            <button type="button" class="settings-btn primary" disabled=${u.current||Boolean(U)} onClick=${Ae}>${u.current?"Current model":U==="switch"?"Switching…":"Use for current chat"}</button>
                            <button type="button" class="settings-btn" disabled=${Boolean(U)} onClick=${Le}>Compact context</button>
                            <button type="button" class="settings-btn" onClick=${()=>navigator.clipboard?.writeText?.(u.key)}>Copy model key</button>
                            <button type="button" class="settings-btn" onClick=${()=>b({section:"providers"})}>Provider settings</button>
                        </div>
                    `:e`<div class="settings-empty">Select a model to inspect it.</div>`}
                </aside>
            </div>
        </div>
    `}export{ze as ModelsSection};

//# debugId=2BDCD67C26D32CA964756E2164756E21
//# sourceMappingURL=models-skxkn63k.js.map
