import{t,r,e}from"./app-e1412673.js";import{qe,Ee,p}from"./app-p2rtkn5s.js";import{s,S}from"./app-gjz8m8fh.js";import{f}from"./app-qqbbamh8.js";function g(o,i){try{let c=localStorage.getItem(o);return c===null?i:c==="true"}catch{return i}}function d(o,i){try{localStorage.setItem(o,String(i))}catch(c){}}function x(o,i){try{return localStorage.getItem(o)||i}catch{return i}}function F(o,i){try{localStorage.setItem(o,i)}catch(c){}}function z(o,i,c,a){try{return Ee(localStorage.getItem(o),{fallback:i,min:c,max:a})}catch{return Ee(i,{fallback:i,min:c,max:a})}}function P(o,i){try{localStorage.setItem(o,String(i))}catch(c){}}function C(){let o=f("editor"),{t:i}=s(),[c,a]=t(()=>g("piclaw_vim_mode",!1)),[h,v]=t(()=>g("piclaw_show_whitespace",!0)),[m,u]=t(()=>g("piclaw_md_live_preview",!0)),[_,y]=t(()=>z("piclaw_editor_font_size",13,10,24)),[b,I]=t(()=>x("piclaw_editor_font_family","")),E=r((n,l,k)=>{let w=!l;k(w),d(n,w)},[]);return e`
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
                    <input id=${o("whitespace")} type="checkbox" checked=${h}
                        onChange=${()=>{let n=!h;v(n),d("piclaw_show_whitespace",n)}} />
                    <span>${i("settings.editor.showWhitespace")}</span>
                </label>
            </div>
            <div class="settings-row settings-dense-row settings-dense-row-checkbox">
                <label class="settings-dense-check" for=${o("preview")}>
                    <input id=${o("preview")} type="checkbox" checked=${m}
                        onChange=${()=>{let n=!m;u(n),d("piclaw_md_live_preview",n)}} />
                    <span>${i("settings.editor.livePreview")}</span>
                </label>
            </div>
            <div class="settings-row settings-dense-row">
                <label>${i("settings.editor.fontSize")}</label>
                <${p}
                    label=${i("settings.editor.fontSizeAria")}
                    value=${_}
                    min=${10}
                    max=${24}
                    fallback=${13}
                    width="70px"
                    onChange=${(n)=>{y(n),P("piclaw_editor_font_size",n)}}
                />
            </div>
            <div class="settings-row settings-dense-row settings-dense-row-wide">
                <label for=${o("font-family")}>${i("settings.editor.fontFamily")}</label>
                <input id=${o("font-family")} type="text" value=${b}
                    onInput=${(n)=>{let l=n.target.value;I(l),F("piclaw_editor_font_family",l)}}
                    placeholder=${i("settings.editor.fontFamilyPlaceholder")} />
            </div>
            <p class="settings-hint settings-local-only-hint">${i("settings.editor.localOnlyHint")}</p>
        </div>
    `}S({id:"editor",label:"Editor",icon:qe,component:C,order:150});

//# debugId=433EC9BE3A0066B664756E2164756E21
//# sourceMappingURL=editor-settings-m9gs3ktb.js.map
