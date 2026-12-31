export type ToolTheme = { ink: string; ink2: string; line: string; surface: string; accent: string; font?: string };

/** What a tool can tell the phone. Nothing else gets out of it. */
export type ToolMessage =
  | { t: "save"; data: unknown }
  | { t: "alarm"; secs: number; title: string }
  | { t: "clear" }
  | { t: "size"; h: number }
  | { t: "ask"; id: number; q: string }
  | { t: "error"; m: string }
  /** It has been drawn. In a trial its buttons have been pressed as well. */
  | { t: "ready"; words: number };

/*
 * A tool sits in a frame of its own, inside a page that is ours. The browser itself keeps it there:
 * - the policy allows no connections, no pictures from elsewhere, no frames and no forms
 * - the frame's sandbox has no pop-ups and can't touch the page around it
 * - going to another address counts as loading a frame, which the policy of the page around it forbids
 * Asking the app whether a page may leave isn't enough: Android's web view lets it go when the answer takes too long.
 */
const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; webrtc 'block'";

/** `keel`, as the tool sees it. Plain old JavaScript, because it is handed over as text. */
const KEEL = `(function(DATA,TRIAL){
var up=window.parent,post=function(m){up.postMessage(JSON.stringify(m),"*")},told={},draw=function(){},data=DATA,wait={},n=0;
["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","ReactNativeWebView"].forEach(function(k){try{Object.defineProperty(window,k,{value:undefined})}catch(e){}});
var fail=function(m){m=String(m).slice(0,200);if(!told[m]){told[m]=1;post({t:"error",m:m})}};
window.addEventListener("error",function(e){fail(e.message||"something failed")});
window.addEventListener("unhandledrejection",function(e){fail(e.reason&&e.reason.message||e.reason||"something failed")});
document.addEventListener("securitypolicyviolation",function(e){fail("it tried to load "+(e.blockedURI||"something")+", and there is no internet")});
var el=function(i){var e=document.getElementById(i);if(!e)throw new Error('there is no element with the id "'+i+'"');return e};
var ms=function(t){return t instanceof Date?t.getTime():typeof t==="number"?t:Date.parse(t)};
var save=function(o){data=o;var s=JSON.stringify(o===undefined?null:o);if(s.length>50000)return fail("it keeps more than 50000 characters");post({t:"save",data:JSON.parse(s)})};
window.keel={
open:function(d){return Promise.resolve().then(function(){if(data&&typeof data==="object"){data=Object.assign({},d,data);return data}save(d||{});return data})},
load:function(){return Promise.resolve(data||null)},
save:save,
every:function(s,f){draw=f;f();return setInterval(f,Math.max(0.2,s)*1000)},
left:function(t){return Math.max(0,Math.ceil((ms(t)-Date.now())/1000))||0},
days:function(t){return Math.max(0,Math.floor((Date.now()-ms(t))/864e5))||0},
clock:function(s){s=Math.max(0,Math.round(s));var h=Math.floor(s/3600),m=Math.floor(s/60)%60,x=("0"+s%60).slice(-2);return h?h+":"+("0"+m).slice(-2)+":"+x:m+":"+x},
alarm:function(s,t){post({t:"alarm",secs:Number(s),title:String(t||"")})},
clearAlarm:function(){post({t:"clear"})},
put:function(i,h){el(i).innerHTML=h===undefined||h===null?"":h},
tap:function(i,f){el(i).onclick=function(e){Promise.resolve().then(function(){return f(e)}).then(function(){draw()}).catch(function(x){fail(x&&x.message||x)})}},
value:function(i,v){var e=el(i),old=e.type==="checkbox"?e.checked:e.value;if(v!==undefined)e.value=v;return old},
ask:function(q){return new Promise(function(done){if(TRIAL)return done("An answer.");wait[++n]=done;post({t:"ask",id:n,q:String(q).slice(0,2000)})})}
};
window.addEventListener("message",function(e){var m=e.source===up&&e.data;if(m&&m.answer&&wait[m.answer]){wait[m.answer](String(m.text));delete wait[m.answer]}});
window.addEventListener("load",function(){
var size=function(){post({t:"size",h:document.body.scrollHeight})};size();try{new ResizeObserver(size).observe(document.body)}catch(e){}
var ready=function(){post({t:"ready",words:document.body.innerText.trim().length})};
setTimeout(function(){if(!TRIAL)return ready();var b=document.querySelectorAll("button");for(var i=0;i<b.length&&i<30;i++)b[i].click();setTimeout(ready,500)},600)});
})`;

