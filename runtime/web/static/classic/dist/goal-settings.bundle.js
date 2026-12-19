function P(n){return(typeof n==="string"?n.trim():"")||"web:default"}function B(n){return typeof n==="string"&&n.trim()?n.trim():null}function I(){let n=globalThis.__piclaw_web,o=B(n?.getCurrentChatJid?.());if(o)return o;let s=B(globalThis.__piclawCurrentChatJid);if(s)return s;try{return P(new URL(globalThis.location?.href||"https://example.test/").searchParams.get("chat_jid"))}catch{return"web:default"}}function K(n,o){return`${n}?chat_jid=${encodeURIComponent(P(o))}`}async function U(n,o={}){let s=await fetch(K("/agent/addons/api/goal/goal",n),o),i=await s.json().catch(()=>({}));if(!s.ok||i?.ok===!1)throw Error(i?.error||`${s.status} ${s.statusText}`);return i}function _(n){let o=Number(n);return Number.isFinite(o)&&o>0?Math.trunc(o):null}function M(n){let o=Math.max(0,Math.trunc(Number(n)||0));if(o<1000)return String(o);let s=["k","m","b","t"];for(let i=0;i<s.length;i+=1){let m=o/1000**(i+1);if(m<1000||i===s.length-1){let d=m>=100?0:m>=10?1:2;return`${m.toFixed(d).replace(/\.0+$|(?<=\.\d)0+$/g,"")}${s[i]}`}}return String(o)}function V(n){return{active:"active",paused:"paused",blocked:"blocked",usage_limited:"usage limited",budget_limited:"budget limited",complete:"complete",stopped:"stopped"}[String(n)]||"none"}function W(n){let{html:o,useState:s,useEffect:i,useCallback:m,useRef:d,registerSettingsPane:O,notifySettingsPanesChanged:z}=n;function F(){let[S,H]=s(I),[q,A]=s(null),[G,D]=s(""),[v,J]=s(""),[j,u]=s(""),[g,k]=s(!1),f=d(S),C=d(0),l=d(0),y=d(!1),x=d(!1),R=d(!1),E=d(!1),h=(t,e)=>f.current===t&&C.current===e,L=(t,e)=>{if(A(t),e?.objective||!R.current){if(D(t.goal?.objective||""),e?.objective)R.current=!1}if(e?.budget||!E.current){if(J(t.goal?.tokenBudget==null?"":String(t.goal.tokenBudget)),e?.budget)E.current=!1}},p=m(async(t=f.current)=>{let e=P(t),a=C.current,r=++l.current;u("");try{let b=await U(e);if(!h(e,a)||r!==l.current)return;L(b)}catch(b){if(h(e,a)&&r===l.current)u(b instanceof Error?b.message:String(b))}},[]);i(()=>{let t=()=>{let e=I();if(e===f.current)return;C.current+=1,l.current+=1,y.current=!1,x.current=!1,R.current=!1,E.current=!1,f.current=e,H(e),A(null),D(""),J(""),k(!1),u("")};return globalThis.addEventListener?.("piclaw:current-chat-changed",t),globalThis.addEventListener?.("popstate",t),()=>{globalThis.removeEventListener?.("piclaw:current-chat-changed",t),globalThis.removeEventListener?.("popstate",t)}},[]),i(()=>{p(S)},[S,p]),i(()=>{let t=(e)=>{let a=e?.detail,r=a?.payload||a||{};if(r?.key!=="goal.thread-goal-updated"||P(r.chat_jid)!==f.current)return;if(y.current){x.current=!0;return}p(f.current)};return globalThis.addEventListener?.("piclaw-extension-ui:status",t),()=>globalThis.removeEventListener?.("piclaw-extension-ui:status",t)},[p]);let T=m(async(t,e="Saved goal.")=>{let a=f.current,r=C.current,b=++l.current;y.current=!0,k(!0),u("");try{let w=await U(a,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...t,chat_jid:a})});if(!h(a,r)||b!==l.current)return;L(w,{objective:"objective"in t,budget:"token_budget"in t}),u(`${e}${w.continuationQueued?" Server-side continuation queued.":""}`)}catch(w){if(h(a,r)&&b===l.current)u(w instanceof Error?w.message:String(w))}finally{if(h(a,r)&&b===l.current){if(y.current=!1,k(!1),x.current)x.current=!1,p(a)}}},[p]),N=m(async()=>{let t=f.current,e=C.current,a=++l.current;y.current=!0,k(!0),u("");try{let r=await U(t,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({objective:"",chat_jid:t})});if(!h(t,e)||a!==l.current)return;L(r,{objective:!0,budget:!0}),u("Cleared goal state.")}catch(r){if(h(t,e)&&a===l.current)u(r instanceof Error?r.message:String(r))}finally{if(h(t,e)&&a===l.current){if(y.current=!1,k(!1),x.current)x.current=!1,p(t)}}},[p]),c=q?.goal||null,Q=q?.remainingTokens;return o`
      <div data-settings-addon="goal" class="goal-settings">
        <style>${`
