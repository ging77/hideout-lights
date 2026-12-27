/* On the Hideout Mac the toolbox keeps its map on the Mac itself, in place of the online database. */
window.LOCAL={pin:'',ok:false,ask:null,tint:()=>null,
 async api(u,b){const go=()=>fetch(u,b===undefined?{headers:{'x-pin':this.pin}}:{method:'POST',headers:{'Content-Type':'application/json','x-pin':this.pin},body:JSON.stringify(b)});
  let r=await go();for(let i=0;r.status===401&&i<4;i++){const had=this.pin;if(!this.ask){const p=prompt(i||had?'That PIN is not right. Hideout PIN:':'Hideout PIN:');if(!p)break;this.pin=p.trim();try{localStorage.setItem('hideout-pin',this.pin)}catch(e){}}r=await go()}
  if(r.status===429)throw Error('locked');if(!r.ok)throw Error(r.status);return r.json()}};
try{LOCAL.pin=localStorage.getItem('hideout-pin')||''}catch(e){}
{const snap=d=>({exists:!!d,data:()=>d});let first=null;
 /* whichever is newer: what was saved on this Mac, or the map that came with the last update */
 const load=async()=>{const[mine,seed]=await Promise.all([LOCAL.api('/api/toolbox'),first||(first=fetch('seed.json').then(r=>r.json()).catch(()=>({})))]);return p=>{const a=mine[p],b=seed[p];return a&&b?((a.savedAt||'')>=(b.savedAt||'')?a:b):a||b}};
 let last=null,at=0;const both=()=>{if(!last||Date.now()-at>150){at=Date.now();last=load()}return last};
 window.claude={use:async n=>n==='db'?{doc:p=>({get:async()=>snap((await both())(p)),set:async v=>{await LOCAL.api('/api/toolbox',{path:p,data:v});last=null}})}:null}}
