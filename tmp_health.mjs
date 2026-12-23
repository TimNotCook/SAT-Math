import { spawn } from 'node:child_process';
import { startStaticServer } from './tools/lib/serve.mjs';
import { CHROME, tempProfile } from './tools/lib/chrome.mjs';
const server = await startStaticServer(process.cwd(), { mark: '.tmp-health-marker' });
const BASE = server.base.replace(/\/+$/,'');
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const CDP = 9971 + Math.floor(Math.random()*25);
const proc = spawn(CHROME, ['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`,`--user-data-dir=${tempProfile('hl-')}`,'--no-first-run','--hide-scrollbars','about:blank'],{stdio:'ignore'});
process.on('exit',()=>{try{proc.kill('SIGKILL')}catch(e){};try{server.stop()}catch(e){}});
for(let i=0;i<80;i++){try{if((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok)break}catch(e){};await sleep(200)}
const tabs=await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r));
let mid=0;const pend=new Map();const logs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);
  if(m.method==='Runtime.exceptionThrown'){logs.push('EXC '+(m.params.exceptionDetails&&m.params.exceptionDetails.text))}
  if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error'){logs.push('ERR '+m.params.args.map(a=>a.value||a.description||'').join(' ').slice(0,160))}
  if(m.id&&pend.has(m.id)){pend.get(m.id)(m.result||{});pend.delete(m.id)}});
const send=(me,p={})=>new Promise(r=>{const i=++mid;pend.set(i,r);ws.send(JSON.stringify({id:i,method:me,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);r({})}},25000)});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r&&r.result?r.result.value:undefined};
const goto=async u=>{await send('Page.navigate',{url:u});for(let i=0;i<150;i++){await sleep(100);if(await ev('document.readyState')==='complete')break}};
await send('Page.enable');await send('Runtime.enable');
const pages=['index.html','drill.html?board=special&unit=2','drill.html?unit=2&sec=2.7.T19&i=1','exam.html?mode=quiz&unit=1','wrong.html','history.html','jiangyi.html','about.html'];
const vps=[[390,844],[1024,768]];
for(const [w,h] of vps){
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<600});
  for(const pg of pages){
    logs.length=0;
    await goto(`${BASE}/${pg}`);
    await sleep(1600);
    const r=await ev(`(()=>{const d=document.documentElement;
      const over=[...document.querySelectorAll('body *')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.right>innerWidth+2&&getComputedStyle(e).position!=='fixed'}).slice(0,4).map(e=>(e.tagName+'.'+String(e.className).split(' ')[0]+' r='+Math.round(e.getBoundingClientRect().right)));
      return {scrollW:d.scrollWidth,winW:innerWidth,overflowX:d.scrollWidth>innerWidth+1,widest:over,cjkTitle:document.title};})()`);
    console.log(`${w} ${pg.padEnd(38)} overflowX=${r.overflowX} scrollW=${r.scrollW} wide=${JSON.stringify(r.widest)} errs=${logs.length?JSON.stringify(logs.slice(0,3)):'-'}`);
  }
}
await send('Browser.close').catch(()=>{});