.goal-settings { padding:.5rem 0;min-width:0; }
.goal-settings .settings-addon-section { margin-bottom:20px;min-width:0; }
.goal-settings .settings-addon-heading { margin:0 0 10px;font-size:1.1em;font-weight:600;color:var(--text-primary); }
.goal-settings .settings-addon-field { display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0;max-width:100%;margin-bottom:12px; }
.goal-settings .settings-addon-label { color:var(--text-secondary);font-size:.88em;font-weight:500; }
.goal-settings .settings-addon-control { box-sizing:border-box;min-width:0;max-width:100%;width:280px;padding:6px 10px;border:1px solid var(--border-color);border-radius:6px;background:var(--bg-primary);color:var(--text-primary);font:inherit;font-size:.88em; }
.goal-settings textarea.settings-addon-control { resize:vertical; }
.goal-settings .settings-addon-help { color:var(--text-secondary);font-size:max(12px,.84em);overflow-wrap:anywhere;margin:0 0 12px; }
.goal-settings .settings-addon-callout { margin:0 0 12px;padding:8px 12px;border:1px solid var(--border-color);border-left:3px solid var(--border-color);border-radius:6px;color:var(--text-primary); }
.goal-settings .settings-addon-actions { display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;margin:0 0 12px; }
.goal-settings .settings-addon-status { color:var(--text-secondary);overflow-wrap:anywhere; }
.goal-settings .settings-addon-error { color:var(--danger-color);overflow-wrap:anywhere; }
.goal-settings .settings-addon-mono { font-family:var(--font-mono,ui-monospace,monospace); }
.goal-settings .settings-addon-control:focus-visible { outline:2px solid var(--accent-color);outline-offset:2px; }
.goal-settings :is(button,input,textarea):disabled { opacity:.5; }
@media(max-width:640px){ .goal-settings .settings-addon-field { align-items:stretch; } .goal-settings .settings-addon-control { width:100%; } }
`}</style>
        <section class="settings-addon-section">
          <h4 class="settings-addon-heading">Codex-style thread goal</h4>
          <p class="settings-addon-help">Chat: <code class="settings-addon-mono">${S}</code></p>
          <div class="settings-addon-callout" role="status">
            <div><strong>Status:</strong> ${V(c?.status)}</div>
            <div><strong>Tokens:</strong> ${M(c?.tokensUsed||0)}${c?.tokenBudget==null?" / no budget":` / ${M(c.tokenBudget)} (${M(Q||0)} remaining)`}</div>
            <div><strong>Time:</strong> ${c?.timeUsedSeconds||0}s</div>
          </div>
          <label class="settings-addon-field">
            <span class="settings-addon-label">Objective</span>
            <textarea class="settings-addon-control" rows="4" value=${G}
              placeholder="Describe the full goal objective. This replaces the current thread goal."
              onInput=${(t)=>{R.current=!0,D(t.currentTarget.value)}} disabled=${g}></textarea>
          </label>
          <p class="settings-addon-help">Use /goal &lt;objective&gt; to start from chat, or save here to replace the thread goal and queue a server-side continuation.</p>
          <label class="settings-addon-field">
            <span class="settings-addon-label">Token budget</span>
            <input class="settings-addon-control" type="number" min="1" step="1000" value=${v} placeholder="unbounded"
              onInput=${(t)=>{E.current=!0,J(t.currentTarget.value)}} disabled=${g} />
          </label>
          <p class="settings-addon-help">Empty means no token budget. Budget exhaustion marks the goal budget_limited and emits a wrap-up prompt.</p>
          <div class="settings-addon-actions">
            <button type="button" data-settings-button="primary" onClick=${()=>T({objective:G,token_budget:_(v)},"Saved/replaced goal.")} disabled=${g||!G.trim()}>Save / Replace + Run</button>
            <button type="button" onClick=${()=>T({status:"active",token_budget:_(v)},"Goal resumed.")} disabled=${g||!c}>Resume + Run</button>
            <button type="button" onClick=${()=>T({status:"paused",token_budget:_(v)},"Goal paused.")} disabled=${g||!c}>Pause</button>
            <button type="button" onClick=${()=>T({status:"blocked",token_budget:_(v)},"Goal marked blocked.")} disabled=${g||!c}>Blocked</button>
            <button type="button" onClick=${()=>T({status:"complete",token_budget:_(v)},"Goal marked complete.")} disabled=${g||!c}>Complete</button>
            <button type="button" data-settings-button="danger" onClick=${N} disabled=${g||!c}>Clear</button>
            <button type="button" onClick=${()=>p()} disabled=${g}>Refresh</button>
          </div>
          <h4 class="settings-addon-heading">Model tools</h4>
          <p class="settings-addon-help">Core exposes Codex-style <code>get_goal</code>, <code>create_goal</code>, <code>goal_complete</code>, <code>goal_stop</code>, and <code>update_goal</code>. Prefer <code>goal_complete</code> for verified completion when available, but <code>update_goal(status=&quot;complete&quot;)</code> remains the Codex-compatible completion path. These tools update goal state without early-terminating the Piclaw turn, so agents can still send a final user-visible answer. Use <code>goal_stop</code> to stop the loop without marking complete.</p>
          ${j&&o`<p class=${/failed|error/i.test(j)?"settings-addon-error":"settings-addon-status"} role=${/failed|error/i.test(j)?"alert":"status"}>${j}</p>`}
        </section>
      </div>`}O({id:"goal",label:"Goal",icon:o`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`,component:F,order:34}),z()}export{W as registerGoalSettings};

//# debugId=8A9EB5939953C89564756E2164756E21
//# sourceMappingURL=goal-settings.bundle.js.map
