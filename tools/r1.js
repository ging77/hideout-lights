// ======================= LIGHT MODELS (Govee published specs) =======================
const SPEC = {
  H7057: { kind:'flood', label:'Flood kit', heads:4, lm:1000, spec:'Flood Lights 2 · 4 heads per kit · 1,000 lm each · 2700–6500 K',
    can:['Own colour per head','50+ scenes','Music mode (built-in mic)','Warm–cool white'] },
  H7070: { kind:'projector', label:'Projector', spec:'Outdoor Projector · colour aurora + RGB laser · reaches about 10 m',
    can:['Aurora wash','16 laser patterns','50+ scenes','3 motion modes (in its scenes)'] },
  H60A1: { kind:'ceiling', label:'Ceiling light', lm:2400, spec:'12-inch (30 cm) round · 2,400 lm · 2200–6500 K · colour ring',
    can:['White main light','Colour ring','70+ scenes','Music mode on the ring'] },
  H7020: { kind:'string', label:'String lights', bulbs:15, len:15, spec:'15 m festoon · 15 bulbs, each its own colour',
    can:['Colour per bulb','40+ scenes','4 music modes (built-in mic)','DIY'] },
  H61A8: { kind:'rope', label:'Neon rope', len:10, spec:'10 m outdoor neon · colour changes along its length',
    can:['Colour along its length','64+ scenes','Music modes (built-in mic)','DIY'] },
};
const specOf = sku => SPEC[sku] || { kind:'ceiling', label:sku, spec:sku };
const DEFAULT_SEGS = { flood:4, string:15, rope:15, ceiling:12, projector:1 };

// ======================= DATA LAYER (live on the Mac, demo elsewhere) =======================
let LIVE = false, devices = [], scenes = [], currentScene = null, layout = {};
const DEMO_DEVICES = [
  ['demo-c1','H60A1'],['demo-c2','H60A1'],['demo-f1','H7057'],['demo-f2','H7057'],['demo-f3','H7057'],['demo-f4','H7057'],['demo-p1','H7070'],['demo-s1','H7020'],['demo-s2','H7020'],['demo-r1','H61A8'],
].map(([id,sku],i,a)=>{ const n=a.slice(0,i+1).filter(x=>x[1]===sku).length, tot=a.filter(x=>x[1]===sku).length, sp=specOf(sku);
  return { id, sku, name: sp.label + (tot>1?' '+n:''), via:'demo', cloud:true, hasScenes:true, hasLightScenes:true, hasDiy:true, segments: DEFAULT_SEGS[sp.kind],
    snapshots:[{name:'Friday night',value:1},{name:'Closing time',value:2}], music: sp.kind==='projector' ? [] : [{name:'Energic',value:1},{name:'Rhythm',value:2},{name:'Spectrum',value:3},{name:'Rolling',value:4}],
    toggles: sp.kind==='ceiling' ? ['mainLightToggle','backgroundLightToggle'] : sp.kind==='projector' ? [] : ['gradientToggle'],
    state:{ onOff:1, brightness:70, color:{r:255,g:150,b:60}, colorTemInKelvin:0 } }; });
const DEMO_GOVEE = { scenes:['Aurora','Fireworks','Candlelight','Ocean','Forest','Sunset','Party','Christmas','Halloween','Meteor','Breathe','Romantic'],
  diy:['Hideout warm chase','BLANK strobe'] };

