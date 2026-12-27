/* On the Hideout Mac: the toolbox as it is online, plus the real lights. Loaded after app.js. */
{const L=LOCAL,api=(u,b)=>L.api(u,b);let devs=[],state=null,sig='',hold=0,ver=null,fails=0;
 const here=d=>!d.status||['on','off','unknown'].includes(d.status),devOf=l=>devs.find(d=>d.id===l.dev);
 const num=c=>((c.r&255)<<16)|((c.g&255)<<8)|(c.b&255),hex=c=>'#'+num(c).toString(16).padStart(6,'0'),rgb=h=>({r:parseInt(h.slice(1,3),16),g:parseInt(h.slice(3,5),16),b:parseInt(h.slice(5,7),16)});
 const colour=d=>{const s=d.state||{},g=(s.segments||[]).filter(Boolean);if(g.length&&!s.colorTemInKelvin){const m=k=>Math.round(g.reduce((a,c)=>a+c[k],0)/g.length);return{r:m('r'),g:m('g'),b:m('b')}}return d.shown||s.color||null};
 /* real colour and brightness; a light that isn't connected is drawn faint */
 L.tint=l=>{const d=devOf(l);if(!d||!here(d))return{c:WARM,k:.35};const s=d.state||{};if(s.onOff===0)return{c:WARM,k:.05};const c=colour(d);return{c:c&&num(c)?num(c):WARM,k:.35+.0065*(s.brightness??70)}};
 /* which real light is which: the same name first, then the same model in order. Remembered with the map */
 function bind(){let n=false;const ls=lights(),used=new Set();for(const l of ls)if(l.dev&&devs.some(d=>d.id===l.dev)&&!used.has(l.dev))used.add(l.dev);else if(l.dev&&used.has(l.dev)){delete l.dev;n=true}
  const free=f=>devs.find(d=>!used.has(d.id)&&f(d)),give=(l,d)=>{if(d){l.dev=d.id;used.add(d.id);n=true}},low=s=>String(s).toLowerCase().trim(),need_=()=>ls.filter(l=>!devOf(l));
  for(const l of need_())give(l,free(d=>d.sku===l.sku&&low(d.name)===low(l.name)));for(const l of need_())give(l,free(d=>d.sku===l.sku));
  for(const d of devs)if(!used.has(d.id)&&SPEC[d.sku]&&here(d)){kit.items.push({id:'light-'+d.id.replace(/\W/g,'').slice(-8),k:'light',sku:d.sku,name:d.name,at:null,dev:d.id,hex:'#ffb46b',bri:70,on:true});used.add(d.id);n=true}
  for(const l of ls){const d=devOf(l);if(d&&d.name&&d.name!==l.name){l.name=d.name;n=true}}return n}
 let sent='';function follow(){const o={};for(const l of lights()){if(!l.dev||!placed(l))continue;const w=wrapOf(l);o[l.dev]=w?{wrap:{tree:G.trunks.indexOf(w),top:l.at.wrap.top},path:pathOf(l)}:l.at}const t=JSON.stringify(o);if(t!==sent&&t!=='{}'){sent=t;api('/api/layout-from-map',o).catch(()=>{sent=''})}}
 async function poll(){if(!G||!canSave||document.hidden)return;try{const s=await api('/api/state');fails=0;if(ver&&s.version!==ver){location.reload();return}ver=s.version;state=s;if(Date.now()>hold)devs=s.devices||[];
   if(!drag&&!mode&&bind()){done('kit')}
   const t=JSON.stringify(devs.map(d=>[d.id,d.status,d.shown,d.state&&[d.state.onOff,d.state.brightness,d.state.color,d.state.segments]]));if(t!==sig&&!drag){sig=t;buildLights();draw();show()}if(!need.size&&!drag)follow()}catch(e){if(++fails===4){say('The Hideout Mac is not answering')}}}
 (async()=>{for(;;){await poll();await new Promise(r=>setTimeout(r,700))}})();
 const set=(d,a)=>{hold=Date.now()+1500;const s=d.state||(d.state={});if('on'in a)s.onOff=a.on?1:0;if('brightness'in a)s.brightness=a.brightness;if(a.color){s.color=a.color;d.shown=a.color;delete s.segments;s.colorTemInKelvin=0;s.onOff=1}if(a.kelvin){d.shown={r:255,g:a.kelvin>4000?245:180,b:a.kelvin>4000?235:107};delete s.segments;s.onOff=1}buildLights();draw();show();return api('/api/set',{ids:[d.id],...a}).catch(()=>say('Could not reach the light'))};
 /* blink the real light three times, then leave it as it was */
 async function find(d){const was=(d.state||{}).onOff!==0;for(let i=0;i<3;i++){await set(d,{on:!was});await new Promise(r=>setTimeout(r,650));await set(d,{on:was});await new Promise(r=>setTimeout(r,650))}}
 let upd=null;const show=()=>{if(upd)upd()};
 const range=(n,v,f)=>{const w=el(`<label><span></span><input type="range" min="1" max="100" step="1"></label>`),i=w.lastChild,t=()=>w.firstChild.textContent=`${n} ${i.value}%`;i.value=v;t();let tm=0,busy=false;i.oninput=()=>{busy=true;t();clearTimeout(tm);tm=setTimeout(()=>f(+i.value),90)};i.onchange=()=>{busy=false};w.put=v=>{if(!busy){i.value=v;t()}};return w};
 const base=sheet;sheet=function(){base();upd=null;const l=cur();if(!l||sel.t!=='k'||(mode&&!mode.place))return;const S=$('sheet'),d=devOf(l);if(!placed(l)&&!d)return;const box=el('<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:10px"></div>');S.append(box);
  if(!d){box.append(el('<p style="margin:0">No real light of this kind found on the Wi-Fi.</p>'));return}
  if(!here(d))box.append(el('<p style="margin:0 0 8px">Not connected right now. Check its power and Wi-Fi.</p>'));
  const row=el('<div class="row"></div>'),on=btn('',()=>{const e=devOf(l);set(e,{on:(e.state||{}).onOff===0})}),f=btn('Find it',async()=>{f.disabled=true;say('Blinking the real light');await find(devOf(l));f.disabled=false;say('')});f.title='Blink the real light';row.append(on,f);
  const same=devs.filter(x=>x.sku===l.sku);if(same.length>1){const n=btn('Not this one',()=>{const i=same.findIndex(x=>x.id===l.dev),x=same[(i+1)%same.length],o=lights().find(q=>q.dev===x.id);push();if(o)o.dev=l.dev;l.dev=x.id;bind();done('kit');say('Now '+x.name)});n.title='Use the next light of the same kind here';row.append(n)}box.append(row);
  const b=range('Brightness',(d.state||{}).brightness??70,v=>set(devOf(l),{brightness:v}));box.append(b);
  const c=el('<div class="row" role="group" aria-label="Colour" style="gap:5px;flex-wrap:nowrap"></div>');for(const[n,v]of[['Warm white',2700],['White',5500],['Orange','#ff6a14'],['Red','#ff1e1e'],['Pink','#ff2d9b'],['Purple','#8a2dff'],['Blue','#1e46ff'],['Cyan','#00c8e6'],['Green','#1ee650']]){const q=btn('',()=>set(devOf(l),typeof v==='number'?{on:true,kelvin:v}:{on:true,color:rgb(v)}));q.ariaLabel=q.title=n;q.style.cssText=`flex:1 1 0;max-width:30px;width:auto;min-height:0;aspect-ratio:1;padding:0;border-radius:50%;background:${v===2700?'#ffb46b':v===5500?'#fff6ea':v}`;c.append(q)}
  const p=el('<input type="color" aria-label="Any colour" title="Any colour" style="flex:1 1 0;max-width:34px;height:28px;padding:0;border:1px solid var(--line);border-radius:8px;background:none">');{const q=colour(d);p.value=q?hex(q):'#ffb46b'}p.oninput=()=>{clearTimeout(p.tm);p.tm=setTimeout(()=>set(devOf(l),{on:true,color:rgb(p.value)}),120)};c.append(p);box.append(c);
  upd=()=>{const e=devOf(l);if(!e||!on.isConnected)return;const is=(e.state||{}).onOff!==0;on.textContent=is?'Turn off':'Turn on';b.put((e.state||{}).brightness??70)};upd();lift()};
 /* the ⋯ menu gets all lights and the scenes on top */
 const more=$('dots').onclick;$('dots').onclick=e=>{more(e);const M=$('more');if(M.hidden)return;const n=devs.filter(here).length,top=document.createDocumentFragment();top.append(el(`<h2>All lights · ${n} of ${devs.length} connected</h2>`));
  const run=(id)=>{say('');api('/api/scene',{id}).catch(()=>say('Could not reach the lights'));closeMenus()},on=devs.filter(d=>here(d)&&(d.state||{}).onOff!==0),av=on.length?Math.round(on.reduce((s,d)=>s+((d.state||{}).brightness??70),0)/on.length):70;
  const w=range('Brightness',av,v=>api('/api/set',{ids:'all',brightness:v}).catch(()=>{}));w.style.padding='4px 10px';top.append(w);
  for(const s of(state&&state.scenes)||[]){const b=btn(s.label,()=>run(s.id));if(state.scene===s.id)b.append(el('<small>on</small>'));top.append(b)}
  top.append(btn('Colours, effects and music',()=>{location.href='lights.html'}));M.prepend(top)}}
