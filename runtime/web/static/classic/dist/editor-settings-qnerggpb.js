import{t,r,e}from"./app-863dk79s.js";import{Ct,Re,m}from"./app-xqrmq48q.js";import{x}from"./app-v0srsd8d.js";import{f}from"./app-2r0psahv.js";import{s}from"./app-a8q8a9jw.js";function g(o,i){try{let c=localStorage.getItem(o);return c===null?i:c==="true"}catch{return i}}function d(o,i){try{localStorage.setItem(o,String(i))}catch(c){}}function k(o,i){try{return localStorage.getItem(o)||i}catch{return i}}function F(o,i){try{localStorage.setItem(o,i)}catch(c){}}function z(o,i,c,a){try{return Re(localStorage.getItem(o),{fallback:i,min:c,max:a})}catch{return Re(i,{fallback:i,min:c,max:a})}}function P(o,i){try{localStorage.setItem(o,String(i))}catch(c){}}function C(){let o=f("editor"),{t:i}=s(),[c,a]=t(()=>g("piclaw_vim_mode",!1)),[p,v]=t(()=>g("piclaw_show_whitespace",!0)),[h,u]=t(()=>g("piclaw_md_live_preview",!0)),[_,S]=t(()=>z("piclaw_editor_font_size",13,10,24)),[y,b]=t(()=>k("piclaw_editor_font_family","")),E=r((n,l,I)=>{let w=!l;I(w),d(n,w)},[]);return e`
        <div class="settings-section">
            <h3>${i("settings.editor.heading")}</h3>
            <div class="settings-row settings-dense-row settings-dense-row-checkbox">
                <label class="settings-dense-check" for=${o("vim")}>
                    <input id=${o("vim")} type="checkbox" checked=${c}
                        onChange=${()=>{let n=!c;a(n),d("piclaw_vim_mode",n)}} />
                    <span>${i("settings.editor.vimMode")}</span>
                </label>
            </div>
            <div class="settings-row settings-dense-row settings-dense-row-checkbox">
                <label class="settings-dense-check" for=${o("whitespace")}>
                    <input id=${o("whitespace")} type="checkbox" checked=${p}
                        onChange=${()=>{let n=!p;v(n),d("piclaw_show_whitespace",n)}} />
                    <span>${i("settings.editor.showWhitespace")}</span>
                </label>
            </div>
            <div class="settings-row settings-dense-row settings-dense-row-checkbox">
                <label class="settings-dense-check" for=${o("preview")}>
                    <input id=${o("preview")} type="checkbox" checked=${h}
                        onChange=${()=>{let n=!h;u(n),d("piclaw_md_live_preview",n)}} />
                    <span>${i("settings.editor.livePreview")}</span>
                </label>
            </div>
            <div class="settings-row settings-dense-row">
                <label>${i("settings.editor.fontSize")}</label>
                <${m}
                    label=${i("settings.editor.fontSizeAria")}
                    value=${_}
                    min=${10}
                    max=${24}
                    fallback=${13}
                    width="70px"
                    onChange=${(n)=>{S(n),P("piclaw_editor_font_size",n)}}
                />
            </div>
            <div class="settings-row settings-dense-row settings-dense-row-wide">
                <label for=${o("font-family")}>${i("settings.editor.fontFamily")}</label>
                <input id=${o("font-family")} type="text" value=${y}
                    onInput=${(n)=>{let l=n.target.value;b(l),F("piclaw_editor_font_family",l)}}
                    placeholder=${i("settings.editor.fontFamilyPlaceholder")} />
            </div>
            <p class="settings-hint settings-local-only-hint">${i("settings.editor.localOnlyHint")}</p>
        </div>
    `}x({id:"editor",label:"Editor",icon:Ct,component:C,order:150});

//# debugId=2E40B8FD6979BBF064756E2164756E21
//# sourceMappingURL=editor-settings-qnerggpb.js.map