let PIN = ''; try { PIN = localStorage.getItem('hideout-pin') || ''; } catch {}
const api = (u, b) => fetch(u, b === undefined ? { headers:{ 'x-pin':PIN } } : { method:'POST', headers:{'Content-Type':'application/json', 'x-pin':PIN}, body:JSON.stringify(b) });
function askPin(wrong) {                 // the Mac asks for the Hideout PIN (the Wi-Fi is shared with guests)
  const p = prompt(wrong ? 'Wrong PIN — try again' : 'Hideout Lights PIN'); if (p == null) return false;
  PIN = p.trim(); try { localStorage.setItem('hideout-pin', PIN); } catch {} return true;
}
async function init() {
  try {
    let r = await api('/api/state'), tries = 0;
    while (r.status === 401 && tries++ < 5 && askPin(tries > 1 || !!PIN)) r = await api('/api/state');
    if (r.status === 429) alert('Too many wrong PINs — wait 10 minutes and reload.');
    if (!r.ok) throw 0;
    const s = await r.json(); if (!Array.isArray(s.devices)) throw 0;
    LIVE = true; devices = s.devices; scenes = s.scenes; currentScene = s.scene;
    try { layout = await (await api('/api/layout')).json() || {}; } catch { layout = {}; }
  } catch {
    LIVE = false; devices = DEMO_DEVICES; scenes = DEMO_SCENES.map(([id,label])=>({id,label}));
    try { layout = JSON.parse(localStorage.getItem('hideout-layout') || '{}'); } catch { layout = {}; }
  }
  await loadMyScenes(); buildLights(); renderScenes(); updateStatus();
  if (LIVE) setInterval(poll, 300);
}
let polling = false, holdUntil = 0, PAGE_VERSION = null;
async function poll() {
  if (polling) return; polling = true;
  try {
    const r = await api('/api/state');
    if (r.status === 401) { polling = !askPin(true); return; }
    const s = await r.json();
    if (s.version) { if (!PAGE_VERSION) PAGE_VERSION = s.version; else if (s.version !== PAGE_VERSION) { location.reload(); return; } }   // the Mac updated itself: load the new page
    currentScene = s.scene; scenes = s.scenes;
    const ids = devices.map(d=>d.id).join();
    if (Date.now() > holdUntil) devices = s.devices;
    if (s.devices.map(d=>d.id).join() !== ids) { devices = s.devices; buildLights(); }
    renderScenes(false); updateStatus();
  } catch { $('#status').innerHTML = '<b>Offline</b>'; }
  polling = false;
}
function updateStatus() {
  const here = devices.filter(d => !d.status || ['on','off','unknown'].includes(d.status)).length;
  $('#status').innerHTML = LIVE ? `<b>Live</b> · ${here} light${here===1?'':'s'}` : '<b>Demo</b>';
}
const dev = id => devices.find(x => x.id === id);
function setLight(id, a) {               // a: {on, brightness, color, kelvin}
  const ids = id === 'all' ? devices.map(d=>d.id) : [id];
  ids.forEach(i => { const d = dev(i); if (d && !(id === 'all' && a.brightness && !('on' in a) && (d.state||{}).onOff === 0)) mergeState(d, a); });
  const onlyBri = Object.keys(a).every(k => k === 'brightness');      // brightness alone doesn't stop a running scene
  if ((id === 'all' || !LIVE) && !onlyBri) { stopDemoFx(); currentScene = null; renderScenes(false); }
  holdUntil = Date.now() + 1500;
  if (LIVE) api('/api/set', { ids: id === 'all' ? 'all' : [id], ...a });
}
function setSegment(id, segs, color) {
  const d = dev(id); if (!d) return; const st = d.state || (d.state = {});
  const n = Math.max(d.segments || 0, ...segs.map(x => x + 1));
  st.segments = st.segments || []; for (let i = 0; i < n; i++) if (!st.segments[i]) st.segments[i] = st.color || { r:255, g:255, b:255 };
  segs.forEach(i => st.segments[i] = color); st.onOff = 1; delete st.goveeScene;
  holdUntil = Date.now() + 1500;
  if (LIVE) api('/api/segment', { id, segments: segs, color });
}
let BPM = 124;                        // tempo used to preview music modes in the 3D (the real lights listen through their own microphones)
function runGoveeScene(id, sc, kind = 'scenes', music, part = 'both') {   // part (ceiling light): 'ring', 'main' or 'both'
  const d = dev(id); if (!d) return; const st = d.state || (d.state = {}); st.onOff = 1;
  if (part !== 'main') { Object.assign(st, { goveeScene: sc.name, goveeKind: kind, goveeValue: sc.value }); delete st.segments; }
  if (part === 'main' || (part === 'both' && specOf(d.sku).kind === 'ceiling')) st.mainFx = { name: sc.name, kind, value: sc.value }; else if (part === 'ring') delete st.mainFx;
  if (kind === 'music') st.music = Object.assign({ sensitivity:100, autoColor:1 }, st.music || {}, music || {});
  if (!LIVE) stopDemoFx();
  holdUntil = Date.now() + 1500;
  if (LIVE) api('/api/govee-scene', Object.assign({ id, name: sc.name, value: sc.value, kind, part }, kind === 'music' ? st.music : {}));
}
function musicAll() {                 // every light that has a music mode starts listening
  devices.forEach(d => { if (d.music && d.music.length) runGoveeScene(d.id, d.music[0], 'music'); });
  currentScene = 'music'; renderScenes(false);
}
function setToggle(id, instance, v) {
  const d = dev(id); if (!d) return; const st = d.state || (d.state = {}); st.toggles = Object.assign(st.toggles || {}, { [instance]: v ? 1 : 0 });
  holdUntil = Date.now() + 1500; if (LIVE) api('/api/toggle', { id, instance, value: v ? 1 : 0 });
}
// a colour gradient along the light's colour zones (strings, rope, flood kit heads, ceiling ring) — one Govee cloud call per band
function applyGradient(id, colors) {
  const d = dev(id); if (!d) return; const st = d.state || (d.state = {}), n = d.segments || DEFAULT_SEGS[specOf(d.sku).kind] || 15;
  st.onOff = 1; delete st.goveeScene; delete st.goveeKind; st.segments = [];
  for (let i = 0; i < n; i++) st.segments[i] = colors[Math.min(colors.length - 1, Math.floor(i * colors.length / n))];
  holdUntil = Date.now() + 4000;
  if (LIVE) api('/api/gradient', { id, colors });
}
function mergeState(d, a) {
  const s = d.state || (d.state = {});
  if ('on' in a) s.onOff = a.on ? 1 : 0;
  if ('brightness' in a) s.brightness = a.brightness;
  const clr = () => { if (!a.keepSeg) delete s.segments; if (!a.keepFx) { delete s.goveeScene; delete s.goveeKind; } delete s.mainFx; };   // keepFx: only the ceiling's main light changed, the ring's effect keeps running
  if (a.color) { s.color = a.color; s.colorTemInKelvin = 0; clr(); }
  if (a.kelvin) { s.colorTemInKelvin = a.kelvin; clr(); }
}
function runScene(id) {
  currentScene = id; renderScenes(false); holdUntil = 0;
  if (LIVE) api('/api/scene', { id }); else if (String(id).startsWith('my:')) demoMyScene(MY.find(m => 'my:' + m.id === id)); else demoScene(id);
}
// ---- your own scenes: save the current look of every light, with an optional movement ----
let MY = [];
async function loadMyScenes() {
  if (LIVE) { try { MY = await (await api('/api/my-scenes')).json() || []; } catch { MY = []; } }
  else { try { MY = JSON.parse(localStorage.getItem('hideout-myscenes') || '[]'); } catch { MY = []; } }
  if (!LIVE) scenes = DEMO_SCENES.map(([id,label])=>({id,label})).concat(MY.map(m => ({ id:'my:' + m.id, label:m.name, mine:true })));
}
function storeMyScenes() {
  if (LIVE) api('/api/my-scenes', MY); else { try { localStorage.setItem('hideout-myscenes', JSON.stringify(MY)); } catch {} }
  const base = scenes.filter(x => !x.mine); scenes = base.concat(MY.map(m => ({ id:'my:' + m.id, label:m.name, mine:true }))); renderScenes();
}
function lookNow() {
  const lights = {};
  devices.forEach(d => { const s = d.state || {};
    lights[d.id] = s.onOff === 0 ? { on:false } : Object.assign({ on:true, brightness: Math.round(s.brightness ?? 70) },
      s.colorTemInKelvin ? { kelvin: s.colorTemInKelvin } : { color: s.color || { r:255, g:200, b:150 } }, s.segments ? { segments: s.segments.slice() } : {}); });
  return lights;
}
function saveMyScene(name, effect) { const m = { id: Date.now().toString(36), name: name || 'My scene', effect, lights: lookNow() }; MY.push(m); storeMyScenes(); return m; }
function updateMyScene(id) { const m = MY.find(x => x.id === id); if (!m) return null; m.lights = lookNow(); storeMyScenes(); return m; }
function deleteMyScene(id) { MY = MY.filter(m => m.id !== id); if (currentScene === 'my:' + id) currentScene = null; storeMyScenes(); }
function demoMyScene(m) {
  if (!m) return; stopDemoFx(); const ds = [];
  devices.forEach(d => { const L = m.lights[d.id]; if (!L) return; ds.push([d, L]);
    if (L.on === false) return mergeState(d, { on:false });
    mergeState(d, Object.assign({ on:true, brightness:L.brightness }, L.kelvin ? { kelvin:L.kelvin } : { color:L.color }));
    if (L.segments) d.state.segments = L.segments.slice(); });
  const live = ds.filter(([d, L]) => L.on !== false); let t = 0;
  if (m.effect === 'flicker') demoTimer = setInterval(() => live.forEach(([d, L]) => { if (Math.random() < .6) d.state.brightness = L.brightness * rnd(.45, 1); }), 180);
  if (m.effect === 'pulse') demoTimer = setInterval(() => { t += 200; live.forEach(([d, L]) => d.state.brightness = L.brightness * (.2 + .8*(.5 + .5*Math.sin(t/600)))); }, 200);
  if (m.effect === 'drift') demoTimer = setInterval(() => { t += 500; live.forEach(([d, L], i) => { if (!L.kelvin && L.color) d.state.color = hueShift(L.color, Math.sin(t/4000 + i)*35); }); }, 500);
}
function hueShift(c, deg) { const col = new THREE.Color(c.r/255, c.g/255, c.b/255), h = {}; col.getHSL(h); col.setHSL(((h.h + deg/360) % 1 + 1) % 1, h.s, h.l); return { r:col.r*255, g:col.g*255, b:col.b*255 }; }
function saveLayout() {
  if (LIVE) api('/api/layout', layout); else { try { localStorage.setItem('hideout-layout', JSON.stringify(layout)); } catch {} }
}

