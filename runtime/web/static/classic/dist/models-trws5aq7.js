import{t,o,n,i,r,e}from"./app-j4bb33ff.js";import{w,Rt,Y}from"./app-m8yqfdw1.js";import{v}from"./app-g3vsxagx.js";import{re,L,g,oe,Le,xe,Rn,P,E,K,ie,Qt,Yt,se,Fe,ae,y}from"./app-3p9pc2t2.js";var Ae=100;function ye(a){return Array.from(new Set(Array.from(a).filter(Boolean))).sort(P)}function Ne(a){let m=new Set;for(let l of a){if(l.variants.length===0||!l.variants.some((_)=>["preview","batch","free","fast"].includes(_)))m.add("stable");l.variants.forEach((_)=>m.add(_))}return{providers:ye(a.map((l)=>l.provider||"unknown")),publishers:ye(a.map((l)=>l.publisher??"")),families:ye(a.map((l)=>l.family??"")),variants:ye(m)}}function Ue(a,m={},l=null,_=Ae){let d=Qt(a,m),C=Math.max(1,Math.min(Ae,Math.floor(_))),p=d.slice(0,C),F=d.find((k)=>k.key===l)??d.find((k)=>k.current)??d[0]??null,f=[d.find((k)=>k.current)??null,F].filter((k,D,I)=>Boolean(k)&&I.findIndex((H)=>H?.key===k?.key)===D);if(f.filter((k)=>!p.some((D)=>D.key===k.key)).length>0){let k=new Set(f.map((D)=>D.key));p=[...p.filter((D)=>!k.has(D.key)).slice(0,Math.max(0,C-f.length)),...f]}return{groups:Yt(p),renderedEntries:p,totalMatches:d.length,hiddenCount:Math.max(0,d.length-p.length),selectedEntry:F}}function je(a,m,l,_=8){if(a.length===0)return null;let d=a.findIndex((F)=>F.key===m),C=Math.max(1,Math.floor(_)),p=d;if(l==="first")p=0;if(l==="last")p=a.length-1;if(l==="next")p=d<0?0:Math.min(a.length-1,d+1);if(l==="previous")p=d<0?a.length-1:Math.max(0,d-1);if(l==="page-next")p=d<0?0:Math.min(a.length-1,d+C);if(l==="page-previous")p=d<0?a.length-1:Math.max(0,d-C);return a[p]?.key??null}function ne(a){if(a==null)return"Unknown";let m=a>=1?2:4;return`$${a.toFixed(m).replace(/0+$/,"").replace(/\.$/,"")}`}function De(a){if(!a||!Number.isFinite(Date.parse(a)))return"Never";return new Intl.DateTimeFormat(void 0,{dateStyle:"medium",timeStyle:"short"}).format(new Date(a))}function we(a){return a.provider||a.id.split("/",1)[0]||"Unknown provider"}function qe(a,m,l){let _=we(a);return(!l||l===_)&&m.trim().toLowerCase().split(/\s+/).every((d)=>`${_} ${a.id} ${a.name??""}`.toLowerCase().includes(d))}function Ee(a,m,l){let _=m.contextWindow,d=_&&Number.isFinite(_)&&_>0?`${new Intl.NumberFormat(void 0,{notation:"compact",maximumFractionDigits:1}).format(_)} context`:"",C=[m.note,d,m.reasoning===!0?"Reasoning":"",m.supportsImages===!0?"Image input":""].filter(Boolean).join(" · ");return a`<li key=${m.id} class="settings-model-selection__row">
    <div class="settings-model-selection__identity">
      ${m.name&&m.name!==m.id?a`<strong>${m.name}</strong>`:null}
      <code>${m.id}</code>
      ${C&&a`<small>${C}</small>`}
    </div>
    ${l.action&&a`<button type="button" class="settings-model-selection__icon" aria-disabled=${Boolean(l.disabled)}
      aria-label=${l.label} title=${l.label} onClick=${(p)=>{if(!l.disabled)l.action?.(p)}}>${l.glyph}</button>`}
  </li>`}function Be({entries:a,current:m,selection:l,onSave:_,onReload:d,legacyScope:C}){let[p,F]=t(l),[f,z]=t(l.model_ids),[k,D]=t(l.enabled),[I,H]=t(""),[le,$e]=t(""),[N,de]=t(!1),[me,ce]=t(""),[q,R]=t(""),Q=n(null),T=n(null),ue=new Set(f),ve=f.filter((u)=>!p.model_ids.includes(u)).length,X=p.model_ids.filter((u)=>!ue.has(u)).length,O=ve>0||X>0||k!==p.enabled,he=(u)=>{F(u),z(u.model_ids),D(u.enabled)};o(()=>{if(!O&&!N&&l.revision>p.revision)he(l)},[l,O,N,p.revision]);let B=a.map((u)=>({id:u.key,name:u.displayName,provider:u.provider,contextWindow:u.contextWindow,reasoning:u.reasoning,supportsImages:u.supportsImages,note:u.current?"Current session":""})),A=new Map(B.map((u)=>[u.id,u])),V=[...new Set(B.map(we))].sort(),S=B.filter((u)=>qe(u,I,le)),Z=f.filter((u)=>A.has(u)).length,J=f.length-Z,W=k&&Z===0,x=l.revision>p.revision,h=W?"Enable at least one available model or turn off the picker filter.":k&&m&&!ue.has(m)?"The current session keeps its model. It will not be a choice in the filtered picker.":"",G=async()=>{if(!O||N||W||x)return;de(!0),ce(""),R("");try{he(await _({revision:p.revision,enabled:k,model_ids:f})),R("Enabled models saved."),T.current?.focus()}catch(u){ce(u instanceof Error?u.message:"Could not save enabled models.")}finally{de(!1)}},_e=()=>{he(l.revision>=p.revision?l:p),ce(""),R("Changes discarded."),T.current?.focus()};return e`<section class="settings-model-selection" aria-labelledby="enabled-models-title" aria-busy=${N}>
    <h3 id="enabled-models-title">Enabled models</h3>
    <p class="settings-hint">Choose which models appear in Classic’s model picker in every session on this instance. Model tools, /model and model cycling use the same enabled list. This does not switch any session’s model, change provider connections, or change Delegate approvals.</p>
    <label class="settings-model-selection__scope"><input ref=${T} type="checkbox" checked=${k} disabled=${N}
      onChange=${(u)=>D(u.currentTarget.checked)} /> Show only enabled models in the picker</label>
    <p class="settings-hint">Turn this off to show all available models without losing your selection.${C?" Your Pi enabledModels patterns still determine which models are available.":""}</p>
    <div class="settings-model-selection__columns">
      <section>
        <h4 id="enabled-available-title">Available models <small>${S.length} shown</small></h4>
        <div class="settings-model-selection__controls">
          <label>Search models<input ref=${Q} type="search" value=${I} placeholder="Name or model ID" aria-controls="enabled-available"
            onInput=${(u)=>H(u.currentTarget.value)} /></label>
          <label>Provider<select aria-label="Provider" value=${le} aria-controls="enabled-available" onChange=${(u)=>$e(u.currentTarget.value)}>
            <option value="">All providers</option>${V.map((u)=>e`<option value=${u}>${u}</option>`)}</select></label>
        </div>
        <div id="enabled-available" class="settings-model-selection__scroll" role="region" aria-labelledby="enabled-available-title" tabIndex=${0}>
          ${S.length?e`<ul>${V.map((u)=>{let pe=S.filter((U)=>we(U)===u);return pe.length?e`<li class="settings-model-selection__group" aria-hidden="true">${u}</li>${pe.map((U)=>{let ee=ue.has(U.id);return Ee(e,U,{label:ee?`${U.id} is enabled`:`Add ${U.id}`,glyph:ee?"✓":"+",disabled:N||ee,action:()=>{z((fe)=>fe.includes(U.id)?fe:[...fe,U.id]),R(`Added ${U.id}.`)}})})}`:null})}</ul>`:e`<p class="settings-model-selection__empty">${B.length?"No models match your search.":"No models are currently available."}</p>`}
        </div>
      </section>
      <section>
        <h4 id="enabled-selection-title">Enabled models <small>${f.length} selected</small></h4>
        <p class="settings-model-selection__summary settings-hint">${Z} ready${J?` · ${J} unavailable (kept in selection)`:""}</p>
        <div class="settings-model-selection__scroll" role="region" aria-labelledby="enabled-selection-title" tabIndex=${0}>
          ${f.length?e`<ul>${[...f].sort().map((u)=>Ee(e,A.get(u)??{id:u,note:"Not currently available"},{label:`Remove ${u}`,glyph:"−",disabled:N,action:(pe)=>{if(document.activeElement===pe.currentTarget)Q.current?.focus({preventScroll:!0});z((U)=>U.filter((ee)=>ee!==u)),R(`Removed ${u}.`)}}))}</ul>`:e`<p class="settings-model-selection__empty">No models selected. Use + to add one.</p>`}
        </div>
      </section>
    </div>
    ${h&&e`<p class="settings-model-selection__notice">${h}</p>`}
    ${x&&e`<p class="settings-model-selection__notice">Settings changed in another window. Discard these edits to use the latest selection.</p>`}
    <div class="settings-model-selection__actions">
      <p class="settings-hint">${O?`Unsaved · ${ve} added, ${X} removed${k!==p.enabled?" · picker filter changed":""}`:k?`Picker shows ${Z} enabled ${Z===1?"model":"models"}.`:`Picker shows all ${B.length} available models.`}</p>
      <button type="button" disabled=${!O||N} onClick=${_e}>Discard changes</button>
      <button type="button" class="settings-btn primary" disabled=${!O||N||W||x} onClick=${G}>${N?"Saving…":"Apply"}</button>
    </div>
    ${me&&e`<p class="settings-model-selection__notice" role="alert">${me} <button type="button" onClick=${d}>Reload selection</button></p>`}
    <p class="settings-hint" role="status">${q}</p>
  </section>`}function Je(a=typeof window<"u"?window:null){let m=typeof a?.__piclawCurrentChatJid==="string"?a.__piclawCurrentChatJid.trim():"";if(m)return m;try{let l=new URL(a?.location?.href||"http://localhost/").searchParams.get("chat_jid");return l&&l.trim()?l.trim():"web:default"}catch{return"web:default"}}async function Se(a,m,l=w){return l("default",a,null,[],null,m)}function Ge(a){let m=(a?.failed||[]).map((p)=>p.provider?`${p.provider}: ${p.message}`:p.message),l=(a?.skipped||[]).map((p)=>`${p.provider} (log in again)`),_=[m.length?`Failed: ${m.join("; ")}.`:"",l.length?`Skipped: ${l.join(", ")}.`:""].filter(Boolean).join(" ");if(a?.status==="timed_out")return{type:"error",text:"Model catalogue update timed out. The previous catalogues are still in use."};if(a?.status==="failed")return{type:"error",text:`Model catalogues could not be updated. ${_}`.trim()};if(a?.status==="partial")return{type:"warning",text:`Model catalogues updated with problems. ${_}`};let d=Array.isArray(a?.providers)&&a.providers.length?` for ${a.providers.join(", ")}`:"",C=a?.models?` (${a.models.before} → ${a.models.after} models)`:"";return{type:l.length?"warning":"success",text:`Model catalogues updated${d}${C}.${_?` ${_}`:""}`}}async function Oe(a,m={},l=1e4){let _=new AbortController,d=setTimeout(()=>_.abort(),l);try{let C=await fetch(a,{credentials:"same-origin",...m,signal:_.signal}),p=await C.json().catch(()=>({}));if(!C.ok)throw Error(p?.error||`Request failed (HTTP ${C.status})`);return p}finally{clearTimeout(d)}}function Pe(a){return`settings-model-option-${encodeURIComponent(a)}`}function ze(a){if(!a||typeof a!=="object")return null;return[a.plan,a.availability,a.hint_short].filter(Boolean).join(" · ")||null}function Ke(a="recommended"){return{provider:"",publisher:"",family:"",reasoning:"all",variant:"",sort:a}}function ut({filter:a="",onFilterChange:m=null}){let[l,_]=t(()=>Je()),[d,C]=t(null),[p,F]=t(()=>g()),[f,z]=t(()=>Ke(g().sort)),[k,D]=t(!1),[I,H]=t(""),[le,$e]=t(!0),[N,de]=t(null),[me,ce]=t(null),[q,R]=t(""),[Q,T]=t(null),[ue,ve]=t(!1),[X,O]=t(!1),he=n(null),B=n(0),A=n(0),V=n(l);V.current=l;let S=r(async({quiet:s=!1}={})=>{let c=l,b=++B.current;if(!s||!d)$e(!0);if(!s)de(null);try{let M=await Y(c);if(b!==B.current||c!==V.current)return null;let j=g(),be=E(M,{...oe(j)});return C((te)=>(te?.model_picker?.revision??0)>(M?.model_picker?.revision??0)?{...M,model_picker:te.model_picker}:M),F(j),H((te)=>be.some((Ce)=>Ce.key===te)?te:be.find((Ce)=>Ce.current)?.key??be[0]?.key??""),de(null),ce(null),{payload:M,catalogue:be}}catch(M){if(b!==B.current||c!==V.current)return null;let j=M?.name==="AbortError"?"Models request timed out.":M?.message||"Failed to load models.";if(d)ce(`${j} Showing the last loaded catalogue.`);else de(j);return null}finally{if(b===B.current)$e(!1)}},[l,d]);o(()=>{A.current+=1,R(""),T(null),S()},[l]);let Z=r(async()=>{let s=++A.current;R("catalogues"),T(null);try{let c=await Rt();if(s!==A.current)return;if(await S({quiet:!0}),s!==A.current)return;T(Ge(c))}catch(c){if(s===A.current)T({type:"error",text:c?.message||"Model catalogues could not be updated."})}finally{if(s===A.current)R("")}},[S]);o(()=>{let s=(c)=>{let b=typeof c?.detail?.chatJid==="string"?c.detail.chatJid.trim():Je();if(b)_(b)};return window.addEventListener("piclaw:current-chat-changed",s),()=>window.removeEventListener("piclaw:current-chat-changed",s)},[]),o(()=>{let s=(b)=>F(b?.detail||g()),c=(b)=>{if(!b?.key||b.key==="piclaw:model-catalogue-preferences:v1")F(g())};return window.addEventListener(re,s),window.addEventListener("storage",c),()=>{window.removeEventListener(re,s),window.removeEventListener("storage",c)}},[]),o(()=>{let s=(M)=>{let j=M?.detail?.chatJid;if(!j||j===l)S({quiet:!0})},c=()=>void S({quiet:!0}),b=y(c,15000);return window.addEventListener("piclaw:model-state-changed",s),window.addEventListener("piclaw:sse-connected",s),window.addEventListener("focus",c),()=>{b(),window.removeEventListener("piclaw:model-state-changed",s),window.removeEventListener("piclaw:sse-connected",s),window.removeEventListener("focus",c)}},[l,S]);let J=i(()=>E(d,{...oe(p)}),[d,p]),W=i(()=>Ne(J),[J]),x=i(()=>Ue(J,{query:a,providers:f.provider||null,publishers:f.publisher||null,families:f.family||null,reasoning:f.reasoning==="all"?null:f.reasoning==="yes",variants:f.variant||null,sort:f.sort},I),[J,a,f,I]),h=x.selectedEntry;o(()=>{if(!x.renderedEntries.some((s)=>s.key===I))H(x.renderedEntries[0]?.key??"")},[x.renderedEntries,I]);let G=(s,c)=>{if(z((b)=>({...b,[s]:c})),s==="sort")F(Rn(c))},_e=()=>{z(Ke(p.sort)),m?.("")},u=(s)=>{let b={ArrowDown:"next",ArrowUp:"previous",Home:"first",End:"last",PageDown:"page-next",PageUp:"page-previous"}[s.key];if(!b)return;s.preventDefault();let M=je(x.renderedEntries,I,b);H(M),requestAnimationFrame(()=>{(M?document.getElementById(Pe(M)):null)?.scrollIntoView?.({block:"nearest"})})},pe=async()=>{if(!h||q)return;let s=l,c=++A.current;R("switch"),T(null);try{let b=await Se(`/model ${h.key}`,s);if(c!==A.current||s!==V.current)return;if(b?.command===!1||b?.error||b?.command?.status==="error")throw Error(b?.error||b?.command?.message||"Model switch failed.");let M=await Y(s);if(c!==A.current||s!==V.current)return;if((E(M,{...oe(p)}).find((te)=>te.current)?.key??L(M?.current??M?.model))!==h.key)throw Error("The server did not confirm the model switch.");B.current+=1,C(M),F(xe(h.key)),T({type:"success",text:`Using ${h.key} for ${s}.`}),window.dispatchEvent(new CustomEvent("piclaw:model-state-changed",{detail:{chatJid:s,payload:M,source:"settings"}})),S({quiet:!0})}catch(b){if(c===A.current&&s===V.current)T({type:"error",text:b?.message||"Model switch failed."}),await S({quiet:!0})}finally{if(c===A.current)R("")}},U=async(s)=>{if(!h?.current||q)return;R("thinking"),T(null);try{let c=await Se(`/thinking ${s}`,l);if(c?.command===!1||c?.error||c?.command?.status==="error")throw Error(c?.error||c?.command?.message||"Thinking level change failed.");await S({quiet:!0}),T({type:"success",text:"Thinking level updated."})}catch(c){T({type:"error",text:c?.message||"Thinking level change failed."}),await S({quiet:!0})}finally{R("")}},ee=async()=>{if(q)return;R("compact");try{let s=await Se("/compact",l);if(s?.command===!1||s?.error||s?.command?.status==="error")throw Error(s?.error||s?.command?.message||"Compaction request failed.");T({type:"success",text:"Context compaction requested. Switch after compaction completes."})}catch(s){T({type:"error",text:s?.message||"Compaction request failed."})}finally{R("")}},fe=async(s)=>{if(ue)return;ve(!0);try{let c=await Oe("/agent/settings/general",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scopedModelsOnly:Boolean(s)})});if(!c?.ok)throw Error(c?.error||"Failed to save scoped model setting.");await S({quiet:!0})}catch(c){T({type:"error",text:c?.message||"Failed to save scoped model setting."})}finally{ve(!1)}};o(()=>{let s=(c)=>{let b=c.detail;C((M)=>{if(!M?.model_picker)return M;let j=ae(M.model_picker,b);return j===M.model_picker?M:{...M,model_picker:j}})};return window.addEventListener(se,s),()=>window.removeEventListener(se,s)},[]);let Ve=async(s)=>{let c=await Oe("/agent/settings/model-picker",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(s)});return Fe(c.model_picker),c.model_picker},Te=(s=h?.key)=>{if(!s)return;F(Le(s))},Re=(s)=>e`
        <div
            id=${Pe(s.key)}
            key=${s.key}
            role="option"
            aria-selected=${s.key===I?"true":"false"}
            aria-current=${s.current?"true":void 0}
            class=${`model-catalogue-settings__row${s.key===I?" selected":""}${s.current?" current":""}`}
            onClick=${()=>H(s.key)}
        >
            <button
                type="button"
                class="model-catalogue-settings__pin"
                aria-label=${s.pinned?`Unpin ${s.displayName}`:`Pin ${s.displayName}`}
                aria-pressed=${s.pinned?"true":"false"}
                title=${s.pinned?"Unpin model":"Pin model"}
                onClick=${(c)=>{c.stopPropagation(),Te(s.key)}}
            >${s.pinned?"★":"☆"}</button>
            <span class="model-catalogue-settings__row-main">
                <strong>${s.displayName}</strong>
                <code>${s.key}</code>
                <span class="model-catalogue-settings__row-mobile-meta">
                    <span>${K(s.contextWindow)||"Unknown context"}</span>
                    <span>${s.reasoning?"Reasoning":"Standard"}</span>
                    ${ie(s.pricing)&&e`<span>${ie(s.pricing)}</span>`}
                </span>
            </span>
            <span class="model-catalogue-settings__row-family">${s.family||s.publisher||"—"}</span>
            <span class="model-catalogue-settings__row-context">${K(s.contextWindow)||"Unknown"}</span>
            <span class="model-catalogue-settings__row-mode">${s.reasoning?"Reasoning":"Standard"}</span>
            <span class="model-catalogue-settings__row-input-price">${ne(s.pricing?.inputPerMillion??null)}</span>
            <span class="model-catalogue-settings__row-output-price">${ne(s.pricing?.outputPerMillion??null)}</span>
        </div>
    `,He=(s)=>e`
        <div class="model-catalogue-settings__group" key=${s.key} role="group" aria-label=${s.label}>
            <div class="model-catalogue-settings__group-heading"><span>${s.label}</span><span>${s.totalCount}</span></div>
            ${s.entries.map(Re)}
        </div>
    `,ge=d?.provider_diagnostics?.providers?.find((s)=>s.provider===h?.provider),Ie=h?.current?ze(d?.provider_usage):null,Me=h?.thinkingLevels??[],We=d?.thinking_level??"",ke=Array.isArray(d?.enabled_model_patterns)?d.enabled_model_patterns:[];if(le&&!d)return e`<div class="settings-loading" role="status">Loading model catalogue…</div>`;return e`
        <div class="settings-model-selection__navigation" role="group" aria-label="Models views">
            <button type="button" class="settings-btn" aria-pressed=${!X} onClick=${()=>O(!1)}>Catalogue</button>
            ${d?.model_picker&&e`<button type="button" class="settings-btn" aria-pressed=${X} onClick=${()=>O(!0)}>Enabled models</button>`}
        </div>
        ${d?.model_picker&&e`<div hidden=${!X}>
            <${Be} entries=${J} current=${J.find((s)=>s.current)?.key??d.current}
                selection=${d.model_picker} onSave=${Ve} onReload=${()=>S({quiet:!0})} legacyScope=${Boolean(d.scoped_model_filter_active)} />
        </div>`}
        <div class="model-catalogue-settings" hidden=${X}>
            <div class="model-catalogue-settings__header">
                <div>
                    <strong>Models for ${l}</strong>
                    <span>${J.length} available · ${x.totalMatches} matched${x.hiddenCount?` · ${x.renderedEntries.length} shown`:""}</span>
                </div>
                <span class="model-catalogue-settings__header-actions">
                    <button type="button" class="settings-btn" onClick=${()=>S()} disabled=${le}>${le?"Refreshing…":"Refresh"}</button>
                    <button type="button" class="settings-btn" title="Fetch the latest model lists from every provider (pi update --models)" onClick=${Z} disabled=${q==="catalogues"}>${q==="catalogues"?"Updating…":"Update catalogues"}</button>
                </span>
            </div>
            ${N&&e`<div class="model-catalogue-settings__notice error" role="alert">${N} <button type="button" onClick=${()=>S()}>Retry</button></div>`}
            ${me&&e`<div class="model-catalogue-settings__notice warning" role="status">${me}</div>`}
            ${Q&&e`<div class=${`model-catalogue-settings__notice ${Q.type}`} role=${Q.type==="error"?"alert":"status"}>${Q.text}</div>`}

            <div class="model-catalogue-settings__scope">
                <label><input type="checkbox" checked=${Boolean(d?.scoped_models_only)} disabled=${ue} onChange=${(s)=>fe(s.currentTarget.checked)} /> Honour Pi’s <code>enabledModels</code> for model selection</label>
                <span>${d?.scoped_models_only?d?.scoped_model_filter_active?"enabledModels filter active":"Scope enabled, but no enabledModels patterns are available":"Showing the full provider catalogue"}</span>
            </div>
            <div class=${`model-catalogue-settings__enabled-models${d?.scoped_model_filter_active?" active":""}`}>
                <strong>enabledModels</strong>
                <span>${ke.length?ke.join(", "):"No patterns reported by the active Pi settings manager."}</span>
                <small>${ke.length?`${J.length} catalogue entries after applying the configured patterns.`:"Configure enabledModels in Pi settings; this toggle only chooses whether Piclaw applies those patterns outside the TUI."}</small>
            </div>

            <div class="model-catalogue-settings__filter-disclosure">
                <button
                    type="button"
                    class="model-catalogue-settings__filter-toggle settings-btn"
                    aria-expanded=${k?"true":"false"}
                    aria-controls="classic-model-catalogue-filters"
                    onClick=${()=>D((s)=>!s)}
                >Filters and sorting</button>
                <div id="classic-model-catalogue-filters" class=${`model-catalogue-settings__filters${k?" expanded":""}`} aria-label="Model catalogue filters">
                    <select aria-label="Provider" value=${f.provider} onChange=${(s)=>G("provider",s.currentTarget.value)}><option value="">All providers</option>${W.providers.map((s)=>e`<option value=${s}>${s}</option>`)}</select>
                    <select aria-label="Publisher" value=${f.publisher} onChange=${(s)=>G("publisher",s.currentTarget.value)}><option value="">All publishers</option>${W.publishers.map((s)=>e`<option value=${s}>${s}</option>`)}</select>
                    <select aria-label="Family" value=${f.family} onChange=${(s)=>G("family",s.currentTarget.value)}><option value="">All families</option>${W.families.map((s)=>e`<option value=${s}>${s}</option>`)}</select>
                    <select aria-label="Reasoning" value=${f.reasoning} onChange=${(s)=>G("reasoning",s.currentTarget.value)}><option value="all">Any reasoning</option><option value="yes">Reasoning</option><option value="no">Non-reasoning</option></select>
                    <select aria-label="Variant" value=${f.variant} onChange=${(s)=>G("variant",s.currentTarget.value)}><option value="">All variants</option>${W.variants.map((s)=>e`<option value=${s}>${s}</option>`)}</select>
                    <select aria-label="Sort models" value=${f.sort} onChange=${(s)=>G("sort",s.currentTarget.value)}><option value="recommended">Recommended</option><option value="name">Name</option><option value="context">Context window</option><option value="input-price">Input price</option><option value="output-price">Output price</option></select>
                    <button type="button" class="settings-btn" onClick=${_e}>Reset filters</button>
                </div>
            </div>

            <div class="model-catalogue-settings__workspace">
                <div
                    ref=${he}
                    class="model-catalogue-settings__list"
                    role="listbox"
                    tabIndex="0"
                    aria-label="Model catalogue"
                    aria-activedescendant=${x.renderedEntries.some((s)=>s.key===I)?Pe(I):void 0}
                    onKeyDown=${u}
                >
                    <div class="model-catalogue-settings__columns" aria-hidden="true"><span>Pin</span><span>Model</span><span class="model-catalogue-settings__row-family">Family</span><span class="model-catalogue-settings__row-context">Context</span><span class="model-catalogue-settings__row-mode">Mode</span><span class="model-catalogue-settings__row-input-price">Input / 1M</span><span class="model-catalogue-settings__row-output-price">Output / 1M</span></div>
                    ${x.groups.map((s)=>e`
                        <div class="model-catalogue-settings__provider" key=${s.key} role="group" aria-label=${s.label}>
                            <div class="model-catalogue-settings__provider-heading"><span>${s.label}</span><span>${s.totalCount}</span></div>
                            ${s.entries.map(Re)}
                            ${s.publisherGroups.map(He)}
                        </div>
                    `)}
                    ${x.totalMatches===0&&e`<div class="settings-empty">No models match the current search and filters.</div>`}
                    ${x.hiddenCount>0&&e`<div class="model-catalogue-settings__limit">Showing ${x.renderedEntries.length} of ${x.totalMatches}. Refine the search or filters to see the rest.</div>`}
                </div>

                <aside class="model-catalogue-settings__detail" aria-live="polite">
                    ${h?e`
                        <div class="model-catalogue-settings__detail-title">
                            <div><h3>${h.displayName}</h3><code>${h.key}</code></div>
                            <button type="button" class="settings-btn" onClick=${()=>Te()}>${h.pinned?"Unpin":"Pin"}</button>
                        </div>
                        <dl class="model-catalogue-settings__facts">
                            <div><dt>Access provider</dt><dd>${h.provider||"Unknown"}</dd></div>
                            <div><dt>Publisher</dt><dd>${h.publisher||"Unknown"}</dd></div>
                            <div><dt>Family</dt><dd>${h.family||"Unknown"}</dd></div>
                            <div><dt>Context window</dt><dd>${K(h.contextWindow)||"Unknown"}</dd></div>
                            <div><dt>Context fit</dt><dd>Unknown until the backend checks the model switch.</dd></div>
                            <div><dt>Reasoning</dt><dd>${h.reasoning?"Supported":"Not advertised"}</dd></div>
                            <div><dt>Variants</dt><dd>${h.variants.length?h.variants.join(", "):"Stable"}</dd></div>
                            <div><dt>Input / 1M</dt><dd>${ne(h.pricing?.inputPerMillion??null)}</dd></div>
                            <div><dt>Output / 1M</dt><dd>${ne(h.pricing?.outputPerMillion??null)}</dd></div>
                            <div><dt>Cache read / 1M</dt><dd>${ne(h.pricing?.cacheReadPerMillion??null)}</dd></div>
                            <div><dt>Cache write / 1M</dt><dd>${ne(h.pricing?.cacheWritePerMillion??null)}</dd></div>
                            <div><dt>Last used</dt><dd>${De(h.lastUsedAt)}</dd></div>
                            <div><dt>Status</dt><dd>${h.current?"Current model":h.pinned?"Pinned":"Available"}</dd></div>
                        </dl>
                        <div class="model-catalogue-settings__thinking">
                            <strong>Thinking levels</strong>
                            ${Me.length?e`
                                <select aria-label="Thinking level" disabled=${!h.current||q} value=${h.current?We:""} onChange=${(s)=>U(s.currentTarget.value)}>
                                    ${!h.current&&e`<option value="">Switch to this model to change thinking</option>`}
                                    ${Me.map((s)=>e`<option value=${s.id}>${s.label}</option>`)}
                                </select>
                                <span>${Me.map((s)=>s.label).join(", ")}</span>
                            `:e`<span>No server-provided thinking levels.</span>`}
                        </div>
                        <div class="model-catalogue-settings__diagnostics">
                            <strong>Provider diagnostics</strong>
                            ${ge?e`<span>${ge.auth_configured?"Authenticated":"Credentials not configured"} · ${ge.available_model_count} available of ${ge.model_count} advertised${ge.auth_source?` · ${ge.auth_source}`:""}</span>`:e`<span>No provider diagnostics available.</span>`}
                            ${d?.provider_diagnostics?.composition_error&&e`<span class="error">${d.provider_diagnostics.composition_error}</span>`}
                            ${Ie&&e`<span>${Ie}</span>`}
                        </div>
                        <div class="model-catalogue-settings__actions">
                            <button type="button" class="settings-btn primary" disabled=${h.current||Boolean(q)} onClick=${pe}>${h.current?"Current model":q==="switch"?"Switching…":"Use for current chat"}</button>
                            <button type="button" class="settings-btn" disabled=${Boolean(q)} onClick=${ee}>Compact context</button>
                            <button type="button" class="settings-btn" onClick=${()=>navigator.clipboard?.writeText?.(h.key)}>Copy model key</button>
                            <button type="button" class="settings-btn" onClick=${()=>v({section:"providers"})}>Provider settings</button>
                        </div>
                    `:e`<div class="settings-empty">Select a model to inspect it.</div>`}
                </aside>
            </div>
        </div>
    `}export{ut as ModelsSection};

//# debugId=AE92A455E7796EFE64756E2164756E21
//# sourceMappingURL=models-trws5aq7.js.map
