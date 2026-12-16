function C(o){return o.provider||o.id.split("/",1)[0]||"Unknown provider"}function L(o,t,n){let i=C(o);return(!n||n===i)&&t.trim().toLowerCase().split(/\s+/).every((u)=>`${i} ${o.id} ${o.name??""}`.toLowerCase().includes(u))}function H(o,t,n){let i=t.contextWindow,u=i&&Number.isFinite(i)&&i>0?`${new Intl.NumberFormat(void 0,{notation:"compact",maximumFractionDigits:1}).format(i)} context`:"",b=[t.note,u,t.reasoning===!0?"Reasoning":"",t.supportsImages===!0?"Image input":""].filter(Boolean).join(" · ");return o`<li key=${t.id} class="settings-model-selection__row">
    <div class="settings-model-selection__identity">
      ${t.name&&t.name!==t.id?o`<strong>${t.name}</strong>`:null}
      <code>${t.id}</code>
      ${b&&o`<small>${b}</small>`}
    </div>
    ${n.action&&o`<button type="button" class="settings-model-selection__icon" aria-disabled=${Boolean(n.disabled)}
      aria-label=${n.label} title=${n.label} onClick=${(S)=>{if(!n.disabled)n.action?.(S)}}>${n.glyph}</button>`}
  </li>`}function Q(o){let{html:t,useState:n,useEffect:i,useCallback:u,registerSettingsPane:b,notifySettingsPanesChanged:S}=o,G="/agent/addons/api/delegate";function M(l,d){return l<d?-1:l===d?0:1}async function P(l,d={}){let c=await fetch(`/agent/addons/api/delegate/${l}`,d),p=await c.json().catch(()=>({}));if(!c.ok||p?.ok===!1)throw Error(p?.error||`HTTP ${c.status}`);return p}function j(){let[l,d]=n(null),[c,p]=n(""),[_,B]=n(""),[T,F]=n("name"),[m,v]=n(!1),[D,g]=n(""),[h,f]=n(!1),y=u(async(e=!1,a)=>{v(!0),g(""),f(!1);try{let s=await P("models",e?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({refresh:!0}),signal:a}:{signal:a});if(a?.aborted)return;if(d(s),e)g("Model list refreshed.")}catch(s){if(!a?.aborted)f(!0),g(s instanceof Error?s.message:"Could not load Delegate models.")}finally{if(!a?.aborted)v(!1)}},[]);i(()=>{let e=new AbortController;return y(!1,e.signal),()=>e.abort()},[y]);async function O(e,a,s){if(m)return;v(!0),g(""),f(!1);try{if(d(await P("config",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({[a?"add_model":"remove_model"]:e})})),!a&&s.ownerDocument.activeElement===s)s.closest(".delegate-settings")?.querySelector("#delegate-model-search")?.focus({preventScroll:!0});g(`${a?"Added":"Removed"} ${e}.`)}catch(r){f(!0),g(r instanceof Error?r.message:"Could not change the Delegate whitelist.")}finally{v(!1)}}if(!l)return t`<div class="delegate-settings settings-model-selection">
    <p role=${h?"alert":"status"}>${D||"Loading Delegate models…"}</p>
    ${h&&t`<button type="button" disabled=${m} onClick=${()=>y()}>Retry</button>`}
  </div>`;let k=new Set(l.config.approved_models),E=new Map(l.available.map((e)=>[e.id,e.tier])),w=new Map(l.candidates.map((e)=>[e.id,e.tier])),I=new Map(l.models.map((e)=>[e.id,e])),q=Boolean(c.trim()||_),U=[...new Set(l.models.map(C))].sort(M),R=[...I.values()].filter((e)=>L(e,c,_)).sort((e,a)=>M(e.id,a.id)),x=[...k].sort((e,a)=>{if(T==="rank"){let s=w.get(e)??Number.MAX_SAFE_INTEGER,r=w.get(a)??Number.MAX_SAFE_INTEGER;if(s!==r)return s-r}return M(e,a)}),A=(e)=>e===void 0?"Not currently available":`Rank ${e}`,N=(e,a,s=!1)=>{let r=k.has(e),z=m||!s&&(r||!E.has(e));return H(t,{id:e,...I.get(e),note:a},{label:s?`Remove ${e} from whitelist`:r?`${e} is on the whitelist`:`Add ${e} to whitelist`,glyph:s?"−":r?"✓":"+",disabled:z,action:s||E.has(e)?(J)=>void O(e,!s,J.currentTarget):void 0})};return t`<div class="delegate-settings settings-model-selection" aria-busy=${m}>
    <p class="settings-hint">Use + to approve a model for Delegate. Changes save immediately and do not change Classic’s model picker.</p>
    <button type="button" disabled=${m} onClick=${()=>y(!0)}>Refresh models</button>
    <div class="settings-model-selection__columns">
      <section>
        <h4 id="delegate-available-label">Available models</h4>
        <div class="settings-model-selection__controls">
          <label>Search models<input id="delegate-model-search" type="search" aria-controls="delegate-available"
            placeholder="Name or model ID" value=${c} onInput=${(e)=>p(e.currentTarget.value)} /></label>
          <label>Provider<select aria-label="Provider" value=${_} aria-controls="delegate-available" onChange=${(e)=>B(e.currentTarget.value)}>
            <option value="">All providers</option>${U.map((e)=>t`<option value=${e}>${e}</option>`)}</select></label>
        </div>
        <p class="settings-hint">${R.length} shown</p>
        <div class="settings-model-selection__scroll" id="delegate-available" role="region" aria-labelledby="delegate-available-label" tabIndex=${0}>
          ${R.length?t`<ul>${R.map((e)=>N(e.id,e.reason??A(E.get(e.id))))}</ul>`:t`<p class="settings-model-selection__empty">${q?"No models match your search.":"No models are currently available."}</p>`}
        </div>
      </section>
      <section>
        <h4 id="delegate-whitelist-label">Delegate whitelist</h4>
        <div class="settings-model-selection__controls"><label>Sort whitelist<select aria-label="Sort whitelist" value=${T}
          onChange=${(e)=>F(e.currentTarget.value==="rank"?"rank":"name")}>
          <option value="name">Model ID (A–Z)</option><option value="rank">Rank (low to high)</option>
        </select></label></div>
        <p class="settings-hint">${k.size} approved · ${w.size} ready. Only available models can run.</p>
        <div class="settings-model-selection__scroll" role="region" aria-labelledby="delegate-whitelist-label" tabIndex=${0}>
          ${x.length?t`<ul>${x.map((e)=>N(e,A(w.get(e)),!0))}</ul>`:t`<p class="settings-model-selection__empty">No models are approved.</p>`}
        </div>
      </section>
    </div>
    <p class=${h?"settings-model-selection__notice":"settings-hint"} role=${h?"alert":"status"}>${D}</p>
  </div>`}b({id:"delegate",label:"Delegate",icon:t`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 7h10v10H7z"/><path d="M4 4h4m8 0h4M4 20h4m8 0h4"/></svg>`,component:j,order:30.25}),S()}export{Q as registerDelegateSettings};

//# debugId=3C0C233CF709768164756E2164756E21
//# sourceMappingURL=delegate-settings.bundle.js.map
