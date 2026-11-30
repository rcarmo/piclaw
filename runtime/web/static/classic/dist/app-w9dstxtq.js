import{d,t,o,a,n,i,r,e}from"./app-863dk79s.js";import{Fr,Or,Br,lt,Hr,E,se}from"./app-n10kydw6.js";import{ge,O,g,he,st,Ue,L,re,ye,Ir,Rr}from"./app-anj0kqe6.js";import{u}from"./app-ah7jc83j.js";import{p,c,A,s}from"./app-dbkec27s.js";var _e="piclaw:session-picker-preferences-changed";function Pi(){return{pinnedChatJids:[]}}function ma(l){return typeof l==="string"?l.trim():""}function ga(l){if(!l||typeof l!=="object")return Pi();let m=l;return{pinnedChatJids:Array.from(new Set((Array.isArray(m.pinnedChatJids)?m.pinnedChatJids:[]).map(ma).filter(Boolean)))}}function ha(l){try{return l?.localStorage??null}catch{return null}}function K(l=typeof window<"u"?window:null){try{let m=ha(l)?.getItem("piclaw:session-picker-preferences:v1");return m?ga(JSON.parse(m)):Pi()}catch{return Pi()}}function Et(l,m=typeof window<"u"?window:null){let f=ga(l);try{ha(m)?.setItem("piclaw:session-picker-preferences:v1",JSON.stringify(f))}catch(w){console.debug("[session-picker-preferences] Storage unavailable; keeping the in-memory preference result.",w)}try{m?.dispatchEvent?.(new CustomEvent("piclaw:session-picker-preferences-changed",{detail:f}))}catch(w){console.debug("[session-picker-preferences] Preference event delivery unavailable.",w)}return f}function It(l,m=typeof window<"u"?window:null){let f=ma(l),w=K(m);if(!f)return w;let S=new Set(w.pinnedChatJids);if(S.has(f))S.delete(f);else S.add(f);let k=Et({pinnedChatJids:Array.from(S)},m);return m?.dispatchEvent?.(new CustomEvent("piclaw:picker-pin-write",{detail:{kind:"session",key:f,pinned:S.has(f)}})),k}import{classHighlighter as wu,HighlightStyle as vu,tags as ao}from"#editor-vendor/codemirror";var Su=vu.define([{tag:[ao.function(ao.variableName),ao.function(ao.propertyName)],class:"tok-function"}]),Li={style(l){let m=wu.style(l),f=Su.style(l);return[m,f].filter(Boolean).join(" ")||null}};import{highlightTree as Ga,StreamLanguage as z,cssLanguage as $u,cppLanguage as ku,goLanguage as xu,htmlLanguage as _u,javascriptLanguage as Eu,jsxLanguage as Cu,tsxLanguage as Ru,typescriptLanguage as Au,jsonLanguage as Pu,markdownLanguage as Lu,pythonLanguage as Tu,rustLanguage as Mu,StandardSQL as Du,xmlLanguage as ju,yamlLanguage as Iu,dockerFile as Nu,powerShell as Fu,ruby as Bu,shell as Ou,swift as Hu,toml as zu,clojure as qu,cmake as Gu,coffeeScript as Wu,crystal as Ku,cypher as Uu,d as Yu,diff as Vu,eiffel as Ju,elm as Qu,erlang as Xu,factor as Zu,forth as ed,fortran as td,gas as nd,gherkin as rd,groovy as od,haskell as id,haxe as sd,http as ad,jinja2 as cd,julia as ld,liveScript as ud,lua as dd,mathematica as pd,fSharp as fd,nginx as md,octave as gd,oz as hd,pascal as bd,perl as yd,properties as wd,protobuf as vd,pug as Sd,puppet as $d,r as kd,sas as xd,sass as _d,scheme as Ed,smalltalk as Cd,solr as Rd,sparql as Ad,stex as Pd,stylus as Ld,tcl as Td,textile as Md,turtle as Dd,vb as jd,verilog as Id,vhdl as Nd,wast as Fd,webIDL as Bd,xQuery as Od}from"#editor-vendor/codemirror";var Wa=98304;function qe(l){return l.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}var Hd={js:"JavaScript",javascript:"JavaScript",ts:"TypeScript",typescript:"TypeScript",jsx:"JSX",tsx:"TSX",py:"Python",python:"Python",sh:"Shell",shell:"Shell",bash:"Bash",zsh:"Zsh",ps1:"PowerShell",powershell:"PowerShell",md:"Markdown",markdown:"Markdown",yml:"YAML",yaml:"YAML",json:"JSON",html:"HTML",css:"CSS",sql:"SQL",go:"Go",c:"C",cc:"C++",cpp:"C++","c++":"C++",cxx:"C++",h:"C/C++",hh:"C++",hpp:"C++",hxx:"C++",rust:"Rust",rs:"Rust",ruby:"Ruby",swift:"Swift",toml:"TOML",dockerfile:"Dockerfile",asm:"Gas",clj:"Clojure",clojure:"Clojure",cmake:"CMake",coffee:"CoffeeScript",coffeescript:"CoffeeScript",conf:"nginx",cr:"Crystal",crystal:"Crystal",cypher:"Cypher",d:"D",diff:"Diff",eiffel:"Eiffel",elm:"Elm",erl:"Erlang",erlang:"Erlang",f90:"Fortran",f95:"Fortran",factor:"Factor",feature:"Gherkin",forth:"Forth",fortran:"Fortran",fsharp:"ML",gas:"Gas",gherkin:"Gherkin",groovy:"Groovy",haskell:"Haskell",haxe:"Haxe",hs:"Haskell",http:"HTTP",hx:"Haxe",ini:"Properties",jade:"Pug",jinja:"Jinja2",jinja2:"Jinja2",jl:"Julia",julia:"Julia",latex:"LaTeX",livescript:"LiveScript",ls:"LiveScript",lua:"Lua",mathematica:"Mathematica",matlab:"Octave",ml:"ML",nginx:"nginx",ocaml:"ML",octave:"Octave",oz:"Oz",pas:"Pascal",pascal:"Pascal",patch:"Diff",perl:"Perl",pl:"Perl",pm:"Perl",pp:"Puppet",properties:"Properties",proto:"Protobuf",protobuf:"Protobuf",pug:"Pug",puppet:"Puppet",r:"R",rq:"SPARQL",s:"Gas",sas:"SAS",sass:"Sass",scheme:"Scheme",scm:"Scheme",scss:"Sass",smalltalk:"Smalltalk",sml:"ML",sparql:"SPARQL",st:"Smalltalk",styl:"Stylus",stylus:"Stylus",sv:"Verilog",tcl:"Tcl",tex:"LaTeX",textile:"Textile",ttl:"Turtle",turtle:"Turtle",vb:"VB",verilog:"Verilog",vhdl:"VHDL",wasm:"WebAssembly",wast:"WebAssembly",webidl:"WebIDL",wl:"Mathematica",xq:"XQuery",xquery:"XQuery"},zd=z.define(Ou).parser,qd=z.define(Fu).parser,Gd=z.define(Nu).parser,Wd=z.define(Bu).parser,Kd=z.define(Hu).parser,Ud=z.define(zu).parser,ba=z.define(qu).parser,Yd=z.define(Gu).parser,ya=z.define(Wu).parser,wa=z.define(Ku).parser,Vd=z.define(Uu).parser,Jd=z.define(Yu).parser,va=z.define(Vu).parser,Qd=z.define(Ju).parser,Xd=z.define(Qu).parser,Sa=z.define(Xu).parser,Zd=z.define(Zu).parser,ep=z.define(ed).parser,Ti=z.define(td).parser,Mi=z.define(nd).parser,$a=z.define(rd).parser,tp=z.define(od).parser,ka=z.define(id).parser,xa=z.define(sd).parser,np=z.define(ad).parser,_a=z.define(cd).parser,Ea=z.define(ld).parser,Ca=z.define(ud).parser,rp=z.define(dd).parser,Ra=z.define(pd).parser,ur=z.define(fd).parser,op=z.define(md).parser,Aa=z.define(gd).parser,ip=z.define(hd).parser,Pa=z.define(bd).parser,Di=z.define(yd).parser,La=z.define(wd).parser,Ta=z.define(vd).parser,Ma=z.define(Sd).parser,Da=z.define($d).parser,sp=z.define(kd).parser,ap=z.define(xd).parser,ja=z.define(_d).parser,Ia=z.define(Ed).parser,Na=z.define(Cd).parser,cp=z.define(Rd).parser,Fa=z.define(Ad).parser,ji=z.define(Pd).parser,Ba=z.define(Ld).parser,lp=z.define(Td).parser,up=z.define(Md).parser,Oa=z.define(Dd).parser,dp=z.define(jd).parser,Ha=z.define(Id).parser,pp=z.define(Nd).parser,za=z.define(Fd).parser,fp=z.define(Bd).parser,qa=z.define(Od).parser;function Rt(l){let m=String(l||"").trim().toLowerCase();if(!m)return"text";return Hd[m]||String(l||"").trim()}function _t(l){switch(String(l||"").trim().toLowerCase()){case"js":case"javascript":return Eu.parser;case"ts":case"typescript":return Au.parser;case"jsx":return Cu.parser;case"tsx":return Ru.parser;case"py":case"python":return Tu.parser;case"json":return Pu.parser;case"css":return $u.parser;case"html":return _u.parser;case"xml":return ju.parser;case"yaml":case"yml":return Iu.parser;case"md":case"markdown":return Lu.parser;case"sql":return Du.language.parser;case"go":return xu.parser;case"c":case"cc":case"cpp":case"cxx":case"c++":case"h":case"hh":case"hpp":case"hxx":return ku.parser;case"sh":case"bash":case"shell":case"zsh":return zd;case"ps1":case"powershell":return qd;case"dockerfile":return Gd;case"rb":case"ruby":return Wd;case"rs":case"rust":return Mu.parser;case"swift":return Kd;case"toml":return Ud;case"asm":return Mi;case"clj":return ba;case"clojure":return ba;case"cmake":return Yd;case"coffee":return ya;case"coffeescript":return ya;case"cr":return wa;case"crystal":return wa;case"cypher":return Vd;case"d":return Jd;case"diff":return va;case"eiffel":return Qd;case"elm":return Xd;case"erl":return Sa;case"erlang":return Sa;case"f90":return Ti;case"f95":return Ti;case"factor":return Zd;case"feature":return $a;case"forth":return ep;case"fortran":return Ti;case"fsharp":return ur;case"gas":return Mi;case"gherkin":return $a;case"groovy":return tp;case"haskell":return ka;case"haxe":return xa;case"hs":return ka;case"http":return np;case"hx":return xa;case"ini":return La;case"jade":return Ma;case"jinja":return _a;case"jinja2":return _a;case"jl":return Ea;case"julia":return Ea;case"latex":return ji;case"livescript":return Ca;case"ls":return Ca;case"lua":return rp;case"mathematica":return Ra;case"matlab":return Aa;case"ml":return ur;case"mllike":return ur;case"nginx":return op;case"ocaml":return ur;case"octave":return Aa;case"oz":return ip;case"pas":return Pa;case"pascal":return Pa;case"patch":return va;case"perl":return Di;case"pl":return Di;case"pm":return Di;case"pp":return Da;case"properties":return La;case"proto":return Ta;case"protobuf":return Ta;case"pug":return Ma;case"puppet":return Da;case"r":return sp;case"rq":return Fa;case"s":return Mi;case"sas":return ap;case"sass":return ja;case"scheme":return Ia;case"scm":return Ia;case"scss":return ja;case"smalltalk":return Na;case"sml":return ur;case"solr":return cp;case"sparql":return Fa;case"st":return Na;case"stex":return ji;case"styl":return Ba;case"stylus":return Ba;case"sv":return Ha;case"tcl":return lp;case"tex":return ji;case"textile":return up;case"ttl":return Oa;case"turtle":return Oa;case"vb":return dp;case"verilog":return Ha;case"vhdl":return pp;case"wasm":return za;case"wast":return za;case"webidl":return fp;case"wl":return Ra;case"xq":return qa;case"xquery":return qa;default:return null}}function Pe(l,m){if(String(l||"").length>Wa)return qe(l);let f=_t(m);if(!f)return qe(l);let w=[];try{let C=f.parse(l);Ga(C,Li,(P,M,T)=>{if(!T||P>=M)return;w.push({from:P,to:M,cls:T})})}catch{return qe(l)}if(!w.length)return qe(l);w.sort((C,P)=>C.from-P.from||C.to-P.to);let S=0,k="";for(let C of w){if(C.from>S)k+=qe(l.slice(S,C.from));k+=`<span class="${qe(C.cls)}">${qe(l.slice(C.from,C.to))}</span>`,S=Math.max(S,C.to)}if(S<l.length)k+=qe(l.slice(S));return k}function gr(l,m){let f=String(l||"").split(`
`);if(!l)return f;if(String(l||"").length>Wa)return f.map((T)=>qe(T)||"&nbsp;");let w=_t(m);if(!w)return f.map((T)=>qe(T));let S=[];try{let T=w.parse(l);Ga(T,Li,(j,N,F)=>{if(!F||j>=N)return;S.push({from:j,to:N,cls:F})})}catch{return f.map((T)=>qe(T))}if(!S.length)return f.map((T)=>qe(T));S.sort((T,j)=>T.from-j.from||T.to-j.to);let k=[],C=0;for(let T of f)k.push(C),C+=T.length+1;let P=[],M=0;for(let T=0;T<f.length;T+=1){let j=k[T],N=j+f[T].length,F="",U=j;while(M<S.length&&S[M].to<=j)M+=1;for(let q=M;q<S.length;q+=1){let V=S[q];if(V.from>=N)break;let Y=Math.max(j,V.from),W=Math.min(N,V.to);if(Y>U)F+=qe(l.slice(U,Y));if(W>Y)F+=`<span class="${qe(V.cls)}">${qe(l.slice(Y,W))}</span>`;U=Math.max(U,W)}if(U<N)F+=qe(l.slice(U,N));P.push(F||"&nbsp;")}return P}function tt(l){let m=(l.match(/\.([^.]+)$/)||[])[1]?.toLowerCase()||"",f={ts:"typescript",tsx:"tsx",js:"javascript",jsx:"jsx",mjs:"javascript",cjs:"javascript",py:"python",rb:"ruby",rs:"rust",go:"go",java:"java",c:"c",h:"c",cc:"cpp",cpp:"cpp",cxx:"cpp",hpp:"cpp",hxx:"cpp",cs:"csharp",swift:"swift",kt:"kotlin",sh:"shell",bash:"bash",zsh:"zsh",fish:"shell",ps1:"powershell",psm1:"powershell",json:"json",yaml:"yaml",yml:"yaml",toml:"toml",xml:"xml",html:"html",htm:"html",css:"css",scss:"sass",sass:"sass",sql:"sql",graphql:"graphql",gql:"graphql",dockerfile:"dockerfile",makefile:"makefile",lua:"lua",perl:"perl",pl:"perl",pm:"perl",r:"r",jl:"julia",hs:"haskell",erl:"erlang",clj:"clojure",scm:"scheme",elm:"elm",ex:"elixir",exs:"elixir",proto:"protobuf",tf:"hcl",diff:"diff",patch:"diff",ini:"properties",conf:"nginx",cfg:"properties",v:"verilog",sv:"verilog",vhd:"vhdl",vhdl:"vhdl",pas:"pascal",f90:"fortran",f95:"fortran",cmake:"cmake",groovy:"groovy",gradle:"groovy",tex:"stex",latex:"stex",bib:"stex",d:"d",nim:"nim",zig:"zig",pug:"pug",jade:"pug",styl:"stylus",coffee:"coffeescript",tcl:"tcl",ml:"mllike",sml:"mllike",fs:"mllike",wasm:"wast",wat:"wast",pp:"puppet",feature:"gherkin",ttl:"turtle",rq:"sparql",xq:"xquery"},w=l.split("/").pop()?.toLowerCase()||"";if(w==="dockerfile"||w.startsWith("dockerfile."))return"dockerfile";if(w==="makefile"||w==="gnumakefile")return"cmake";if(w===".env"||w.endsWith(".env"))return"properties";if(w==="cmakelists.txt")return"cmake";if(w==="vagrantfile"||w==="rakefile"||w==="gemfile")return"ruby";return f[m]||""}var dr=null,Ii=new WeakSet;function mp(){if(window.piclawDiagrams)return Promise.resolve();if(dr)return dr;let l=document.createElement("script");return l.src="/static/common/js/vendor/pele.js",dr=new Promise((m,f)=>{l.onload=()=>window.piclawDiagrams?m():f(Error("Mermaid library failed to load")),l.onerror=()=>f(Error("Mermaid library failed to load")),document.head.append(l)}).catch((m)=>{throw l.remove(),dr=null,m}),dr}function Ka(l){if(/(?:https?:\/\/|data:|blob:|\/\/)/i.test(l))return!1;return Array.from(l.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi),(f)=>f[2]?.trim()||"").every((f)=>/^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(f))}function gp(l){let m=Uint8Array.from(atob(l),(w)=>w.charCodeAt(0)),f=new TextDecoder().decode(m);for(let w=0;w<2;w++){let S=f.replace(/</g,"&lt;").replace(/>/g,"&gt;"),k=new DOMParser().parseFromString(S,"text/html").documentElement.textContent||"";if(f===k)break;f=k}return f}async function Ua(l,m={}){let w=Array.from(l.querySelectorAll(".mermaid-container[data-mermaid]")).filter((k)=>!Ii.has(k));for(let k of w)Ii.add(k);if(!w.length)return;try{await mp();for(let k of w){let C=k.dataset.mermaid;if(!l.contains(k)||C===void 0)continue;try{let P=gp(C);if(m.scoped&&!Ka(P))throw Error("External Mermaid resources are unavailable in this view.");let M=window.piclawDiagrams.render(P),T=window.piclawDiagrams.sanitize;if(typeof T!=="function")throw Error("Diagram sanitizer is unavailable");k.innerHTML=T(M),k.removeAttribute("data-mermaid")}catch(P){S(k,P)}}}catch(k){for(let C of w)if(l.contains(C)&&C.hasAttribute("data-mermaid"))S(C,k)}finally{for(let k of w)Ii.delete(k)}function S(k,C){m.reportError?.(C);let P=document.createElement("pre");P.className="mermaid-error",P.textContent="Diagram error: "+(C instanceof Error?C.message:String(C)),k.replaceChildren(P),k.removeAttribute("data-mermaid")}}var Ni={background:"#ffffff",foreground:"#18212b",muted:"#536171",accent:"#0969da",border:"#b6bec8",surface:"#f3f5f7",success:"#1a7f37",warning:"#9a6700",danger:"#cf222e"},Ya={background:"#171b22",foreground:"#e6edf3",muted:"#a2afbf",accent:"#79c0ff",border:"#586577",surface:"#242b36",success:"#7ee787",warning:"#e3b341",danger:"#ff7b72"};function Va(l="theme"){if(l==="light")return{...Ni};if(l==="dark")return{...Ya};if(typeof document>"u")return{...Ni};let m=document.documentElement,w=(m.dataset.theme||(m.classList.contains("dark")?"dark":m.classList.contains("light")?"light":typeof matchMedia==="function"&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"))==="dark"?Ya:Ni;if(!document.body)return{...w};let S=document.createElement("span");S.style.display="none",document.body.append(S);try{return Object.fromEntries(Object.entries({background:"--bg-primary",foreground:"--text-primary",muted:"--text-secondary",accent:"--accent-color",border:"--border-color",surface:"--bg-secondary",success:"--success-color",warning:"--warning-color",danger:"--danger-color"}).map(([C,P])=>(S.style.color=`var(${P}, ${w[C]})`,[C,getComputedStyle(S).color])))}finally{S.remove()}}var Xf=Object.freeze({bg:"var(--bg-primary, #ffffff)",fg:"var(--text-primary, #18212b)",line:"var(--text-secondary, #536171)",accent:"var(--accent-color, #0969da)",muted:"var(--text-secondary, #536171)",surface:"var(--bg-secondary, #f3f5f7)",border:"var(--border-color, #b6bec8)"});var En=Object.freeze({bytes:262144,nodes:2048,depth:32,dimension:2048}),co="http://www.w3.org/2000/svg",Ja=new Set(["svg","g","defs","path","rect","circle","ellipse","line","polyline","polygon","text","tspan","title","desc","linearGradient","radialGradient","stop","clipPath"]),hp=new Set(["x","y","x1","x2","y1","y2","cx","cy","r","rx","ry","width","height","dx","dy","stroke-width","stroke-dashoffset","font-size"]),bp=new Set(["opacity","fill-opacity","stroke-opacity","stop-opacity","stroke-miterlimit","offset"]),Qa={"fill-rule":["nonzero","evenodd"],"clip-rule":["nonzero","evenodd"],"stroke-linecap":["butt","round","square"],"stroke-linejoin":["miter","round","bevel"],"text-anchor":["start","middle","end"],"dominant-baseline":["auto","middle","central","hanging","text-before-edge","text-after-edge","alphabetic"],"font-family":["sans-serif","serif","monospace"],"font-weight":["normal","bold","100","200","300","400","500","600","700","800","900"],"font-style":["normal","italic","oblique"],gradientUnits:["objectBoundingBox","userSpaceOnUse"],clipPathUnits:["userSpaceOnUse","objectBoundingBox"],spreadMethod:["pad","reflect","repeat"]},yp=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/,Bi=/^url\(#([A-Za-z_][A-Za-z0-9_.-]{0,63})\)$/;function Oi(l){let m="";for(let f of new TextEncoder().encode(l))m+=String.fromCharCode(f);return btoa(m)}function Rn(l){return new TextDecoder().decode(Uint8Array.from(atob(l),(m)=>m.charCodeAt(0)))}function Hi(l){return l.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function uo(l){return yp.test(l)&&Number.isFinite(Number(l))&&Math.abs(Number(l))<=1e6}function lo(l){let m=l.trim().split(/[\s,]+/);return m.length&&m.every(uo)?m.map(Number):null}function wp(l,m){if(l==="id")return/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(m);if(hp.has(l))return uo(m.replace(/(?:px|%)$/,""));if(bp.has(l))return uo(m.replace(/%$/,""));if(Object.hasOwn(Qa,l))return Qa[l].includes(m);if(["fill","stroke","color","stop-color"].includes(l))return/^(?:[a-z]+|#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d.%+,\s/-]+\))$/i.test(m)||Bi.test(m);if(l==="clip-path")return m==="none"||Bi.test(m);if(l==="viewBox"){let f=lo(m);return!!f&&f.length===4&&f[2]>0&&f[3]>0}if(l==="points"||l==="stroke-dasharray")return m==="none"||lo(m)!==null;if(l==="d")return/^[MmZzLlHhVvCcSsQqTtAa\dEe+.,\s-]*$/.test(m);if(l==="transform"||l==="gradientTransform")return m.replace(/(?:matrix|translate|scale|rotate|skewX|skewY)\(([^()]*)\)/g,(w,S)=>lo(S)?"":w).trim()==="";return!1}var sn=new Map,vp=8,Xa=2097152,Fi=0;function Za(l,m="theme"){if(l.length>En.bytes)return null;let f=Va(m),w=JSON.stringify(f)+l,S=sn.get(w);if(S)return sn.delete(w),sn.set(w,S),S.image;let k=Sp(l,f),C=2*(w.length+(k?.src.length||0)+(k?.label.length||0));if(C<=Xa){while(sn.size>=vp||Fi+C>Xa){let P=sn.keys().next().value;Fi-=sn.get(P).size,sn.delete(P)}sn.set(w,{image:k,size:C}),Fi+=C}return k}function Sp(l,m){if(l.length>En.bytes||new TextEncoder().encode(l).byteLength>En.bytes)return null;if(/<!\s*(?:DOCTYPE|ENTITY)|<\?/i.test(l))return null;let f=new DOMParser().parseFromString(l,"image/svg+xml"),w=f.documentElement;if(!w||w.localName!=="svg"||f.querySelector("parsererror")||f.doctype)return null;let S=[{node:w,depth:1}],k=0;while(S.length){let{node:W,depth:X}=S.pop();if(++k>En.nodes||X>En.depth)return null;for(let H=W.lastChild;H;H=H.previousSibling){if(k+S.length>=En.nodes)return null;S.push({node:H,depth:X+(H.nodeType===1?1:0)})}}let C=document.implementation.createDocument(co,"svg",null),P=new Map,M=[];function T(W,X,H){if(W.hasAttribute("xmlns")&&W.getAttribute("xmlns")!==co)return!1;if(W.namespaceURI!==w.namespaceURI||W.namespaceURI&&W.namespaceURI!==co||W.prefix||!Ja.has(W.localName))return!1;if(W!==w&&W.localName==="svg")return!1;let ce=H||["defs","clipPath","linearGradient","radialGradient"].includes(W.localName);for(let xe of Array.from(W.attributes)){if(xe.namespaceURI||xe.prefix)continue;let de=xe.name,Ne=xe.value.trim();if(["fill","stroke","color","stop-color"].includes(de)){let cn=Ne.match(/^var\(--svg-(background|foreground|muted|accent|border|surface|success|warning|danger)\)$/);if(cn)Ne=m[cn[1]]}if(!wp(de,Ne))continue;let Wt=Ne.match(Bi);if(Wt){if(ce||!["fill","stroke","clip-path"].includes(de))continue;M.push({element:X,name:de,id:Wt[1]})}if(de==="id"){if(P.has(Ne))return!1;P.set(Ne,X)}X.setAttribute(de,Ne)}for(let xe of Array.from(W.childNodes))if(xe.nodeType===1){let de=xe;if(!Ja.has(de.localName))return!1;let Ne=C.createElementNS(co,de.localName);if(!T(de,Ne,ce))return!1;X.appendChild(Ne)}else if(xe.nodeType===3||xe.nodeType===4)X.appendChild(C.createTextNode(xe.nodeValue||""));else if(xe.nodeType!==8)return!1;return!0}if(!T(w,C.documentElement,!1))return null;for(let W of M){let X=P.get(W.id)?.localName;if(!(W.name==="clip-path"?X==="clipPath":X==="linearGradient"||X==="radialGradient"))W.element.removeAttribute(W.name)}let j=C.documentElement;if(!j.hasAttribute("color"))j.setAttribute("color",m.foreground);if(!j.hasAttribute("fill"))j.setAttribute("fill","currentColor");let N=lo(j.getAttribute("viewBox")||""),F=(W,X)=>{let H=j.getAttribute(W)?.replace(/px$/,"")||"";return uo(H)&&Number(H)>0?Number(H):X},U=F("width",N?.[2]||300),q=F("height",N?.[3]||150),V=Math.min(1,En.dimension/Math.max(U,q));if(j.setAttribute("width",String(U*V)),j.setAttribute("height",String(q*V)),!N)j.setAttribute("viewBox",`0 0 ${U} ${q}`);j.setAttribute("preserveAspectRatio","xMidYMid meet");let Y=(j.querySelector("title")?.textContent?.trim()||j.querySelector("desc")?.textContent?.trim()||"Model-generated SVG").replace(/\s+/g," ").slice(0,256);return Object.freeze({src:`data:image/svg+xml;base64,${Oi(new XMLSerializer().serializeToString(j))}`,label:Y})}function ec(l,m,f,w={}){if(!/^ {0,3}(?:`{3,}|~{3,})svg\s*$/im.test(l))return m(l);let S=l.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g)?.filter(Boolean)||[],k=null,C=/^(?:\uFEFF)?---(?:\r?\n|\r)/.test(l),P=0,M=[],T=[],j=`PICLAWSVG${Array.from(crypto.getRandomValues(new Uint32Array(4)),(F)=>F.toString(16)).join("")}BLOCK`;for(let F=0;F<S.length;F++){let U=S[F].replace(/[\r\n]+$/,"");if(C){if(F>0&&/^(---|\.\.\.)\s*$/.test(U))C=!1;continue}if(k){if(new RegExp(`^ {0,3}${k.char}{${k.length},}\\s*$`).test(U))k=null;continue}let q=U.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);if(!q)continue;if(k={char:q[1][0],length:q[1].length},!/^svg\s*$/i.test(q[2]))continue;let V=new RegExp(`^ {0,3}${k.char}{${k.length},}\\s*$`),Y=F+1;while(Y<S.length&&!V.test(S[Y].replace(/[\r\n]+$/,"")))Y++;if(F>P)M.push(S.slice(P,F).join(""));let W=S.slice(F+1,Y).join(""),X=w.sanitize===!1?null:Y<S.length?Za(W):null,H=f(W);M.push(`

${j}${T.length}END

`),T.push(w.sanitize===!1&&Y<S.length?W:X?`<div class="model-svg-block" data-svg-surface="theme"><div class="model-svg-controls"><label>SVG background <select class="model-svg-surface" aria-label="SVG background"><option value="theme">Theme</option><option value="light">Light</option><option value="dark">Dark</option></select></label></div><img class="model-svg-image" src="${X.src}" alt="${Hi(X.label)}"><details class="model-svg-source"><summary>SVG source</summary>${H}</details></div>`:H),F=Y,P=Y+1,k=null}if(!T.length)return m(l);if(P<S.length)M.push(S.slice(P).join(""));return m(M.join("")).replace(new RegExp(`(?:<p>)?${j}(\\d+)END(?:<\\/p>)?`,"g"),(F,U)=>T[Number(U)])}function hr(l){let m=Array.from(l.querySelectorAll(".model-svg-block"));if(!m.length)return()=>{};let f=(k)=>{let C=k.dataset.svgSurface,P=k.querySelector(".model-svg-image"),M=k.querySelector("[data-svg-source], .code-block__copy[data-code]");if(!P||!M)return;let T=Za(Rn(M.dataset.svgSource||M.dataset.code||""),C);if(T&&P.getAttribute("src")!==T.src)P.src=T.src},w=()=>m.forEach((k)=>{if(k.dataset.svgSurface==="theme")f(k)}),S=(k)=>{let C=k.target;if(!C?.matches(".model-svg-surface"))return;let P=C.closest(".model-svg-block");if(!P||!["theme","light","dark"].includes(C.value))return;P.dataset.svgSurface=C.value,f(P)};return l.addEventListener("change",S),window.addEventListener("piclaw-theme-change",w),w(),()=>{l.removeEventListener("change",S),window.removeEventListener("piclaw-theme-change",w)}}function tc(l){if(typeof l!=="string"||!l.trim()||l.length>2048)throw Error("Provide a GitHub/Gitea repository web URL.");let m=l.trim();if(!/^https?:\/\//i.test(m)||/[\\\s]/.test(m))throw Error("Repository URL must use HTTP or HTTPS.");let f=new URL(m);if(!["http:","https:"].includes(f.protocol)||f.username||f.password||f.search||f.hash)throw Error("Repository URL cannot contain credentials, a query or a fragment.");let w=f.pathname.replace(/\/+$/,"").split("/").slice(1);if(w.length<2||w.some((P)=>!/^[a-zA-Z0-9_.-]+$/.test(P)||P==="."||P===".."))throw Error("Use a repository URL ending in owner/repository (an installation subpath is allowed).");if(m.slice(m.indexOf("://")+3).split("/").slice(1).some((P)=>P==="."||P===".."))throw Error("Repository URL cannot contain traversal segments.");if(w.at(-1).endsWith(".git"))w[w.length-1]=w.at(-1).slice(0,-4);if(!w.at(-1))throw Error("Repository name is required.");if(f.hostname.toLowerCase()==="github.com"&&w.length!==2)throw Error("GitHub repository URLs must end at github.com/owner/repository.");if(f.hostname.toLowerCase()!=="github.com"&&w.length!==2&&w.length!==3)throw Error("Gitea repository URLs must be owner/repository or installation-base/owner/repository.");let k=new Set(["issues","issue","pulls","pull","explore","src","commits","commit","actions","releases","projects","settings","wiki","compare","branches","tags","milestones"]),C=w.at(-1).toLowerCase();if(w.some((P)=>k.has(P.toLowerCase()))||/^\d+$/.test(C))throw Error("Repository URL must identify a repository root, not an issue, pull request or explorer page.");return`${f.origin}/${w.join("/")}`}function nc(l,m=null,f=!0){if(typeof DOMParser>"u")return l;let w=null;if(m)try{w=tc(m)}catch{w=null}let S=new DOMParser().parseFromString(l,"text/html"),k=S.createTreeWalker(S.body,NodeFilter.SHOW_TEXT),C=[];while(k.nextNode())C.push(k.currentNode);for(let P of C){if(P.parentElement?.closest("a, code, pre, script, style, svg, math, .katex"))continue;let M=P.nodeValue||"",T=[...M.matchAll(/#(\w+)/g)];if(!T.length)continue;let j=S.createDocumentFragment(),N=0;for(let F of T){let U=F.index,q=U+F[0].length,V=F[1];if(j.append(S.createTextNode(M.slice(N,U))),N=q,/^\d+$/.test(V)){let Y=M[U-1]||"",W=M[q]||"",X=!Y||/[\s([{>,;:!?]/.test(Y);if(!w||!/^[1-9]\d*$/.test(V)||!X||/[\p{L}\p{N}_/\-]/u.test(W)){j.append(S.createTextNode(F[0]));continue}let H=S.createElement("a");H.href=`${w}/issues/${V}`,H.className="project-reference",H.target="_blank",H.rel="noopener noreferrer",H.title=`${w} #${V}`,H.textContent=F[0],j.append(H)}else{if(!f){j.append(S.createTextNode(F[0]));continue}let Y=S.createElement("a");Y.href="#",Y.className="hashtag",Y.setAttribute("data-hashtag",V),Y.textContent=F[0],j.append(Y)}}j.append(S.createTextNode(M.slice(N))),P.replaceWith(j)}return S.body.innerHTML}var $p=new Set(["code","pre","strong","em","b","i","u","s","del","ins","sub","sup","mark","small","br","p","ul","ol","li","blockquote","ruby","rt","rp","span","input"]),kp=new Set(["a","abbr","blockquote","br","code","del","div","em","hr","h1","h2","h3","h4","h5","h6","i","img","input","ins","kbd","li","mark","ol","p","pre","ruby","rt","rp","s","small","span","strong","sub","sup","table","tbody","td","th","thead","tr","u","ul","math","semantics","mrow","mi","mn","mo","mtext","mspace","msup","msub","msubsup","mfrac","msqrt","mroot","mtable","mtr","mtd","annotation","svg","g","defs","symbol","use","path","rect","circle","ellipse","line","polyline","polygon","text","tspan","image","clippath","mask","pattern","lineargradient","radialgradient","stop","filter","fegaussianblur","feoffset","feblend","fecolormatrix","fecomposite","feflood","fedropshadow","title","desc","marker","foreignobject"]),xp=new Set(["class","title","role","aria-hidden","aria-label","aria-expanded","aria-live","data-mermaid","data-hashtag"]),_p={a:new Set(["href","target","rel"]),img:new Set(["src","alt","title"]),input:new Set(["type","checked","disabled"])},Ep=new Set(["http:","https:","mailto:",""]),zi=new Set(["svg","g","defs","symbol","use","path","rect","circle","ellipse","line","polyline","polygon","text","tspan","image","clippath","mask","pattern","lineargradient","radialgradient","stop","filter","fegaussianblur","feoffset","feblend","fecolormatrix","fecomposite","feflood","fedropshadow","title","desc","marker","foreignobject"]);function Cp(l,m){let f=String(l||"").toLowerCase(),w=String(m||"").toLowerCase();if(!w||w.startsWith("on"))return!1;if(w.startsWith("data-")||w.startsWith("aria-"))return!0;if(zi.has(f))return!0;return(_p[f]||new Set).has(w)||xp.has(w)}function Gn(l){return String(l||"").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/'/g,"&#39;")}function Me(l,m={}){if(!l)return null;let f=String(l).trim();if(!f)return null;if(f.startsWith("#")||f.startsWith("/"))return f;if(f.startsWith("data:")){if(m.allowDataImage&&/^data:image\//i.test(f))return f;return null}if(f.startsWith("blob:"))return f;try{let w=new URL(f,typeof window<"u"?window.location.origin:"http://localhost");if(!Ep.has(w.protocol))return null;return w.href}catch{return null}}function rc(l,m={}){if(!l)return"";if(m?.sanitize===!1)return l;let f=new DOMParser().parseFromString(l,"text/html"),w=[],S=f.createTreeWalker(f.body,NodeFilter.SHOW_ELEMENT),k;while(k=S.nextNode())w.push(k);for(let C of w){let P=C.tagName.toLowerCase();if(!kp.has(P)){let M=C.parentNode;if(!M)continue;while(C.firstChild)M.insertBefore(C.firstChild,C);M.removeChild(C);continue}for(let M of Array.from(C.attributes)){let T=M.name.toLowerCase(),j=M.value;if(T.startsWith("on")){C.removeAttribute(M.name);continue}if(Cp(P,T)){if(zi.has(P)&&typeof m.rewriteImageSrc==="function"){let N=Array.from(j.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi),(U)=>U[2]?.trim()||"");if(/(?:https?:|data:|blob:|\/\/)/i.test(j)||N.some((U)=>!/^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(U))){C.removeAttribute(M.name);continue}}if(T==="href"||T==="xlink:href"){let N=typeof m.rewriteImageSrc==="function"&&zi.has(P)?/^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(j.trim())?j.trim():m.rewriteImageSrc(j):j,F=Me(N);if(!F)C.removeAttribute(M.name);else if(C.setAttribute(M.name,F),P==="a"){if(!C.getAttribute("rel"))C.setAttribute("rel","noopener noreferrer");if(/^https?:\/\//i.test(F))C.setAttribute("target","_blank")}}else if(T==="src"){let N=typeof m.rewriteImageSrc==="function"&&(P==="img"||P==="image")?m.rewriteImageSrc(j):j,F=Me(N,{allowDataImage:P==="img"&&typeof m.rewriteImageSrc!=="function"});if(!F)C.removeAttribute(M.name);else C.setAttribute(M.name,F)}continue}C.removeAttribute(M.name)}}return f.body.innerHTML}function qi(l){if(!l)return l;let m=l.replace(/</g,"&lt;").replace(/>/g,"&gt;");return new DOMParser().parseFromString(m,"text/html").documentElement.textContent}function Rp(l,m=2){if(!l)return l;let f=l;for(let w=0;w<m;w+=1){let S=qi(f);if(S===f)break;f=S}return f}function Ap(l){if(!l)return{text:"",frontmatter:null};let m=l.replace(/^\uFEFF/,"").replace(/\r\n/g,`
`).replace(/\r/g,`
`);if(!m.startsWith(`---
`))return{text:m,frontmatter:null};let f=m.split(`
`),w=-1;for(let C=1;C<f.length;C+=1)if(/^(---|\.\.\.)\s*$/.test(f[C])){w=C;break}if(w<=0)return{text:m,frontmatter:null};let S=f.slice(1,w).join(`
`);return{text:f.slice(w+1).join(`
`).replace(/^\n+/,""),frontmatter:S}}function Pp(l){let{text:m,frontmatter:f}=Ap(l);if(f===null)return m;return["<!--frontmatter-block-start-->","```yaml",f,"```","<!--frontmatter-block-end-->",m].filter(Boolean).join(`

`)}function Lp(l){if(!l)return l;return Rp(l,5)}function Tp(l){let m=new TextEncoder().encode(String(l||"")),f="";for(let w of m)f+=String.fromCharCode(w);return btoa(f)}function Mp(l){if(!l)return l;return l.replace(/<pre><code(?:\s+class="language-([A-Za-z0-9_+-]+)")?>([\s\S]*?)<\/code><\/pre>/g,(f,w,S)=>{let k=String(w||"").trim().toLowerCase(),C=qi(S),P=k||"plaintext",M=Pe(C,k);return`<pre><code class="hljs language-${Gn(P)}">${M}</code></pre>`}).replace(/<!--frontmatter-block-start-->\s*<pre>/g,'<pre class="frontmatter-block">').replace(/<\/pre>\s*<!--frontmatter-block-end-->/g,"</pre>")}var Dp={span:new Set(["title","class","lang","dir"]),input:new Set(["type","checked","disabled"])};function jp(l,m){let f=Dp[l];if(!f||!m)return"";let w=[],S=/([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g,k;while(k=S.exec(m)){let C=(k[1]||"").toLowerCase();if(!C||C.startsWith("on")||!f.has(C))continue;let P=k[2]??k[3]??k[4]??"";w.push(` ${C}="${Gn(P)}"`)}return w.join("")}function Ip(l){if(!l)return l;return l.replace(/&lt;((?:[^"'<>]|"[^"]*"|'[^']*')*?)(?:&gt;|>)/g,(m,f)=>{let w=f.trim(),S=w.startsWith("/"),k=S?w.slice(1).trim():w,P=k.endsWith("/")?k.slice(0,-1).trim():k,[M=""]=P.split(/\s+/,1),T=M.toLowerCase();if(!T||!$p.has(T))return m;if(T==="br")return S?"":"<br>";if(S)return`</${T}>`;let j=P.slice(M.length).trim(),N=jp(T,j);return`<${T}${N}>`})}function oc(l,m=!0){if(typeof l.text!=="string")return;if(l.type==="code"&&m){let f=l.lang?.trim().toLowerCase();if(f==="mermaid"){l.type="html",l.text=`<div class="mermaid-container" data-mermaid="${Tp(Lp(l.text))}"><div class="mermaid-loading">Loading diagram...</div></div>`;return}if(f&&["math","katex","latex"].includes(f)){l.type="html",l.text=`<p>$$
${Gn(l.text)}
$$</p>
`;return}}if(l.type!=="html")return;if(/^<!--frontmatter-block-(?:start|end)-->\s*$/.test(l.text))return;l.text=Ip(l.text.replace(/</g,"&lt;"))}function Np(l){if(!window.katex)return l;let m=(C)=>qi(C).replace(/&gt;/g,">").replace(/&lt;/g,"<").replace(/&amp;/g,"&").replace(/<br\s*\/?\s*>/gi,`
`),f=(C)=>{let P=[],M=C.replace(/<pre\b[^>]*>\s*<code\b[^>]*>[\s\S]*?<\/code>\s*<\/pre>/gi,(T)=>{let j=P.length;return P.push(T),`@@CODE_BLOCK_${j}@@`});return M=M.replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi,(T)=>{let j=P.length;return P.push(T),`@@CODE_INLINE_${j}@@`}),{html:M,blocks:P}},w=(C,P)=>{if(!P.length)return C;return C.replace(/@@CODE_(?:BLOCK|INLINE)_(\d+)@@/g,(M,T)=>{let j=Number(T);return P[j]??""})},S=f(l),k=S.html;return k=k.replace(/(^|\n|<br\s*\/?\s*>|<p>|<\/p>)\s*\$\$([\s\S]+?)\$\$\s*(?=\n|<br\s*\/?\s*>|<\/p>|$)/gi,(C,P,M)=>{try{let T=katex.renderToString(m(M.trim()),{displayMode:!0,throwOnError:!1});return`${P}${T}`}catch(T){let j=T instanceof Error?T.message:String(T);return`<span class="math-error" title="${Gn(j)}">${C}</span>`}}),w(k,S.blocks)}function Fp(l,m=null){return nc(l,m)}function Bp(l){return{safeHtml:Pp(l||"")}}var Op=new Set(["NOTE","TIP","IMPORTANT","WARNING","CAUTION"]),Hp={NOTE:"Note",TIP:"Tip",IMPORTANT:"Important",WARNING:"Warning",CAUTION:"Caution"};function zp(l){return l.replace(/<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br>\s*)?(\n)?/gi,(m,f,w)=>{let S=f.toUpperCase();if(!Op.has(S))return m;let k=Hp[S]||S;return`<div class="admonition admonition-${S.toLowerCase()}"><p class="admonition-title">${k}</p><p>`}).replace(/(<div class="admonition admonition-[a-z]+">(?:(?!<\/div>)[\s\S])*?)<\/blockquote>/g,(m,f)=>`${f}</div>`)}function y(l,m,f={}){if(!l)return"";return ec(l,(w)=>qp(w,f),(w)=>`<pre><code class="language-svg" data-svg-source="${Oi(w)}">${Hi(w)}</code></pre>`,{sanitize:typeof window>"u"||window.__PICLAW_SANITIZE_SVG_FENCES__!==!1})}function qp(l,m){let{safeHtml:f}=Bp(l),w=window.marked?marked.parse(f,{headerIds:!1,mangle:!1,walkTokens:oc}):Gn(f).replace(/\n/g,"<br>");return w=Mp(w),w=Np(w),w=Fp(w,m.projectRepository),w=zp(w),w=rc(w,m),w}function G(l){if(!l)return"";let m=l.replace(/\r\n/g,`
`).replace(/\r/g,`
`),f=window.marked?marked.parse(m,{walkTokens:(w)=>oc(w,!1)}):Gn(m).replace(/\n/g,"<br>");return f=rc(f),f}async function J(l,m={}){await Ua(l,{scoped:typeof m.rewriteImageSrc==="function",reportError:(f)=>console.error("Mermaid render error:",f)})}function De(l){if(!l||typeof l!=="object")return null;let m=l.started_at??l.startedAt;if(typeof m!=="string"||!m)return null;let f=Date.parse(m);return Number.isFinite(f)?f:null}function Gp(l){if(!l||typeof l!=="object")return null;let m=l.retry_at??l.retryAt;if(typeof m!=="string"||!m)return null;let f=Date.parse(m);return Number.isFinite(f)?f:null}function pe(l){if(!l||typeof l!=="object")return null;let m=l.last_event_at??l.lastEventAt??l.started_at??l.startedAt;if(typeof m!=="string"||!m)return null;let f=Date.parse(m);return Number.isFinite(f)?f:null}function Q(l){if(!l||typeof l!=="object")return!1;let m=l.intent_key??l.intentKey;return l.type==="intent"&&m==="compaction"}function Pt(l){if(!l||typeof l!=="object")return"";let m=l.title;if(typeof m==="string"&&m.trim())return m.trim();let f=l.tool_name??l.toolName;if(typeof f==="string"&&f.trim())return f.trim();let w=l.status;if(typeof w==="string"&&w.trim())return w.trim();return Q(l)?"Compacting context":"Thinking..."}function ic(l){let m=Math.max(0,Math.floor(l/1000)),f=m%60,w=Math.floor(m/60)%60,S=Math.floor(m/3600);if(S>0)return`${S}:${String(w).padStart(2,"0")}:${String(f).padStart(2,"0")}`;return`${w}:${String(f).padStart(2,"0")}`}function Le(l,m=Date.now()){let f=De(l);if(f===null)return null;return ic(Math.max(0,m-f))}function yr(l,m=Date.now()){let f=Gp(l);if(f===null)return null;let w=f-m;if(w<=0)return"retrying now";return`retry in ${ic(w)}`}function b(l={}){let m=l.window??(typeof window<"u"?window:null),f=l.navigator??(typeof navigator<"u"?navigator:null);if(f&&f.standalone===!0)return!0;if(!m||typeof m.matchMedia!=="function")return!1;return["(display-mode: standalone)","(display-mode: minimal-ui)","(display-mode: fullscreen)"].some((S)=>{try{return Boolean(m.matchMedia(S)?.matches)}catch{return!1}})}function Fe(l={}){let m=l.window??(typeof window<"u"?window:null),f=l.navigator??(typeof navigator<"u"?navigator:null);if(!m&&!f)return!1;let w=String(f?.userAgent||""),S=Number(f?.maxTouchPoints||0),k=/Android|webOS|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(w),C=(()=>{if(!m||typeof m.matchMedia!=="function")return!1;try{return Boolean(m.matchMedia("(pointer: coarse)")?.matches||m.matchMedia("(any-pointer: coarse)")?.matches)}catch{return!1}})();return Boolean(k||S>1||C)}function br(l,m={}){if(b(m))return null;if(Fe(m))return{target:"_blank",features:void 0,mode:"tab"};return{target:Wp(l),features:"popup=yes,width=900,height=960,resizable=yes,scrollbars=yes",mode:"popup"}}function _n(l,m={}){let f=m.window??(typeof window<"u"?window:null);if(!f||!l)return null;try{return l.features?f.open("about:blank",l.target,l.features):f.open("about:blank",l.target)}catch{return null}}function Pn(l,m={}){if(!l||!l.document)return;try{let f=String(m.title||"Opening branch…"),w=String(m.message||"Preparing a new branch window…");l.document.title=f;let S=l.document.body;if(!S)return;if(typeof l.document.createElement!=="function"){S.textContent=`${f}
${w}`;return}let k=l.document.createElement("div");k.setAttribute("style","font-family: system-ui, sans-serif; padding: 24px; color: #222;");let C=l.document.createElement("h1");C.setAttribute("style","font-size: 18px; margin: 0 0 12px;"),C.textContent=f;let P=l.document.createElement("p");if(P.setAttribute("style","margin: 0; line-height: 1.5;"),P.textContent=w,k.appendChild(C),k.appendChild(P),typeof S.replaceChildren==="function")S.replaceChildren(k);else S.innerHTML="",S.appendChild(k)}catch{return}}function Mn(l,m){if(!l||!m)return;try{if(l.location&&typeof l.location.replace==="function"){l.location.replace(String(m));return}l.location=String(m)}catch{return}}function Dn(l){if(!l||typeof l.close!=="function")return;try{l.close()}catch{return}}function v(l,m,f={}){let w=new URL(String(l||"http://localhost/")),S=String(m||"").trim()||"web:default";if(w.searchParams.set("chat_jid",S),w.searchParams.delete("branch_loader"),w.searchParams.delete("branch_source_chat_jid"),w.searchParams.delete("pane_popout"),w.searchParams.delete("pane_path"),w.searchParams.delete("pane_label"),f.chatOnly===!0)w.searchParams.set("chat_only","1");return w.toString()}function Ln(l,m,f={}){let w=new URL(String(l||"http://localhost/")),S=String(m||"").trim()||"web:default";if(w.searchParams.set("branch_loader","1"),w.searchParams.set("branch_source_chat_jid",S),w.searchParams.delete("chat_jid"),w.searchParams.delete("pane_popout"),w.searchParams.delete("pane_path"),w.searchParams.delete("pane_label"),f.chatOnly===!0)w.searchParams.set("chat_only","1");return w.toString()}function vr(l,m,f={}){let w=new URL(String(l||"http://localhost/")),S=String(m||"").trim();if(!S)return w.toString();if(w.searchParams.set("pane_popout","1"),w.searchParams.set("pane_path",S),f?.label)w.searchParams.set("pane_label",String(f.label));else w.searchParams.delete("pane_label");if(f?.chatJid)w.searchParams.set("chat_jid",String(f.chatJid));let k=f?.params&&typeof f.params==="object"?f.params:null;if(k)for(let[C,P]of Object.entries(k)){let M=String(C||"").trim();if(!M)continue;if(P===null||P===void 0||P==="")w.searchParams.delete(M);else w.searchParams.set(M,String(P))}return w.searchParams.delete("chat_only"),w.searchParams.delete("branch_loader"),w.searchParams.delete("branch_source_chat_jid"),w.toString()}function Wp(l){return`piclaw-chat-${String(l||"web:default").trim().toLowerCase().replace(/[^a-z0-9_-]+/g,"-")||"default"}`}function Kp(l){return`piclaw-pane-${String(l||"pane").trim().toLowerCase().replace(/[^a-z0-9_-]+/g,"-")||"default"}`}function wr(l,m={}){if(b(m))return null;if(Fe(m))return{target:"_blank",features:void 0,mode:"tab"};return{target:Kp(l),features:"popup=yes,width=1200,height=960,resizable=yes,scrollbars=yes",mode:"popup"}}function fe(l){let m=l instanceof Error?l.message:String(l||"").trim(),f=String(m||"").trim();if(!f)return"PiClaw could not open a new branch window.";let w=f.toLowerCase();if(w.includes("no stable turn boundary"))return"This chat is still in flight and does not yet have a stable turn boundary to fork from.";if(w.includes("cannot fork a branch while the source chat is still active"))return"This chat is still active. Please wait for the current turn to settle, then try again.";if(w.includes("cancelled"))return"Branch creation was cancelled before a new chat window could be opened.";if(w.includes("did not return a chat id"))return"PiClaw created no usable branch id for the new window. Please try again.";if(w.includes("failed to fork branch")||w.includes("failed to fork chat branch"))return"PiClaw could not create the new branch. Please try again.";return f}var po=new Map,Gi=new Set,an,Wi=()=>{for(let l of Gi)l()};function xr(l,m){if(!l||!/^[a-z0-9][a-z0-9.-]{0,63}$/.test(m.id)||!m.label||typeof m.start!=="function"||typeof m.availability!=="function")throw Error("Invalid dictation provider registration.");if(po.has(m.id))throw Error("Duplicate dictation provider.");let f=Object.freeze({owner:l,provider:Object.freeze({...m})});po.set(m.id,f);let w=!1;return()=>{if(w)return;if(w=!0,an===f)an=void 0;po.delete(m.id),Wi()}}function Sr(l,m){if(m===null){if(an?.owner===l)an=void 0,Wi();return}let f=po.get(m);if(!f||f.owner!==l)throw Error("Dictation provider belongs to another add-on or is unregistered.");if(an&&an!==f)throw Error("Another enabled dictation provider owns the composer.");an=f,Wi()}function Cn(){return an}function fo(l){return Gi.add(l),()=>{Gi.delete(l)}}var Up=[[`Continue working toward the active thread goal.
`,"Continue goal","objective"],[`The active thread goal objective was edited by the user.
`,"Goal updated","untrusted_objective"],[`The active thread goal has reached its token budget.
`,"Goal budget reached","objective"],[`The current Plan Sidebar checklist has no pending or in-progress items.
`,"Finalize goal","objective"]];function Mt(l){let m=/^🎯 (?:Continue goal|Goal updated|Goal budget reached|Finalize goal): /.test(l),f=Up.find(([S])=>l.startsWith(S));if(!m&&!f)return l;let w=/\n\n<piclaw_goal_input>([^\n]*)<\/piclaw_goal_input>$/.exec(l);if(!w)return l;try{let S=JSON.parse(w[1]);if(!S||Object.keys(S).sort().join(",")!=="generation,goalId"||typeof S.goalId!=="string"||!S.goalId.trim()||S.goalId!==S.goalId.trim()||S.goalId.length>256||!Number.isSafeInteger(S.generation)||S.generation<1)return l;let k=l.slice(0,w.index);if(m)return k;let[,C,P]=f,M=new RegExp(`<${P}>
([\\s\\S]*?)
</${P}>`).exec(k)?.[1];if(M===void 0)return l;let T={lt:"<",gt:">",amp:"&",quot:'"',"#39":"'",apos:"'"};return`\uD83C\uDFAF ${C}: ${M.replace(/&(lt|gt|amp|quot|#39|apos);/g,(j,N)=>T[N])}`}catch{return l}}class Ki{host;timeoutMs;current;pendingSubmit;constructor(l,m=15000){this.host=l;this.timeoutMs=m;if(!Number.isSafeInteger(m)||m<=0)throw Error("Invalid dictation deadline.")}get active(){return!!this.current}async start(l){if(this.current)throw Error("A dictation session already owns this composer.");if(!l.availability().available){this.host.state("error","Selected dictation provider is unavailable.");return}let m=this.host.readDraft(),f=new AbortController,w,S,k=new Promise((M,T)=>{w=M,S=T}),C={controller:f,provider:l,chatJid:m.chatJid,revision:m.revision,start:Math.min(m.selectionStart,m.selectionEnd),end:Math.max(m.selectionStart,m.selectionEnd),text:m.text,segments:[],starting:k};this.current=C,this.host.state("loading"),Promise.resolve().then(()=>l.start({signal:f.signal,chatJid:m.chatJid,setState:(M)=>{if(this.current!==C||f.signal.aborted)return;if(M==="error")C.error="Dictation provider failed. Draft preserved.",this.cancel(),this.host.state("error",C.error);else if(!C.finishing||M!=="loading"&&M!=="recording")this.host.state(M)},updateSegment:(M)=>this.updateSegment(C,M)})).then(w,S);try{if(await this.bounded(k,f.signal),this.current===C&&!f.signal.aborted&&!C.finishing)this.host.state("recording")}catch{let M=f.signal.aborted;if(f.abort(),!M)C.error="Dictation could not start. Draft preserved.";if(this.cancel(),C.error&&this.current===C)this.host.state("error",C.error)}}updateSegment(l,m){if(this.current!==l||l.controller.signal.aborted||!m.segmentId||m.segmentId.length>128||typeof m.text!=="string"||m.text.length>65536||typeof m.final!=="boolean")return{applied:!1};let f=this.host.readDraft();if(f.chatJid!==l.chatJid||f.revision!==l.revision||f.text!==l.text)return{applied:!1};let w=l.segments.find((j)=>j.id===m.segmentId);if(w?.final)return{applied:w.text===m.text&&m.final};let S=l.segments.map((j)=>({...j})),k=S.findIndex((j)=>j.id===m.segmentId),C={id:m.segmentId,text:m.text,final:m.final};if(k<0){if(S.length>=256)return{applied:!1};S.push(C)}else S[k]=C;let P=S.map((j)=>j.text).join("");if(P.length>131072)return{applied:!1};let M=f.text.slice(0,l.start)+P+f.text.slice(l.end);if(!this.host.writeDraft(M,f.revision))return{applied:!1};let T=this.host.readDraft();if(T.chatJid!==l.chatJid||T.text!==M)return{applied:!1};return l.segments=S,l.end=l.start+P.length,l.text=M,l.revision=T.revision,{applied:!0}}draftChanged(l,m){let f=this.current;if(!f||f.controller.signal.aborted)return;if(l.chatJid!==f.chatJid||m.chatJid!==f.chatJid||l.revision!==f.revision||l.text!==f.text){this.cancel();return}let w=0;while(w<l.text.length&&w<m.text.length&&l.text[w]===m.text[w])w++;let S=0;while(S<l.text.length-w&&S<m.text.length-w&&l.text.at(-1-S)===m.text.at(-1-S))S++;let k=l.text.length-S,C=m.text.length-l.text.length;if(k<=f.start&&w<f.start)f.start+=C,f.end+=C;else if(w<f.end||f.start===f.end&&w===f.start){this.cancel();return}f.text=m.text,f.revision=m.revision}finish(){let l=this.current;if(!l)return Promise.resolve({status:"cancelled"});if(!l.finishing)this.host.state("finishing"),l.finishing=(async()=>{try{let m=await this.bounded(l.starting,l.controller.signal),f=await this.bounded(Promise.resolve().then(()=>m.finish()),l.controller.signal);if(l.error)throw Error("Dictation provider failed.");if(this.current!==l||l.controller.signal.aborted)return{status:"cancelled"};if(f.status!=="finished")return this.cancel(),{status:"cancelled"};return l.controller.abort(),this.current=void 0,this.host.state("idle"),f}catch{if(l.controller.signal.aborted&&!l.error)return{status:"cancelled"};if(this.current===l)l.error="Dictation could not finish. Draft preserved; send again explicitly.",this.cancel(),this.host.state("error",l.error);throw Error("Dictation finish failed.")}})();return l.finishing}cancel(){let l=this.current;if(!l)return Promise.resolve();if(l.controller.abort(),!l.cancelling)l.cancelling=(async()=>{try{await(await l.starting).cancel()}catch{l.error??="Dictation cleanup failed."}finally{if(this.current===l)if(this.current=void 0,l.error)this.host.state("error",l.error);else this.host.state("idle")}})();return l.cancelling}submit(l){if(this.pendingSubmit)return this.pendingSubmit;let m=this.current;return this.pendingSubmit=(async()=>{if(m){if((await this.finish()).status!=="finished")return!1}return await l(),!0})().finally(()=>{this.pendingSubmit=void 0}),this.pendingSubmit}bounded(l,m){return new Promise((f,w)=>{let S,k=()=>{clearTimeout(S),w(Error("Dictation cancelled."))};if(m.aborted){w(Error("Dictation cancelled."));return}m.addEventListener("abort",k,{once:!0}),S=setTimeout(()=>{m.removeEventListener("abort",k),w(Error("Dictation deadline exceeded."))},this.timeoutMs),l.then((C)=>{clearTimeout(S),m.removeEventListener("abort",k),f(C)},(C)=>{clearTimeout(S),m.removeEventListener("abort",k),w(C)})})}}function sc(l){let m=0,f=l.read(),w=!1,S=0,C=new Ki({readDraft:()=>(P(),{...l.read(),revision:m}),writeDraft:(j,N)=>{if(P(),w||m!==N)return!1;return l.write(j),m++,f={...l.read(),text:j},!0},state:l.state});function P(){let j=l.read();if(j.text!==f.text||j.chatJid!==f.chatJid){S++;let N={...f,revision:m};m++,f=j,C.draftChanged(N,{...j,revision:m})}}let M=Cn()?.provider,T=fo(()=>{let j=Cn()?.provider;if(j!==M){if(S++,C.active)C.cancel();if(j)l.providerSelected?.()}M=j});return{get selected(){return Cn()?.provider},get active(){return C.active},draftChanged:P,async toggle(){P();let j=Cn()?.provider;if(!j)return!1;if(C.active)await C.finish();else await C.start(j);return!0},submit(j){P();let N=S,F=l.read().chatJid,U=Cn()?.provider;return C.submit(async()=>{if(P(),w||S!==N||l.read().chatJid!==F||Cn()?.provider!==U)return;await j()})},async dispose(){w=!0,T(),await C.cancel()},cancel:()=>(S++,C.cancel())}}var Ui="piclaw:statusbar-compose-slot";function Yi(){if(typeof document>"u")return null;return document.querySelector(".workbench-statusbar-compose")}function Fn(){if(typeof window>"u")return;window.dispatchEvent(new CustomEvent("piclaw:statusbar-compose-slot"))}function mo(l){return String(l||"").toLowerCase().replace(/^@/,"").replace(/\s+/g," ").trim()}function Yp(l,m){let f=mo(l),w=mo(m);if(!w)return!1;return f.startsWith(w)||f.includes(w)}function Dt(l){if(!l)return!1;if(l.defaultPrevented||l.repeat)return!1;if(l.isComposing)return!1;if(l.ctrlKey||l.metaKey||l.altKey)return!1;return typeof l.key==="string"&&l.key.length===1&&/\S/.test(l.key)}function ac(l,m,f=Date.now(),w=700){let S=l&&typeof l==="object"?l:{value:"",updatedAt:0},k=String(m||"").trim().toLowerCase();if(!k)return{value:"",updatedAt:f};return{value:!S.value||!Number.isFinite(S.updatedAt)||f-S.updatedAt>w?k:`${S.value}${k}`,updatedAt:f}}function Vp(l,m){let f=Math.max(0,Number(l)||0);if(f<=0)return[];let S=((Number.isInteger(m)?m:0)%f+f)%f,k=[];for(let C=0;C<f;C+=1)k.push((S+C)%f);return k}function Jp(l,m,f=0,w=(S)=>S){let S=mo(m);if(!S)return-1;let k=Array.isArray(l)?l:[],C=Vp(k.length,f),P=k.map((M)=>mo(w(M)));for(let M of C)if(P[M].startsWith(S))return M;for(let M of C)if(P[M].includes(S))return M;return-1}function cc(l,m,f=-1,w=(S)=>S){let S=Array.isArray(l)?l:[];if(f>=0&&f<S.length){let k=w(S[f]);if(Yp(k,m))return f}return Jp(S,m,0,w)}class Vi{publish;generation=0;constructor(l){this.publish=l}begin(l){let m=++this.generation;return this.publish("sending"),m}acknowledged(l){this.finished(l)}finished(l){if(l===this.generation)this.publish(null)}failed(l){this.finished(l)}reset(){this.generation++,this.publish(null)}}function go(l){return String(l||"").trim().toLowerCase()}function Ji(l){let m=String(l||"").match(/^@([a-zA-Z0-9_-]*)$/);if(!m)return null;return go(m[1]||"")}function Qp(l){let m=new Set,f=[];for(let w of Array.isArray(l)?l:[]){let S=go(w?.agent_name);if(!S||m.has(S))continue;m.add(S),f.push(w)}return f}function lc(l,m,f={}){let w=Ji(m);if(w==null)return[];let S=typeof f?.currentChatJid==="string"?f.currentChatJid:null;return Qp(l).filter((k)=>{if(S&&k?.chat_jid===S)return!1;return go(k?.agent_name).startsWith(w)})}function Qi(l){let m=go(l);return m?`@${m} `:""}var Xp={streaming:"Streaming",working:"Working",compacting:"Compacting",retrying:"Retrying",bash_running:"Running shell"};function kr(l){if(!l?.is_active)return"";let m=String(l.activity_status||"").trim();return Xp[m]||"Working"}function te(l,m=220){let f=String(l??"").replace(/\r\n?/g,`
`).replace(/!\[[^\]]*\]\([^)]*\)/g,"").replace(/\[([^\]]+)\]\([^)]*\)/g,"$1").replace(/```+/g,"").replace(/`([^`]+)`/g,"$1").replace(/^#{1,6}\s+/gm,"").replace(/^>\s?/gm,"").replace(/^\s*[-*+]\s+/gm,"").replace(/[*_~]{1,3}/g,"").replace(/\s+/g," ").trim();if(f.length<=m)return f;return`${f.slice(0,Math.max(0,m-1)).trimEnd()}…`}function pc(l){if(!l)return null;if(typeof l==="string")try{return pc(JSON.parse(l))}catch{return null}if(typeof l!=="object"||Array.isArray(l))return null;let m=l,f=m.arguments??m.input??m.params??m.parameters??m.args??m.payload;return f&&typeof f==="object"&&!Array.isArray(f)?f:m}function Zp(l){let m=te(l?.title,220);if(m)return m;let f=te(l?.tool_name??l?.toolName,220);if(!f)return"";let w=pc(l?.tool_args??l?.toolArgs);if(!w)return f;let k=[w.command,Array.isArray(w.commands)?w.commands.filter((C)=>typeof C==="string").join(" && "):"",w.path??w.filePath??w.target,Array.isArray(w.paths)?w.paths.filter((C)=>typeof C==="string").join(", "):"",w.fileName??w.filename??w.file,w.url,w.query].map((C)=>typeof C==="string"?te(C,120):"").filter(Boolean).sort((C,P)=>P.length-C.length)[0];return k?`${f}: ${k}`:f}function uc(l){return/^(done|failed|cancelled|canceled|aborted)$/i.test(String(l?.status??l?.tool_status??l?.toolStatus??"").trim())}function ef(l){if(Array.isArray(l?.active_tools))return l.active_tools.findLast((m)=>m&&!uc(m))??null;return!l?.last_activity&&(l?.type==="tool_call"||l?.type==="tool_status")&&!uc(l)?l:null}function tf(l){if(!l)return null;let m=te(l.status??l.tool_status??l.toolStatus,120),f=m&&!/^(?:working|running|pending|starting)(?:\.{3}|…)?$/i.test(m)?m:"",w=[Zp(l),f].filter(Boolean).join(" — ");return w?{kind:"tool",label:"Tool",text:te(w)}:null}function nf(l,m){if(!l||["done","error","idle","context_usage"].includes(l.type)||l.state==="idle")return"";switch(l.phase){case"retry":return"Retrying";case"compaction":return"Compacting";case"drafting":return"Writing";case"thinking":return"Thinking";case"waiting":return"Waiting"}if(l.intent_key==="compaction"||l.type==="compaction")return"Compacting";if(l.type==="retry")return"Retrying";if(l.type==="bash")return"Running shell";if(m)return"Running tool";if(l.type==="thinking")return"Thinking";if(l.type==="draft")return"Writing";if(l.type==="waiting")return"Waiting";return"Working"}function dc(l,m){let f=te(typeof m==="string"?m:m?.text);return f?{kind:l,label:l==="thinking"?"Thinking":"Draft",text:f}:null}function On(l,m=null){if(!l||l.status!=="active")return{activity:"",preview:null,retained:null};let f=ef(l.data),w=l.data?nf(l.data,f):"Working";if(!w)return{activity:"",preview:null,retained:null};let S=l.data?.turn_id??l.data?.turnId,k=typeof S==="string"?S.trim():"",C=k&&m?.turnId===k?m:null,P=dc("draft",l.draft)||dc("thinking",l.thought),M=P&&k?{...P,turnId:k}:C,T=w==="Running tool"?tf(f):null;return{activity:w,preview:T||P||M,retained:M}}function ho(l){let m=typeof l==="string"?Date.parse(l):NaN;return Number.isFinite(m)?m:-1/0}function nt(l,m){let f=ho(l.last_activity_at),w=ho(m.last_activity_at);if(f!==w)return w-f;let S=ho(l.archived_at),k=ho(m.archived_at);return S===k?0:k-S}function Ar(l,m=Date.now()){let f=Date.parse(String(l??""));if(!Number.isFinite(f))return"";let w=Math.max(0,Math.round((m-f)/1000));if(w<60)return"now";let S=Math.round(w/60);if(S<60)return`${S}m`;let k=Math.round(S/60);if(k<24)return`${k}h`;let C=Math.round(k/24);if(C<7)return`${C}d`;return new Date(f).toLocaleDateString(void 0,{month:"short",day:"numeric"})}function Lt(l){let m=Number(l?.context_percent??l?.contextPercent??l?.context_usage?.percent);if(Number.isFinite(m)&&m>=0)return Math.min(100,m);let f=Number(l?.context_tokens),w=Number(l?.context_window);if(Number.isFinite(f)&&Number.isFinite(w)&&w>0&&f>=0)return Math.min(100,f/w*100);return null}function Cr(l){return Boolean(l?.ctrlKey||l?.metaKey||l?.button===1)}var rf={current:"Current",pinned:"Pinned",active:"Active",tree:"This session tree",other:"Other sessions",archived:"Archived"};function ue(l){return typeof l==="string"?l.trim():""}function Xi(l){if(l==null)return null;let m=Number(l);return Number.isFinite(m)&&m>=0?m:null}function fc(l){if(l>=1e6){let m=l/1e6;return`${Number.isInteger(m)?m.toFixed(0):m.toFixed(1)}M`}if(l>=1000)return`${Math.round(l/1000)}K`;return String(Math.round(l))}function mc(l){let m=ue(l?.model)||ue(l?.model_label),f=Xi(l?.context_tokens??l?.contextTokens??l?.context_usage?.tokens),w=Xi(l?.context_window??l?.contextWindow??l?.context_usage?.contextWindow),S=Xi(l?.context_percent??l?.contextPercent??l?.context_usage?.percent),k=S==null?null:Math.min(100,S),C=f!=null&&w!=null&&w>0?`${fc(f)} / ${fc(w)}${k==null?"":` (${Math.round(k)}% context)`}`:k==null?"":`${Math.round(k)}% context`;return[m,C].filter(Boolean).join(" · ")}function of(l){let m=Boolean(l?.archived_at),f=Boolean(l?.is_active)&&!m;return[ue(l?.agent_name)?`@${ue(l.agent_name)}`:"",ue(l?.agent_name),ue(l?.chat_jid),ue(l?.root_chat_jid),ue(l?.model),ue(l?.model_label),ue(l?.provider),m?"archived":f?"active":"idle",ue(l?.parent_branch_id),ue(l?.branch_id)].filter(Boolean).join(" ").toLocaleLowerCase()}function gc(l,m){let f=ue(m).toLocaleLowerCase().split(/\s+/).filter(Boolean);if(f.length===0)return!0;let w=of(l);return f.every((S)=>w.includes(S))}function sf(l,m){if(!gc(l,m))return 4;let f=ue(l?.agent_name).toLocaleLowerCase(),w=ue(m).toLocaleLowerCase().split(/\s+/).map((S)=>S.replace(/^@/,"")).filter(Boolean);if(!f||w.length===0)return 3;if(w.some((S)=>f===S))return 0;if(w.some((S)=>f.startsWith(S)))return 1;if(w.some((S)=>f.includes(S)))return 2;return 3}function hc(l,m){let f=0,w=Number.POSITIVE_INFINITY;for(let S=0;S<l.length;S+=1){let k=sf(l[S],m);if(k>=w)continue;if(f=S,w=k,k===0)break}return f}function bc(l,m){let f=ue(m);if(!f)return-1;return l.findIndex((w)=>ue(w?.chat_jid)===f)}function Oe(l,m){let f=ue(m).toLocaleLowerCase();if(!f)return l;let w=new Set(l.filter((k)=>gc(k,f)).map((k)=>ue(k.chat_jid))),S=new Map(l.map((k)=>[ue(k.branch_id),k]).filter(([k])=>Boolean(k)));for(let k of l){if(!w.has(ue(k.chat_jid)))continue;let C=ue(k.parent_branch_id);while(C){let P=S.get(C);if(!P)break;w.add(ue(P.chat_jid)),C=ue(P.parent_branch_id)}}return l.filter((k)=>w.has(ue(k.chat_jid)))}function Be(l,m,f=[]){let w=ue(m),S=l.find((M)=>ue(M.chat_jid)===w),k=ue(S?.root_chat_jid)||w,C=new Set(Array.from(f,ue).filter(Boolean)),P=new Map([["current",[]],["pinned",[]],["active",[]],["tree",[]],["other",[]],["archived",[]]]);for(let M of l){let T=ue(M.chat_jid),N=Boolean(M.archived_at)?"archived":T===w?"current":Boolean(M.is_active)?"active":C.has(T)?"pinned":(ue(M.root_chat_jid)||T)===k?"tree":"other";P.get(N).push(M)}return["current","active","pinned","tree","other","archived"].map((M)=>({key:M,label:rf[M],items:P.get(M).sort(nt)})).filter((M)=>M.items.length>0)}function yc(l,m,f,w=8){if(m<=0)return 0;let S=Math.max(0,Math.min(l,m-1));if(f==="Home")return 0;if(f==="End")return m-1;if(f==="ArrowDown")return(S+1)%m;if(f==="ArrowUp")return(S-1+m)%m;if(f==="PageDown")return Math.min(m-1,S+w);if(f==="PageUp")return Math.max(0,S-w);return S}function wc(l={}){if(l.searchMode)return!1;return Boolean(l.showSessionSwitcherButton)}function vc(l,m,f={}){if(!l||l.isComposing)return!1;if(!wc(f))return!1;if(l.ctrlKey||l.metaKey||l.altKey)return!1;if(l.key!=="@")return!1;return String(m||"")===""}function Zi(l,m={}){if(!wc(m))return!1;return String(l||"")==="@"}function ne(l){let m=es(l);return m?`@${m}`:""}function es(l){return String(l||"").trim().toLowerCase().replace(/[^a-z0-9_-]+/g,"-").replace(/^-+|-+$/g,"").replace(/-{2,}/g,"-")}function Ft(l,m=""){let f=String(l||""),w=es(f),S=es(m);if(!f.trim())return{normalized:w,handle:"",canSubmit:!1,kind:"error",message:"Enter a branch handle."};if(!w)return{normalized:w,handle:"",canSubmit:!1,kind:"error",message:"Handle must contain at least one letter or number."};let k=`@${w}`;if(w===S)return{normalized:w,handle:k,canSubmit:!1,kind:"info",message:`Already using ${k}.`};if(w!==f.trim())return{normalized:w,handle:k,canSubmit:!0,kind:"info",message:`Will save as ${k}. Letters, numbers, - and _ are allowed; leading @ is optional.`};return{normalized:w,handle:k,canSubmit:!0,kind:"success",message:`Saving as ${k}.`}}function rt(l,m={}){let f=[],w=typeof m.currentChatJid==="string"?m.currentChatJid.trim():"",S=typeof l?.chat_jid==="string"?l.chat_jid.trim():"";if(w&&S===w)f.push("current");if(l?.archived_at)f.push("archived");else{if(l?.is_compacting||l?.activity_status==="compacting")f.push("compacting");if(l?.is_active)f.push("active")}return f}function Sc(l){let m=ne(l?.agent_name)||String(l?.chat_jid||"").trim(),f=typeof l?.chat_jid==="string"&&l.chat_jid.trim()?l.chat_jid.trim():"unknown-chat";return`${m} — ${f}`}function Ot(l,m={}){let f=rt(l,m);return f.length>0?`${Sc(l)} • ${f.join(" • ")}`:Sc(l)}function Tr(l,m,f){let w=ne(l),S=ne(m),k=String(f||"").trim();if(w&&S&&w!==S)return`Restored archived ${w} as ${S} because ${w} is already in use.`;if(S)return`Restored ${S}.`;if(w)return`Restored ${w}.`;return`Restored ${k||"branch"}.`}function Bt({steerQueued:l=!1,pulsing:m=!1}={}){let f=["turn-dot"];if(l)f.push("turn-dot-queued");if(m)f.push("turn-dot-pulsing");return f.join(" ")}function ts({pulsing:l=!1}={}){let m=["compose-inline-status-dot"];if(l)m.push("compose-inline-status-dot-pulsing");return m.join(" ")}function ot(l,{isLastActivity:m=!1,pendingRequest:f=!1}={}){if(f)return"dot";if(m)return"none";if(l?.type==="error")return"none";let w=typeof l?.type==="string"?l.type:"";if(Boolean(typeof l?.tool_name==="string"&&l.tool_name.trim()||l?.tool_args))return"spinner";if(l?.type==="intent")return"dot";if(w==="tool_call"||w==="tool_status"||w==="thinking"||w==="waiting")return"spinner";return"dot"}function $r(l,m={}){return ot(l,m)==="dot"}var $c=350;function af(l){return String(l||"Connecting").replace(/[-_]+/g," ").replace(/^./,(m)=>m.toUpperCase())}function cf(l,m={}){let f=typeof l==="string"&&l.trim()?l.trim():"connecting";if(f==="connected")return{show:!1,statusClass:"connected",label:"Connected",title:"Connection: Connected"};if(f!=="disconnected"){let P=af(f);return{show:!0,statusClass:f,label:P,title:`Connection: ${P}`}}let w=Number.isFinite(Number(m?.delayMs))?Math.max(0,Number(m.delayMs)):$c,S=Number.isFinite(Number(m?.nowMs))?Number(m.nowMs):Date.now(),k=Number.isFinite(Number(m?.disconnectedAtMs))?Number(m.disconnectedAtMs):S;return S-k>=w?{show:!0,statusClass:"disconnected",label:"Reconnecting",title:"Reconnecting"}:{show:!1,statusClass:"connecting",label:"Connecting",title:"Connecting"}}function kc(l,m={}){let f=Number.isFinite(Number(m?.delayMs))?Math.max(0,Number(m.delayMs)):$c,[w,S]=t(null),[k,C]=t(()=>Date.now());return o(()=>{if(l==="disconnected"){let P=Date.now();S((M)=>M??P),C(P);return}S(null),C(Date.now())},[l]),o(()=>{if(l!=="disconnected"||w===null)return;let P=f-(Date.now()-w);if(P<=0)return;let M=0,T=0,j=setTimeout(()=>{if(typeof requestAnimationFrame!=="function"){C(Date.now());return}M=requestAnimationFrame(()=>{T=requestAnimationFrame(()=>{C(Date.now())})})},P);return()=>{if(clearTimeout(j),M)cancelAnimationFrame(M);if(T)cancelAnimationFrame(T)}},[l,w,f]),i(()=>cf(l,{delayMs:f,disconnectedAtMs:w,nowMs:k}),[l,f,w,k])}function x({prefix:l="file",label:m,title:f,onRemove:w,onClick:S,removeTitle:k="Remove",icon:C="file"}){let P=`${l}-file-pill`,M=`${l}-file-name`,T=`${l}-file-remove`,j=C==="message"?e`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
      </svg>`:C==="folder"?e`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
        </svg>`:e`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
        </svg>`;return e`
    <span class=${P} title=${f||m} onClick=${S}>
      ${j}
      <span class=${M}>${m}</span>
      ${w&&e`
        <button
          class=${T}
          onClick=${(N)=>{N.preventDefault(),N.stopPropagation(),w()}}
          title=${k}
          type="button"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
      `}
    </span>
  `}async function ns(l,m,f,w){if(typeof l!=="function")return!1;try{let S=await l(m);if(!S)return!1;return f(S),w?.(S),!0}catch(S){return!1}}var lf=0;function xc(l,m){return`compose-model-option-${l}-${encodeURIComponent(m)}`}function uf(l){let m=[],f=re(l.contextWindow);if(f)m.push(f);if(l.reasoning)m.push("reasoning");return m.push(...l.variants.filter((w)=>w!=="stable").slice(0,2)),m}function _c({anchor:l=null,entries:m,loading:f=!1,switching:w=!1,onSelect:S,onTogglePin:k,onClose:C,onCompact:P,onOpenSettings:M,thinkingLevel:T=null,thinkingLevels:j=[],onSelectThinking:N,rootRef:F}){let[U,q]=t(""),[V,Y]=t(null),W=n(null),X=n(new Map),H=n(null);if(H.current==null)H.current=++lf;let ce=`compose-model-search-${H.current}`,xe=`compose-model-results-${H.current}`,de=i(()=>Ir(m,{query:U}),[m,U]),Ne=i(()=>de.renderedEntries,[de]);o(()=>{W.current?.focus()},[]),o(()=>{if(Ne.some((Te)=>Te.key===V))return;let B=Ne.find((Te)=>Te.current);Y(B?.key??Ne[0]?.key??null)},[V,Ne]),o(()=>{X.current.get(V)?.scrollIntoView?.({block:"nearest"})},[V]);let Wt=r((B)=>{if(!B||w)return;S(B)},[S,w]),cn=r((B)=>{if(B.isComposing)return;let Te={ArrowDown:"next",ArrowUp:"previous",Home:"first",End:"last",PageDown:"page-next",PageUp:"page-previous"};if(B.key==="Escape"){B.preventDefault(),C();return}if(B.target!==W.current)return;if(B.key==="Enter"){let Ct=de.renderedEntries.find((ze)=>ze.key===V);if(Ct)if(B.preventDefault(),B.altKey)k?.(Ct);else Wt(Ct);return}let Kt=Te[B.key];if(!Kt||(B.key==="Home"||B.key==="End")&&!B.ctrlKey&&!B.metaKey)return;B.preventDefault(),Y(Rr(de.renderedEntries,V,Kt))},[V,Wt,C,k,de.renderedEntries]),pr=(B)=>{let Te=B.current,Kt=B.key===V,Ct=uf(B);return e`
            <button
                id=${xc(H.current,B.key)}
                key=${B.key}
                type="button"
                role="option"
                aria-label=${`${B.displayName}, ${B.pinned?"pinned":"not pinned"}. Alt+Enter to ${B.pinned?"unpin":"pin"}.`}
                aria-keyshortcuts="Alt+Enter"
                aria-selected=${Te?"true":"false"}
                tabIndex=${-1}
                class=${`compose-model-catalogue-option${Te?" selected":""}${Kt?" focused":""}`}
                ref=${(ze)=>ze?X.current.set(B.key,ze):X.current.delete(B.key)}
                onMouseDown=${(ze)=>ze.preventDefault()}
                onMouseEnter=${()=>Y(B.key)}
                onClick=${()=>Wt(B)}
            >
                <span
                    class=${`compose-model-catalogue-pin${B.pinned?" pinned":""}`}
                    aria-hidden="true"
                    title=${B.pinned?"Unpin model":"Pin model"}
                    onClick=${(ze)=>{ze.preventDefault(),ze.stopPropagation(),Y(B.key),k?.(B)}}
                >${B.pinned?"★":"☆"}</span>
                <span class="compose-model-catalogue-option-content">
                    <span class="compose-model-catalogue-option-primary">
                        <span class="compose-model-catalogue-option-name">${B.displayName}</span>
                        ${ye(B.pricing)&&e`<span class="compose-model-catalogue-option-price">${ye(B.pricing)}</span>`}
                    </span>
                    ${B.displayName!==B.key&&e`<span class="compose-model-catalogue-option-key">${B.key}</span>`}
                    ${Ct.length>0&&e`
                        <span class="compose-model-catalogue-option-badges">
                            ${Ct.map((ze)=>e`<span class="compose-model-catalogue-badge" key=${ze}>${ze}</span>`)}
                        </span>
                    `}

                </span>
            </button>
        `};return e`
        <div
            class=${`compose-model-popup compose-model-catalogue${l?" is-statusbar-anchored":""}`}
            style=${l?`--model-popup-left: ${l.left}px; --model-popup-bottom: ${l.bottom}px`:void 0}
            data-compose-model-catalogue="true"
            ref=${F}
            onKeyDown=${cn}
        >
            <div class="compose-model-catalogue-header">
                <label class="compose-model-catalogue-search-label" for=${ce}>Search models</label>
                <div class="compose-model-catalogue-search-row">
                    <input
                        id=${ce}
                        ref=${W}
                        class="compose-model-catalogue-search"
                        type="search"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded="true"
                        aria-controls=${xe}
                        aria-activedescendant=${V?xc(H.current,V):void 0}
                        placeholder="Search models…"
                        value=${U}
                        onInput=${(B)=>q(B.currentTarget.value)}
                    />
                    ${U&&e`<button type="button" class="compose-model-catalogue-clear" onClick=${()=>q("")} aria-label="Clear model search">×</button>`}
                </div>
                <div class="compose-model-catalogue-summary" aria-live="polite">
                    <span>${de.totalMatches} ${de.totalMatches===1?"model":"models"}</span>
                    ${f&&e`<span>Refreshing…</span>`}
                </div>
            </div>
            <div id=${xe} class="compose-model-popup-menu compose-model-catalogue-results" role="listbox" aria-label="Models">
                ${de.sections.map((B)=>e`
                    <section class=${`compose-model-catalogue-section ${`compose-model-catalogue-section--${B.key}`}`} key=${B.key} role="presentation">
                        <div class="compose-model-catalogue-section-heading" role="presentation">
                            <span>${B.label}</span><span>${B.totalCount}</span>
                        </div>
                        ${B.entries.map(pr)}
                        ${B.groups.map((Te)=>e`
                            <div class="compose-model-catalogue-group" key=${Te.key} role="group" aria-label=${Te.label}>
                                <div class="compose-model-catalogue-group-heading" role="presentation">
                                    <span>${Te.label}</span><span>${Te.totalCount}</span>
                                </div>
                                ${Te.entries.map(pr)}
                            </div>
                        `)}
                    </section>
                `)}
                ${de.totalMatches===0&&e`
                    <div class="compose-model-popup-empty">
                        ${f?"Loading models…":U?`No models match “${U}”.`:"No models available."}
                    </div>
                `}
                ${de.hiddenCount>0&&e`<div class="compose-model-catalogue-limit-note">Showing ${de.renderedEntries.length} of ${de.totalMatches}; refine your search to see more.</div>`}
            </div>
            <div class="compose-model-catalogue-footer">
                <div class="compose-model-catalogue-footer-start">
                    ${j.length>0&&e`
                        <label class="compose-model-catalogue-thinking">
                            <span>Thinking</span>
                            <select
                                aria-label="Thinking level"
                                value=${T||j[0]?.id||""}
                                disabled=${w||typeof N!=="function"}
                                onChange=${(B)=>N?.(B.currentTarget.value)}
                            >
                                ${j.map((B)=>e`<option key=${B.id} value=${B.id}>${B.label}</option>`)}
                            </select>
                        </label>
                    `}
                    ${P&&e`<button type="button" class="compose-model-popup-btn" onClick=${P}>Compact context</button>`}
                </div>
                ${M&&e`<button type="button" class="compose-model-popup-btn primary" onClick=${M}>Open Models settings</button>`}
            </div>
        </div>
    `}function df(l={}){let m=l.navigator??(typeof navigator<"u"?navigator:null);if(!m)return!1;let f=String(m.userAgent||"");if(/iPad|iPhone/.test(f))return!0;return m.platform==="MacIntel"&&Number(m.maxTouchPoints||0)>1}function pf(l={}){let m=l.window??(typeof window<"u"?window:null);if(!m)return null;return m.SpeechRecognition||m.webkitSpeechRecognition||null}function rs(l={}){let m=l.window??(typeof window<"u"?window:null),f=typeof l.secureContext==="boolean"?l.secureContext:Boolean(m?.isSecureContext),w=b(l),S=df(l),k=pf(l);if(!f)return{mode:"unavailable",showButton:!1,canStart:!1,reason:"secure-context-required",title:"Voice input requires HTTPS",detail:"Native browser speech input needs a secure context (HTTPS or localhost).",recognitionCtor:null,ios:S,standalone:w,secureContext:f};if(S&&w)return{mode:"fallback",showButton:!0,canStart:!1,reason:"ios-standalone-fallback",title:"Use keyboard dictation",detail:"Speech input is intentionally downgraded in iPhone/iPad standalone web apps because browser-native recognition is not reliable there. Focus the compose box and use the keyboard dictation mic instead.",recognitionCtor:k,ios:S,standalone:w,secureContext:f};if(!k){if(S)return{mode:"fallback",showButton:!0,canStart:!1,reason:"ios-keyboard-dictation",title:"Use keyboard dictation",detail:"This browser does not expose native in-page speech recognition here. Focus the compose box and use the keyboard dictation mic instead.",recognitionCtor:null,ios:S,standalone:w,secureContext:f};return{mode:"unavailable",showButton:!1,canStart:!1,reason:"unsupported",title:"Voice input unavailable",detail:"This browser does not expose native speech recognition in this context.",recognitionCtor:null,ios:S,standalone:w,secureContext:f}}return{mode:"native",showButton:!0,canStart:!0,reason:"supported",title:"Start voice input",detail:S?"Browser-native speech input is available here, but Safari/WebKit reliability may still vary.":"Browser-native speech input is available.",recognitionCtor:k,ios:S,standalone:w,secureContext:f}}function Ec(l,m="",f=""){let w=String(l||""),S=String(m||"").trim(),k=String(f||"").trim(),C=[S,k].filter(Boolean).join(" ").trim();if(!C)return w;if(!w)return C;let P=/[\s\n]$/.test(w)?"":" ";return`${w}${P}${C}`}function Cc(l,m=0){let f="",w="",S=l&&typeof l.length==="number"?l:[];for(let k=Math.max(0,m);k<S.length;k+=1){let C=S[k];if(!C||!C[0])continue;let P=String(C[0].transcript||"").trim();if(!P)continue;if(C.isFinal)f=`${f} ${P}`.trim();else w=`${w} ${P}`.trim()}return{finalText:f,interimText:w}}function os(l,m=null){let f=String(l||"").trim().toLowerCase();switch(f){case"not-allowed":case"service-not-allowed":return m?.ios?"Microphone or speech-recognition permission was denied. On iPhone/iPad, using keyboard dictation may be more reliable.":"Microphone or speech-recognition permission was denied by the browser.";case"no-speech":return"No speech was detected. Try again and speak after the listening indicator appears.";case"audio-capture":return"The browser could not access a microphone for speech recognition.";case"network":return"The browser speech-recognition service reported a network or service failure.";case"aborted":return"Voice input was stopped.";default:return f?`Voice input failed (${f}).`:"Voice input failed."}}var ff=[{name:"/model",description:"Select model or list available models"},{name:"/cycle-model",description:"Cycle to the next available model"},{name:"/thinking",description:"Show or set thinking/effort level"},{name:"/effort",description:"Show or set thinking/effort level (alias for /thinking)"},{name:"/cycle-thinking",description:"Cycle thinking level"},{name:"/theme",description:"Set UI theme (no name to show available themes)"},{name:"/tint",description:"Tint default light/dark UI (usage: /tint #hex or /tint off)"},{name:"/btw",description:"Open a side conversation panel without interrupting the main chat"},{name:"/state",description:"Show current session state"},{name:"/stats",description:"Show session token and cost stats"},{name:"/context",description:"Show context window usage"},{name:"/quota",description:"Show cached provider quota / rate-limit usage"},{name:"/last",description:"Show last assistant response"},{name:"/compact",description:"Manually compact the session"},{name:"/auto-compact",description:"Toggle auto-compaction"},{name:"/auto-retry",description:"Toggle auto-retry"},{name:"/abort",description:"Abort the current response"},{name:"/abort-retry",description:"Abort retry backoff"},{name:"/abort-bash",description:"Abort running bash command"},{name:"/shell",description:"Run a shell command and return output"},{name:"/bash",description:"Run a shell command and add output to context"},{name:"/queue",description:"Queue a follow-up message (one-at-a-time)"},{name:"/queue-all",description:"Queue a follow-up message (batch all)"},{name:"/steer",description:"Steer the current response"},{name:"/steering-mode",description:"Set steering mode (all|one)"},{name:"/followup-mode",description:"Set follow-up mode (all|one)"},{name:"/session-name",description:"Set or show the session name"},{name:"/new-session",description:"Start a new session"},{name:"/switch-session",description:"Switch to a session file"},{name:"/session-rotate",description:"Rotate the current persisted session into an archived file"},{name:"/rollup",description:"Merge the current branch chat back into its parent chat"},{name:"/clone",description:"Duplicate the current active branch into a new session"},{name:"/fork",description:"Fork from a previous message"},{name:"/forks",description:"List forkable messages"},{name:"/tree",description:"List the session tree"},{name:"/label",description:"Set or clear a label on a tree entry"},{name:"/labels",description:"List labeled entries"},{name:"/agent-name",description:"Set or show the agent display name"},{name:"/agent-avatar",description:"Set or show the agent avatar URL"},{name:"/user-name",description:"Set or show your display name"},{name:"/user-avatar",description:"Set or show your avatar URL"},{name:"/user-github",description:"Set name/avatar from GitHub profile"},{name:"/export-html",description:"Export session to HTML"},{name:"/passkey",description:"Manage passkeys (enrol/list/delete)"},{name:"/totp",description:"Show a TOTP enrolment QR code"},{name:"/qr",description:"Generate a QR code for text or URL"},{name:"/search",description:"Search notes and skills in the workspace"},{name:"/dream",description:"Run Dream memory maintenance over recent days (default 7)"},{name:"/tasks",description:"List scheduled tasks"},{name:"/scheduled",description:"List scheduled tasks"},{name:"/pair",description:"Manage remote peer connections (/pair request <url> | /pair list)"},{name:"/ask",description:"Send a prompt to a paired remote instance (/ask <instance_id|fingerprint> <prompt>)"},{name:"/restart",description:"Restart the agent and stop subprocesses"},{name:"/exit",description:"Exit the current piclaw process immediately (Supervisor will restart it)"},{name:"/login",description:"Login to an AI model provider (OAuth or API key)"},{name:"/logout",description:"Logout from an AI model provider"},{name:"/settings",description:"Open the settings pane"},{name:"/help",description:"Open keyboard shortcuts help"},{name:"/commands",description:"List available commands"},{name:"/skill:",description:"Run a workspace skill (e.g. /skill:visual-artifact-generator, /skill:web-search)"}],Rc="piclaw_compose_history",is="piclaw_compose_height",mf=50,Ac=70,Pc=300,Lc=520;function jc(){if(typeof window>"u")return Ac;return window.innerWidth>=1024?Ac:mf}function gf(){if(typeof window>"u")return Pc;return Math.min(Math.floor(window.innerHeight*0.4),Pc)}function hf(){if(typeof window>"u")return Lc;return Math.min(Math.floor(window.innerHeight*0.5),Lc)}function ss(l){let m=jc(),f=Math.max(m,hf());return Math.min(Math.max(Math.round(Number(l)||m),m),f)}function bf(l=null,m=is){let f=l?.getItem?.(m)??p(m);if(!f)return null;let w=parseInt(f,10);return Number.isFinite(w)?ss(w):null}function yf(l,m,f=!1){if(f)return{shouldApply:!1,nextToken:m,text:""};if(!l||typeof l!=="object")return{shouldApply:!1,nextToken:m,text:""};let w=typeof l.token==="string"?l.token:"",S=typeof l.text==="string"?l.text:"";if(!w||w===m||!S.trim())return{shouldApply:!1,nextToken:m,text:""};return{shouldApply:!0,nextToken:w,text:S}}function wf(l="web:default"){let m=typeof l==="string"&&l.trim()?l.trim():"web:default";if(m==="web:default")return Rc;return`${Rc}:${encodeURIComponent(m)}`}function me(l,m=null,f=null){let w=new Set,S=f instanceof Set?f:new Set(Array.isArray(f)?f:[]),k=[];for(let C of Array.isArray(l)?l:[]){let P=typeof C?.chat_jid==="string"?C.chat_jid.trim():"";if(!P||w.has(P)||S.has(P))continue;if(!(typeof C?.agent_name==="string"?C.agent_name.trim():""))continue;w.add(P),k.push(C)}return k.sort((C,P)=>{let M=Boolean(C?.archived_at),T=Boolean(P?.archived_at);if(M!==T)return M?1:-1;let j=String(C?.agent_name||"").trim(),N=String(P?.agent_name||"").trim(),F=j.localeCompare(N,void 0,{sensitivity:"base"});if(F!==0)return F;let U=String(C?.chat_jid||"").trim(),q=String(P?.chat_jid||"").trim();return U.localeCompare(q,void 0,{sensitivity:"base"})}),k}function vf(l){return Boolean(l?.is_active&&!l?.archived_at)}function Sf(l,m=null){let f=Array.isArray(l)?l:[],w=typeof m==="string"?m.trim():"";if(w){let k=f.findIndex((C)=>{if(C?.disabled)return!1;if(C?.type!=="session")return!1;return(typeof C?.chat?.chat_jid==="string"?C.chat.chat_jid.trim():"")===w});if(k>=0)return k}let S=f.findIndex((k)=>!k?.disabled);return S>=0?S:0}function Tc(l,m){let f=typeof m?.command?.message==="string"?m.command.message.trim():"";if(!m?.ui_only||!f)return null;let w=typeof l==="string"?l.trim():"";if(!w.startsWith("/"))return null;let S=w.split(/\s+/).filter(Boolean),k=S[0]?.toLowerCase()||"";if(!(S.length>1)&&(k==="/thinking"||k==="/effort"))return f;return null}function $f(l,m,f=!1){if(l)return{mode:"queue",className:"icon-btn send-btn queue-mode",title:"Queue follow-up (Enter)",ariaLabel:"Queue follow-up message",disabled:!m};return{mode:"send",className:"icon-btn send-btn",title:"Send (Enter)",ariaLabel:"Send message",disabled:!m}}function Mc(l,m,f={}){if(!l||f.searchMode)return!1;if(!(l.key===" "||l.key==="Spacebar"||l.code==="Space"))return!1;if(l.ctrlKey||l.metaKey||l.altKey||l.repeat)return!1;if(!f.speechButtonVisible||f.speechButtonActive)return!1;if(!f.canStartSpeech)return!1;return String(m||"").trim().length===0}function kf(l,m){if(!m||!l)return!1;return l.key===" "||l.key==="Spacebar"||l.code==="Space"}function xf(l,m=!1){if(!l)return null;if(m)return{mode:"compacting",className:"icon-btn send-btn abort-mode compacting-mode",title:"Compacting context — Stop response",ariaLabel:"Compacting context — Stop response",disabled:!1};return{mode:"abort",className:"icon-btn send-btn abort-mode",title:"Stop response",ariaLabel:"Stop response",disabled:!1}}function _f(l){return l==="abort"||l==="compacting"}function Ef(l,m=0){if(l?.visible===!1)return{visible:!1,title:"",indicatorText:null,animateDot:!1,animateSpinner:!1};let f=typeof l?.message==="string"&&l.message.trim()?l.message.trim():null,w=l?.indicator&&typeof l.indicator==="object"?l.indicator:null;if(!f&&!w)return{visible:!1,title:"",indicatorText:null,animateDot:!1,animateSpinner:!1};if(w?.mode==="hidden")return{visible:Boolean(f),title:f||"Thinking…",indicatorText:null,animateDot:!1,animateSpinner:!1};if(w?.mode==="custom"&&Array.isArray(w.frames)&&w.frames.length>0){let S=w.frames,k=Number.isFinite(m)&&m>=0?Math.floor(m)%S.length:0;return{visible:!0,title:f||"Thinking…",indicatorText:S[k],animateDot:!1,animateSpinner:!1}}return{visible:!0,title:f||"Thinking…",indicatorText:null,animateDot:!1,animateSpinner:!0}}function Cf({usage:l,onCompact:m,compactionLabel:f="",compactionTitle:w=""}){let S=Number.isFinite(l.percent)?Math.min(100,Math.max(0,l.percent)):null,k=Number.isFinite(l.tokens)&&l.tokens>=0?l.tokens:null,C=Number.isFinite(l.contextWindow)&&l.contextWindow>0?l.contextWindow:null,P=typeof m==="function",M=P?"Compact context":"Context usage",T=S==null?"unavailable":`${S.toFixed(0)}%`,j=`Context: ${vo(k)} / ${vo(C)} tokens (${T})`,N=typeof f==="string"?f.trim():"",F=typeof w==="string"?w.trim():"",U=N?`${j}
${F||"Smart compaction"} · ${N}`:`${j}
${M}`,q=9,V=2*Math.PI*9,Y=(S??0)/100*V,W=S==null?"var(--text-secondary)":S>90?"var(--context-red, #ef4444)":S>75?"var(--context-amber, #f59e0b)":"var(--context-green, #22c55e)";return e`
        <button
            class=${`compose-context-pie icon-btn${N?" is-compacting":""}`}
            type="button"
            title=${U}
            aria-label=${U}
            disabled=${!P}
            onClick=${(X)=>{if(X.preventDefault(),X.stopPropagation(),P)m()}}
        >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r=${9}
                    fill="none"
                    stroke="var(--context-track, rgba(128,128,128,0.2))"
                    stroke-width="2.5" />
                <circle cx="12" cy="12" r=${9}
                    fill="none"
                    stroke=${W}
                    stroke-width="2.5"
                    stroke-dasharray=${`${Y} ${V}`}
                    stroke-linecap="round"
                    transform="rotate(-90 12 12)" />
            </svg>
            ${N&&e`<span class="compose-context-pie-timer">${N}</span>`}
        </button>
    `}function vo(l){if(l==null)return"?";if(l>=1e6)return(l/1e6).toFixed(1)+"M";if(l>=1000)return(l/1000).toFixed(0)+"K";return String(l)}function xt(l){if(l==null)return null;let m=Number(l);return Number.isFinite(m)?m:null}function Rf(l){if(!l||typeof l!=="object")return null;let m=xt(l.cacheHitRate);if(m!=null)return m;let f=xt(l.inputTokens)??0,w=xt(l.cacheReadTokens)??0,S=xt(l.cacheWriteTokens)??0,k=f+w+S;if(l.cacheReadReported===!1||k<=0)return null;if(w<=0&&l.cacheReadReported!==!0)return null;return w/k*100}function Af(l){let m=xt(l);if(m==null)return null;return`${Math.max(0,Math.min(100,m)).toFixed(1)}%`}function Wn(l,m){let f=xt(m);return f!=null?`${l} ${vo(f)}`:null}function yo(l,m="USD"){let f=xt(l);if(f==null||f<0)return null;let w=f.toFixed(f>=0.01?2:4);return m==="USD"?`$${w}`:m?`${m} ${w}`:`${w} (currency unknown)`}function Pf(l){if(l?.provider!=="openrouter"||l?.availability!=="available")return null;return[`Key spend: ${yo(l.key_usage_usd)||"unavailable"}`,`Key limit: ${l.key_limit_configured===!0?yo(l.key_limit_usd)||"unavailable":l.key_limit_unlimited?"not configured (unlimited)":"unavailable"}`,`Key remaining: ${yo(l.key_limit_remaining_usd)||"unavailable"}`].join(" • ")}function Lf(l,m=null){let f=l&&typeof l==="object"?l.cacheUsage:null;if(!f||typeof f!=="object")return null;let w=f.latest&&typeof f.latest==="object"?f.latest:null;if(!w)return null;let S=typeof w.provider==="string"&&w.provider.trim()?w.provider.trim():null,k=typeof w.model==="string"&&w.model.trim()?w.model.trim():null,C=k?!S||k.startsWith(`${S}/`)?k:`${S}/${k}`:S,P=typeof w.responseModel==="string"&&w.responseModel.trim()?w.responseModel.trim():null,M=as(m,C),T=Boolean(m&&C&&!M),j=Rf(w),N=Af(j),F=N?`CH${N}`:"CH—",U=xt(w.totalTokens),q=yo(w.costTotal,w.costProvenance==="provider_reported"?w.providerCostCurrency??null:"USD"),V=typeof w.costProvenance==="string"?w.costProvenance:null,Y=V==="provider_reported"?q:V==="catalogue_estimate"&&q?`~${q}`:null,W=T?"Prev":"Last",X=[Wn("in",w.inputTokens),Wn("out",w.outputTokens),Wn("reason",w.reasoningTokens),Wn("cache-r",w.cacheReadTokens),Wn("cache-w",w.cacheWriteTokens),Wn("total",w.totalTokens)].filter(Boolean).join(", "),H=V==="provider_reported"&&q?`Provider-reported cost: ${q}`:V==="catalogue_estimate"&&q?`Catalogue cost estimate: ~${q}`:"Cost unavailable",ce=N?`Prompt cache hit: ${N}`:w.cacheReadReported===!1?"Prompt cache telemetry unavailable":"Prompt cache hit unavailable",xe=[`${T?"Previous":"Latest"} run${C?`: ${C}`:""}`,P&&P!==w.model?`Response model: ${P}`:null,X||null,ce,H].filter(Boolean);return{label:[T?W:null,U==null?null:vo(U),F,Y].filter(Boolean).join(" • "),title:xe.join(" • "),cacheHitRate:j,costTotal:xt(w.costTotal),costProvenance:V,requestedModel:C,responseModel:P,isPreviousModel:T}}function Tf(l){if(!l||typeof l!=="object")return"Price unknown";let m=[["in",l.input_per_million??l.inputPerMillion],["out",l.output_per_million??l.outputPerMillion],["cache-r",l.cache_read_per_million??l.cacheReadPerMillion],["cache-w",l.cache_write_per_million??l.cacheWritePerMillion]].map(([f,w])=>{let S=xt(w);if(S==null||S<0)return null;return`${f} $${S.toFixed(S>=1?2:4).replace(/0+$/,"").replace(/\.$/,"")}`}).filter(Boolean);return m.length>0?`${m.join(" / ")} per 1M`:"Price unknown"}function bo(l,m){let f=g(m);return L(l,{...he(f)})}function Mf(l){let m=Array.isArray(l?.model_options)&&l.model_options.length>0;return L(l).map((f)=>({label:f.key,provider:f.provider,id:f.id,name:f.displayName===f.key?null:f.displayName,contextWindow:f.contextWindow,pricing:f.pricing,reasoning:m?f.reasoning:null,...f.current?{current:!0}:{}}))}function Df(l,m){let f=typeof l==="string"?l.trim():"";if(f)return{showPicker:!0,label:f,hasAvailableModels:!0};let w=Mf(m).length>0||Number(m?.available_model_count)>0;return{showPicker:w,label:w?"Select model":"",hasAvailableModels:w}}function wo(l){return(typeof l==="string"?l.trim():"")||null}function So(l){return wo(l)?.toLowerCase()??null}function Ic(l,m){let f=So(l),w=So(m);if(!f||!w)return!1;return f===w||f.endsWith(`/${w}`)||w.endsWith(`/${f}`)}function as(l,m){let f=So(l),w=So(m);if(!f||!w)return!1;return f.includes("/")&&w.includes("/")?f===w:Ic(f,w)}function jf(l,m){let f=m&&typeof m==="object"?m:{},w=wo(f.latest_response_model??f.response_model??f.responseModel??f.routed_model??f.routedModel);if(!w)return null;let S=wo(f.latest_requested_model??f.requested_model??f.requestedModel??f.current??f.model??l);if(S&&Ic(w,S))return null;let k=wo(l??f.current??f.model);if(k&&S&&!as(k,S))return null;return{label:`Routed: ${w}`,title:S?`Requested model: ${S} • Routed model: ${w}`:`Routed model: ${w}`,requestedModel:S,responseModel:w}}function If(l){if(!l)return l;let m=l.replace(/\r\n/g,`
`).replace(/\r/g,`
`);if(!m.includes(" @ ")||!m.includes(`:
`))return l;let f=m.split(`
`),w=[],S=0,k=!1;while(S<f.length){let P=f[S].trim();if(!P){S+=1;continue}if(P==="Messages:"||P.startsWith("Channel:")||P.startsWith("Chat:")){k=!0,S+=1;continue}if(/^[^\n]+\s@\s[^\n]+:$/.test(P)){k=!0,S+=1;let M=[];while(S<f.length){let T=f[S],j=T.trim();if(/^[^\n]+\s@\s[^\n]+:$/.test(j))break;if(j.startsWith("Channel:")||j.startsWith("Chat:")||j==="Messages:")break;M.push(T.startsWith("  ")?T.slice(2):T),S+=1}if(M.length>0)w.push(M.join(`
`).trim());continue}return l}return k&&w.length>0?w.filter(Boolean).join(`

`):l}function Nc(l){let m=String(l||"").trim(),f=m.match(/^`([^`]+)`$/);return(f?f[1]:m).trim()}function Nf(l){if(!l)return{content:l,fileRefs:[]};let f=l.replace(/\r\n/g,`
`).replace(/\r/g,`
`).split(`
`),w=-1;for(let T=0;T<f.length;T+=1)if(f[T].trim()==="Files:"&&f[T+1]&&/^\s*-\s+/.test(f[T+1])){w=T;break}if(w===-1)return{content:l,fileRefs:[]};let S=[],k=w+1;for(;k<f.length;k+=1){let T=f[k];if(/^\s*-\s+/.test(T)){let j=Nc(T.replace(/^\s*-\s+/,"").trim());if(j)S.push(j)}else if(!T.trim())break;else break}if(S.length===0)return{content:l,fileRefs:[]};let C=f.slice(0,w),P=f.slice(k);return{content:[...C,...P].join(`
`).replace(/\n{3,}/g,`

`).trim(),fileRefs:S}}function Ff(l){if(!l)return{content:l,folderRefs:[]};let f=l.replace(/\r\n/g,`
`).replace(/\r/g,`
`).split(`
`),w=-1;for(let T=0;T<f.length;T+=1)if(f[T].trim()==="Folders:"&&f[T+1]&&/^\s*-\s+/.test(f[T+1])){w=T;break}if(w===-1)return{content:l,folderRefs:[]};let S=[],k=w+1;for(;k<f.length;k+=1){let T=f[k];if(/^\s*-\s+/.test(T)){let j=Nc(T.replace(/^\s*-\s+/,"").trim());if(j)S.push(j)}else if(!T.trim())break;else break}if(S.length===0)return{content:l,folderRefs:[]};let C=f.slice(0,w),P=f.slice(k);return{content:[...C,...P].join(`
`).replace(/\n{3,}/g,`

`).trim(),folderRefs:S}}function Bf(l){if(!l)return{content:l,messageRefs:[]};let f=l.replace(/\r\n/g,`
`).replace(/\r/g,`
`).split(`
`),w=-1;for(let T=0;T<f.length;T+=1)if(f[T].trim()==="Referenced messages:"&&f[T+1]&&/^\s*-\s+/.test(f[T+1])){w=T;break}if(w===-1)return{content:l,messageRefs:[]};let S=[],k=w+1;for(;k<f.length;k+=1){let T=f[k];if(/^\s*-\s+/.test(T)){let j=T.replace(/^\s*-\s+/,"").trim().match(/^message:(\S+)$/i);if(j)S.push(j[1])}else if(!T.trim())break;else break}if(S.length===0)return{content:l,messageRefs:[]};let C=f.slice(0,w),P=f.slice(k);return{content:[...C,...P].join(`
`).replace(/\n{3,}/g,`

`).trim(),messageRefs:S}}function Of(l){if(!l)return{content:l,attachmentRefs:[]};let f=l.replace(/\r\n/g,`
`).replace(/\r/g,`
`).split(`
`),w=-1;for(let T=0;T<f.length;T+=1)if(f[T].trim()==="Attachments:"&&f[T+1]&&/^\s*-\s+/.test(f[T+1])){w=T;break}if(w===-1)return{content:l,attachmentRefs:[]};let S=[],k=w+1;for(;k<f.length;k+=1){let T=f[k];if(/^\s*-\s+/.test(T)){let j=T.replace(/^\s*-\s+/,"").trim(),N=j.match(/^attachment:(\d+)(?:\s*\((.+)\))?$/i);if(N)S.push({id:N[1],label:(N[2]||"").trim()||`attachment:${N[1]}`,raw:j})}else if(!T.trim())break;else break}if(S.length===0)return{content:l,attachmentRefs:[]};let C=f.slice(0,w),P=f.slice(k);return{content:[...C,...P].join(`
`).replace(/\n{3,}/g,`

`).trim(),attachmentRefs:S}}function Fc(l){let m=If(l||""),f=Nf(m||""),w=Ff(f.content||""),S=Bf(w.content||""),k=Of(S.content||"");return{text:k.content||"",fileRefs:f.fileRefs,folderRefs:w.folderRefs,messageRefs:S.messageRefs,attachmentRefs:k.attachmentRefs}}function Hf(l){let m=Fc(l),f=m.attachmentRefs.length>0?`Attachments:
${m.attachmentRefs.map((S)=>`- ${S.raw}`).join(`
`)}`:"";return{content:[String(m.text||"").trim(),f].filter(Boolean).join(`

`).trim(),fileRefs:[...m.fileRefs],folderRefs:[...m.folderRefs],messageRefs:[...m.messageRefs],attachmentRefs:[...m.attachmentRefs]}}async function zf(l){let{queuedItem:m,buildDraft:f=Hf,onRemoveQueuedFollowup:w,setSubmitError:S,setSubmitNotice:k,setMediaFiles:C,onSetFileRefs:P,onSetFolderRefs:M,onSetMessageRefs:T,setContent:j,textareaRef:N,resizeTextarea:F=()=>{},scheduleRaf:U=(H)=>requestAnimationFrame(H),isCurrent:q=()=>!0,canRestoreDraft:V=()=>!0,logger:Y=console}=l||{};if(!m||!q()||typeof w!=="function")return!1;let W=f(m?.content||"");try{if(await w(m)!==!0)return!1}catch(H){return Y?.warn?.("[compose-box] Failed to remove returned queued follow-up.",H),!1}if(!q())return!1;if(!V())return k?.("Queued message removed; existing draft preserved."),!1;let X=W.content;return Y?.info?.("[compose-box] Returning queued item to editor",{text:X?.slice(0,80),fileRefs:W.fileRefs?.length,folderRefs:W.folderRefs?.length,messageRefs:W.messageRefs?.length}),S?.(null),k?.(null),C?.([]),P?.(W.fileRefs),M?.(W.folderRefs),T?.(W.messageRefs),j?.(X),U(()=>{let H=N?.current;if(!q()||!H)return;if(H.value=X,typeof H.dispatchEvent==="function")H.dispatchEvent(new Event("input",{bubbles:!0}));F();let ce=X.length;H.selectionStart=ce,H.selectionEnd=ce,H.focus()}),!0}function qf({items:l=[],onInjectQueuedFollowup:m,onRemoveQueuedFollowup:f,onMoveQueuedFollowup:w,onReturnQueuedFollowup:S,onOpenFilePill:k}){let{t:C}=s(),P=n(new Set),[M,T]=t(()=>new Set),j=async(N)=>{let F=N.row_id;if(P.current.has(F)||!m)return;P.current.add(F),T(new Set(P.current));try{await m(N)}finally{P.current.delete(F),T(new Set(P.current))}};if(!Array.isArray(l)||l.length===0)return null;return e`
        <div class="compose-queue-stack">
            ${l.map((N,F)=>{let U=typeof N?.content==="string"?Mt(N.content):"",q=Fc(U);if(!q.text.trim()&&q.fileRefs.length===0&&q.folderRefs.length===0&&q.messageRefs.length===0&&q.attachmentRefs.length===0)return null;let V=N?.mode==="steer",Y=M.has(N.row_id),W=!Y&&F>0&&l[F-1]?.mode==="steer"===V,X=!Y&&F<l.length-1&&l[F+1]?.mode==="steer"===V,H=!0;return e`
                    <div class=${`compose-queue-stack-item${V?" is-steering":""}`} data-testid="queue-item" data-queue-mode=${V?"steer":"followUp"} role="listitem">
                        <div class="compose-queue-stack-content" title=${U}>
                            ${V&&e`<div class="compose-queue-stack-mode">${C("compose.queueSteering")}</div>`}
                            ${q.text.trim()&&e`<div class="compose-queue-stack-text">${q.text}</div>`}
                            ${(q.messageRefs.length>0||q.fileRefs.length>0||q.folderRefs.length>0||q.attachmentRefs.length>0)&&e`
                                <div class="compose-queue-stack-refs">
                                    ${q.messageRefs.map((ce)=>e`
                                        <${x}
                                            key=${"queue-msg-"+ce}
                                            prefix="compose"
                                            label=${"msg:"+ce}
                                            title=${"Message reference: "+ce}
                                            icon="message"
                                        />
                                    `)}
                                    ${q.fileRefs.map((ce)=>{let xe=ce.split("/").pop()||ce;return e`
                                            <${x}
                                                key=${"queue-file-"+ce}
                                                prefix="compose"
                                                label=${xe}
                                                title=${ce}
                                                onClick=${()=>k?.(ce)}
                                            />
                                        `})}
                                    ${q.folderRefs.map((ce)=>{let xe=ce.split("/").pop()||ce;return e`
                                            <${x}
                                                key=${"queue-folder-"+ce}
                                                prefix="compose"
                                                label=${xe}
                                                title=${ce}
                                                icon="folder"
                                                onClick=${()=>k?.(ce)}
                                            />
                                        `})}
                                    ${q.attachmentRefs.map((ce)=>e`
                                        <${x}
                                            key=${"queue-attachment-"+ce.id}
                                            prefix="compose"
                                            label=${ce.label}
                                            title=${ce.raw}
                                        />
                                    `)}
                                </div>
                            `}
                        </div>
                        <div class="compose-queue-stack-actions" role="group" aria-label=${C("compose.queueControls")}>
                            ${l.length>1&&e`
                                <button
                                    class="compose-queue-stack-move-btn"
                                    data-action="move-up"
                                    type="button"
                                    title=${C("compose.moveUp")}
                                    aria-label=${C("compose.moveUpQueue")}
                                    disabled=${!W}
                                    onClick=${()=>W&&w?.(F,F-1)}
                                >
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                        <polyline points="18 15 12 9 6 15"></polyline>
                                    </svg>
                                </button>
                                <button
                                    class="compose-queue-stack-move-btn"
                                    data-action="move-down"
                                    type="button"
                                    title=${C("compose.moveDown")}
                                    aria-label=${C("compose.moveDownQueue")}
                                    disabled=${!X}
                                    onClick=${()=>X&&w?.(F,F+1)}
                                >
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                        <polyline points="6 9 12 15 18 9"></polyline>
                                    </svg>
                                </button>
                            `}
                            ${H&&e`
                                <button
                                    class="compose-queue-stack-move-btn queue-edit"
                                    data-action="edit"
                                    type="button"
                                    title=${C("compose.editInCompose")}
                                    aria-label=${C("compose.returnToEditor")}
                                    disabled=${Y}
                                    onClick=${(ce)=>{ce.stopPropagation(),S?.(N)}}
                                >
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                    </svg>
                                </button>
                            `}
                            ${!V&&e`<button
                                class="compose-queue-stack-steer-btn"
                                type="button"
                                title=${C("compose.injectSteer")}
                                aria-label=${C("compose.injectSteer")}
                                aria-busy=${Y?"true":void 0}
                                disabled=${Y}
                                onClick=${()=>void j(N)}
                            >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M4 20h12a2 2 0 0 0 2-2V8" />
                                    <polyline points="14 12 18 8 22 12" />
                                </svg>
                                <span>${C(Y?"compose.requestingSteer":"compose.steer")}</span>
                            </button>`}
                            <button
                                class="compose-queue-stack-close-btn queue-remove"
                                data-action="remove"
                                type="button"
                                title=${C("compose.cancelQueued")}
                                aria-label=${C("compose.cancelQueued")}
                                disabled=${Y}
                                onClick=${()=>f?.(N)}
                            >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                    <line x1="18" y1="6" x2="6" y2="18" />
                                    <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                            </button>
                        </div>
                    </div>
                `})}
        </div>
    `}var Dc=Object.freeze([]);function it({onPost:l,onFocus:m,searchMode:f,searchScope:w="current",onSearch:S,onSearchScopeChange:k,onEnterSearch:C,onExitSearch:P,fileRefs:M=[],onRemoveFileRef:T,onClearFileRefs:j,folderRefs:N=[],onRemoveFolderRef:F,onClearFolderRefs:U,messageRefs:q=[],onRemoveMessageRef:V,onClearMessageRefs:Y,activeModel:W=null,agentModelsPayload:X=null,modelUsage:H=null,thinkingLevel:ce=null,supportsThinking:xe=!1,contextUsage:de=null,onContextCompact:Ne,notificationsEnabled:Wt=!1,notificationPermission:cn="default",onToggleNotifications:pr,onModelChange:B,onModelStateChange:Te,activeEditorPath:Kt=null,onAttachEditorFile:Ct,onOpenFilePill:ze,followupQueueItems:Bc=[],onInjectQueuedFollowup:Oc,onRemoveQueuedFollowup:$o,onMoveQueuedFollowup:Hc,onSubmitIntercept:zc,onMessageResponse:cs,isAgentActive:Kn=!1,activeChatAgents:pt=Dc,currentChatJid:oe="web:default",connectionStatus:qc="connected",stateAccessFailed:Gc=!1,onSetFileRefs:ko,onSetFolderRefs:xo,onSetMessageRefs:_o,onSubmitError:Eo,onSwitchChat:Co,onRenameSession:Ro,isRenameSessionInProgress:ls=!1,onCreateSession:Ao,onCreateRootSession:Po,onDeleteSession:ln,onPurgeArchivedSession:Lo,onRestoreSession:To,showQueueStack:Wc=!0,statusNotice:At=null,extensionWorkingState:fr=null,prefillRequest:us=null,draftValue:An=void 0,services:Mo=null,capabilities:Do=null,storageNamespace:mr="",preferenceRuntime:ds=void 0,onContentChange:Kc,onSubmissionStateChange:ps,disabled:jo=!1,onJumpToLatest:Io,timelineAway:Uc=!1,timelineHasNew:fs=!1,inputId:Yc,sendButtonId:Vc}){let[we,ft]=t(()=>typeof An==="string"?An:""),{t:le}=s(),un=Mo&&typeof Mo==="object"?Mo:{},et=Do&&typeof Do==="object"?Do:{},No=un.sendAgentMessage??E,Fo=un.getAgentModels??se,Jc=un.uploadMedia??Hr,Qc=un.fetchCommands??((h)=>fetch(`/agent/commands?chat_jid=${encodeURIComponent(h)}`).then((_)=>_.ok?_.json():null)),Un=un.browserStorage&&typeof un.browserStorage==="object"?un.browserStorage:{getItem:p,setItem:c},Tn=et.persistBrowserState!==!1,Ge=ds===void 0?typeof window<"u"?window:null:ds,Ut=Ge,Bo=et.commands!==!1,Oo=et.mentions!==!1,dn=et.media!==!1,Xc=et.search!==!1,Zc=et.location!==!1,_r=et.speech!==!1,el=et.notifications!==!1,tl=et.modelPicker!==!1,Ho=et.modelSettings!==!1,ms=et.modelCompaction!==!1,nl=et.sessionRollup!==!1,[pn,gs]=t(""),[zo,rl]=t(!1),[qo,ol]=t(!1),[Er,Go]=t("or"),[fn,mn]=t([]),[Tt,Wo]=t(null),[hs,bs]=t(!1),[il,sl]=t(null),Yt=n(null);if(!Yt.current)Yt.current=new Vi(sl);o(()=>{let h=Yt.current;return h.reset(),()=>h.reset()},[oe]);let[al,Pr]=t(!1),[jt,Ve]=t([]),[Lr,Mr]=t(0),[Yn,Je]=t(!1),Ko=n(null),[Vt,at]=t([]),[Uo,Dr]=t(0),[Vn,ct]=t(!1),[Jt,Yo]=t(!1),[We,gn]=t(!1),[$e,Ce]=t(!1),[mt,jr]=t(""),[Jn,ys]=t(()=>K(Ut).pinnedChatJids),[cl,Vo]=t(null),[ll,Jo]=t(null),[ws,vs]=t(()=>new Set),Qo=n(new Set),gt=n(oe),Xo=n(X),vt=n(0),Qn=n(0);gt.current=oe,Xo.current=X;let[ul,jn]=t([]);o(()=>{let h=()=>{let _=g(Ge),R=new Set(_.pinnedKeys);jn((D)=>D.map((I)=>({...I,pinned:R.has(I.key),lastUsedAt:_.recentByKey[I.key]??null})))};if(Ge?.addEventListener?.(ge,h),typeof window<"u"&&Ge===window)window.addEventListener("storage",h);return()=>{if(Ge?.removeEventListener?.(ge,h),typeof window<"u"&&Ge===window)window.removeEventListener("storage",h)}},[X,Ge]),o(()=>{let h=()=>{ys(K(Ut).pinnedChatJids)};if(Ut?.addEventListener?.(_e,h),typeof window<"u"&&Ut===window)window.addEventListener("storage",h);return()=>{if(Ut?.removeEventListener?.(_e,h),typeof window<"u"&&Ut===window)window.removeEventListener("storage",h)}},[Ut]),o(()=>{let h=(_)=>{let R=_?.detail;if(R?.source==="compose")return;if(R?.chatJid&&R.chatJid!==oe)return;let D=R?.payload;if(!D||typeof D!=="object")return;let I=D.model??D.current;if(jn(bo(D,Ge)),Te?.({...D,model:I??null}),I)B?.(I)};return window.addEventListener("piclaw:model-state-changed",h),()=>window.removeEventListener("piclaw:model-state-changed",h)},[oe,Ge,B,Te]),o(()=>{vt.current+=1,Qn.current+=1,Yo(!1)},[oe]);let[dl,pl]=t(null),Ss=n(null),In=n([]),Qt=r((h)=>{let _=h?.key??null;Ss.current=_,pl(_)},[]),[fl,$s]=t(!1),[ks,xs]=t(!1),[,ml]=t(0),_s=n(oe);_s.current=oe;let[Es,He]=t(null),[Cs,Xt]=t(null),[je,gl]=t(()=>_r?rs():{showButton:!1,canStart:!1}),[ht,St]=t({kind:"idle",title:"",detail:""}),[hl,Rs]=t(()=>Date.now()),[bl,As]=t(0),ae=n(null),Zo=mr?`${mr}:${is}`:is,Xn=n(Tn?bf(Un,Zo):null),ei=n(null),ti=n(null),Ps=n(null),Zn=n(null),Nr=n(null),Ls=n([]),zr=n(null),ni=n(null),Zt=n({value:"",updatedAt:0}),[,yl]=t(0);o(()=>fo(()=>yl((h)=>h+1)),[]);let qr=n(null);qr.current={read:()=>({text:ae.current?.value??we,chatJid:oe,selectionStart:ae.current?.selectionStart??we.length,selectionEnd:ae.current?.selectionEnd??we.length}),write:(h)=>{if(ae.current)ae.current.value=h;ft(h)},state:(h)=>St({kind:h==="recording"||h==="finishing"?"listening":h==="loading"?"requesting_permission":h==="error"?"error":"idle",title:h==="error"?"Dictation failed; draft preserved":h==="finishing"?"Finishing dictation":"",detail:""})};let Ie=n(null);if(!Ie.current)Ie.current=sc({read:()=>qr.current.read(),write:(h)=>qr.current.write(h),state:(h,_)=>qr.current.state(h,_),providerSelected:()=>{let h=Ee.current;if(h)Ee.current=null,h.abort?.(),yt()}});o(()=>{Ie.current?.draftChanged()},[we,oe]),o(()=>()=>{Ie.current?.dispose()},[]);let Ee=n(null),Ts=n(""),en=n(""),tn=n(""),Gr=n(""),Wr=n(!1),Nn=n(!1),ri=n(!1),oi=n(!1),ii=n(fn);ii.current=fn;let Kr=n(M),Ur=n(N),Yr=n(q);Kr.current=M,Ur.current=N,Yr.current=q;let er=n(0),Vr=n(!1),Ms=200,tr=Tn?`${mr?`${mr}:`:""}${wf(oe)}`:"",Ds=(h)=>{let _=new Set,R=[];for(let D of h||[]){if(typeof D!=="string")continue;let I=D.trim();if(!I||_.has(I))continue;_.add(I),R.push(I)}return R},js=(h=tr)=>{if(!Tn||!h)return[];let _=Un.getItem?.(h)??null;if(!_)return[];try{let R=JSON.parse(_);if(!Array.isArray(R))return[];return Ds(R)}catch{return[]}},wl=(h,_=tr)=>{if(!Tn||!_)return;Un.setItem?.(_,JSON.stringify(h))},Jr=n(js(tr)),Bn=n(-1),nr=n(""),Is=n("");o(()=>{Jr.current=js(tr),Bn.current=-1,nr.current=""},[tr]),o(()=>{if(typeof An!=="string"||An===we)return;ft(An),requestAnimationFrame(()=>bt())},[An]),o(()=>{Kc?.(we)},[we]),o(()=>{if(!f)return;fetch("/agent/settings-data").then((h)=>h.json()).then((h)=>{if(h?.searchMatchMode)Go(h.searchMatchMode)}).catch(()=>{Go((h)=>h||"or")})},[f]),o(()=>{let h=!1;if(!Bo)return Ko.current=[],()=>{h=!0};return Promise.resolve(Qc(oe||"web:default")).then((R)=>{if(h||!R?.commands)return;Ko.current=R.commands.map((D)=>({name:D.name,description:D.description||""}))}).catch((R)=>{console.debug("[compose] failed to fetch dynamic commands",R)}),()=>{h=!0}},[oe,Bo]),o(()=>{let h=yf(us,Is.current,f);if(!h.shouldApply)return;Is.current=h.nextToken,He(null),ft(h.text),yi(h.text),wi(h.text),requestAnimationFrame(()=>{bt();let _=ae.current;if(!_)return;try{_.focus({preventScroll:!0})}catch{_.focus()}let R=h.text.length;_.setSelectionRange?.(R,R)})},[us,f]),o(()=>{gl(_r?rs():{showButton:!1,canStart:!1})},[_r]);let vl=!jo&&(Ie.current?.active||we.trim()||fn.length>0||M.length>0||N.length>0||q.length>0),Sl=ht.kind!=="idle",$l=ht.kind==="requesting_permission"||ht.kind==="listening",Qr=Ie.current?.selected,si=_r&&!f&&Boolean(Qr||je?.showButton),Xr=ht.kind==="requesting_permission"||ht.kind==="listening",Ns=Xr?"Stop voice input":Qr?"Voice input":je?.title||"Voice input",kl=Zc&&typeof window<"u"&&typeof navigator<"u"&&Boolean(navigator.geolocation)&&Boolean(window.isSecureContext),xl=typeof window<"u"&&typeof Notification<"u",_l=typeof window<"u"?Boolean(window.isSecureContext):!1,El=el&&xl&&_l&&cn!=="denied",Fs=cn==="granted"&&Wt,nn=Q(At),Bs=Pt(At),ai=typeof At?.detail==="string"&&At.detail.trim()?At.detail.trim():"",ci=nn?Le(At,hl):null,Hn=Ef(fr,bl),Nt=fr?.indicator&&typeof fr.indicator==="object"?fr.indicator:null,Cl=Fs?"Disable notifications":"Enable notifications",Rl=fn.length>0||M.length>0||N.length>0||q.length>0,Zr=kc(Gc?qc:"connected"),{label:Al,title:Pl}=Zr,Os=$f(Kn,vl,nn),eo=hs?{...Os,disabled:!0,title:Tt?"Uploading attachments…":"Sending…",ariaLabel:Tt?"Uploading attachments":"Sending message"}:Os,hn=xf(Kn,nn),Hs=i(()=>(Array.isArray(pt)?pt:Dc).filter((h)=>!h?.archived_at),[pt]),Ae=(()=>{for(let h of Array.isArray(pt)?pt:[]){let _=typeof h?.chat_jid==="string"?h.chat_jid.trim():"";if(_&&_===oe)return h}return null})(),Ll=Boolean(Ae&&Ae.chat_jid===(Ae.root_chat_jid||Ae.chat_jid)),Tl=Boolean(Ll&&(Ae?.chat_jid||oe)==="web:default"),Ht=(()=>{let h=typeof Ae?.parent_branch_id==="string"?Ae.parent_branch_id.trim():"",_=typeof Ae?.branch_id==="string"?Ae.branch_id.trim():"";if(!Ae||!h||!_||Ae.archived_at)return null;if((Array.isArray(pt)?pt:[]).filter((I)=>{let Z=typeof I?.parent_branch_id==="string"?I.parent_branch_id.trim():"";return Z&&Z===_}).length>0)return null;return(Array.isArray(pt)?pt:[]).find((I)=>{let Z=typeof I?.branch_id==="string"?I.branch_id.trim():"";return Z&&Z===h&&!I?.archived_at})||null})(),rr=i(()=>me(pt,oe,ws),[pt,oe,ws]),Ml=i(()=>new Set(Jn),[Jn]),li=i(()=>Oe(rr,mt),[rr,mt]),ui=i(()=>Be(li,oe,Jn),[li,oe,Jn]),di=i(()=>ui.flatMap((h)=>h.items),[ui]);Ls.current=rr;let to=rr.length>0,bn=to&&typeof Co==="function",yn=to&&typeof To==="function",no=Boolean(ls||Vr.current),wn=!f&&typeof Ro==="function"&&Ae?.capabilities?.rename!==!1&&!no,vn=!f&&typeof Ao==="function"&&Ae?.capabilities?.fork!==!1,or=!f&&typeof Po==="function",ir=nl&&!f&&!Kn&&!ks&&Boolean(Ht?.chat_jid),Sn=!f&&typeof ln==="function"&&Ae?.capabilities?.archive!==!1&&!Tl,zs=!f&&typeof Lo==="function",$n=!f&&(bn||yn||wn||vn||or||ir||Sn||zs),qs=tl?Df(W,X):{showPicker:!1,label:"",hasAvailableModels:!1},{showPicker:ro,label:zn}=qs,pi=xe&&ce?` (${ce})`:"",Gs=pi.trim()?`${ce}`:"",fi=jf(W,X),sr=Lf(de,W),mi=typeof H?.hint_short==="string"?H.hint_short.trim():"",Ws=L(X).find((h)=>as(h.key,W)),Ks=Tf(Ws?.pricing),Dl=Pf(H),Us=[Gs?{key:"thinking",text:Gs}:null,fi?.label?{key:"routed",text:fi.label}:null,mi?{key:"quota",text:mi}:null,sr?.label?{key:"run",text:sr.label}:null].filter(Boolean),jl=Us.map((h)=>h.text).join(" • "),gi=zn.indexOf("/"),hi=gi>0?zn.slice(0,gi+1):"",Il=hi?zn.slice(gi+1):zn,Nl=[W?`Current model: ${zn}${pi}`:null,fi?.title||null,H?.plan?`Plan: ${H.plan}`:null,mi||null,H?.availability&&H.availability!=="available"?`Usage telemetry: ${H.availability.replaceAll("_"," ")}`:null,H?.stale?`Usage telemetry stale after ${String(H.refresh_failure||"refresh failure").replaceAll("_"," ")}`:null,Dl,Ks?`Catalogue pricing: ${Ks}`:null,sr?.title||null,H?.primary?.reset_description||null,H?.secondary?.reset_description||null].filter(Boolean),Ys=Jt?"Switching model…":Nl.join(" • ")||(ro?"Select a model (tap to open model picker)":`Current model: ${zn}${pi} (tap to open model picker)`),Vs=!f&&(ro||sr||de),[zt,Fl]=t(()=>Yi());o(()=>{if(typeof window>"u")return;let h=()=>Fl(Yi());return window.addEventListener(Ui,h),h(),()=>window.removeEventListener(Ui,h)},[]);let bi=(h)=>{if(!h||typeof h!=="object")return;let _=h.model??h.current;if(typeof Te==="function")Te({...h,model:_??null,thinking_level:h.thinking_level??null,thinking_level_label:h.thinking_level_label??null,supports_thinking:h.supports_thinking,provider_usage:h.provider_usage??null});if(_&&typeof B==="function")B(_);window.dispatchEvent?.(new CustomEvent("piclaw:model-state-changed",{detail:{chatJid:oe,payload:h,source:"compose"}}))},Js=(h,_)=>{let R=ss(_);return h.style.minHeight=`${R}px`,h.style.height=`${R}px`,h.style.overflowY=h.scrollHeight>R?"auto":"hidden",R},bt=(h)=>{let _=h||ae.current;if(!_)return;let R=Xn.current;if(R!=null){Js(_,R);return}_.style.minHeight="",_.style.height="auto";let D=Math.max(jc(),Math.min(_.scrollHeight,gf()));_.style.height=`${D}px`,_.style.overflowY=_.scrollHeight>D?"auto":"hidden"},yi=(h)=>{if(!h.startsWith("/")||h.includes(`
`)){Je(!1),Ve([]);return}let _=h.toLowerCase().split(" ")[0];if(_.length<1){Je(!1),Ve([]);return}let D=(Ko.current||ff).filter((I)=>I.name.startsWith(_)||I.name.replace(/-/g,"").startsWith(_.replace(/-/g,"")));if(D.length>0&&!(D.length===1&&D[0].name===_))ct(!1),at([]),Ve(D),Mr(0),Je(!0);else Je(!1),Ve([])},Qs=(h)=>{let _=we,R=_.indexOf(" "),D=R>=0?_.slice(R):"",I=h.name+D;ft(I),Je(!1),Ve([]),requestAnimationFrame(()=>{let Z=ae.current;if(!Z)return;let ee=I.length;Z.selectionStart=ee,Z.selectionEnd=ee,Z.focus()})},wi=(h)=>{if(Zi(h,{searchMode:f,showSessionSwitcherButton:$n})){ct(!1),at([]);return}if(Ji(h)==null){ct(!1),at([]);return}let _=lc(Hs,h,{currentChatJid:oe});if(_.length>0&&!(_.length===1&&Qi(_[0].agent_name).trim().toLowerCase()===String(h||"").trim().toLowerCase()))Je(!1),Ve([]),at(_),Dr(0),ct(!0);else ct(!1),at([])},Xs=(h)=>{let _=Qi(h?.agent_name);if(!_)return;ft(_),ct(!1),at([]),requestAnimationFrame(()=>{let R=ae.current;if(!R)return;let D=_.length;R.selectionStart=D,R.selectionEnd=D,R.focus()})},vi=()=>{if(f||!bn&&!yn&&!wn&&!vn&&!Sn)return!1;return Zt.current={value:"",updatedAt:0},gn(!1),Je(!1),Ve([]),ct(!1),at([]),jr(""),Ce(!0),!0},Bl=(h)=>{if(h?.preventDefault?.(),h?.stopPropagation?.(),f||!bn&&!yn&&!wn&&!vn&&!Sn)return;if($e){Zt.current={value:"",updatedAt:0},Ce(!1);return}vi()},Zs=(h)=>{let _=typeof h==="string"?h.trim():"";if(Ce(!1),!_||_===oe){requestAnimationFrame(()=>ae.current?.focus());return}Co?.(_)},ea=async(h)=>{let _=typeof h==="string"?h.trim():"";if(Ce(!1),!_||typeof To!=="function"){requestAnimationFrame(()=>ae.current?.focus());return}try{await To(_)}catch(R){console.warn("Failed to restore session:",R),requestAnimationFrame(()=>ae.current?.focus())}},Si=r((h)=>{let _=typeof h==="string"?h.trim():"";if(!_||Qo.current.has(_))return!1;return Qo.current.add(_),vs((R)=>{let D=new Set(R instanceof Set?R:[]);return D.add(_),D}),!0},[]),$i=r((h)=>{let _=typeof h==="string"?h.trim():"";if(!_)return;Qo.current.delete(_),vs((R)=>{let D=new Set(R instanceof Set?R:[]);return D.delete(_),D})},[]),oo=r(async(h,_={})=>{let R=typeof h?.chat_jid==="string"?h.chat_jid.trim():"";if(!R)return;if(_.canPurgeArchived){if(!Si(R))return;Vo(null);let D=!1;try{D=await Lo?.(R,{confirmed:!0})!==!1}catch(I){console.warn("Failed to purge archived session:",I)}if($i(R),D)Ce(!1);return}if(_.canPrune){if(!Si(R))return;Jo(null);let D=!1;try{D=await ln(R,{confirmed:!0})!==!1}catch(I){console.warn("Failed to delete session:",I)}if($i(R),D)Ce(!1)}},[$i,Si,ln,Lo]);o(()=>{if(!$e)return;let h=(_)=>{let R=Nr.current;if(!R)return;let I=_.target?.closest?.("button.compose-model-popup-item-delete.confirming[data-chat-jid]");if(!I||!R.contains(I))return;_.preventDefault?.(),_.stopPropagation?.(),_.stopImmediatePropagation?.();let Z=typeof I.dataset?.chatJid==="string"?I.dataset.chatJid.trim():"";if(!Z)return;let ee=Ls.current.find((ie)=>ie?.chat_jid===Z)||{chat_jid:Z};oo(ee,{canPurgeArchived:I.dataset?.deleteKind==="purge",canPrune:I.dataset?.deleteKind==="prune"})};return document.addEventListener("pointerdown",h,!0),document.addEventListener("mousedown",h,!0),document.addEventListener("touchstart",h,!0),()=>{document.removeEventListener("pointerdown",h,!0),document.removeEventListener("mousedown",h,!0),document.removeEventListener("touchstart",h,!0)}},[oo,$e]);let ut=i(()=>{let h=[];for(let _ of di){let R=Boolean(_?.archived_at),D=typeof _?.agent_name==="string"?_.agent_name.trim():"",I=typeof _?.chat_jid==="string"?_.chat_jid.trim():"";if(!D||!I)continue;h.push({type:"session",key:`session:${I}`,label:`@${D} — ${I}${_?.is_active?" active":""}${R?" archived":""}`,chat:_,disabled:R?!yn||_?.capabilities?.restore===!1:!bn||_?.capabilities?.open===!1})}if(!mt&&vn)h.push({type:"action",key:"action:new",label:"New branch",action:"new",disabled:!1});if(!mt&&or)h.push({type:"action",key:"action:new-root",label:"New root session…",action:"new-root",disabled:!1});if(!mt&&Ht?.chat_jid)h.push({type:"action",key:"action:rollup",label:"Merge current w/ parent",action:"rollup",disabled:!ir});if(!mt&&wn)h.push({type:"action",key:"action:rename",label:"Rename current session",action:"rename",disabled:no});if(!mt&&Sn)h.push({type:"action",key:"action:delete",label:"Delete current session",action:"delete",disabled:!1});return h},[di,mt,yn,bn,vn,or,Ht,ir,wn,Sn,no]);In.current=ut;let $t=Math.max(0,ut.findIndex((h)=>h.key===dl)),ki=r((h)=>{let _=It(h,Ut);ys(_.pinnedChatJids);let R=In.current,D=R.filter((ve)=>ve?.type==="session").map((ve)=>ve.chat),I=Be(D,oe,_.pinnedChatJids).flatMap((ve)=>ve.items),Z=R.filter((ve)=>ve?.type==="session"),ee=R.filter((ve)=>ve?.type!=="session"),ie=new Map(Z.map((ve)=>[ve.chat.chat_jid,ve])),be=I.map((ve)=>ie.get(ve.chat_jid)).filter(Boolean);In.current=[...be,...ee];let Qe=bc(I,h);if(Qe>=0)Qt(be[Qe])},[oe,Qt]),ta=async(h)=>{if(h?.preventDefault)h.preventDefault();if(h?.stopPropagation)h.stopPropagation();if(typeof Ro!=="function"||ls||Vr.current)return;Vr.current=!0,Ce(!1);try{await Ro()}catch(_){console.warn("Failed to rename session:",_)}finally{Vr.current=!1}requestAnimationFrame(()=>ae.current?.focus())},na=async()=>{if(typeof Ao!=="function")return;Ce(!1);try{await Ao()}catch(h){console.warn("Failed to create session:",h)}requestAnimationFrame(()=>ae.current?.focus())},ra=async()=>{if(typeof Po!=="function")return;Ce(!1);let h=typeof window<"u"?window.prompt("New root session handle (for example: ops)"):"",_=String(h||"").trim();if(!_){requestAnimationFrame(()=>ae.current?.focus());return}try{await Po(_)}catch(R){console.warn("Failed to create root session:",R)}requestAnimationFrame(()=>ae.current?.focus())},oa=async()=>{let h=typeof Ht?.chat_jid==="string"?Ht.chat_jid.trim():"";if(!h||ks||Kn)return;Ce(!1),He(null),Xt(null),xs(!0);try{let _=await No("default","/rollup",null,[],null,oe);cs?.(_),l?.(_);let R=_?.command;if(R?.status==="error"){let I=R?.message||"Failed to merge current session with parent.";He(I),Eo?.(I);return}let D=typeof R?.rolled_up_to==="string"&&R.rolled_up_to.trim()?R.rolled_up_to.trim():h;Co?.(D)}catch(_){let R=_?.message||"Failed to merge current session with parent.";He(R),Eo?.(R),console.warn("Failed to merge session with parent:",_)}finally{xs(!1)}requestAnimationFrame(()=>ae.current?.focus())},ia=async()=>{if(typeof ln!=="function")return;Ce(!1);try{await ln(oe)}catch(h){console.warn("Failed to delete session:",h)}requestAnimationFrame(()=>ae.current?.focus())},sa=(h,_,R)=>{let D=ae.current;if(!D||!R)return;let I=h,Z=!1,ee=oe;R.classList.add("dragging"),document.body.style.cursor="row-resize",document.body.style.userSelect="none";let ie=(Ye)=>{if(Math.abs(Ye-_)>4)Z=!0;I=Js(D,h+(_-Ye)),Xn.current=I},be=(Ye)=>{ie(Ye.clientY)},Qe=(Ye)=>{let qt=Ye.touches[0];if(!qt)return;Ye.preventDefault(),ie(qt.clientY)},ve=(Ye)=>{if(R.classList.remove("dragging"),document.body.style.cursor="",document.body.style.userSelect="",Tn)Un.setItem?.(Zo,String(Math.round(I)));if(document.removeEventListener("mousemove",be),document.removeEventListener("mouseup",ve),document.removeEventListener("touchmove",Qe),document.removeEventListener("touchend",ve),document.removeEventListener("touchcancel",ve),!Z&&Ye?.type!=="touchcancel"&&D.isConnected&&_s.current===ee)Io?.()};document.addEventListener("mousemove",be),document.addEventListener("mouseup",ve),document.addEventListener("touchmove",Qe,{passive:!1}),document.addEventListener("touchend",ve),document.addEventListener("touchcancel",ve)},Ol=(h)=>{let _=ae.current;if(!_)return;h.preventDefault(),sa(_.getBoundingClientRect().height,h.clientY,h.currentTarget)},Hl=(h)=>{let _=ae.current,R=h.touches?.[0];if(!_||!R)return;h.preventDefault(),sa(_.getBoundingClientRect().height,R.clientY,h.currentTarget)},rn=(h)=>{if(f)gs(h);else{if(ft(h),Bo)yi(h);else Je(!1),Ve([]);if(Oo)wi(h);else ct(!1),at([])}requestAnimationFrame(()=>bt())},zl=(h)=>{let _=f?pn:we,R=_&&!_.endsWith(`
`)?`
`:"",D=`${_}${R}${h}`.trimStart();rn(D)},xi=r(()=>{requestAnimationFrame(()=>{let h=ae.current;if(!h)return;try{h.focus({preventScroll:!0})}catch{h.focus()}})},[]),yt=r(()=>{St({kind:"idle",title:"",detail:""})},[]),_i=r((h=en.current,_=tn.current)=>{if(f)return;rn(Ec(Ts.current,h,_))},[f]),kt=r(()=>{Wr.current=!0;let h=Ee.current;if(!h){yt();return}try{h.stop()}catch{Ee.current=null,yt()}},[yt]),Ei=r(()=>{if(Ie.current?.selected){Ie.current.toggle().catch(()=>He("Dictation could not finish. Draft preserved."));return}if(He(null),Xt(null),Ee.current){kt();return}if(!je?.showButton)return;if(je.mode==="fallback"){xi(),St({kind:"guidance",title:je.title||"Use keyboard dictation",detail:je.detail||"Use your keyboard dictation mic for voice input here."});return}if(!je?.canStart||!je?.recognitionCtor){St({kind:"error",title:je?.title||"Voice input unavailable",detail:je?.detail||"This browser does not expose native speech recognition in this context."});return}try{let h=new je.recognitionCtor;if(Ee.current=h,Ts.current=String(we||""),en.current="",tn.current="",Gr.current="",Wr.current=!1,h.lang=typeof navigator<"u"&&navigator.language?navigator.language:"en-US",h.interimResults=!0,h.continuous=!1,"maxAlternatives"in h)h.maxAlternatives=1;h.onstart=()=>{if(Ee.current!==h||Ie.current?.selected)return;St({kind:"listening",title:"Listening…",detail:"Speak now. Tap the mic again to stop."})},h.onresult=(_)=>{if(Ee.current!==h||Ie.current?.selected)return;let{finalText:R,interimText:D}=Cc(_?.results,_?.resultIndex||0);if(R)en.current=`${en.current} ${R}`.trim();tn.current=D,_i(),St({kind:"listening",title:"Listening…",detail:D?`Heard: ${D}`:"Speak now. Tap the mic again to stop."})},h.onerror=(_)=>{if(Ee.current!==h||Ie.current?.selected)return;let R=String(_?.error||"").trim();if(Gr.current=R,Ee.current=null,tn.current="",R==="aborted"){yt();return}St({kind:"error",title:"Voice input failed",detail:os(R,je)})},h.onend=()=>{if(Ee.current!==h||Ie.current?.selected)return;let _=Gr.current,R=Wr.current,D=Boolean(en.current.trim()||tn.current.trim());if(Ee.current=null,Wr.current=!1,Gr.current="",tn.current.trim())en.current=`${en.current} ${tn.current}`.trim(),tn.current="";if(D)_i(en.current,"");if(_&&_!=="aborted")return;if(!D&&!R){St({kind:"error",title:"No speech detected",detail:os("no-speech",je)});return}yt()},St({kind:"requesting_permission",title:"Starting voice input…",detail:"Allow microphone access if the browser asks."}),xi(),h.start()}catch(h){Ee.current=null,St({kind:"error",title:"Voice input failed",detail:h?.message||"Could not start native browser speech recognition."})}},[_i,yt,we,xi,je,kt]),aa=async(h,_=null)=>{if(f||Jt)return;let R=oe,D=++vt.current;He(null),Xt(null),Yo(!0);try{let I=await No("default",h,null,[],null,R);if(D!==vt.current||R!==gt.current)return!1;if(I?.error||I?.command===!1||I?.command?.status==="error")throw Error(I?.error||I?.command?.message||"Model switch failed.");let Z=null,ee=await ns(Fo,R,(ie)=>{if(D===vt.current&&R===gt.current)bi(ie)},(ie)=>{if(D!==vt.current||R!==gt.current)return;Z=L(ie).find((be)=>be.current)?.key??O(ie?.current??ie?.model)??null,jn(bo(ie,Ge))});if(D!==vt.current||R!==gt.current)return!1;if(!ee||_&&Z!==_)throw Error("The server did not confirm the model switch.");if(_)Ue(_,new Date().toISOString(),Ge);return Xt(Tc(h,I)),l?.(I),!0}catch(I){return console.error("Failed to switch model:",I),alert("Failed to switch model: "+I.message),!1}finally{if(D===vt.current)Yo(!1)}},ql=(h)=>{if(h.pointerType==="mouse")return;let _=ae.current?.value??(f?pn:we);if(!Mc({key:" ",code:"Space",ctrlKey:h.ctrlKey,metaKey:h.metaKey,altKey:h.altKey},_,{searchMode:f,speechButtonVisible:si,speechButtonActive:Xr,canStartSpeech:Boolean(Qr||je?.canStart&&je?.recognitionCtor)}))return;h.preventDefault(),Nn.current=!0,ri.current=!0,Ei()},Ci=(h)=>{if(!Nn.current)return;if(h?.preventDefault?.(),Nn.current=!1,Ie.current?.selected)Ie.current.toggle().catch(()=>He("Dictation could not finish. Draft preserved."));else if(Ee.current)kt()},Gl=(h)=>{if(ri.current){ri.current=!1,h.preventDefault();return}Ei()},Wl=async(h)=>{let _=typeof h==="string"?h.trim():"";if(!_||Jt)return;await aa(`/thinking ${_}`)},Kl=async(h)=>{let _=typeof h==="string"?h:typeof h?.key==="string"?h.key:typeof h?.label==="string"?h.label:"";if(!_||Jt)return;if(await aa(`/model ${_}`,_))gn(!1),requestAnimationFrame(()=>Zn.current?.focus?.())},Ul=(h)=>{if(!h||h.disabled)return;if(h.type==="session"){let _=h.chat;if(_?.archived_at)ea(_.chat_jid);else Zs(_.chat_jid);return}if(h.type==="action"){if(h.action==="new"){na();return}if(h.action==="new-root"){ra();return}if(h.action==="rollup"){oa();return}if(h.action==="rename"){ta();return}if(h.action==="delete")ia()}},io=r(()=>{gn(!1),requestAnimationFrame(()=>Zn.current?.focus?.())},[]),Yl=(h)=>{h.preventDefault(),h.stopPropagation(),Zt.current={value:"",updatedAt:0},Ce(!1),gn((_)=>{if(!_)jn(bo(X,Ge));return!_})},ca=async()=>{if(f)return;Ne?.(),await kn("/compact",null,{includeMedia:!1,includeFileRefs:!1,includeFolderRefs:!1,includeMessageRefs:!1,clearAfterSubmit:!1,recordHistory:!1})},Vl=(h)=>{if(h==="queue"||h==="steer"||h==="auto")return h;return Kn?"queue":void 0},kn=async(h,_,R={})=>{if(!R.dictationFinished&&Ie.current?.active&&!/^\/abort\s*$/i.test(String(h||""))){let Ze=h==null||h===(ae.current?.value??we);try{await Ie.current.submit(async()=>{await kn(Ze?ae.current?.value??we:h,_,{...R,dictationFinished:!0})})}catch{He("Dictation could not finish. Draft preserved; send again explicitly.")}return}let D=typeof h==="string"?h:we;if(Ho&&/^\/settings\s*$/i.test(D.trim())){ft(""),requestAnimationFrame(()=>bt()),A();return}if(Ho&&/^\/help\s*$/i.test(D.trim())){ft(""),requestAnimationFrame(()=>bt()),A({section:"keyboard"});return}let I=/^\/abort\s*$/i.test(D.trim());if(oi.current&&!I)return;let{includeMedia:Z=!0,includeFileRefs:ee=!0,includeFolderRefs:ie=!0,includeMessageRefs:be=!0,clearAfterSubmit:Qe=!0,recordHistory:ve=!0}=R||{},Ye=typeof h==="string"?h:h&&typeof h?.target?.value==="string"?h.target.value:we,qt=typeof Ye==="string"?Ye:"";if(!qt.trim()&&(Z?fn.length===0:!0)&&(ee?M.length===0:!0)&&(ie?N.length===0:!0)&&(be?q.length===0:!0))return;let cr=!I;if(cr)oi.current=!0,bs(!0),ps?.(!0);if(Ee.current)kt();yt(),Je(!1),Ve([]),ct(!1),at([]),Ce(!1),He(null),Xt(null);let dt=cr?Yt.current.begin(oe):null,lr=Z?[...fn]:[],qn=ee?[...M]:[],xn=ie?[...N]:[],Se=be?[...q]:[],Ke=qt.trim(),Xe=oe,da=vt.current;if(ve&&Ke){let Ze=Jr.current,ke=Ds(Ze.filter((Gt)=>Gt!==Ke));if(ke.push(Ke),ke.length>Ms)ke.splice(0,ke.length-Ms);Jr.current=ke,wl(ke),Bn.current=-1,nr.current=""}let du=()=>{let Ze=(ke,Gt)=>[...new Set([...ke||[],...Gt||[]])];if(Z)mn((ke)=>[...lr.filter((Gt)=>!ke.includes(Gt)),...ke]);if(ee)ko?.(Ze(qn,Kr.current));if(ie)xo?.(Ze(xn,Ur.current));if(be)_o?.(Ze(Se,Yr.current));ft((ke)=>{if(!Ke)return ke;if(!ke.trim())return Ke;if(ke.trim()===Ke)return ke;return`${Ke}

${ke}`}),requestAnimationFrame(()=>bt())};if(Qe)ft(""),mn([]),j?.(),U?.(),Y?.();(async()=>{try{let Ze=await zc?.({content:Ke,submitMode:_,fileRefs:qn,folderRefs:xn,messageRefs:Se,mediaFiles:lr});if(Ze){l?.(Ze);return}let ke=await lt(dn?lr:[],(Re,wt)=>Jc(Re,{onProgress:wt}),{onProgress:Wo}),Gt=ke.filter(({result:Re})=>Re.id).map(({name:Re,result:wt})=>({name:Re,id:wt.id})),pu=ke.filter(({result:Re})=>Re.storage==="workspace").map(({result:Re})=>Re.path),fu=Gt.map(({id:Re})=>Re),pa=[...qn,...pu],mu=pa.length?`Files:
${pa.map((Re)=>`- ${Re}`).join(`
`)}`:"",gu=xn.length?`Folders:
${xn.map((Re)=>`- ${Re}`).join(`
`)}`:"",hu=Se.length?`Referenced messages:
${Se.map((Re)=>`- message:${Re}`).join(`
`)}`:"",bu=Gt.length?`Attachments:
${Gt.map(({id:Re,name:wt},so)=>{let Ai=wt||`attachment-${so+1}`;return`- attachment:${Re} (${Ai})`}).join(`
`)}`:"",yu=[Ke,mu,gu,hu,bu].filter(Boolean).join(`

`);Wo(null);let on=await No("default",yu,null,fu,Vl(_),Xe);Br(on);let fa=Or(on);if(fa&&gt.current===Xe)He(fa);if(cs?.(on),dt!==null)if(on?.command?.status==="error")Yt.current.failed(dt);else Yt.current.acknowledged(dt);if(on?.command&&on.command.status!=="error"){let Re=/^\/(?:model\s+\S+|cycle-model)\s*$/i.test(Ke.trim());await ns(Fo,Xe,(wt)=>{if(da===vt.current&&Xe===gt.current)bi(wt)},(wt)=>{if(da!==vt.current||Xe!==gt.current)return;let so=L(wt).find((Ai)=>Ai.current)?.key??O(wt?.current??wt?.model)??null;if(Re&&so)Ue(so,new Date().toISOString(),Ge)})}Xt(Tc(Ke,on)),l?.(on)}catch(Ze){if(Qe)du();let ke=Ze?.message||"Failed to send message.";if(dt!==null)Yt.current.failed(dt);He(ke),Eo?.(ke),console.error("Failed to post:",Ze)}finally{if(cr){if(dt!==null)Yt.current.finished(dt);Wo(null),bs(!1),oi.current=!1,ps?.(!1)}}})()},Jl=(h)=>Oc?.(h),Ql=r((h)=>{let _=oe,R=ae.current,D=R?.value??we,I=Kr.current,Z=Ur.current,ee=Yr.current,ie=ii.current;return zf({queuedItem:h,onRemoveQueuedFollowup:$o,isCurrent:()=>gt.current===_&&ae.current===R,canRestoreDraft:()=>(ae.current?.value??we)===D&&Kr.current===I&&Ur.current===Z&&Yr.current===ee&&ii.current===ie,setSubmitError:He,setSubmitNotice:Xt,setMediaFiles:mn,onSetFileRefs:ko,onSetFolderRefs:xo,onSetMessageRefs:_o,setContent:ft,textareaRef:ae,resizeTextarea:bt})},[oe,we,$o,ko,xo,_o,bt]),ar=r((h)=>{if(f||!We&&!$e||h?.isComposing)return!1;let _=()=>{h.preventDefault?.(),h.stopPropagation?.()},R=()=>{Zt.current={value:"",updatedAt:0}};if(We&&h.target?.closest?.("[data-compose-model-catalogue]"))return!1;if(h.key==="Escape"){if(_(),R(),We)io();if($e)Ce(!1),jr(""),requestAnimationFrame(()=>zr.current?.querySelector?.("button")?.focus?.());return!0}if(We)return!1;if($e){let D=In.current,I=Math.max(0,D.findIndex((ee)=>ee.key===Ss.current)),Z=Boolean(h.target?.classList?.contains?.("compose-session-search"));if(["ArrowDown","ArrowUp","Home","End","PageDown","PageUp"].includes(h.key)){if(_(),R(),D.length>0){let ee=yc(I,D.length,h.key);Qt(D[ee])}return!0}if(h.key==="Enter"&&h.altKey&&D.length>0){_(),R();let ee=D[I];if(ee?.type==="session"&&!ee.chat?.archived_at)ki(ee.chat.chat_jid);return!0}if((h.key==="Enter"||h.key==="Tab")&&D.length>0)return _(),R(),Ul(D[I]),!0;if(!Z&&Dt(h)&&D.length>0){_();let ee=ac(Zt.current,h.key);Zt.current=ee;let ie=cc(D,ee.value,I,(be)=>be.label);if(ie>=0)Qt(D[ie]);return!0}}return!1},[f,We,$e,Qt,io,ki]),Xl=(h)=>{if(h.isComposing||h.defaultPrevented)return;if(h.key==="Enter"&&(h.ctrlKey||h.metaKey)&&!h.shiftKey&&!h.altKey&&!f){let R=Fr(h);if(h.preventDefault(),R)kn(ae.current?.value??we,"steer");return}if(f&&h.key==="Escape"){h.preventDefault(),gs(""),P?.();return}if(ar(h))return;let _=ae.current?.value??(f?pn:we);if(Mc(h,_,{searchMode:f,speechButtonVisible:si,speechButtonActive:Xr,canStartSpeech:Boolean(Qr||je?.canStart&&je?.recognitionCtor)})){h.preventDefault(),Nn.current=!0,Ei();return}if(vc(h,_,{searchMode:f,showSessionSwitcherButton:$n})){h.preventDefault(),vi();return}if(Vn&&Vt.length>0){let R=ae.current?.value??(f?pn:we);if(!String(R||"").match(/^@([a-zA-Z0-9_-]*)$/))ct(!1),at([]);else{if(h.key==="ArrowDown"){h.preventDefault(),Dr((D)=>(D+1)%Vt.length);return}if(h.key==="ArrowUp"){h.preventDefault(),Dr((D)=>(D-1+Vt.length)%Vt.length);return}if(h.key==="Tab"||h.key==="Enter"){h.preventDefault(),Xs(Vt[Uo]);return}if(h.key==="Escape"){h.preventDefault(),ct(!1),at([]);return}}}if(Yn&&jt.length>0){let R=ae.current?.value??(f?pn:we);if(!String(R||"").startsWith("/"))Je(!1),Ve([]);else{if(h.key==="ArrowDown"){h.preventDefault(),Mr((D)=>(D+1)%jt.length);return}if(h.key==="ArrowUp"){h.preventDefault(),Mr((D)=>(D-1+jt.length)%jt.length);return}if(h.key==="Tab"){h.preventDefault(),Qs(jt[Lr]);return}if(h.key==="Enter"&&!h.shiftKey){if(!_.includes(" ")){h.preventDefault();let I=jt[Lr];Je(!1),Ve([]),kn(I.name);return}}if(h.key==="Escape"){h.preventDefault(),Je(!1),Ve([]);return}}}if(!f&&(h.key==="ArrowUp"||h.key==="ArrowDown")&&!h.metaKey&&!h.ctrlKey&&!h.altKey&&!h.shiftKey){let R=ae.current;if(!R)return;let D=R.value||"",I=R.selectionStart===0&&R.selectionEnd===0,Z=R.selectionStart===D.length&&R.selectionEnd===D.length;if(h.key==="ArrowUp"&&I||h.key==="ArrowDown"&&Z){let ee=Jr.current;if(!ee.length)return;h.preventDefault();let ie=Bn.current;if(h.key==="ArrowUp"){if(ie===-1)nr.current=D,ie=ee.length-1;else if(ie>0)ie-=1;Bn.current=ie,rn(ee[ie]||"")}else{if(ie===-1)return;if(ie<ee.length-1)ie+=1,Bn.current=ie,rn(ee[ie]||"");else Bn.current=-1,rn(nr.current||""),nr.current=""}requestAnimationFrame(()=>{let be=ae.current;if(!be)return;let Qe=be.value.length;be.selectionStart=Qe,be.selectionEnd=Qe});return}}if(h.key==="Enter"&&!h.shiftKey&&(h.ctrlKey||h.metaKey)){if(h.preventDefault(),f){if(_.trim())S?.(_.trim(),w,{images:zo,attachments:qo})}return}if(h.key==="Enter"&&!h.shiftKey&&!h.ctrlKey&&!h.metaKey&&!h.altKey&&!h.repeat){if(h.preventDefault(),f){if(_.trim())S?.(_.trim(),w,{images:zo,attachments:qo})}else kn(_);return}if(h.key==="Escape"){if(We||$e||Yn||Vn)return;h.preventDefault(),ae.current?.blur()}},Zl=(h)=>{if(kf(h,Nn.current)){if(h.preventDefault(),Nn.current=!1,Ie.current?.selected)Ie.current.toggle().catch(()=>He("Dictation could not finish. Draft preserved."));else if(Ee.current)kt()}},Ri=(h)=>{if(!dn)return;let _=Array.from(h||[]).filter((R)=>R instanceof File&&!String(R.name||"").startsWith(".DS_Store"));if(!_.length)return;mn((R)=>[...R,..._]),He(null)};o(()=>{let h=async(_)=>{let R=_?.detail?.mediaId;if(!R)return;try{let{getMediaBlob:D}=await (u("tnhnvcdz"),import("./api-tnhnvcdz.js")),I=await D(R),Z=new File([I],`annotated-${R}.png`,{type:I.type||"image/png"});mn((ee)=>[...ee,Z]),ae.current?.focus()}catch(D){console.warn("[compose-box] Failed to attach annotated image:",D)}};return window.addEventListener("piclaw:compose-media-attach",h),()=>window.removeEventListener("piclaw:compose-media-attach",h)},[]);let eu=(h)=>{Ri(h.target.files),h.target.value=""},tu=(h)=>{if(f||!dn)return;h.preventDefault(),h.stopPropagation(),er.current+=1,Pr(!0)},nu=(h)=>{if(f)return;if(h.preventDefault(),h.stopPropagation(),er.current=Math.max(0,er.current-1),er.current===0)Pr(!1)},ru=(h)=>{if(f||!dn)return;if(h.preventDefault(),h.stopPropagation(),h.dataTransfer)h.dataTransfer.dropEffect="copy";Pr(!0)},ou=(h)=>{if(f||!dn)return;h.preventDefault(),h.stopPropagation(),er.current=0,Pr(!1),Ri(h.dataTransfer?.files||[])},iu=(h)=>{if(f||!dn)return;let _=h.clipboardData?.items;if(!_||!_.length)return;let R=[];for(let D of _){if(D.kind!=="file")continue;let I=D.getAsFile?.();if(I)R.push(I)}if(R.length>0)h.preventDefault(),Ri(R)},su=(h)=>{mn((_)=>_.filter((R,D)=>D!==h))},au=()=>{He(null),mn([]),j?.(),U?.(),Y?.()},cu=()=>{if(!navigator.geolocation){alert("Geolocation is not available in this browser.");return}navigator.geolocation.getCurrentPosition((h)=>{let{latitude:_,longitude:R,accuracy:D}=h.coords,I=`${_.toFixed(5)}, ${R.toFixed(5)}`,Z=Number.isFinite(D)?` ±${Math.round(D)}m`:"",ee=`https://maps.google.com/?q=${_},${R}`,ie=`Location: ${I}${Z} ${ee}`;zl(ie)},(h)=>{let _=h?.message||"Unable to retrieve location.";alert(`Location error: ${_}`)},{enableHighAccuracy:!0,timeout:1e4,maximumAge:0})};o(()=>{if(!We)return;let h=oe,_=++Qn.current,R=Xo.current;Zt.current={value:"",updatedAt:0},$s(!0),Promise.resolve(Fo(h)).then((D)=>{if(_!==Qn.current||h!==gt.current)return;if(Xo.current!==R)return;jn(bo(D,Ge)),bi(D)}).catch((D)=>{if(_!==Qn.current||h!==gt.current)return;console.warn("Failed to load model list:",D),jn([])}).finally(()=>{if(_===Qn.current)$s(!1)})},[We,oe]),o(()=>{if(f)gn(!1),Ce(!1),Je(!1),Ve([]),ct(!1),at([])},[f]),o(()=>{if($e&&!$n)Ce(!1)},[$e,$n]),o(()=>{if(!$e)Vo(null),Jo(null),jr("")},[$e]),o(()=>{if(!$e)return;let h=Sf(ut,oe);Qt(ut[h]),Zt.current={value:"",updatedAt:0}},[$e,oe,Qt]),o(()=>{if(!We)return;let h=(_)=>{let R=Ps.current,D=Zn.current,I=_.target;if(R&&R.contains(I))return;if(D&&D.contains(I))return;gn(!1)};return document.addEventListener("pointerdown",h),()=>document.removeEventListener("pointerdown",h)},[We]),o(()=>{if(!$e)return;let h=(_)=>{let R=Nr.current,D=zr.current,I=_.target;if(R&&R.contains(I))return;if(D&&D.contains(I))return;Ce(!1)};return document.addEventListener("pointerdown",h),()=>document.removeEventListener("pointerdown",h)},[$e]),o(()=>{if(f||!We&&!$e)return;let h=(_)=>{ar(_)};return document.addEventListener("keydown",h,!0),()=>document.removeEventListener("keydown",h,!0)},[f,We,$e,ar]),o(()=>{if(!$e)return;let h=Nr.current,_=h?.querySelector?.(".compose-session-search");if(document.activeElement!==_)_?.focus?.();h?.querySelector?.(".compose-model-popup-item.active")?.scrollIntoView?.({block:"nearest"})},[$e,$t,ut.length]),o(()=>{if(!Vn||!ti.current)return;ti.current.querySelector?.(".slash-item.active")?.scrollIntoView?.({block:"nearest"})},[Vn,Uo,Vt.length]),o(()=>{if(!Yn||!ei.current)return;ei.current.querySelector?.(".slash-item.active")?.scrollIntoView?.({block:"nearest"})},[Yn,Lr,jt.length]),o(()=>{let h=(R)=>{if(!R||typeof R!=="object")return!1;if(R.isContentEditable)return!0;if(typeof R.closest!=="function")return!1;return Boolean(R.closest('input, textarea, select, [contenteditable="true"], .compose-box, .compose-model-popup, .compose-session-popup, .settings-dialog, .workspace-sidebar, .editor-pane-container, .dock-panel, .timeline-menu-dropdown, .rename-branch-overlay, .agent-request-modal, .attachment-preview-modal, .vnc-pane-shell, .kanban-plugin, .timeline-quick-actions'))},_=(R)=>{if(R.defaultPrevented||R.ctrlKey||R.metaKey||R.altKey)return;let D=ae.current;if(!D)return;let I=document.activeElement===D;if(R.key==="Escape"&&!I&&!h(R.target)){R.preventDefault(),D.focus();return}if(R.key==="/"&&!I&&!h(R.target))R.preventDefault(),rn("/"),requestAnimationFrame(()=>{D.focus(),D.selectionStart=1,D.selectionEnd=1,yi("/")})};return window.addEventListener("keydown",_),()=>window.removeEventListener("keydown",_)},[]),o(()=>{let h=()=>{let Z=ni.current?.clientWidth||0;ml((ee)=>ee===Z?ee:Z)};h();let _=ni.current,R=0,D=()=>{if(R)cancelAnimationFrame(R);R=requestAnimationFrame(()=>{R=0,h()})},I=null;if(_&&typeof ResizeObserver<"u")I=new ResizeObserver(()=>D()),I.observe(_);if(typeof window<"u")window.addEventListener("resize",D);return()=>{if(R)cancelAnimationFrame(R);if(I?.disconnect?.(),typeof window<"u")window.removeEventListener("resize",D)}},[f,W,Ae?.agent_name,$n,de?.percent]);let lu=(h)=>{let _=h.target.value;if(Ee.current&&h?.isTrusted)kt();if(He(null),Xt(null),ht.kind==="guidance"||ht.kind==="error")yt();if($e)Ce(!1);if(bt(h.target),Zi(_,{searchMode:f,showSessionSwitcherButton:$n})){rn(""),requestAnimationFrame(()=>{let R=ae.current;if(!R)return;R.value="",R.selectionStart=0,R.selectionEnd=0,R.focus()}),vi();return}rn(_)};o(()=>{requestAnimationFrame(()=>bt())},[we,pn,f]),o(()=>{if(typeof window>"u")return;let h=()=>{if(Xn.current!=null){let _=ss(Xn.current);if(Xn.current=_,Tn)Un.setItem?.(Zo,String(_))}requestAnimationFrame(()=>bt())};return window.addEventListener("resize",h),()=>window.removeEventListener("resize",h)},[]),o(()=>{if(!f)return;if(Ie.current?.cancel(),Ee.current)kt();return},[f,kt]),o(()=>{if(Ee.current)kt();yt()},[oe,yt,kt]),o(()=>()=>{if(!Ee.current)return;try{Ee.current.stop()}catch(h){console.debug("[compose] failed to stop speech recognition during cleanup",h)}Ee.current=null},[]),o(()=>{if(!nn)return;Rs(Date.now());let h=setInterval(()=>Rs(Date.now()),1000);return()=>clearInterval(h)},[nn,At?.started_at,At?.startedAt]),o(()=>{if(As(0),Nt?.mode!=="custom"||!Array.isArray(Nt.frames)||Nt.frames.length<=1)return;let h=typeof Nt.intervalMs==="number"&&Number.isFinite(Nt.intervalMs)&&Nt.intervalMs>0?Nt.intervalMs:120,_=setInterval(()=>{As((R)=>(R+1)%Nt.frames.length)},h);return()=>clearInterval(_)},[Nt]),o(()=>{if(f||!Oo)return;wi(we)},[Oo,Hs,oe,we,f]);let la=Vs?e`
                    <div class="compose-meta-row">
                        ${(ro||sr)&&e`
                            <div class="compose-model-meta">
                                ${ro&&e`
                                    <button
                                        ref=${Zn}
                                        type="button"
                                        class="compose-model-hint compose-model-hint-btn"
                                        title=${Ys}
                                        aria-label=${le("compose.openModelPicker")}
                                        onClick=${Yl}
                                        disabled=${Jt}
                                    >
                                        ${Jt?"Switching…":e`${hi&&e`<span class="compose-model-hint-provider">${hi}</span>`}<span class="compose-model-hint-name">${Il}</span>`}
                                    </button>
                                `}
                                <div class="compose-model-meta-subline">
                                    ${!Jt&&jl&&e`
                                        <span class="compose-model-usage-hint" title=${Ys}>${Us.map((h)=>e`<span key=${h.key} class=${`compose-model-usage-part is-${h.key}`}>${h.text}</span>`)}</span>
                                    `}
                                </div>
                            </div>
                        `}
                        ${!f&&de&&e`
                            <${Cf}
                                usage=${de}
                                onCompact=${ms?ca:void 0}
                                compactionLabel=${nn?ci||"0:00":""}
                                compactionTitle=${nn?Bs||"Smart compaction":""}
                            />
                        `}
                    </div>
    `:null;a(()=>{if(!zt)return;d(la,zt)});let[uu,ua]=t(null);return a(()=>{if(!We||!zt){ua(null);return}let h=()=>{let _=Zn.current?.getBoundingClientRect?.(),R=zt.closest?.(".workbench-statusbar")?.getBoundingClientRect?.();if(!_||!R)return;ua({left:Math.round(_.left),bottom:Math.round(window.innerHeight-R.top+6)})};return h(),window.addEventListener("resize",h),()=>window.removeEventListener("resize",h)},[We,zt]),o(()=>()=>{if(zt)d(null,zt)},[zt]),e`
        <div class="compose-box" data-testid="compose-box" aria-disabled=${jo?"true":"false"}>
            <div
                class=${`compose-resize-handle ${Uc?"away-from-latest":""} ${fs?"has-new-messages":""}`}
                role="separator"
                aria-orientation="horizontal"
                aria-label=${le("compose.resizeInput")}
                title=${le("compose.resizeInputHint")}
                onMouseDown=${Ol}
                onTouchStart=${Hl}
            >${Io&&e`<button type="button" class="compose-latest-handle" aria-label=${fs?"New messages — jump to latest":"Jump to latest message"} title="Jump to latest message" onClick=${(h)=>{if(h.detail===0)Io()}}><span class="compose-latest-chevron compose-latest-chevron-left" aria-hidden="true"></span><span class="compose-latest-chevron compose-latest-chevron-right" aria-hidden="true"></span></button>`}</div>
            ${il&&e`<div class="agent-status" role="status" aria-live="polite" data-submission-state="sending"><div class="agent-status-spinner" aria-hidden="true"></div><span class="status-text">Sending…</span></div>`}
            ${Sl&&e`
                <div class=${`compose-inline-status compose-speech-status compose-speech-status-${ht.kind}`} role="status" aria-live="polite">
                    <div class="compose-inline-status-row">
                        <span class=${ts({pulsing:$l})} aria-hidden="true"></span>
                        <span class="compose-inline-status-title">${ht.title}</span>
                    </div>
                    ${ht.detail&&e`<div class="compose-inline-status-detail">${ht.detail}</div>`}
                </div>
            `}
            ${Tt&&e`
                <div class="compose-inline-status compose-upload-status" role="status" aria-live="polite" data-testid="compose-upload-status">
                    <div class="compose-inline-status-row">
                        <div class="compose-inline-status-spinner" aria-hidden="true"></div>
                        <span class="compose-inline-status-title">
                            ${`Uploading ${Tt.current}/${Tt.total}: ${Tt.name}`}
                        </span>
                        <span class="compose-inline-status-elapsed">${Tt.percent}%</span>
                    </div>
                    <div
                        class="upload-progress-bar"
                        role="progressbar"
                        aria-label="Attachment upload progress"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        aria-valuenow=${Tt.percent}
                    >
                        <div class="upload-progress-fill" style=${`width:${Tt.percent}%`}></div>
                    </div>
                </div>
            `}
            ${Es&&e`
                <div class="compose-inline-status compose-submit-error" role="alert" aria-live="assertive">
                    <div class="compose-inline-status-detail">${Es}</div>
                </div>
            `}
            ${Wc&&!f&&e`
                <${qf}
                    items=${Bc}
                    onInjectQueuedFollowup=${Jl}
                    onRemoveQueuedFollowup=${$o}
                    onMoveQueuedFollowup=${Hc}
                    onReturnQueuedFollowup=${Ql}
                    onOpenFilePill=${ze}
                />
            `}
            ${Hn.visible&&e`
                <div class="compose-inline-status extension-working" role="status" aria-live="polite">
                    <div class="compose-inline-status-row">
                        ${Hn.indicatorText?e`<span class="compose-inline-status-glyph" aria-hidden="true">${Hn.indicatorText}</span>`:Hn.animateSpinner?e`<div class="compose-inline-status-spinner" aria-hidden="true"></div>`:Hn.animateDot?e`<span class=${ts({pulsing:!0})} aria-hidden="true"></span>`:null}
                        <span class="compose-inline-status-title">${Hn.title}</span>
                    </div>
                </div>
            `}
            ${At&&!nn&&e`
                <div
                    class="compose-inline-status"
                    role="status"
                    aria-live="polite"
                    title=${ai||""}
                >
                    <div class="compose-inline-status-row">
                        <div class="compose-inline-status-spinner" aria-hidden="true"></div>
                        <span class="compose-inline-status-title">${Bs}</span>
                        ${ci&&e`<span class="compose-inline-status-elapsed">${ci}</span>`}
                    </div>
                    ${ai&&e`<div class="compose-inline-status-detail">${ai}</div>`}
                </div>
            `}
            ${Cs&&e`
                <div class="compose-inline-status compose-command-notice" role="status" aria-live="polite">
                    <div class="compose-inline-status-detail compose-command-notice-text" dangerouslySetInnerHTML=${{__html:y(Cs)}}></div>
                </div>
            `}
            <div
                class=${`compose-input-wrapper${al?" drag-active":""}`}
                onDragEnter=${tu}
                onDragOver=${ru}
                onDragLeave=${nu}
                onDrop=${ou}
            >
                ${$n&&e`
                    <div
                        ref=${zr}
                        class="compose-session-trigger-group compose-session-trigger-top"
                    >
                        <button
                            type="button"
                            class=${`compose-session-trigger compose-session-trigger-pill${$e?" active":""}`}
                            data-testid="session-switcher"
                            onClick=${Bl}
                            title=${Ae?.chat_jid||oe}
                            aria-label=${Ae?.agent_name?`Manage sessions for @${Ae.agent_name}`:"Manage Sessions/Agents"}
                            aria-expanded=${$e?"true":"false"}
                        >
                            <span class="compose-current-agent-label active">${Ae?.agent_name?`@${Ae.agent_name}`:"Sessions"}</span>
                        </button>
                    </div>
                `}
                <div class="compose-input-main">
                    ${Rl&&e`
                        <div class="compose-file-refs">
                            ${q.map((h)=>e`
                                    <${x}
                                        key=${"msg-"+h}
                                        prefix="compose"
                                        label=${"msg:"+h}
                                        title=${"Message reference: "+h}
                                        removeTitle="Remove reference"
                                        icon="message"
                                        onRemove=${()=>V?.(h)}
                                    />
                                `)}
                            ${M.map((h)=>{let _=h.split("/").pop()||h;return e`
                                    <${x}
                                        prefix="compose"
                                        label=${_}
                                        title=${h}
                                        onClick=${()=>ze?.(h)}
                                        removeTitle="Remove file"
                                        onRemove=${()=>T?.(h)}
                                    />
                                `})}
                            ${N.map((h)=>{let _=h.split("/").pop()||h;return e`
                                    <${x}
                                        prefix="compose"
                                        label=${_}
                                        title=${h}
                                        icon="folder"
                                        onClick=${()=>ze?.(h)}
                                        removeTitle="Remove folder hint"
                                        onRemove=${()=>F?.(h)}
                                    />
                                `})}
                            ${fn.map((h,_)=>{let R=h?.name||`attachment-${_+1}`;return e`
                                    <${x}
                                        key=${R+_}
                                        prefix="compose"
                                        label=${R}
                                        title=${R}
                                        removeTitle="Remove attachment"
                                        onRemove=${()=>su(_)}
                                    />
                                `})}
                            <button
                                type="button"
                                class="compose-clear-attachments-btn"
                                onClick=${au}
                                title=${le("compose.clearAllTitle")}
                                aria-label=${le("compose.clearAllTitle")}
                            >
                                ${le("compose.clearAll")}
                            </button>
                        </div>
                    `}
                    <textarea
                        id=${Yc}
                        ref=${ae}
                        data-testid="compose-input"
                        placeholder=${f?le("compose.searchPlaceholder"):le("compose.placeholder")}
                        value=${f?pn:we}
                        onInput=${lu}
                        onKeyDown=${Xl}
                        onKeyUp=${Zl}
                        onPaste=${iu}
                        onFocus=${m}
                        onClick=${m}
                        rows="1"
                        disabled=${jo}
                    />
                    ${Vn&&Vt.length>0&&e`
                        <div class="slash-autocomplete" ref=${ti}>
                            ${Vt.map((h,_)=>e`
                                <div
                                    key=${h.chat_jid||h.agent_name}
                                    class=${`slash-item${_===Uo?" active":""}`}
                                    onMouseDown=${(R)=>{R.preventDefault(),Xs(h)}}
                                    onMouseEnter=${()=>Dr(_)}
                                >
                                    <span class="slash-name">@${h.agent_name}</span>
                                    <span class="slash-desc">${h.chat_jid||"Active agent"}</span>
                                </div>
                            `)}
                        </div>
                    `}
                    ${Yn&&jt.length>0&&e`
                        <div class="slash-autocomplete" ref=${ei}>
                            ${jt.map((h,_)=>e`
                                <div
                                    key=${h.name}
                                    class=${`slash-item${_===Lr?" active":""}`}
                                    onMouseDown=${(R)=>{R.preventDefault(),Qs(h)}}
                                    onMouseEnter=${()=>Mr(_)}
                                >
                                    <span class="slash-name">${h.name}</span>
                                    <span class="slash-desc">${h.description}</span>
                                </div>
                            `)}
                        </div>
                    `}
                    ${We&&!f&&e`
                        <${_c}
                            anchor=${uu}
                            entries=${ul}
                            loading=${fl}
                            switching=${Jt}
                            onSelect=${(h)=>{Kl(h)}}
                            onTogglePin=${(h)=>st(h.key,Ge)}
                            onClose=${io}
                            onCompact=${ms?()=>{io(),ca()}:void 0}
                            onOpenSettings=${Ho?()=>{gn(!1),A({section:"models"})}:void 0}
                            thinkingLevel=${ce}
                            thinkingLevels=${Ws?.thinkingLevels??[]}
                            onSelectThinking=${(h)=>{Wl(h)}}
                            rootRef=${Ps}
                        />
                    `}
                    ${$e&&!f&&e`
                        <div class="compose-model-popup compose-session-popup" data-testid="session-popup" ref=${Nr} tabIndex="-1" onKeyDown=${ar}>
                            <div class="compose-session-popup-header">
                                <label class="compose-model-popup-title compose-session-search-heading" for="compose-session-search">Search sessions</label>
                                <button type="button" class="compose-session-popup-close" aria-label="Close session picker" onClick=${()=>{Ce(!1),requestAnimationFrame(()=>zr.current?.querySelector?.("button")?.focus?.())}}>×</button>
                            </div>
                            <input
                                id="compose-session-search"
                                class="compose-session-search"
                                type="search"
                                value=${mt}
                                placeholder="Handle, JID, state, or model"
                                autocomplete="off"
                                onInput=${(h)=>{let _=h.currentTarget.value,R=Be(Oe(rr,_),oe,Jn).flatMap((I)=>I.items);In.current=R.map((I)=>({type:"session",key:`session:${I.chat_jid}`,label:`@${I.agent_name} — ${I.chat_jid}${I.is_active?" active":""}${I.archived_at?" archived":""}`,chat:I,disabled:I.archived_at?!yn||I?.capabilities?.restore===!1:!bn||I?.capabilities?.open===!1}));let D=hc(R,_);Qt(In.current[D]),jr(_)}}
                                onKeyDown=${ar}
                            />
                            <div
                                class="compose-model-popup-menu compose-session-popup-results"
                                role="listbox"
                                aria-label=${le("compose.sessionsAndAgents")}
                                aria-activedescendant=${ut[$t]?.type==="session"?`compose-session-option-${encodeURIComponent(ut[$t].chat.chat_jid)}`:void 0}
                            >
                                ${!to&&e`
                                    <div class="compose-model-popup-empty">${le("compose.noSessions")}</div>
                                `}
                                ${to&&li.length===0&&e`
                                    <div class="compose-model-popup-empty">No sessions match “${mt}”.</div>
                                `}
                                ${di.map((h,_)=>{let R=ui.find((Se)=>Se.items.includes(h)),D=R?.items[0]===h,I=Boolean(h.archived_at),Z=!I&&Ml.has(h.chat_jid),ee=h.chat_jid===(h.root_chat_jid||h.chat_jid),ie=!ee&&!h.is_active&&!I&&typeof ln==="function"&&h?.capabilities?.archive!==!1,be=I&&zs,Qe=be&&cl===h.chat_jid,ve=ie&&ll===h.chat_jid,Ye=Qe||ve,qt=Ot(h,{currentChatJid:oe}),cr=ne(h.agent_name),dt=rt(h,{currentChatJid:oe}),lr=h.root_chat_jid||h.chat_jid,qn=h.model||h.model_label||"",xn=mc(h);return e`
                                        ${D&&e`<div class="compose-session-section-heading" role="presentation">${R.label}</div>`}
                                        <div key=${h.chat_jid} class=${`compose-model-popup-item-row${I?" archived":""}`}>
                                            ${I?e`<span class="compose-session-row-pin-spacer" aria-hidden="true"></span>`:e`<button
                                                    type="button"
                                                    class=${`compose-session-row-pin${Z?" pinned":""}`}
                                                    title=${Z?`Unpin @${h.agent_name}`:`Pin @${h.agent_name}`}
                                                    aria-label=${Z?`Unpin @${h.agent_name}`:`Pin @${h.agent_name}`}
                                                    aria-pressed=${Z?"true":"false"}
                                                    aria-keyshortcuts="Alt+Enter"
                                                    onClick=${(Se)=>{Se.preventDefault(),Se.stopPropagation(),ki(h.chat_jid)}}
                                                >${Z?"★":"☆"}</button>`}
                                            <button
                                                id=${`compose-session-option-${encodeURIComponent(h.chat_jid)}`}
                                                type="button"
                                                role="option"
                                                aria-selected=${$t===_?"true":"false"}
                                                aria-label=${`${qt}; chat ${h.chat_jid}; root ${lr}; ${qn?`model ${qn}; `:""}${dt.join(", ")||"idle"}`}
                                                class=${`compose-model-popup-item session-item${I?" archived":""}${$t===_?" active":""}`}
                                                data-testid="session-item"
                                                onClick=${()=>{if(I){ea(h.chat_jid);return}Zs(h.chat_jid)}}
                                                disabled=${I?!yn||h?.capabilities?.restore===!1:!bn||h?.capabilities?.open===!1}
                                                title=${I?`Restore archived ${qt}`:`Switch to ${qt}`}
                                            >
                                                <span class="compose-session-row-content" style=${vf(h)?"font-weight:700":""}>
                                                    <span class="compose-session-row-main">
                                                        <span class="compose-session-row-label">${cr}</span>
                                                        <span class="compose-session-row-meta">
                                                            <span class="compose-session-row-jid">${h.chat_jid}</span>
                                                            ${xn&&e`<span class="compose-session-row-metrics"> · ${xn}</span>`}
                                                        </span>
                                                    </span>
                                                    ${dt.length>0&&e`
                                                        <span class="compose-session-row-pills" aria-label=${`Session status: ${dt.join(", ")}`}>
                                                            ${dt.map((Se)=>e`
                                                                <span key=${Se} class=${`compose-session-status-pill ${Se}`}>${Se}</span>
                                                            `)}
                                                        </span>
                                                    `}
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                class="compose-model-popup-item-popout"
                                                title=${`Open @${h.agent_name} in new window`}
                                                aria-label=${`Open @${h.agent_name} in new window`}
                                                onClick=${(Se)=>{Se.stopPropagation(),Ce(!1);let Ke=new URL(window.location.href);Ke.searchParams.set("chat_jid",h.chat_jid),Ke.searchParams.set("chat_only","1");let Xe=document.createElement("a");Xe.href=Ke.toString(),Xe.target="_blank",Xe.rel="noopener",Xe.style.display="none",document.body.appendChild(Xe),Xe.click(),Xe.remove()}}
                                            >
                                                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                                                    <path d="M6 2h8v8"/>
                                                    <path d="M14 2 7 9"/>
                                                    <path d="M12 9v5H2V4h5"/>
                                                </svg>
                                            </button>
                                            ${(ie||be)&&e`
                                                ${Ye?e`<button
                                                        key=${`${h.chat_jid}:delete-confirm`}
                                                        type="button"
                                                        class="compose-model-popup-item-delete confirming"
                                                        data-chat-jid=${h.chat_jid}
                                                        data-delete-kind=${be?"purge":"prune"}
                                                        title=${be?"Confirm permanent deletion":"Confirm branch deletion"}
                                                        aria-label=${be?ee?`Confirm permanent deletion of archived session @${h.agent_name}`:`Confirm permanent deletion of archived branch @${h.agent_name}`:`Confirm delete @${h.agent_name}`}
                                                        onPointerDown=${(Se)=>{Se.preventDefault(),Se.stopPropagation(),oo(h,{canPurgeArchived:be,canPrune:ie})}}
                                                        onKeyDown=${(Se)=>{if(Se.key!=="Enter"&&Se.key!==" ")return;Se.preventDefault(),Se.stopPropagation(),oo(h,{canPurgeArchived:be,canPrune:ie})}}
                                                    >
                                                        <span class="compose-model-popup-item-delete-confirm">OK</span>
                                                    </button>`:e`<button
                                                        key=${`${h.chat_jid}:delete-request`}
                                                        type="button"
                                                        class="compose-model-popup-item-delete"
                                                        title=${be?ee?"Permanently delete this archived session":"Permanently delete this archived branch":"Delete this branch"}
                                                        aria-label=${be?ee?`Permanently delete archived session @${h.agent_name}`:`Permanently delete archived branch @${h.agent_name}`:`Delete @${h.agent_name}`}
                                                        onClick=${(Se)=>{if(Se.stopPropagation(),be){Vo(h.chat_jid);return}if(ie){Jo(h.chat_jid);return}Ce(!1),ln(h.chat_jid)}}
                                                    >
                                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                                            <line x1="18" y1="6" x2="6" y2="18" />
                                                            <line x1="6" y1="6" x2="18" y2="18" />
                                                        </svg>
                                                    </button>`}
                                            `}
                                        </div>
                                    `})}
                            </div>
                            ${!mt&&(vn||or||wn||Sn)&&e`
                                <div class="compose-model-popup-actions">
                                    ${vn&&e`
                                        <button
                                            type="button"
                                            class=${`compose-model-popup-btn primary${ut.findIndex((h)=>h.key==="action:new")===$t?" active":""}`}
                                            onClick=${()=>{na()}}
                                            title=${le("compose.newBranchTitle")}
                                        >
                                            ${le("compose.newBranch")}
                                        </button>
                                    `}
                                    ${or&&e`
                                        <button
                                            type="button"
                                            class=${`compose-model-popup-btn${ut.findIndex((h)=>h.key==="action:new-root")===$t?" active":""}`}
                                            onClick=${()=>{ra()}}
                                            title=${le("compose.newRootTitle")}
                                        >
                                            ${le("compose.newRoot")}
                                        </button>
                                    `}
                                    ${Ht?.chat_jid&&e`
                                        <button
                                            type="button"
                                            class=${`compose-model-popup-btn${ut.findIndex((h)=>h.key==="action:rollup")===$t?" active":""}`}
                                            onClick=${()=>{oa()}}
                                            title=${ir?le("compose.mergeInto",{target:Ht.agent_name?`@${Ht.agent_name}`:Ht.chat_jid}):le("compose.mergeBlocked")}
                                            disabled=${!ir}
                                        >
                                            ${le("compose.mergeCurrent")}
                                        </button>
                                    `}
                                    ${wn&&e`
                                        <button
                                            type="button"
                                            class=${`compose-model-popup-btn${ut.findIndex((h)=>h.key==="action:rename")===$t?" active":""}`}
                                            onClick=${(h)=>{ta(h)}}
                                            title=${le("compose.renameSessionTitle")}
                                            disabled=${no}
                                        >
                                            ${le("compose.renameCurrent")}
                                        </button>
                                    `}
                                    ${Sn&&e`
                                        <button
                                            type="button"
                                            class=${`compose-model-popup-btn danger${ut.findIndex((h)=>h.key==="action:delete")===$t?" active":""}`}
                                            onClick=${()=>{ia()}}
                                            title=${le("compose.pruneSessionTitle")}
                                        >
                                            ${le("compose.deleteCurrent")}
                                        </button>
                                    `}
                                </div>
                            `}
                        </div>
                    `}
                </div>
                <div class="compose-footer" ref=${ni}>
                    ${Zr.show&&e`
                        <span class="compose-connection-status connection-status ${Zr.statusClass}" title=${Pl}>
                            ${Al}
                        </span>
                    `}
                    ${Vs&&!zt&&la}
                    <div class="compose-actions ${f?"search-mode":""}">
                    ${f&&e`
                        <label class="compose-search-scope-wrap" title=${le("compose.searchScope")}>
                            <span class="compose-search-scope-label">${le("compose.scope")}</span>
                            <select
                                class="compose-search-scope-select"
                                value=${w}
                                onChange=${(h)=>k?.(h.currentTarget.value)}
                            >
                                <option value="current">${le("compose.scopeCurrent")}</option>
                                <option value="root">${le("compose.scopeBranchFamily")}</option>
                                <option value="all">${le("compose.scopeAll")}</option>
                            </select>
                        </label>
                        <label class="compose-search-filter-wrap" title=${le("compose.filterImagesTitle")}>
                            <input type="checkbox" checked=${zo} onChange=${()=>rl((h)=>!h)} />
                            <span class="compose-search-filter-label">${le("compose.filterImages")}</span>
                        </label>
                        <label class="compose-search-filter-wrap" title=${le("compose.filterAttachmentsTitle")}>
                            <input type="checkbox" checked=${qo} onChange=${()=>ol((h)=>!h)} />
                            <span class="compose-search-filter-label">${le("compose.filterAttachments")}</span>
                        </label>
                        <button
                            class=${`compose-search-match-toggle ${Er==="and"?"active":""}`}
                            onClick=${()=>{let h=Er==="or"?"and":"or";Go(h),fetch("/agent/settings/general",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({searchMatchMode:h})}).catch((_)=>{})}}
                            title=${Er==="or"?"Any keyword (OR) — click for all keywords (AND)":"All keywords (AND) — click for any keyword (OR)"}
                            type="button"
                        >
                            ${Er==="or"?"OR":"AND"}
                        </button>
                    `}
                    ${Xc&&e`
                    <button
                        class="icon-btn search-toggle"
                        onClick=${f?P:C}
                        title=${f?le("compose.closeSearch"):le("compose.search")}
                        disabled=${f?typeof P!=="function":typeof C!=="function"}
                    >
                        ${f?e`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>`:e`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>`}
                    </button>
                    `}
                    ${kl&&!f&&e`
                        <button
                            class="icon-btn location-btn"
                            onClick=${cu}
                            title=${le("compose.shareLocation")}
                            type="button"
                            disabled=${!1}
                        >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="12" cy="12" r="10" />
                                <path d="M12 2a14 14 0 0 1 0 20a14 14 0 0 1 0-20" />
                                <path d="M2 12h20" />
                            </svg>
                        </button>
                    `}
                    ${si&&e`
                        <button
                            class=${`icon-btn voice-input-btn${Xr?" active":""}${je.mode==="fallback"?" fallback":""}`}
                            onClick=${Gl}
                            onPointerDown=${ql}
                            onPointerUp=${Ci}
                            onPointerCancel=${Ci}
                            onPointerLeave=${Ci}
                            title=${Ns}
                            aria-label=${Ns}
                            type="button"
                        >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z" />
                                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                                <path d="M12 19v3" />
                            </svg>
                        </button>
                    `}
                    ${El&&!f&&e`
                        <button
                            class=${`icon-btn notification-btn${Fs?" active":""}`}
                            onClick=${pr}
                            title=${Cl}
                            type="button"
                        >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                            </svg>
                        </button>
                    `}
                    ${!f&&e`
                        ${Kt&&Ct&&e`
                            <button
                                class="icon-btn attach-editor-btn"
                                onClick=${Ct}
                                title=${`Attach open file: ${Kt}`}
                                type="button"
                                disabled=${M.includes(Kt)}
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>
                            </button>
                        `}
                        ${dn&&e`<label class="icon-btn" title=${le("compose.attachFile")}>
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                            <input type="file" multiple hidden onChange=${eu} disabled=${hs} />
                        </label>`}
                    `}
                    ${!f&&e`
                        <div class="compose-send-stack">
                                <button
                                    class=${eo.className}
                                    id=${Vc}
                                    data-testid="send-button"
                                    type="button"
                                    onClick=${()=>{kn()}}
                                    disabled=${eo.disabled}
                                    title=${eo.title}
                                    aria-label=${eo.ariaLabel}
                                >
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
                                </button>
                                ${hn&&e`
                                    <button
                                        class=${hn.className}
                                        data-testid="stop-button"
                                        type="button"
                                        onClick=${()=>{if(_f(hn.mode))kn("/abort","steer",{clearAfterSubmit:!1,includeMedia:!1,includeFileRefs:!1,includeFolderRefs:!1,includeMessageRefs:!1,recordHistory:!1})}}
                                        disabled=${hn.disabled}
                                        title=${hn.title}
                                        aria-label=${hn.ariaLabel}
                                    >
                                        ${hn.mode==="compacting"?e`
                                                <span class="compose-submit-spinner" aria-hidden="true">
                                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                                                        <circle class="compose-submit-spinner-ring" cx="12" cy="12" r="10.5" stroke-width="2.25" stroke-linecap="round"></circle>
                                                        <rect class="compose-submit-spinner-stop" x="6" y="6" width="12" height="12" rx="0" fill="currentColor"></rect>
                                                    </svg>
                                                </span>
                                            `:e`<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2.5"/></svg>`}
                                    </button>
                                `}
                        </div>
                    `}
                </div>
            </div>
        </div>
        </div>
    `}
export{_e,K,Et,It,Rt,_t,Pe,gr,tt,Rn,hr,Me,y,G,J,De,pe,Q,Pt,Le,yr,b,Fe,br,_n,Pn,Mn,Dn,v,Ln,vr,wr,fe,xr,Sr,Mt,Fn,Dt,kr,te,On,nt,Ar,Lt,Cr,Oe,Be,ne,Ft,rt,Ot,Tr,Bt,ot,$r,x,me,it};

//# debugId=F37F3A57830CA3DD64756E2164756E21
//# sourceMappingURL=app-w9dstxtq.js.map
