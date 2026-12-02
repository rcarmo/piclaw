import{t,o,i,r,e}from"./app-863dk79s.js";import{Se,ke,Yt}from"./app-mzvax27q.js";import{q,W}from"./app-yzf43q9n.js";import{s}from"./app-a8q8a9jw.js";function B(g,...m){let h=String(g||"").trim().toLowerCase();if(!h)return!0;return m.some((c)=>String(c||"").toLowerCase().includes(h))}function Q(g){if(!Array.isArray(g))return null;return new Set(g.map((m)=>String(m||"").trim().toLowerCase()).filter(Boolean))}function R({filter:g="",setStatus:m,mergeSettingsData:h}){let{t:c}=s(),[k,v]=t(()=>q.map((n)=>n.id)),[A,C]=t([]),[u,E]=t([]),[M,b]=t(!0),[p,f]=t(!1),S=r(async()=>{b(!0);try{let[n,a]=await Promise.all([ke(),Se("web:default").catch(()=>({commands:[]}))]),l=W(n?.settings),d=Array.isArray(a?.commands)?a.commands:[];E(d),v(Array.isArray(l.workspaceCommands)?l.workspaceCommands:q.map((y)=>y.id)),C(Array.isArray(l.slashCommands)?l.slashCommands:d.map((y)=>String(y?.name||"").trim()).filter(Boolean))}catch(n){m?.(String(n?.message||n),"error")}finally{b(!1)}},[m]);o(()=>{S()},[S]);let w=i(()=>Q(k),[k]),x=i(()=>Q(A),[A]),L=i(()=>q.filter((n)=>B(g,n.label,n.description,...n.keywords||[])),[g]),T=i(()=>u.filter((n)=>B(g,n?.name,n?.description,n?.source)),[u,g]),P=r((n)=>{v((a)=>{let l=new Set((Array.isArray(a)?a:[]).map((d)=>String(d||"").trim()).filter(Boolean));if(l.has(n))l.delete(n);else l.add(n);return q.map((d)=>d.id).filter((d)=>l.has(d))})},[]),O=r((n)=>{C((a)=>{let l=new Set((Array.isArray(a)?a:[]).map((d)=>String(d||"").trim()).filter(Boolean));if(l.has(n))l.delete(n);else l.add(n);return u.map((d)=>String(d?.name||"").trim()).filter((d)=>d&&l.has(d))})},[u]),_=r(()=>{v(q.map((n)=>n.id)),C(u.map((n)=>String(n?.name||"").trim()).filter(Boolean))},[u]),F=r(async()=>{if(p)return;f(!0),m?.(c("settings.quickActions.savingToast"),"info");try{let n=await Yt({workspaceCommands:k,slashCommands:A}),a=W(n?.settings);h?.({quickActions:a}),window.dispatchEvent(new CustomEvent("piclaw:quick-actions-settings-updated",{detail:{settings:a}})),m?.(c("settings.quickActions.savedToast"),"success")}catch(n){m?.(String(n?.message||n),"error")}finally{f(!1)}},[h,p,m,A,k]);if(M)return e`<div class="settings-loading">${c("settings.quickActions.loading")}</div>`;return e`
        <div class="settings-section">
            <h3>${c("settings.quickActions.heading")}</h3>
            <p class="settings-hint">
                ${c("settings.quickActions.intro")}
            </p>

            <div class="settings-actions">
                <button class="settings-addon-btn" onClick=${_} disabled=${p}>${c("settings.quickActions.enableAll")}</button>
                <button class="settings-addon-btn settings-addon-btn-install" onClick=${F} disabled=${p}>
                    ${p?c("settings.quickActions.saving"):c("settings.quickActions.saveApply")}
                </button>
            </div>

            <h3 style="margin-top:8px;">${c("settings.quickActions.workspaceCommands")}</h3>
            <div class="settings-subsection-list">
                ${L.map((n)=>{let a=w?w.has(n.id.toLowerCase()):!0;return e`
                        <label class="settings-checkbox-row" key=${n.id}>
                            <input type="checkbox" checked=${a} onChange=${()=>P(n.id)} />
                            <div>
                                <div>${n.label}</div>
                                <div class="settings-hint" style="margin:2px 0 0 0;">${n.description}</div>
                            </div>
                        </label>
                    `})}
                ${L.length===0&&e`<div class="settings-hint">${c("settings.quickActions.noWorkspaceMatch")}</div>`}
            </div>

            <h3 style="margin-top:20px;">${c("settings.quickActions.slashCommands")}</h3>
            <div class="settings-subsection-list">
                ${T.map((n)=>{let a=String(n?.name||"").trim(),l=x?x.has(a.toLowerCase()):!0;return e`
                        <label class="settings-checkbox-row" key=${a}>
                            <input type="checkbox" checked=${l} onChange=${()=>O(a)} />
                            <div>
                                <div><code>${a}</code></div>
                                <div class="settings-hint" style="margin:2px 0 0 0;">${n?.description||c("settings.quickActions.slashFallback")}</div>
                            </div>
                        </label>
                    `})}
                ${T.length===0&&e`<div class="settings-hint">${String(g||"").trim()?c("settings.quickActions.noSlashMatch"):c("settings.quickActions.noSlashCommands")}</div>`}
            </div>
        </div>
    `}export{R as QuickActionsSection};

//# debugId=A3FFAD79E1D398BE64756E2164756E21
//# sourceMappingURL=quick-actions-d92amgfz.js.map
