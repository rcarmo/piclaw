import{t,o,n,r,e}from"./app-e1412673.js";var qe=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,Ve=e`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`;function x(i,u){if(i===""||i===null||i===void 0)return u;let s=Number(i);return Number.isFinite(s)?s:u}function F(i,{min:u=-1/0,max:s=1/0}={}){let a=Number.isFinite(Number(u))?Number(u):-1/0,c=Number.isFinite(Number(s))?Number(s):1/0;return Math.min(c,Math.max(a,Number(i)))}function Ee(i,{fallback:u=0,min:s=-1/0,max:a=1/0}={}){let c=x(i,u);return F(c,{min:s,max:a})}function D(i,{direction:u=1,step:s=1,fallback:a=0,min:c=-1/0,max:g=1/0}={}){let d=Ee(i,{fallback:a,min:c,max:g}),b=Math.abs(x(s,1))||1,I=Number(u)<0?-1:1;return F(d+I*b,{min:c,max:g})}function p({value:i,min:u,max:s,step:a=1,fallback:c,width:g="80px",disabled:d=!1,label:b,id:I,onChange:k}){let f=Number.isFinite(Number(c))?Number(c):Ee(i,{fallback:0,min:u,max:s}),[m,h]=t(String(i??f)),N=n(!1);o(()=>{if(!N.current)h(String(i??f))},[i,f]);let v=r((l)=>{N.current=!1;let y=Ee(l,{fallback:f,min:u,max:s});h(String(y)),k?.(y)},[f,u,s,k]),w=r((l)=>{N.current=!1;let y=D(i,{direction:l,step:a,fallback:f,min:u,max:s});h(String(y)),k?.(y)},[f,s,u,k,a,i]);return e`
        <span class="settings-number-stepper">
            <button
                type="button"
                class="settings-number-step-btn"
                aria-label=${`Decrease ${b||"value"}`}
                title=${`Decrease ${b||"value"}`}
                disabled=${d}
                onClick=${()=>w(-1)}
            >−</button>
            <input
                id=${I}
                aria-label=${b||void 0}
                aria-invalid=${N.current&&(m.trim()===""||!Number.isFinite(Number(m))||u!=null&&Number(m)<u||s!=null&&Number(m)>s)?"true":void 0}
                class="settings-number-input"
                type="text"
                inputmode="numeric"
                pattern="[0-9]*"
                value=${m}
                disabled=${d}
                style=${`width:${g}`}
                onInput=${(l)=>{N.current=!0,h(l.target.value)}}
                onBlur=${(l)=>v(l.target.value)}
                onKeyDown=${(l)=>{if(l.key==="Enter")l.preventDefault(),v(l.target.value),l.target.blur()}}
            />
            <button
                type="button"
                class="settings-number-step-btn"
                aria-label=${`Increase ${b||"value"}`}
                title=${`Increase ${b||"value"}`}
                disabled=${d}
                onClick=${()=>w(1)}
            >+</button>
        </span>
    `}
export{qe,Ve,Ee,p};

//# debugId=37E3E9DF01F67B5B64756E2164756E21
//# sourceMappingURL=app-p2rtkn5s.js.map