/** The page around it. It passes on what the tool says, and nothing else. */
const SHELL = `(function(){
var f=document.getElementById("tool");
window.addEventListener("message",function(e){
if(e.source!==f.contentWindow||typeof e.data!=="string"||e.data.length>60000)return;
try{var m=JSON.parse(e.data);if(m.t==="size"&&m.h>0)f.style.height=Math.ceil(m.h)+"px"}catch(x){return}
window.ReactNativeWebView.postMessage(e.data)});
window.__answer=function(i,text){f.contentWindow.postMessage({answer:i,text:text},"*")};
})()`;
const inAttribute = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** Text that can stand inside a script. */
const inScript = (value: unknown) => JSON.stringify(value ?? null).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");

/** The whole page for a tool. In a `trial` its buttons are pressed and nothing it does counts. */
export function toolPage(html: string, data: unknown, t: ToolTheme, trial = false): string {
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">`;
  const tool = `<!doctype html><html><head>${head}<style>:root{--ink:${t.ink};--ink2:${t.ink2};--line:${t.line};--surface:${t.surface};--accent:${t.accent}}*{box-sizing:border-box}html{background:var(--surface)}body{margin:0;display:flow-root;font:15px/1.5 sans-serif;color:var(--ink);background:var(--surface);overflow-wrap:anywhere;-webkit-tap-highlight-color:transparent;user-select:none}input,select,textarea,button{font:inherit;color:inherit}input,select,textarea{width:100%;min-height:44px;border:1px solid var(--line);border-radius:12px;padding:0 12px;background:none;user-select:text}button{min-height:44px;border:1px solid var(--line);border-radius:12px;background:none;padding:0 14px}</style><script>${KEEL}(${inScript(data)},${trial ? 1 : 0})</script></head><body>${html}</body></html>`;
  return `<!doctype html><html><head>${head}<style>html,body{margin:0;background:${t.surface}}iframe{display:block;border:0;width:100%;height:100vh}</style></head><body><iframe id="tool" sandbox="allow-scripts" srcdoc="${inAttribute(tool)}"></iframe><script>${SHELL}</script></body></html>`;
}

/** Reads what a tool says. Whatever doesn't look right is ignored. */
export function readMessage(text: string): ToolMessage | undefined {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  switch (m?.t) {
    case "save":
      return { t: "save", data: m.data };
    case "alarm": {
      const secs = Number(m.secs);
      return secs > 0 && secs <= 366 * 86_400 ? { t: "alarm", secs, title: String(m.title ?? "").slice(0, 80) } : undefined;
    }
    case "clear":
      return { t: "clear" };
    case "size":
      return Number(m.h) > 0 ? { t: "size", h: Number(m.h) } : undefined;
    case "ask":
      return typeof m.q === "string" && m.q.trim() ? { t: "ask", id: Number(m.id), q: m.q } : undefined;
    case "error":
      return { t: "error", m: String(m.m).slice(0, 200) };
    case "ready":
      return { t: "ready", words: Number(m.words) || 0 };
    default:
      return undefined;
  }
}

export type ToolAlarm = { at: string; title: string };
/** Hands an answer to the tool that asked. */
export const answerScript = (id: number, text: string): string => `window.__answer(${Number(id)},${inScript(text)});true;`;