// ---- demo scenes (same as the Mac program) ----
const DEMO_SCENES = [['warm','Warm'],['sunset','Sunset'],['bonfire','Bonfire'],['blank','BLANK'],['pulse','Pulse'],['rainbow','Slow colour'],['chill','Chill blue'],['off','All off']];
let demoTimer = null; const stopDemoFx = () => { clearInterval(demoTimer); demoTimer = null; };
const rnd = (a,b) => a + Math.random()*(b-a);
const hsv = (h,s=1,v=1) => { const f=n=>{const k=(n+h/60)%6; return Math.round(255*(v-v*s*Math.max(0,Math.min(k,4-k,1))));}; return {r:f(5),g:f(3),b:f(1)}; };
function demoScene(id) {
  stopDemoFx(); const ds = devices, m = (d,a) => mergeState(d,a);
  if (id==='warm') ds.forEach(d=>m(d,{on:true,kelvin:2700,brightness:70}));
  if (id==='sunset') { const c=[{r:255,g:90,b:20},{r:255,g:40,b:60},{r:200,g:30,b:120},{r:255,g:140,b:30}]; ds.forEach((d,i)=>m(d,{on:true,color:c[i%4],brightness:60})); }
  if (id==='bonfire') { ds.forEach(d=>m(d,{on:true})); demoTimer=setInterval(()=>ds.forEach(d=>{ if(Math.random()<.6) m(d,{color:{r:255,g:Math.round(rnd(40,120)),b:Math.round(rnd(0,15))},brightness:rnd(35,100)}); }),180); }
  if (id==='blank') ds.forEach(d=>m(d,{on:true,kelvin:6500,brightness:100}));
  if (id==='pulse') { ds.forEach(d=>m(d,{on:true,color:{r:255,g:255,b:255}})); let t=0; demoTimer=setInterval(()=>{t+=200; const b=15+85*(.5+.5*Math.sin(t/600)); ds.forEach(d=>m(d,{brightness:b}));},200); }
  if (id==='rainbow') { ds.forEach(d=>m(d,{on:true,brightness:80})); let t=0; demoTimer=setInterval(()=>{t+=400; ds.forEach((d,i)=>m(d,{color:hsv((t/60+i*70)%360)}));},400); }
  if (id==='chill') ds.forEach((d,i)=>m(d,{on:true,color:i%2?{r:20,g:60,b:255}:{r:0,g:160,b:200},brightness:45}));
  if (id==='off') ds.forEach(d=>m(d,{on:false}));
}

