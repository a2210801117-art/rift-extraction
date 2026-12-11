// Verify /game prefix deployment: static, API, WebSocket handshake.
import websocket from 'ws';
const BASE='http://127.0.0.1:5186';
const report={};
async function get(p){const r=await fetch(BASE+p);return {status:r.status,ct:r.headers.get('content-type'),len:(await r.text()).length};}
report.page=await get('/game/');
report.asset=await get('/game/assets/ui-ai/rift-emblem.png');
report.js=await get('/game/src/main.js');
report.healthz=await get('/game/healthz');
report.root=await get('/'); // should still work (URL_PREFIX doesn't break non-prefixed)
// API join
const jr=await fetch(BASE+'/game/api/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({room:'dep-test',name:'T',hero:'ezreal',mode:'coop',create:true})});
report.join={status:jr.status,body:await jr.text()};
let j;try{j=JSON.parse(report.join.body);}catch{}
// WS handshake through /game/ws
if(j&&j.id!=null){
  report.ws=await new Promise(res=>{
    let done=false;
    const ws=new websocket(`ws://127.0.0.1:5186/game/ws?room=${j.code}&id=${j.id}`);
    const t=setTimeout(()=>{if(!done){done=true;ws.terminate();res({ok:false,reason:'timeout'});}},3000);
    ws.on('open',()=>{if(!done){done=true;clearTimeout(t);ws.close();res({ok:true});}});
    ws.on('error',e=>{if(!done){done=true;clearTimeout(t);res({ok:false,reason:String(e.message)});}});
  });
}
console.log(JSON.stringify(report,null,2));
