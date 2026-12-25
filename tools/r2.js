// ======================= LIGHTS IN 3D =======================
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32,32,0,32,32,32); r.addColorStop(0,'rgba(255,255,255,1)'); r.addColorStop(.25,'rgba(255,255,255,.45)'); r.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0,0,64,64); return new THREE.CanvasTexture(c); })();
const glow = (size, onTop) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map:glowTex, color:0xffffff, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, depthTest:!onTop })); s.scale.setScalar(size); if (onTop) s.renderOrder = 10; return s; };
const basic = () => new THREE.MeshBasicMaterial({ color:0x000000 });

// Lights not placed yet wait in two rows along the entrance path by the gate
function waitingSpot(i) { const r = Math.floor(i/8), j = i%8; return [23.4 - j*0.75 + r*0.9, 0, 20.3 + j*0.75 + r*0.2]; }
function defaultFixture(kind, i) {
  const [x,,z] = waitingSpot(i);
  if (kind === 'string' || kind === 'rope') return { unplaced:true, path:[[x-.35,1.2,z-.35],[x+.35,1.2,z+.35]] };
  return { unplaced:true, pos:[x, kind==='ceiling'?2.3:0.35, z], aim:[x-3, 0, z+1] };
}
// Neon / string wrapped round a pine trunk like a snake: a helix that follows the real (curved, leaning) trunk from the garden scene.
function wrapPath(ti, topH, len) {
  const T = (globalThis.TRUNKS || [])[ti]; if (!T) return null;
  const curve = new THREE.CatmullRomCurve3(T.pts), base = T.pts[0], N = 240, s = [];
  for (let i = 0; i <= N; i++) s.push(curve.getPoint(i/N));
  const full = s[N].y - base.y, h0 = .3, h1 = Math.max(h0 + .4, Math.min(topH, full - .5));
  let u0 = 0, u1 = 1; for (let i = 0; i <= N; i++) { const h = s[i].y - base.y; if (h < h0) u0 = i/N; if (h < h1) u1 = i/N; }
  let span = 0; for (let i = Math.round(u0*N); i < Math.round(u1*N); i++) span += s[i].distanceTo(s[i+1]);
  const rad = .27, turns = Math.sqrt(Math.max(.01, len*len - span*span)) / (2*Math.PI*rad), M = Math.max(40, Math.round(turns*16)), pts = [];
  const up = new THREE.Vector3(0,1,0), ax = new THREE.Vector3(1,0,0);
  for (let i = 0; i <= M; i++) { const f = i/M, u = u0 + (u1-u0)*f, p = curve.getPoint(u), t = curve.getTangent(u);
    const n1 = new THREE.Vector3().crossVectors(t, Math.abs(t.y) > .95 ? ax : up).normalize(), n2 = new THREE.Vector3().crossVectors(t, n1);
    const a = f*turns*2*Math.PI, w = p.addScaledVector(n1, Math.cos(a)*rad).addScaledVector(n2, Math.sin(a)*rad);
    const q = toPlan(w); pts.push([q.x, q.y, q.z]); }
  return pts;
}
function nearestTrunk(wp) {          // wp: a world point you tapped; returns the trunk index or -1
  let best = -1, bd = 2.2; (globalThis.TRUNKS || []).forEach((T, i) => T.pts.forEach(p => { const d = Math.hypot(p.x - wp.x, p.z - wp.z) + Math.max(0, p.y - wp.y - 1.5) * .3; if (d < bd) { bd = d; best = i; } }));
  return best;
}
const pathLen = pts => pts.reduce((s,p,i)=> i ? s + Math.hypot(p[0]-pts[i-1][0], p[1]-pts[i-1][1], p[2]-pts[i-1][2]) : 0, 0);

const units = new Map(); const pickLights = [], paintTargets = [];
const ukey = (id, head) => head == null ? id : id + '#' + head;
function clearLights() { units.forEach(o => LG.remove(o.group)); units.clear(); pickLights.length = 0; paintTargets.length = 0; }
let buildLights = function () {
  clearLights(); let wait = 0;
  devices.forEach(d => {
    const sp = specOf(d.sku), k = sp.kind;
    if (k === 'flood') {
      const L = layout[d.id] || (layout[d.id] = {});
      if (!L.heads) { L.heads = []; if (L.pos) L.heads.push({ pos:L.pos, aim:L.aim }); delete L.pos; delete L.aim; }
      for (let h = 0; h < sp.heads; h++) { if (!L.heads[h]) L.heads[h] = defaultFixture(k, wait); wait++; addUnit(d, h, L.heads[h]); }
    } else { if (!layout[d.id]) layout[d.id] = defaultFixture(k, wait); wait++; addUnit(d, null, layout[d.id]); }
  });
  refreshSelection(); renderPlaceList();
}
function segCount(d) { return d.segments || d.state?.segments?.length || DEFAULT_SEGS[specOf(d.sku).kind] || 1; }

// where light lands: a soft additive pool on the ground or a wall (cheap: no real-time lighting)
const POOLTEX = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64,64,0,64,64,64);
  g.addColorStop(0,'rgba(255,255,255,1)'); g.addColorStop(.35,'rgba(255,255,255,.55)'); g.addColorStop(1,'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0,0,128,128); return new THREE.CanvasTexture(c); })();
const POOLGEO = new THREE.PlaneGeometry(2, 2);
function pool(at, rx, rz, faceTo) {           // at: plan point; rx/rz: radii in metres; faceTo: for a wall, the point it faces
  const m = new THREE.Mesh(POOLGEO, new THREE.MeshBasicMaterial({ map:POOLTEX, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, color:0x000000, polygonOffset:true, polygonOffsetFactor:-4 }));
  m.position.copy(at); m.renderOrder = 2;
  if (faceTo) { m.lookAt(faceTo); m.translateZ(.05); m.scale.set(rx, rx, 1); }
  else { m.rotation.x = -Math.PI/2; m.position.y = levelHeight(at.x, at.z) + .05; m.scale.set(rx, rz, 1); }
  return m;
}
function addUnit(d, head, L) {
  const sp = specOf(d.sku), k = sp.kind, group = new THREE.Group();
  const o = { id:d.id, head, k, L, group, els:[] };      // els: [{seg, cur:Color, curB, set(col, b, lit)}]
  const el = (seg, set) => { const e = { seg, cur:new THREE.Color(0,0,0), curB:0, set }; o.els.push(e); return e; };
  const nseg = segCount(d);

  if (k === 'string' || k === 'rope') {
    const pts = L.path.map(p => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(pts.length > 1 ? pts : [pts[0], pts[0].clone().add(new THREE.Vector3(.5,0,0))]);
    o.realLen = sp.len; o.drawnLen = pathLen(L.path);
    if (k === 'string') {
      const wire = curve.getSpacedPoints(80).map((p,j,a)=>{ const t=j/(a.length-1), seg=(t*(pts.length-1))%1; return p.clone().add(new THREE.Vector3(0,-.3*Math.sin(Math.PI*seg),0)); });
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wire), new THREE.LineBasicMaterial({ color:'#1a1a1a' })));
      const n = sp.bulbs;
      for (let j = 0; j < n; j++) { const p = wire[Math.round((j+.5)/n*(wire.length-1))];
        const b = new THREE.Mesh(new THREE.SphereGeometry(.06,10,8), basic()); b.scale.y = 1.4; b.position.copy(p).y -= .1; group.add(b);
        const gl = glow(.85); gl.position.copy(b.position); group.add(gl); b.userData.paint = { id:d.id, seg:Math.floor(j*nseg/n) }; paintTargets.push(b);
        el(Math.floor(j*nseg/n), (c,bb,lit) => { b.material.color.copy(lit); gl.material.color.copy(c); gl.material.opacity = Math.min(1, bb); }); }
      o.light = new THREE.PointLight(0xffffff, 0, 10, 2); o.light.position.copy(curve.getPoint(.5)).y -= .3; o.lightEl = o.els[Math.floor(n/2)];
      o.pools = [0, .25, .5, .75, 1].map(t => { const q = pool(curve.getPoint(t), 2.2, 2.2); group.add(q); return q; }); o.poolK = .35;
    } else {
      const TS = Math.min(600, Math.max(24, pts.length*20)), RS = 6;
      const tube = new THREE.TubeGeometry(curve, TS, .035, RS, false);
      const cols = new Float32Array(tube.attributes.position.count*3); tube.setAttribute('color', new THREE.BufferAttribute(cols,3));
      const mesh = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ vertexColors:true })); group.add(mesh);
      const NG = Math.max(6, Math.round(curve.getLength()/0.6)), glows = [];
      curve.getSpacedPoints(NG-1).forEach((p, gi) => { const gl = glow(1); gl.position.copy(p); group.add(gl); glows.push(gl);
        const pk = new THREE.Mesh(new THREE.SphereGeometry(.22, 6, 4), new THREE.MeshBasicMaterial({ visible:false })); pk.position.copy(p); group.add(pk); pk.userData.paint = { id:d.id, seg:Math.min(nseg-1, Math.floor(gi/NG*nseg)) }; paintTargets.push(pk); });
      for (let s = 0; s < nseg; s++) el(s, (c,bb,lit) => {
        const a = tube.attributes.color; for (let i = 0; i <= TS; i++) if (Math.min(nseg-1, Math.floor(i/(TS+1)*nseg)) === s) for (let r = 0; r <= RS; r++) a.setXYZ(i*(RS+1)+r, lit.r, lit.g, lit.b);
        a.needsUpdate = true;
        glows.forEach((gl,gi) => { if (Math.min(nseg-1, Math.floor(gi/NG*nseg)) === s) { gl.material.color.copy(c); gl.material.opacity = Math.min(1, bb); } }); });
      o.light = new THREE.PointLight(0xffffff, 0, 9, 2); o.light.position.copy(curve.getPoint(.5)); o.lightEl = o.els[Math.floor(nseg/2)];
      o.pools = [0, .5, 1].map(t => { const q = pool(curve.getPoint(t), 1.8, 1.8); group.add(q); return q; }); o.poolK = .3;
    }
    o.anchor = curve.getPoint(.5);
  } else {
    const p = new THREE.Vector3(...L.pos);
    if (k === 'ceiling') {      // 30 cm disc: white centre panel + RGBIC ring
      const base = new THREE.Mesh(new THREE.CylinderGeometry(.155,.155,.05,32), new THREE.MeshPhongMaterial({ color:'#d9d9d9' })); base.position.copy(p).y += .03; group.add(base);
      const centre = new THREE.Mesh(new THREE.CircleGeometry(.11, 32), basic()); centre.rotation.x = Math.PI/2; centre.position.copy(p).y -= .001; group.add(centre);
      const RN = Math.min(nseg, 24);
      for (let s = 0; s < RN; s++) { const ring = new THREE.Mesh(new THREE.RingGeometry(.115,.15,6,1, s/RN*6.283, 6.283/RN*.92), basic()); ring.rotation.x = Math.PI/2; ring.position.copy(p).y -= .002; group.add(ring); ring.userData.paint = { id:d.id, seg:Math.floor(s*nseg/RN) }; paintTargets.push(ring);
        el(Math.floor(s*nseg/RN), (c,bb,lit) => ring.material.color.copy(lit)); }
      const halo = glow(3.6, true); halo.position.copy(p); group.add(halo);
      o.main = el(-1, (c,bb,lit) => { centre.material.color.copy(lit); halo.material.color.copy(c); halo.material.opacity = Math.min(1, bb*1.1); });
      o.light = new THREE.PointLight(0xffffff, 0, 11, 2); o.light.position.copy(p).y -= .2; o.lightEl = o.main;
      o.pools = [pool(p, 3.2, 3.2)]; group.add(o.pools[0]); o.poolK = .6;
    } else {                    // flood head or projector: housing + beam
      const aim = new THREE.Vector3(...L.aim), len = Math.max(1, p.distanceTo(aim));
      const ang = k === 'projector' ? .5 : .62;
      const housing = new THREE.Group(); housing.position.copy(p); housing.lookAt(aim); group.add(housing);
      const body = new THREE.Mesh(k==='projector' ? new THREE.BoxGeometry(.17,.2,.3) : new THREE.CylinderGeometry(.09,.11,.12,16), new THREE.MeshPhongMaterial({ color:'#25282d' }));
      if (k !== 'projector') body.rotation.x = Math.PI/2; housing.add(body);
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(.012,.012, Math.max(.05, p.y - levelHeight(p.x,p.z)), 6), new THREE.MeshPhongMaterial({ color:'#222' }));
      stake.position.set(p.x, (p.y + levelHeight(p.x,p.z))/2, p.z); if (p.y - levelHeight(p.x,p.z) < .8) group.add(stake);   // ground stake only for lights near the ground
      const lens = new THREE.Mesh(new THREE.CircleGeometry(k==='projector'?.05:.085, 20), basic()); lens.position.z = k==='projector'?.151:.061; housing.add(lens);
      const halo = glow(k==='projector' ? 1.6 : 2.4, true); halo.position.copy(p); group.add(halo);
      o.light = new THREE.SpotLight(0xffffff, 0, 30, ang, .6, 1.8); o.light.position.copy(p); o.light.target.position.copy(aim);
      { const R = Math.min(7, Math.max(.8, Math.tan(ang) * len)), onWall = aim.y - levelHeight(aim.x, aim.z) > .4;
        const flat = new THREE.Vector3(aim.x - p.x, 0, aim.z - p.z), slope = Math.max(.25, (p.y - aim.y) / len);
        const face = onWall && L.aimN ? aim.clone().add(new THREE.Vector3(...L.aimN)) : p;   // on a tree or wall the pool lies on that surface
        const q = onWall ? pool(aim, R, R, face) : pool(aim, R, Math.min(9, R / slope), null);
        if (!onWall && flat.lengthSq() > .01) q.rotation.z = Math.atan2(-flat.x, -flat.z);   // stretch the pool along the beam
        group.add(q); o.pools = [q]; o.poolK = k === 'projector' ? .55 : .8; o.aimPt = aim;
        const ah = new THREE.Mesh(new THREE.RingGeometry(.32, .48, 28), new THREE.MeshBasicMaterial({ color:'#ff7a2f', side:THREE.DoubleSide, transparent:true, depthTest:false }));
        const ap = new THREE.Mesh(new THREE.CircleGeometry(.9, 12), new THREE.MeshBasicMaterial({ visible:false, side:THREE.DoubleSide }));
        [ah, ap].forEach(x => { x.position.copy(aim); if (onWall) { x.lookAt(face); x.translateZ(.08); } else { x.rotation.x = -Math.PI/2; x.position.y = levelHeight(aim.x, aim.z) + .07; } group.add(x); });
        ah.renderOrder = 5; ah.visible = false; o.aimH = ah; o.aimPick = ap; ap.userData.aimOf = ukey(d.id, head); }
      // visible beam: faint haze that fades out within a few metres of the light, and fades where you look along it
      const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.tan(ang)*len, len, 28, 6, true), new THREE.ShaderMaterial({ transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide,
        uniforms:{ color:{ value:new THREE.Color(0,0,0) }, opacity:{ value:0 }, len:{ value:len } },
        vertexShader:'uniform float len; varying float vF; varying vec3 vN, vV; void main(){ vF = clamp(-(position.y - len*.5)/len, 0., 1.); vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
        fragmentShader:'uniform vec3 color; uniform float opacity; varying float vF; varying vec3 vN, vV; void main(){ float along = pow(1. - vF, 2.2); float edge = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(color*opacity*along*edge, 1.); }' }));
      cone.material.color = cone.material.uniforms.color.value; Object.defineProperty(cone.material, 'opacity', { get(){ return this.uniforms.opacity.value; }, set(v){ this.uniforms.opacity.value = v; } });
      cone.geometry.translate(0, -len/2, 0); cone.position.copy(p); cone.lookAt(aim); cone.rotateX(-Math.PI/2); group.add(cone); o.beam = cone;
      if (k === 'flood') {
        o.main = el(Math.floor(head*nseg/specOf(d.sku).heads), (c,bb,lit) => { lens.material.color.copy(lit); halo.material.color.copy(c); halo.material.opacity = Math.min(1,bb); cone.material.color.copy(c); cone.material.opacity = .55*bb; });
      } else {
        // projector: colour "aurora" wash + red/green/blue laser dots where the beam lands
        const R = Math.tan(ang)*len, disc = new THREE.Group(); disc.position.copy(aim); disc.lookAt(p); disc.translateZ(.03); group.add(disc); o.disc = disc;
        const aur = new THREE.ShaderMaterial({ transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
          uniforms:{ t:{value:0}, col:{value:new THREE.Color(0,0,0)}, b:{value:0} },
          vertexShader:'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
          fragmentShader:`varying vec2 v; uniform float t,b; uniform vec3 col;
            void main(){ vec2 q=v*2.-1.; float r=length(q); if(r>1.) discard;
              float w=0.; for(int i=0;i<3;i++){ float f=float(i); w+=smoothstep(.22,0.,abs(q.y-.45*sin(q.x*(2.+f)+t*(.5+.2*f)+f*2.)-.25*(f-1.))); }
              vec3 c=mix(col, col.gbr, .35*sin(t*.3+q.x*2.)+.35);
              gl_FragColor=vec4(c*w*(1.-r*r)*b*.9, 1.); }` });
        disc.add(new THREE.Mesh(new THREE.PlaneGeometry(R*2, R*2), aur));
        const N = 120, pos = new Float32Array(N*3), cl = new Float32Array(N*3), seeds = [];
        const LC = [[1,.05,.05],[.1,1,.15],[.15,.3,1]];
        for (let j=0;j<N;j++) { seeds.push([Math.random()*6.283, Math.sqrt(Math.random())*R*.95, rnd(-.25,.25)]); cl.set(LC[j%3], j*3); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos,3)); g.setAttribute('color', new THREE.BufferAttribute(cl,3));
        const dots = new THREE.Points(g, new THREE.PointsMaterial({ size:.09, vertexColors:true, transparent:true, opacity:0, blending:THREE.AdditiveBlending, depthWrite:false }));
        disc.add(dots);
        o.anim = (tt) => { aur.uniforms.t.value = tt; const a = g.attributes.position;
          seeds.forEach(([ph, rr, sp], j) => { const an = ph + tt*sp; a.setXYZ(j, Math.cos(an)*rr, Math.sin(an)*rr, .01); }); a.needsUpdate = true; };
        o.main = el(-1, (c,bb,lit) => { lens.material.color.copy(lit); halo.material.color.copy(c); halo.material.opacity = Math.min(1,bb); cone.material.color.copy(c); cone.material.opacity = .3*bb;
          aur.uniforms.col.value.copy(c); aur.uniforms.b.value = bb; dots.material.opacity = Math.min(1, bb*1.2); });
      }
      o.lightEl = o.main;
    }
    o.anchor = p;
  }
  o.lumen = k==='flood'?2.2 : k==='ceiling'?1.8 : k==='projector'?2.2 : k==='string'?1.0 : 1.1;
  const pick = new THREE.Mesh(new THREE.SphereGeometry(.8, 8, 6), new THREE.MeshBasicMaterial({ visible:false }));
  pick.position.copy(o.anchor); pick.userData = { id:d.id, head }; group.add(pick); pickLights.push(pick);
  o.ring = new THREE.Mesh(new THREE.RingGeometry(.5,.64,32), new THREE.MeshBasicMaterial({ color:'#ff7a2f', side:THREE.DoubleSide, transparent:true, opacity:.9 }));
  o.ring.rotation.x = -Math.PI/2; o.ring.position.set(o.anchor.x, levelHeight(o.anchor.x,o.anchor.z)+.04, o.anchor.z); o.ring.visible = false; group.add(o.ring);
  if (L.unplaced) { const q = new THREE.Mesh(new THREE.ConeGeometry(.16,.36,4), new THREE.MeshBasicMaterial({ color:'#ff7a2f' })); q.rotation.x = Math.PI; q.position.copy(o.anchor).y += 1; group.add(q); o.mark = q; }
  if (head == null || head === 0) { const name = head === 0 ? d.name : unitName(d, head), cv = document.createElement('canvas'), x = cv.getContext('2d'); x.font = '600 34px -apple-system, system-ui, sans-serif';
    const w = Math.ceil(x.measureText(name).width) + 28; cv.width = w; cv.height = 52; x.font = '600 34px -apple-system, system-ui, sans-serif';
    x.fillStyle = 'rgba(10,12,18,.82)'; x.beginPath(); x.roundRect ? x.roundRect(0, 0, w, 52, 14) : x.rect(0, 0, w, 52); x.fill(); x.fillStyle = L.unplaced ? '#ff9a5c' : '#fff'; x.fillText(name, 14, 37);
    const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map:new THREE.CanvasTexture(cv), depthTest:false, transparent:true })); lab.renderOrder = 6;
    lab.scale.set(w / 52 * .55, .55, 1); lab.position.copy(o.anchor).y += 1.1; lab.visible = false; group.add(lab); o.label = lab; }
  LG.add(group); units.set(ukey(d.id, head), o);
}

function k2rgb(k) { const t = k/100; let r,g,b;
  if (t<=66) { r=255; g=99.47*Math.log(t)-161.12; b = t<=19 ? 0 : 138.52*Math.log(t-10)-305.04; }
  else { r=329.7*Math.pow(t-60,-.1332); g=288.12*Math.pow(t-60,-.0755); b=255; }
  const c=v=>Math.max(0,Math.min(255,v)); return { r:c(r), g:c(g), b:c(b) }; }
// Govee's own scenes, DIY scenes, snapshots and music modes run inside the light, and Govee doesn't report their colours.
// The preview picks a look from the scene's name, so "Ocean" looks like waves of blue and "Candlelight" flickers warm.
const mix = (a, b, f) => ({ r:a.r+(b.r-a.r)*f, g:a.g+(b.g-a.g)*f, b:a.b+(b.b-a.b)*f });
const C = h => ({ r:parseInt(h.slice(1,3),16), g:parseInt(h.slice(3,5),16), b:parseInt(h.slice(5,7),16) });
const pal = (cols, x) => { x = ((x % 1) + 1) % 1 * cols.length; const i = Math.floor(x); return mix(C(cols[i]), C(cols[(i+1) % cols.length]), x - i); };
const hash = n => { const x = Math.sin(n*127.1)*43758.5; return x - Math.floor(x); };
function goveePreview(name, kind, seg, n, t, salt) {
  const k = (name || '').toLowerCase(), u = Math.max(0, seg) / Math.max(1, n), tick = Math.floor(t*8);
  if (kind === 'music') { const beat = Math.pow(Math.max(0, Math.sin(t*Math.PI*2*2)), 6), c = hsv((t*25 + u*120 + salt*40) % 360); return [c, .25 + .75*beat]; }   // 120 bpm feel
  const test = re => re.test(k);
  if (test(/fire|flame|candle|bonfire|camp|torch/)) { const f = hash(tick + seg*13 + salt); return [mix(C('#ff3a05'), C('#ffb347'), f), .45 + .55*hash(tick*3 + seg + salt)]; }
  if (test(/aurora|northern|polar/)) return [pal(['#14e08a','#1a7cff','#7a2cff','#14e0c8'], u*.6 + t*.05), .55 + .45*Math.sin(t*.8 + u*6)];
  if (test(/ocean|sea|wave|water|river|rain|lake|beach/)) return [pal(['#0a3dff','#00b4d8','#48cae4','#0a3dff'], u + t*.12), .6 + .4*Math.sin(t*1.5 + u*8)];
  if (test(/forest|grass|spring|leaf|jungle|garden/)) return [pal(['#1f8a2e','#7bc043','#c8e06b','#1f8a2e'], u*.8 + t*.04), .8];
  if (test(/sunset|sunrise|dusk|dawn|morning|autumn/)) return [pal(['#ff5a14','#ff2a6d','#a020f0','#ffb03a'], u*.9 + t*.03), .85];
  if (test(/christmas|xmas|santa|holiday/)) return [hash(seg + Math.floor(t*1.5)) > .5 ? C('#ff1a1a') : C('#18c93a'), hash(seg*7 + tick) > .85 ? 1 : .7];
  if (test(/halloween|spooky|ghost|pumpkin/)) return [hash(seg + Math.floor(t)) > .5 ? C('#ff6a00') : C('#8a1cff'), .5 + .5*hash(tick + seg)];
  if (test(/firework|meteor|star|twinkle|sparkle|galaxy|night sky|snow/)) { const on = hash(seg*31 + tick + salt) > .78; return [on ? hsv(hash(seg + Math.floor(t*2))*360, .4) : C('#101830'), on ? 1 : .15]; }
  if (test(/lightning|storm|thunder|strobe|flash/)) return [C('#e8f0ff'), hash(tick*5 + salt) > .9 ? 1 : .05];
  if (test(/romant|love|valentine|heart|pink|rose/)) return [pal(['#ff2a6d','#ff7eb6','#c2185b'], u + t*.05), .55 + .25*Math.sin(t*2)];
  if (test(/breath|calm|relax|sleep|reading|cozy/)) return [C('#ffb46b'), .25 + .65*(.5 + .5*Math.sin(t*1.3))];
  if (test(/cyber|neon|synth|game|disco|party|dance|club|rave|energ/)) return [hsv((u*360 + t*160 + salt*60) % 360), .6 + .4*(hash(tick + seg) > .5 ? 1 : 0)];
  if (test(/rainbow|colorful|colourful|spectrum/)) return [hsv((u*360 + t*60) % 360), .9];
  return [hsv((u*200 + t*30 + salt*70) % 360, .8), .8];                      // anything else: a gentle colour chase along the light
}
// Music modes: the lights listen through their own microphones, so the 3D plays a simulated beat at BPM to show how each mode moves.
const fract = x => x - Math.floor(x);
function musicPreview(mode, seg, n, t, m, salt) {
  const k = (mode || '').toLowerCase(), u = Math.max(0, seg) / Math.max(1, n), beat = t*BPM/60, bi = Math.floor(beat), ph = fract(beat);
  const sens = (m.sensitivity ?? 100) / 100, kick = Math.pow(1 - ph, 3), bar = Math.floor(beat/4);
  const level = f => Math.min(1, (.35 + .65*hash(bi*7 + Math.floor(f*6) + salt)) * (.45 + .55*kick)) * (.4 + .6*sens);   // a made-up spectrum per beat
  const own = m.autoColor === 0 && m.rgb ? m.rgb : null, col = h => own || hsv(h % 360);
  if (/rhythm/.test(k)) return [col(bar*47 + salt*30), .15 + .85*kick*sens];
  if (/spectrum|bar/.test(k)) { const lit = u < level(u) ? 1 : .05; return [col(u*300 + bar*20), lit]; }
  if (/roll|wave|flow/.test(k)) return [col(u*360 - beat*90), .35 + .65*(.5 + .5*Math.sin((u - beat*.25)*Math.PI*4))*(.5 + .5*sens)];
  if (/calm|gentle|soft/.test(k)) return [col(beat*12 + u*60), .45 + .35*kick*sens];
  return [col(bi*83 + salt*40 + (n > 1 ? Math.floor(u*3)*120 : 0)), .2 + .8*kick*sens];          // Energic and anything else: punchy flashes on the beat
}
function colourFor(d, seg, t) {
  const s = d.state || {}; if (s.onOff === 0) return [{ r:0,g:0,b:0 }, 0];
  const b = Math.max(.02, (s.brightness ?? 70)/100), k = specOf(d.sku).kind, tg = s.toggles || {};
  if (k === 'ceiling') {                    // main light (seg -1) and colour ring are separate: each has its own colour or effect
    if (seg < 0) { if (tg.mainLightToggle === 0) return [{ r:0,g:0,b:0 }, 0];
      const f = s.mainFx; if (f) { const [c, m] = f.kind === 'music' ? musicPreview(f.name, 0, 1, t, s.music || {}, 3) : goveePreview(f.name, f.kind, 0, 1, t, 3); return [c, b * m]; }
      return [s.colorTemInKelvin ? k2rgb(s.colorTemInKelvin) : (s.color || { r:255, g:220, b:180 }), b]; }
    if (tg.backgroundLightToggle === 0) return [{ r:0,g:0,b:0 }, 0];
  }
  if (s.goveeScene && s.goveeKind === 'music') { const [c, f] = musicPreview(s.goveeScene, seg < 0 ? 0 : seg, segCount(d), t, s.music || {}, d.id.length % 7); return [c, b * f]; }
  if (s.goveeScene) { const [c, f] = goveePreview(s.goveeScene, s.goveeKind, seg < 0 ? 0 : seg, segCount(d), t, d.id.length % 7); return [c, b * f]; }
  if (seg >= 0 && s.segments && s.segments[seg]) return [s.segments[seg], b];
  return [s.colorTemInKelvin ? k2rgb(s.colorTemInKelvin) : (s.color || { r:255, g:220, b:180 }), b];
}

// ======================= RENDER LOOP =======================
const clock = new THREE.Clock(); let tAll = 0; const tmpC = new THREE.Color();
let tick = function () {
  const dt = Math.min(.05, clock.getDelta()); if (!placing) tAll += dt;   // placing: everything holds still
  const ease = 1 - Math.pow(.0001, dt);
  units.forEach(o => {
    const d = dev(o.id); if (!d) return;
    o.els.forEach(e => { const [c, b] = colourFor(d, e.seg, tAll); tmpC.setRGB(c.r/255, c.g/255, c.b/255);
      e.cur.lerp(tmpC, ease); e.curB += (b - e.curB) * ease;
      const lit = e.cur.clone().multiplyScalar(Math.min(1, .25 + e.curB)); e.set(e.cur, e.curB, lit); });
    // lights not placed yet only show as small markers by the gate: they don't light the garden
    if (o.pools && o.lightEl) { const v = o.L.unplaced ? 0 : Math.min(1, o.lightEl.curB) * o.poolK * (placing ? .45 : 1); o.pools.forEach(q => { q.visible = v > .01; q.material.color.copy(o.lightEl.cur).multiplyScalar(v); }); }
    if (o.beam) o.beam.visible = !o.L.unplaced; if (o.disc) o.disc.visible = !o.L.unplaced;
    if (o.label) { o.label.visible = placing; if (placing) { const s2 = Math.max(.5, camera.position.distanceTo(LG.localToWorld(o.anchor.clone())) / 22); o.label.scale.set(o.label.material.map.image.width / 52 * .55 * s2, .55 * s2, 1); } }
    if (o.aimH) { const on = placing && !o.L.unplaced && sel && sel.id === o.id && (sel.head === o.head || (groupKit && o.head != null)); o.aimH.visible = on; o.aimPick.visible = on; }
    if (o.anim) o.anim(tAll);
    if (o.mark) o.mark.position.y = o.anchor.y + 1 + (placing ? 0 : Math.sin(tAll*3)*.12);
    if (o.ring.visible) o.ring.material.opacity = placing ? .9 : .6 + .35*Math.sin(tAll*4);
  });
  controls.update();
}
setInterval(() => { if (placing) return;          // keep each button's colour dot in step with its light, without rebuilding the row
  const so = selUnit(); if (so && so.lightEl) $('#pickDot').style.background = so.lightEl.curB > .03 ? '#' + so.lightEl.cur.getHexString() : '#3a3f48';
  if ($('#lmenu').hidden) return;
  document.querySelectorAll('#lmenu [data-sel]').forEach(btn => { const o = units.get(ukey(btn.dataset.sel, btn.dataset.head === '' ? null : +btn.dataset.head)), dot = btn.querySelector('.dot');
    if (o && dot && o.lightEl) dot.style.background = o.lightEl.curB > .03 ? '#' + o.lightEl.cur.getHexString() : '#3a3f48'; }); }, 400);
let lastDraw = 0;
globalThis.HGFRAME = () => {          // at most ~30 frames a second: plenty for lights, much lighter for older Macs
  const now = performance.now(); if (now - lastDraw < 32) return; if (placing && now - lastPoke > 700) return; lastDraw = now;
  tick(); renderer.setRenderTarget(null); renderer.render(scene, camera); };

// ======================= UI =======================
let allOpen = false, mini = false, showCans = false, mySheet = false, myEffect = 'still', cpart = 'both';
let sel = null, placing = false, tool = null, drawPts = [], onlyPart = false, gScenes = null, painting = false, paintColor = { r:255, g:90, b:20 };   // sel = {id, head}
const selUnit = () => sel && units.get(ukey(sel.id, sel.head));
function renderScenes(rebuild = true) {
  const el = $('#scenes'); if (!el) return;
  const hasMusic = devices.some(d => d.music && d.music.length), want = scenes.length + (hasMusic ? 1 : 0);
  if (rebuild || el.children.length !== want + 1) el.innerHTML = (hasMusic ? `<button class="chip" data-music>♪ Music</button>` : '') + scenes.map(s => `<button class="chip ${s.mine?'mine':''}" data-scene="${s.id}">${esc(s.label)}</button>`).join('') + `<button class="chip add" id="myNew">＋ My scene</button>`;
  [...el.children].forEach(b => { if (b.id !== 'myNew') b.classList.toggle('on', b.dataset.scene ? b.dataset.scene === currentScene : currentScene === 'music'); });
}
function refreshSelection() { setTimeout(() => { briDrag = 0; syncBri(); }, 0); units.forEach(o => o.ring.visible = !!sel && o.id === sel.id && (sel.head == null || o.head === sel.head)); renderSheet(); }
function hex(c) { return '#' + [c.r,c.g,c.b].map(v => Math.round(v).toString(16).padStart(2,'0')).join(''); }
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SWATCHES = ['#ff5a14','#ffb03a','#ff2a4a','#c81ea0','#2a5cff','#00b4c8','#30d158','#ffffff'];
function unitName(d, head) { return esc(d.name) + (head != null ? ` · head ${head+1}` : ''); }
const EFFECTS = [['still','Still'],['flicker','Flicker'],['pulse','Pulse'],['drift','Colour drift']];
function renderMySheet() {
  const sh = $('#sheet'); sh.hidden = false;
  sh.innerHTML = `<div class="row"><div class="name">Save this look as a scene<div class="meta">Set the lights the way you want them, then name it. It saves every light's colour, brightness and painted bulbs.</div></div><button class="x" id="myClose">×</button></div>
    <input id="myName" class="txt" maxlength="24" placeholder="Name, e.g. Friday sunset" value="${esc($('#myName')?.value || '')}">
    <label class="sm">Movement</label><div class="tools">${EFFECTS.map(([k,n]) => `<button class="btn ${myEffect===k?'on':''}" data-eff="${k}">${n}</button>`).join('')}</div>
    <div class="tools"><button class="btn on" id="mySave">Save scene</button></div>
    ${MY.length ? `<label class="sm">Your scenes</label>${MY.map(m => `<div class="row trow"><span class="name" style="font-weight:500;font-size:14px">${esc(m.name)} <span class="meta">· ${(EFFECTS.find(e=>e[0]===m.effect)||EFFECTS[0])[1]}</span></span><button class="btn" data-myrun="${m.id}">Play</button><button class="btn" data-mydel="${m.id}">Delete</button></div>`).join('')}` : ''}`;
}
function renderSheet() {
  if (mySheet) return renderMySheet();
  const sh = $('#sheet'), d = sel && dev(sel.id), o = selUnit();
  if (!sel && allOpen && !placing) { sh.hidden = false;
    sh.innerHTML = `<div class="row"><div class="name">All lights<div class="meta one">Scenes for the whole garden, and your own saved scenes</div></div><button class="x" id="allClose">×</button></div>
      <div class="scenes wrap" id="scenes"></div>
      ${posPaste ? `<textarea id="posText" class="txt" rows="3" placeholder="Paste the positions here"></textarea><div class="tools"><button class="btn sm2 on" id="posApply">Place them</button><button class="btn sm2" id="posCancel">Cancel</button></div>`
        : `<div class="tools"><span class="meta">Light positions:</span><button class="btn sm2" id="posCopy">Copy</button><button class="btn sm2" id="posPaste">Paste</button></div>`}
      ${LIVE ? `<div class="tools"><span class="meta">${MACINFO ? `${esc(MACINFO.mac)} · version ${esc(MACINFO.version)}${MACINFO.update?.auto ? ` · ${MACINFO.update.error ? 'auto-update: ' + esc(MACINFO.update.error) : 'updates itself'}` : ''}` : 'The Mac'}</span><button class="btn sm2" id="macCheck">Check for update</button><label class="btn sm2" id="updLabel">Update from file…<input type="file" id="updFile" accept=".zip,application/zip" hidden></label><button class="btn sm2" id="macRestart">Restart</button></div>` : ''}`;
    if (LIVE) sh.insertAdjacentHTML('beforeend', REMOTE == null ? '' : REMOTE.setup
      ? `<div class="meta" style="margin-top:8px">Paste the tunnel token from Cloudflare (Zero Trust → Networks → Tunnels → your tunnel). The whole install command is fine too.</div><textarea id="tunTok" class="txt" rows="2" placeholder="Tunnel token"></textarea><div class="tools"><button class="btn sm2 on" id="tunSave">Save</button><button class="btn sm2" id="tunCancel">Cancel</button></div>`
      : `<div class="tools"><span class="meta">Away from Hideout: ${REMOTE.configured ? ({ on:'connected ✓', starting:'connecting…', restarting:'reconnecting…', downloading:'setting up…', error:'problem: ' + esc(REMOTE.note), off:'off' }[REMOTE.state] || esc(REMOTE.state)) : 'not set up'}</span>${REMOTE.configured ? `<button class="btn sm2" id="tunOff">Turn off</button>` : `<button class="btn sm2" id="tunSet">Set up…</button>`}</div>`);
    if (LIVE && (REMOTE == null || !REMOTE.setup)) api('/api/remote').then(r => r.json()).then(j => { const was = JSON.stringify(REMOTE); REMOTE = Object.assign(j, { setup:false }); if (was !== JSON.stringify(REMOTE) && allOpen && !sel) renderSheet(); }).catch(() => {});
    if (LIVE && !MACINFO) api('/api/info').then(r => r.json()).then(i => { MACINFO = i; if (allOpen && !sel) renderSheet(); }).catch(() => {});
    renderScenes(true); return; }
  if (!d || !o) { sh.hidden = true; return; }
  const s = d.state || {}, sp = specOf(d.sku), L = o.L, canPart = o.head != null && (d.cloud || !LIVE);
  sh.hidden = false;
  if (painting && !placing) {             // slim panel while painting, so the light stays in view
    sh.innerHTML = `<div class="row"><div class="name">${unitName(d, o.head)}<div class="meta">Pick a colour, then tap ${sp.kind==='string'?'bulbs':sp.kind==='rope'?'parts of the rope':'parts of the ring'}</div></div><button class="btn on" id="paint">Done</button></div>
      <div class="swt">${SWATCHES.map(c=>`<button style="background:${c};${hex(paintColor)===c?'outline:3px solid #fff;outline-offset:2px':''}" data-c="${c}"></button>`).join('')}</div>`;
    return;
  }
  const key = sel.id + ':' + sel.head;
  if (tabFor !== key) { tabFor = key; tab = 'colour';
    if ((tab === 'music' || tab === 'scenes') && !(gScenes && gScenes.id === d.id)) { setTimeout(() => openTab(tab), 0); } }
  const sw = (attr) => SWATCHES.map(c=>`<button style="background:${c}" ${attr}="${c}"></button>`).join('');
  const tg = (d.toggles || []), on = i => ((s.toggles||{})[i]) !== 0;
  const head = `<div class="row"><div class="name">${unitName(d, o.head)}<div class="meta one">${d.sku}${d.via==='cloud'?' · cloud':''}${L.unplaced?' · not placed':''}${sp.kind==='ceiling' ? '' : s.goveeScene?` · ${esc(s.goveeScene)}`:''}</div>${sp.kind==='ceiling' ? `<div class="meta one">Main: ${esc(s.mainFx ? s.mainFx.name : s.colorTemInKelvin ? s.colorTemInKelvin + 'K white' : 'colour')} · Ring: ${esc(s.goveeScene || (s.segments ? 'colours' : 'same as main'))}</div>` : ''}</div>
      ${placing ? '' : `${twins(d).length ? `<button class="mini-btn ${copyOpen?'on':''}" id="copy" title="Copy this look to another ${esc(sp.label || 'light')}">⧉</button>` : ''}<button class="mini-btn" id="info" title="What it can do">ⓘ</button><button class="mini-btn" id="mini" title="${mini?'Show all':'Make smaller'}">${mini?'+':'–'}</button>`}<button class="tog ${s.onOff!==0?'on':''}" id="tog"></button><button class="x" id="close">×</button></div>`;
  if (placing) { sh.innerHTML = head + placeTools(o) + `<div class="hint" id="hint">${hintText(o)}</div>`; return; }
  if (mini) { sh.innerHTML = head + `<div class="swt">${sw('data-c')}</div>`; return; }
  // which part: ceiling main / ring (with their own power dots), or flood whole kit / one head
  let parts = '';
  if (sp.kind === 'ceiling') parts = `<div class="seg">${[['both','Both',null],['main','Main light','mainLightToggle'],['ring','Colour ring','backgroundLightToggle']].map(([k,n,i]) =>
      `<button class="${cpart===k?'on':''}" data-cpart="${k}">${n}${i && tg.includes(i) ? `<i class="pw ${on(i)?'on':''}" data-tg="${i}" title="Switch ${n.toLowerCase()} on or off"></i>` : ''}</button>`).join('')}</div>`;
  else if (canPart) parts = `<div class="seg"><button class="${onlyPart?'':'on'}" data-part="0">Whole kit</button><button class="${onlyPart?'on':''}" data-part="1">This head only</button></div>`;
  const hasGrad = segCount(d) > 1 && (d.cloud || !LIVE), hasMusic = kindAvail(d, 'music'), hasScenes = d.hasScenes && KINDS.some(k => k.id !== 'music' && kindAvail(d, k.id));
  const TABS = [['colour','Colour'],['white','White'], hasMusic && ['music','♪ Music'], hasScenes && ['scenes','Scenes'], hasGrad && ['grad','Gradient']].filter(Boolean);
  if (!TABS.some(x => x[0] === tab)) tab = 'colour';
  const extra = tg.filter(i => TOGGLE_NAMES[i] && !['mainLightToggle','backgroundLightToggle','gradientToggle'].includes(i)).map(i => `<button class="btn sm2 ${on(i)?'on':''}" data-tg="${i}">${TOGGLE_NAMES[i]}</button>`).join('');
  let body = '';
  if (tab === 'colour') body = `<div class="swt">${sw('data-c')}<input type="color" id="pick" value="${hex(s.color||{r:255,g:255,b:255})}">
      ${PAINT[sp.kind] && (d.cloud || !LIVE) && cpart !== 'main' ? `<button class="btn sm2" id="paint" title="${PAINT[sp.kind]}">🖌 Paint</button>` : ''}</div>${extra ? `<div class="tools">${extra}</div>` : ''}`;
  else if (tab === 'white') body = `<div class="tools">${[[2700,'Warm'],[4000,'Neutral'],[6500,'Cool']].map(([k,n]) => `<button class="btn" data-k="${k}">${n} white</button>`).join('')}</div>`;
  else if (tab === 'grad') body = `<div class="list" style="padding-bottom:2px">${GRADS.map((g,i)=>`<button class="chip grad" data-grad="${i}" style="background:linear-gradient(90deg,${g.c.join(',')});color:#fff;text-shadow:0 1px 3px #000">${g.n}</button>`).join('')}</div>
      ${tg.includes('gradientToggle') ? `<div class="tools"><button class="btn sm2 ${on('gradientToggle')?'on':''}" data-tg="gradientToggle">Smooth blend</button></div>` : ''}`;
  else if (tab === 'music' || tab === 'scenes') {
    const g = gScenes && gScenes.id === d.id ? gScenes : null;
    body = `${tab === 'scenes' ? `<div class="seg sub">${KINDS.filter(k => k.id !== 'music' && kindAvail(d, k.id)).map(k=>`<button class="${g && g.kind===k.id?'on':''}" data-gk="${k.id}">${k.n}</button>`).join('')}</div>` : ''}
      <div class="list">${g && g.list.length ? g.list.map((x,i)=>`<button class="chip ${(sp.kind==='ceiling' && cpart==='main' ? s.mainFx && s.mainFx.name===x.name && s.mainFx.kind===g.kind : s.goveeScene===x.name&&s.goveeKind===g.kind)?'on':''}" data-gs="${i}">${esc(x.name)}</button>`).join('') : `<span class="meta">${esc(g && g.msg || 'Loading…')}</span>`}</div>
      ${tab === 'music' ? musicRows(d, s, sp.kind === 'ceiling') : ''}`;
  }
  const copyRow = copyOpen && twins(d).length ? `<div class="copyrow"><span>Copy this look to</span>${twins(d).map(x => `<button class="btn sm2" data-copy="${esc(x.id)}">${esc(x.name)}</button>`).join('')}${twins(d).length > 1 ? `<button class="btn sm2" data-copy="*">All ${twins(d).length}</button>` : ''}</div>` : '';
  sh.innerHTML = head + copyRow + (showCans ? `<div class="cans">${(sp.can || []).map(c => `<span>${esc(c)}</span>`).join('')}</div>` : '') + parts +
    `<div class="tabs">${TABS.map(([k,n]) => `<button class="${tab===k?'on':''}" data-tab="${k}">${n}</button>`).join('')}</div>` + body +
''; 
}
let posPaste = false, MACINFO = null, REMOTE = null, briDrag = 0;
function briTarget() { const o = selUnit(); return o ? { id:o.id, name:unitName(dev(o.id), null) } : { id:'all', name:'All lights' }; }
function syncBri() {                    // the brightness bar on the main screen: the selected light, or all lights
  if (Date.now() - briDrag < 1500) return; const t = briTarget(), el = $('#briMain'); if (!el) return;
  const on = t.id === 'all' ? devices.filter(d => (d.state||{}).onOff !== 0) : [dev(t.id)].filter(Boolean);
  const v = on.length ? Math.round(on.reduce((a, d) => a + ((d.state||{}).brightness || 70), 0) / on.length) : 70;
  el.value = v; $('#briName').innerHTML = t.name; $('#briVal').textContent = v + '%';
}
setInterval(syncBri, 500);
function positionsText() {               // every placed light (and the main view), to move them between the demo and the Mac
  return JSON.stringify({ hideoutPositions: 1, view: layout.__view || null, lights: devices.filter(d => layout[d.id]).map(d => ({ name: d.name, sku: d.sku, at: layout[d.id] })) });
}
function importPositions(text) {        // same name first, then the same model in order
  let data; try { data = JSON.parse(text.trim()); } catch { return toast('That doesn\'t look like copied positions'); }
  if (!data || !Array.isArray(data.lights)) return toast('That doesn\'t look like copied positions');
  const free = devices.slice(), used = new Set(); let n = 0;
  const take = d => { used.add(d.id); return d; };
  const rest = [];
  for (const L of data.lights) { const d = free.find(x => !used.has(x.id) && x.name.toLowerCase() === String(L.name).toLowerCase() && x.sku === L.sku); if (d) { layout[take(d).id] = L.at; n++; } else rest.push(L); }
  for (const L of rest) { const d = free.find(x => !used.has(x.id) && x.sku === L.sku); if (d) { layout[take(d).id] = L.at; n++; } }
  if (data.view) layout.__view = data.view;
  saveLayout(); buildLights(); renderPlaceList(); if (layout.__view) goView(layout.__view);
  toast(`Placed ${n} light${n === 1 ? '' : 's'}. Check each one is in the right spot`);
}
let tab = 'colour', tabFor = null, copyOpen = false, lastMy = null, myDirty = false;
{ const mark = f => function (...a) { myDirty = true; return f.apply(this, a); };   // any change to a light after playing a saved scene
  setLight = mark(setLight); setSegment = mark(setSegment); runGoveeScene = mark(runGoveeScene); setToggle = mark(setToggle); if (typeof applyGradient === 'function') applyGradient = mark(applyGradient); }
const twins = d => devices.filter(x => x.sku === d.sku && x.id !== d.id);      // lights of the same model
function copyLook(fromId, toId) {      // colour, whites, painted parts, scene or music, brightness and part switches
  const src = dev(fromId).state || {}, d = dev(toId); if (!d) return;
  const ceiling = specOf(d.sku).kind === 'ceiling', clone = x => x && JSON.parse(JSON.stringify(x));
  if (src.onOff === 0) return setLight(toId, { on:false });
  setLight(toId, src.colorTemInKelvin ? { on:true, kelvin:src.colorTemInKelvin, brightness:src.brightness ?? 70 } : { on:true, color:clone(src.color) || { r:255, g:200, b:150 }, brightness:src.brightness ?? 70 });
  if (src.segments && !src.goveeScene) {                   // painted parts: one call per colour
    const by = new Map(); src.segments.forEach((c, i) => { if (!c) return; const k = c.r + ',' + c.g + ',' + c.b; if (!by.has(k)) by.set(k, { c, segs:[] }); by.get(k).segs.push(i); });
    by.forEach(({ c, segs }) => setSegment(toId, segs, clone(c)));
  }
  if (src.goveeScene) runGoveeScene(toId, { name:src.goveeScene, value:src.goveeValue }, src.goveeKind, clone(src.music), ceiling ? 'ring' : 'both');
  if (ceiling && src.mainFx) runGoveeScene(toId, clone(src.mainFx), src.mainFx.kind, clone(src.music), 'main');
  Object.entries(src.toggles || {}).forEach(([i, v]) => { if ((d.toggles || []).includes(i) && (((d.state||{}).toggles||{})[i] !== 0) !== (v !== 0)) setToggle(toId, i, v !== 0); });
}
const partOf = () => { const o = selUnit(); return o && o.k === 'ceiling' ? cpart : 'both'; };
const musicNow = st => st.goveeKind === 'music' ? { name:st.goveeScene, value:st.goveeValue } : st.mainFx && st.mainFx.kind === 'music' ? st.mainFx : { name:st.goveeScene, value:st.goveeValue };
function openTab(k) {
  tab = k; const d = dev(sel.id);
  if (k === 'music') return loadGovee(sel.id, 'music');
  if (k === 'scenes') { const g = gScenes && gScenes.id === sel.id && gScenes.kind !== 'music' ? gScenes.kind : KINDS.find(x => x.id !== 'music' && kindAvail(d, x.id))?.id || 'scenes'; return loadGovee(sel.id, g); }
  gScenes = null; renderSheet();
}
const PAINT = { string:'Paint bulbs', rope:'Paint the rope', ceiling:'Paint the ring' };
const TOGGLE_NAMES = { mainLightToggle:'Main light', backgroundLightToggle:'Colour ring', gradientToggle:'Smooth blend between colours', dreamViewToggle:'DreamView sync', nightlightToggle:'Night light' };
function toggleRows(d, s) {
  const list = (d.toggles || []).filter(i => TOGGLE_NAMES[i]); if (!list.length) return '';
  return list.map(i => `<div class="row trow"><span class="name" style="font-weight:500;font-size:14px">${TOGGLE_NAMES[i]}</span><button class="tog ${(s.toggles||{})[i]===0?'':'on'}" data-tg="${i}"></button></div>`).join('');
}
function musicRows(d, s, ceiling) {
  const m = s.music || { sensitivity:100, autoColor:1 };
  return `${ceiling ? `<div class="meta" style="margin-top:6px">Plays on: <b>${cpart==='main'?'the main light':cpart==='ring'?'the colour ring':'main light and ring'}</b>. The other part keeps its own colour or effect.</div>` : ''}
    <div class="rowc"><span>Sensitivity</span><input type="range" id="sens" min="1" max="100" value="${m.sensitivity ?? 100}"><span id="sv" class="num">${m.sensitivity ?? 100}</span></div>
    <div class="swt"><button class="btn sm2 ${m.autoColor===0?'':'on'}" id="autoc">Auto colour</button>${m.autoColor===0 ? SWATCHES.map(c=>`<button style="background:${c}" data-mc="${c}"></button>`).join('') : ''}</div>
    ${LIVE ? '' : `<div class="rowc"><span>Preview tempo</span><input type="range" id="bpm" min="70" max="175" value="${BPM}"><span id="bv" class="num">${BPM}</span></div>`}`;
}
let groupKit = true, nudgeStep = .5;
const STEPS = [.1, .5, 1];
function groupOf(o) {                       // a flood head on its own, or every head of its kit
  return o.head != null && groupKit ? (layout[o.id].heads || []).filter(Boolean) : [o.L];
}
function nudge(o, fwd, side, up, turn) {    // move the light (or its kit) relative to the camera view; turn in degrees
  const Ls = groupOf(o), f = new THREE.Vector3();
  if (Ls.length > 1 && o.L.pos && !o.L.unplaced) { const idx = Ls.indexOf(o.L);       // floods of the kit still waiting by the gate: line them up beside this one first
    Ls.forEach((x, i) => { if (x !== o.L && (x.unplaced || !x.pos)) { x.pos = [o.L.pos[0] + (i - idx) * .6, o.L.pos[1], o.L.pos[2]]; x.aim = [x.pos[0], 0, x.pos[2] + 3]; delete x.unplaced; } }); } camera.getWorldDirection(f); f.y = 0; if (f.lengthSq() < 1e-6) f.set(0, 0, -1); f.normalize();
  const r = new THREE.Vector3(-f.z, 0, f.x), dx = f.x * fwd + r.x * side, dz = f.z * fwd + r.z * side;
  const pts = Ls.flatMap(L => L.pos ? [L.pos] : L.path || []), cx = pts.reduce((a, p) => a + p[0], 0) / (pts.length || 1), cz = pts.reduce((a, p) => a + p[2], 0) / (pts.length || 1);
  const rot = (p, ox, oz) => { if (!turn) return p; const a = turn * Math.PI / 180, x = p[0] - ox, z = p[2] - oz; return [ox + x * Math.cos(a) - z * Math.sin(a), p[1], oz + x * Math.sin(a) + z * Math.cos(a)]; };
  for (const L of Ls) {
    if (L.wrap) continue;
    const mv = p => [p[0] + dx, Math.max(0, p[1] + up), p[2] + dz];
    if (L.pos) {
      if (turn) delete L.aimN;
      if (turn && Ls.length === 1 && L.aim) L.aim = rot(L.aim, L.pos[0], L.pos[2]);           // one light: turn where it points
      else if (turn) { L.pos = rot(L.pos, cx, cz); if (L.aim) L.aim = rot(L.aim, cx, cz); }       // a kit: turn the whole group
      L.pos = mv(L.pos); if (L.aim) L.aim = [L.aim[0] + dx, L.aim[1], L.aim[2] + dz];
    }
    if (L.path) L.path = L.path.map(p => mv(rot(p, cx, cz)));
    delete L.unplaced;
  }
  buildLights(); clearTimeout(nudge.t); nudge.t = setTimeout(saveLayout, 800);   // saved straight away, even without tapping Done
}
function placeTools(o) {
  const line = o.k==='string' || o.k==='rope', L = o.L;
  if (L.unplaced && !line && !tool) tool = 'move';                              // a light not placed yet: the next tap on the plan puts it there
  const h = L.wrap ? L.wrap.top : line ? (L.path?.[0]?.[1] ?? 1.2) : (L.pos?.[1] ?? 1);
  return `<div class="tools">
      ${line ? `<button class="btn ${tool==='draw'?'on':''}" data-tool="draw">${tool==='draw'?'Finish line':'Draw its line'}</button><button class="btn ${tool==='wrap'?'on':''}" data-tool="wrap">Wrap around a tree</button>`
             : ''}<button class="btn" id="findIt" title="Blink the real light">Find it</button>
    </div>
    ${line && !L.unplaced ? `<div class="meta" style="margin-top:8px">Drawn: ${o.drawnLen.toFixed(1)} m · real length: ${o.realLen} m${o.drawnLen > o.realLen*1.05 ? ' — longer than the real light' : ''}</div>` : ''}
    ${o.head != null ? `<div class="seg sub"><button class="${groupKit?'on':''}" data-grp="1">Whole kit · ${(layout[o.id].heads||[]).length} floods</button><button class="${groupKit?'':'on'}" data-grp="0">This flood only</button></div>` : ''}
    ${o.aimH ? `<div class="seg sub"><button class="${aimGround?'':'on'}" data-aimg="0">Aim at trees &amp; walls</button><button class="${aimGround?'on':''}" data-aimg="1">Ground only</button></div>` : ''}
    ${!L.unplaced && !L.wrap ? `<div class="pad">
        <button data-nudge="turnL" title="Turn left">⟲</button><button data-nudge="fwd" title="Away from you">↑</button><button data-nudge="turnR" title="Turn right">⟳</button>
        <button data-nudge="left" title="Left">←</button><button data-nudge="step" class="step" title="Step size">${nudgeStep < 1 ? Math.round(nudgeStep * 100) + ' cm' : nudgeStep + ' m'}</button><button data-nudge="right" title="Right">→</button>
        <button data-nudge="down" title="Lower">▼</button><button data-nudge="back" title="Towards you">↓</button><button data-nudge="up" title="Higher">▲</button>
      </div>` : ''}
    <label class="sm">${L.wrap ? 'Wraps up to' : 'Height'}: <span id="hv">${h.toFixed(1)}</span> m</label><input type="range" id="height" min="0" max="8" step="0.1" value="${h}">`;
}
function hintText(o) {
  if (!placing) return '';
  if (!o) return 'Pick a light from the list, then tap the plan.';
  if (!o.L.unplaced && !tool && o.k !== 'string' && o.k !== 'rope') return (o.k === 'ceiling' ? 'Drag it to move it.' : 'Drag it to move it. Drag the orange ring to aim it.') + (matchMedia('(pointer:fine)').matches ? ' Keys: arrows move around · Shift+arrows turn · +/− zoom · Option+arrows move this light.' : '');
  if (tool === 'move') return 'Tap where this light is: the ground, or a wall, hut or tree to fix it there. Drag empty space to turn and tilt the view.';
  if (tool === 'aim') return 'Tap where it points — the ground, a wall or a tree.';
  if (tool === 'wrap') return 'Tap the pine it wraps around. Then set how high it goes with the slider.';
  if (tool === 'draw') return drawPts.length ? `${drawPts.length} point${drawPts.length>1?'s':''} — keep tapping along the line, then Finish.` : 'Tap where the line starts, then along its route.';
  return '';
}
function renderPlaceList() {           // the light picker by the logo: All lights, then every light (or flood head)
  const el = $('#lmenu'), dotOf = o => { const c = o.lightEl ? o.lightEl.cur : null; return c && o.lightEl.curB > .03 ? '#' + c.getHexString() : '#3a3f48'; };
  el.innerHTML = `<button class="mi ${allOpen && !sel ? 'on' : ''}" data-all><span class="dot all"></span>All lights<span class="sub">scenes · my scenes</span></button>` +
    [...units.values()].map(o => { const d = dev(o.id), on = sel && sel.id === o.id && sel.head === o.head;
      return `<button class="mi ${on?'on':''}" data-sel="${esc(o.id)}" data-head="${o.head ?? ''}"><span class="dot" style="background:${dotOf(o)}"></span>${unitName(d, o.head)}${o.L.unplaced ? '<span class="sub">not placed</span>' : ''}</button>`; }).join('');
  const o = selUnit();
  $('#pickName').innerHTML = o ? unitName(dev(o.id), o.head) : 'All lights';
  $('#pickDot').style.background = o ? dotOf(o) : ''; $('#pickDot').classList.toggle('all', !o);
}
let beforeEdit = null;                // the view you had before a light was opened, to go back to on close
function centreOn(o) {                  // placing: put the light in the middle, keep the angle, closer in
  const a = toWorld(o.anchor.clone()), off = camera.position.clone().sub(controls.target);
  if (off.length() > 22) off.setLength(22); controls.target.copy(a); camera.position.copy(a).add(off); controls.update(); poke();
}
function focusUnit(o) {                // move to where you can see this light's effect while you change it
  if (o && placing && !o.L.unplaced) return centreOn(o);
  if (!o || o.L.unplaced || placing) return;
  if (!beforeEdit) beforeEdit = { p:camera.position.toArray(), t:controls.target.toArray() };
  const V = (x,y,z) => new THREE.Vector3(x,y,z), a = o.anchor.clone(), gnd = levelHeight(a.x, a.z), eye = gnd + 1.6;
  const from = camera.position.clone().sub(controls.target); from.y = 0; if (from.lengthSq() < .01) from.set(0,0,1); from.normalize();
  let t, p;
  if (o.k === 'ceiling') {              // stand under it and look up
    t = a.clone(); p = V(a.x, eye, a.z).addScaledVector(from, Math.max(1.4, (a.y - eye) * .55));
  } else if (o.k === 'flood' || o.k === 'projector') {   // stand behind and beside it, see the beam and where it lands
    const aim = V(...o.L.aim), d = aim.clone().sub(a); d.y = 0; const len = Math.max(2, d.length()); d.normalize();
    const side = V(d.z, 0, -d.x); if (side.dot(from) < 0) side.negate();
    t = a.clone().lerp(aim, .62); t.y = Math.max(gnd + .3, t.y);
    p = a.clone().addScaledVector(d, -(2 + len * .45)).addScaledVector(side, 2 + len * .45); p.y = Math.max(eye, a.y + 1.2);
  } else if (o.k === 'string') {        // under the middle of the run, looking along it
    const pts = o.L.path || [[a.x,a.y,a.z],[a.x+1,a.y,a.z]], e0 = V(...pts[0]), e1 = V(...pts[pts.length-1]);
    const run = e1.clone().sub(e0); run.y = 0; const len = Math.max(3, run.length()); run.normalize();
    const side = V(run.z, 0, -run.x); if (side.dot(from) < 0) side.negate();
    t = a.clone(); p = V(a.x, eye, a.z).addScaledVector(side, Math.min(6, len * .35)).addScaledVector(run, -len * .25);
  } else {                              // neon round the tree: stand back at eye level
    t = a.clone(); p = V(a.x, eye + .4, a.z).addScaledVector(from, 5);
  }
  controls.maxPolarAngle = Math.PI - .08;   // allow looking up while editing
  goView({ p:toWorld(p).toArray(), t:toWorld(t).toArray() });
  panelOffset(true);
}
function panelOffset(on) {              // keep what you're looking at in the part of the screen the panel doesn't cover
  const w = innerWidth, h = innerHeight;
  if (!on) { camera.clearViewOffset(); return; }
  if (w < 760) { const ph = ($('#sheet')?.offsetHeight || h * .4) + 60; camera.setViewOffset(w, h, 0, Math.min(h * .3, ph / 2), w, h); }
  else camera.setViewOffset(w, h, 190, 0, w, h);
}
function leaveEdit() { panelOffset(false); controls.maxPolarAngle = placing ? controls.maxPolarAngle : 1.45; if (beforeEdit && !placing) goView(beforeEdit); beforeEdit = null; }
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(()=>el.classList.remove('show'), 1800); }

let savedView = null, planView = true;
// ---- Place lights: lines only, nothing moving, turn and tilt freely to any angle ----
function linesOnly(on) {                // hide surfaces and tree crowns; keep the outlines and the lights
  scene.traverse(o => { if (o.userData.garden || o.isInstancedMesh || o === crowns) o.visible = !on; });
  if (globalThis.CROWN_LINES) CROWN_LINES.material.opacity = on ? .35 : .25;   // tree tops stay as outlines while placing
  if (on) { linesOnly.bg = scene.background; linesOnly.fog = scene.fog; scene.background = new THREE.Color(0x0b0e14); scene.fog = null; }   // dark, no haze: just the drawing
  else if (linesOnly.bg !== undefined) { scene.background = linesOnly.bg; scene.fog = linesOnly.fog; }
  if (globalThis.LINEART_LINES) { LINEART_LINES.material.opacity = on ? .75 : .5; }
}
function topView(on) {      // on: placing starts looking straight down, but you can turn and tilt to any angle
  if (on) { savedView = { p:camera.position.clone(), t:controls.target.clone() }; linesOnly(true); snapTop(); }
  else { linesOnly(false); crownMat.opacity = CROWN_OP; crownMat.depthWrite = false; hemi.intensity = HEMI0; moon.intensity = MOON0; controls.enableRotate = true; controls.maxPolarAngle = 1.45; controls.minDistance = 2;
    if (savedView) { camera.position.copy(savedView.p); controls.target.copy(savedView.t); } controls.update(); }
  $('#viewBtn').hidden = !on; $('#viewBtn').textContent = 'Top view'; $('#navpad').hidden = !on; poke();
}
function snapTop() {                    // straight down over the light you're on (or the garden), still free to turn and tilt
  const o = selUnit(), c = toWorld(o && !o.L.unplaced ? o.anchor.clone() : new THREE.Vector3(9, 0, 22)); c.y = Math.min(c.y, 1);
  const h = o && !o.L.unplaced ? 16 : 46; controls.target.copy(c); camera.position.set(c.x, c.y + h, c.z + h * .18);   // almost straight down, slightly tilted so dragging either way turns it
  controls.enableRotate = true; controls.maxPolarAngle = Math.PI - .05; controls.minDistance = .8; controls.update(); planView = true; poke();
}
let setPlan = p => p ? snapTop() : null;
$('#viewBtn').onclick = () => snapTop();
let lastPoke = 0; const poke = () => { lastPoke = performance.now(); };
// ---- moving the view: shared by the on-screen buttons and the keyboard ----
function viewMove(kind, amt = 1) {
  poke(); const off = camera.position.clone().sub(controls.target), dist = off.length();
  if (kind === 'in' || kind === 'out') { off.multiplyScalar(kind === 'out' ? 1.25 : 1 / 1.25); if (off.length() > .8 && off.length() < 120) camera.position.copy(controls.target).add(off); }
  else if (/^turn|^tilt/.test(kind)) { const sp = new THREE.Spherical().setFromVector3(off);
    if (kind === 'turnL') sp.theta -= .2 * amt; if (kind === 'turnR') sp.theta += .2 * amt; if (kind === 'tiltUp') sp.phi -= .15 * amt; if (kind === 'tiltDown') sp.phi += .15 * amt;
    sp.phi = Math.min(controls.maxPolarAngle, Math.max(.01, sp.phi)); off.setFromSpherical(sp); camera.position.copy(controls.target).add(off); }
  else if (kind === 'top') return snapTop();
  else if (kind === 'all') { const c = toWorld(new THREE.Vector3(9, 0, 22)); controls.target.copy(c); camera.position.set(c.x + 18, 40, c.z + 26); }
  else { const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; if (f.lengthSq() < 1e-6) f.set(-off.x, 0, -off.z); if (f.lengthSq() < 1e-6) f.set(0, 0, -1); f.normalize();
    const r = new THREE.Vector3(-f.z, 0, f.x), step = Math.max(.3, dist * .12) * amt, mv = new THREE.Vector3();
    if (kind === 'fwd') mv.addScaledVector(f, step); if (kind === 'back') mv.addScaledVector(f, -step); if (kind === 'right') mv.addScaledVector(r, step); if (kind === 'left') mv.addScaledVector(r, -step);
    camera.position.add(mv); controls.target.add(mv); }
  controls.update();
}
{ let rep = null;                         // hold a button to keep moving
  const stop = () => { clearInterval(rep); rep = null; };
  $('#navpad').addEventListener('pointerdown', e => { const b = e.target.closest('[data-nav]'); if (!b) return; e.preventDefault(); const k = b.dataset.nav; viewMove(k);
    if (!['top','all'].includes(k)) { stop(); rep = setInterval(() => viewMove(k, .5), 90); } });
  ['pointerup','pointerleave','pointercancel'].forEach(ev => $('#navpad').addEventListener(ev, stop)); }
// double-click (or double-tap) a spot: the view turns around that spot
let lastTap = { t:0, x:0, y:0 };
renderer.domElement.addEventListener('pointerup', e => { if (e.pointerType !== 'touch' || !placing) return; const now = performance.now();   // double-tap on phones
  if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { centreAt(e); lastTap.t = 0; } else lastTap = { t:now, x:e.clientX, y:e.clientY }; });
renderer.domElement.addEventListener('dblclick', e => centreAt(e));
function centreAt(e) {
  if (!placing) return; ndc.set(e.clientX/innerWidth*2-1, -(e.clientY/innerHeight)*2+1); ray.setFromCamera(ndc, camera);
  const h = ray.intersectObjects(scene.children, true).find(x => (x.object.visible || x.object.userData.garden) && x.object !== crowns && !x.object.isLine && !x.object.isLineSegments && !x.object.isSprite);
  const p = h ? h.point : (() => { const g = planAt(e, 0); return g ? toWorld(new THREE.Vector3(g.x, levelHeight(g.x, g.z), g.z)) : null; })();
  if (!p) return; const d = p.clone().sub(controls.target); controls.target.add(d); camera.position.add(d); controls.update(); poke();
}
// Place lights with the keyboard: arrows move around, Shift+arrows turn and tilt, + / − zoom,
// Option (Alt)+arrows move the selected light (Option+Shift+↑/↓ raise or lower it)
addEventListener('keydown', e => {
  if (!placing || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  const k = e.key, arrows = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
  if (!arrows.includes(k) && !['+','=','-','_'].includes(k)) return;
  e.preventDefault(); poke();
  if (!e.altKey) { const m = { ArrowUp:e.shiftKey ? 'tiltUp' : 'fwd', ArrowDown:e.shiftKey ? 'tiltDown' : 'back', ArrowLeft:e.shiftKey ? 'turnL' : 'left', ArrowRight:e.shiftKey ? 'turnR' : 'right', '+':'in', '=':'in', '-':'out', '_':'out' }[k];
    return viewMove(m, .5); }
  const off = camera.position.clone().sub(controls.target), dist = off.length();
  if (k === '+' || k === '=' || k === '-' || k === '_') { off.multiplyScalar(k === '-' || k === '_' ? 1.12 : 1/1.12); if (off.length() > .8) camera.position.copy(controls.target).add(off); controls.update(); return; }
  if (e.altKey) { const o = selUnit(); if (!o) return toast('Pick a light first'); const s2 = nudgeStep;
    if (e.shiftKey) { if (k === 'ArrowUp' || k === 'ArrowDown') nudge(o, 0, 0, k === 'ArrowUp' ? s2 : -s2, 0); else nudge(o, 0, 0, 0, k === 'ArrowRight' ? 15 : -15); }
    else nudge(o, k === 'ArrowUp' ? s2 : k === 'ArrowDown' ? -s2 : 0, k === 'ArrowRight' ? s2 : k === 'ArrowLeft' ? -s2 : 0, 0, 0);
    renderSheet(); return; }
  if (e.shiftKey) {                       // turn around / tilt
    const sp = new THREE.Spherical().setFromVector3(off);
    if (k === 'ArrowLeft') sp.theta -= .08; if (k === 'ArrowRight') sp.theta += .08;
    if (k === 'ArrowUp') sp.phi -= .06; if (k === 'ArrowDown') sp.phi += .06;
    sp.phi = Math.min(controls.maxPolarAngle, Math.max(.01, sp.phi)); off.setFromSpherical(sp); camera.position.copy(controls.target).add(off); controls.update(); return; }
  const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; if (f.lengthSq() < 1e-6) f.set(-off.x, 0, -off.z); if (f.lengthSq() < 1e-6) f.set(0, 0, -1); f.normalize();
  const r = new THREE.Vector3(-f.z, 0, f.x), step = Math.max(.25, dist * .06), mv = new THREE.Vector3();
  if (k === 'ArrowUp') mv.addScaledVector(f, step); if (k === 'ArrowDown') mv.addScaledVector(f, -step);
  if (k === 'ArrowRight') mv.addScaledVector(r, step); if (k === 'ArrowLeft') mv.addScaledVector(r, -step);
  camera.position.add(mv); controls.target.add(mv); controls.update();
});   // while placing, draw only when something changes
controls.addEventListener('change', () => { poke(); planView = false; });
['pointerdown','pointermove','pointerup','wheel','keydown','click','input','change'].forEach(ev => addEventListener(ev, () => { poke(); setTimeout(poke, 300); }, { passive:true }));
$('#placeBtn').onclick = () => {
  placing = !placing; tool = null; drawPts = []; gScenes = null; document.body.classList.toggle('placing', placing);
  $('#placeBtn').classList.toggle('on', placing); $('#placeBtn').textContent = placing ? 'Done' : 'Place lights';
  topView(placing); renderPlaceList(); renderSheet();
  if (!placing) { saveLayout(); toast('Light positions saved'); }
};

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let down = null;
// ---- placing by dragging (like setting up a Hue entertainment area): drag a light to move it, drag its orange ring to aim it ----
let drag = null, dragT = 0, SURF = null, aimGround = false;   // aimGround: the ring ignores trees and walls (to aim at ground under a canopy)
const surfaces = () => SURF || (SURF = (() => { const a = []; scene.traverse(o => { if ((o.isMesh || o.isInstancedMesh) && (o.userData.garden || o.isInstancedMesh || o === crowns) && !LG.getObjectById(o.id)) a.push(o); }); return a; })());   // everything a light can land on: ground, walls, huts, trunks, tree tops
const dragPlane = new THREE.Plane(), dragHit = new THREE.Vector3();
function planAt(e, y) { ndc.set(e.clientX/innerWidth*2-1, -(e.clientY/innerHeight)*2+1); ray.setFromCamera(ndc, camera);
  dragPlane.set(new THREE.Vector3(0, 1, 0), -y); return ray.ray.intersectPlane(dragPlane, dragHit) ? toPlan(dragHit.clone()) : null; }
const kitUnits = o => groupKit && o.head != null ? [...units.values()].filter(u => u.id === o.id && !u.L.unplaced) : [o];
renderer.domElement.addEventListener('pointerdown', e => {
  if (!placing || painting) return;
  ndc.set(e.clientX/innerWidth*2-1, -(e.clientY/innerHeight)*2+1); ray.setFromCamera(ndc, camera);
  const aims = [...units.values()].filter(u => u.aimPick && u.aimPick.visible).map(u => u.aimPick);
  const ah = ray.intersectObjects(aims, false)[0];
  if (ah) { const o = units.get(ah.object.userData.aimOf); drag = { type:'aim', rt:0, o, y:levelHeight(o.L.aim[0], o.L.aim[2]) }; controls.enabled = false; down = null; tool = null; return; }   // grabbing the ring only ever aims: never a tap that moves the light
  const hit = ray.intersectObjects(pickLights, false).find(h => { const u = units.get(ukey(h.object.userData.id, h.object.userData.head)); return u && !u.L.unplaced; });
  if (!hit) return;
  const o = units.get(ukey(hit.object.userData.id, hit.object.userData.head)), y = levelHeight(o.anchor.x, o.anchor.z), start = planAt(e, y);
  if (!start) return;
  if (!sel || sel.id !== o.id || sel.head !== o.head) { sel = { id:o.id, head:o.head }; tool = null; allOpen = false; mySheet = false; refreshSelection(); renderPlaceList(); }
  drag = { type:'move', o, y, start, kit:kitUnits(o), dx:0, dz:0 }; controls.enabled = false; down = null; tool = null;
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!drag) return; const p = planAt(e, drag.y); if (!p) return;
  if (drag.type === 'move') { drag.dx = p.x - drag.start.x; drag.dz = p.z - drag.start.z; drag.kit.forEach(u => u.group.position.set(drag.dx, 0, drag.dz)); }
  else {                                // the ring slides over whatever is under the finger: ground, walls, huts, trunks, tree tops
    const now = performance.now(); if (now - drag.rt < 35) return; drag.rt = now;
    ndc.set(e.clientX/innerWidth*2-1, -(e.clientY/innerHeight)*2+1); ray.setFromCamera(ndc, camera);
    const hit = aimGround ? null : ray.intersectObjects(surfaces(), false)[0];
    let ap = p;                          // fallback: the ground under the finger
    if (hit) { ap = toPlan(hit.point.clone()); ap.y = hit.point.y; }
    else ap = { x:p.x, y:levelHeight(p.x, p.z), z:p.z };
    drag.o.L.aim = [ap.x, ap.y, ap.z];
    if (hit && hit.face) { const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); drag.o.L.aimN = [+n.x.toFixed(3), +n.y.toFixed(3), +n.z.toFixed(3)]; } else delete drag.o.L.aimN;
    const h = drag.o.aimH; if (h) {      // move the ring at once, lying on the surface it's on
      const wp = toWorld(new THREE.Vector3(ap.x, ap.y, ap.z)), lp = LG.worldToLocal(wp.clone());
      h.position.copy(lp); if (hit && hit.face) { const nrm = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); h.lookAt(LG.worldToLocal(wp.clone().add(nrm))); h.translateZ(.06); } else { h.rotation.set(-Math.PI/2, 0, 0); h.position.y += .07; } }
    if (now - dragT > 140) { dragT = now; buildLights(); }
  }
});
function endDrag() {
  if (!drag) return; const d0 = drag; drag = null; controls.enabled = true;
  if (d0.type === 'move' && Math.hypot(d0.dx, d0.dz) > .05) {
    const Ls = groupKit && d0.o.head != null ? (layout[d0.o.id].heads || []).filter(x => x && !x.unplaced) : [d0.o.L];
    Ls.forEach(L => { const sh = p => { const g0 = levelHeight(p[0], p[2]), g1 = levelHeight(p[0] + d0.dx, p[2] + d0.dz); return [p[0] + d0.dx, p[1] + (p[1] - g0 < 1.5 ? g1 - g0 : 0), p[2] + d0.dz]; };
      if (L.pos) L.pos = sh(L.pos); if (L.aim) L.aim = [L.aim[0] + d0.dx, L.aim[1], L.aim[2] + d0.dz]; if (L.path) L.path = L.path.map(sh); delete L.wrap; });
    down = null; buildLights(); saveLayout(); renderSheet();
  } else if (d0.type === 'aim') { down = null; buildLights(); saveLayout(); }
  else d0.kit.forEach(u => u.group.position.set(0, 0, 0));
}
renderer.domElement.addEventListener('pointerup', endDrag); renderer.domElement.addEventListener('pointercancel', endDrag);
// Find it: blink the real light three times, so you can tell which one you're placing
async function findLight(id) { const d = dev(id); if (!d) return; const was = (d.state || {}).onOff !== 0;
  for (let i = 0; i < 3; i++) { setLight(id, { on:false }); await new Promise(r => setTimeout(r, 450)); setLight(id, { on:true }); await new Promise(r => setTimeout(r, 450)); }
  if (!was) setLight(id, { on:false }); }
renderer.domElement.addEventListener('pointerdown', e => { down = drag ? null : [e.clientX, e.clientY, Date.now()]; });   // a press that grabbed a light or its ring is a drag, never a tap
renderer.domElement.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX-down[0], e.clientY-down[1]) > 8 || Date.now()-down[2] > 500) return;
  ndc.set(e.clientX/innerWidth*2-1, -(e.clientY/innerHeight)*2+1); ray.setFromCamera(ndc, camera);
  const o = selUnit();
  if (painting && !placing) {
    ray.camera = camera; const ph = ray.intersectObjects(paintTargets, false).find(h => o && h.object.userData.paint.id === o.id);
    if (ph) { setSegment(o.id, [ph.object.userData.paint.seg], paintColor); return; }
  }
  if (placing && o && tool) {
    if (tool === 'wrap') {
      const th = ray.intersectObjects(scene.children, true).find(h => (h.object.visible || h.object.userData.garden) && !LG.getObjectById(h.object.id) && h.object.material && h.object.material.visible !== false);
      const ti = th ? nearestTrunk(th.point) : -1;
      if (ti < 0) { toast('Tap a pine trunk'); return; }
      const top = o.L.wrap?.top ?? 2.6;
      o.L.wrap = { tree:ti, top }; o.L.path = wrapPath(ti, top, o.realLen); delete o.L.unplaced; tool = null;
      toast(`Wrapped round the pine, ${o.realLen} m`); buildLights(); return;
    }
    const hit = ray.intersectObjects(scene.children, true).find(h => (h.object.visible || h.object.userData.garden) && h.object !== crowns && !LG.getObjectById(h.object.id) && h.object.material && h.object.material.visible !== false && h.object.material.opacity !== 0 && !h.object.isSprite && !h.object.isLine); if (!hit) return;
    const L = o.L, p = toPlan(hit.point), ground = levelHeight(p.x, p.z);
    const onGround = Math.abs(p.y - ground) < .12;                   // tapped the ground / a level, not a hut, tree or wall
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0,1,0);
    const mount = p.clone().addScaledVector(n, o.k === 'ceiling' ? .03 : .12);   // (normals are the same in plan and world)   // sit just off the surface you tapped
    if (tool === 'move') { const h = L.pos ? L.pos[1] - levelHeight(L.pos[0], L.pos[2]) : .35;
      const np = onGround ? [p.x, ground + Math.max(.1, h), p.z] : [mount.x, mount.y, mount.z];
      const dx = np[0] - (L.pos?.[0] ?? np[0]), dz = np[2] - (L.pos?.[2] ?? np[2]);
      const kit = groupOf(o), idx = kit.indexOf(L);                                       // the rest of the kit follows
      kit.forEach((x, i) => { if (x === L) return;
        if (x.unplaced || L.unplaced || !x.pos) { x.pos = [np[0] + (i - idx) * .6, np[1], np[2]]; x.aim = [x.pos[0], 0, x.pos[2] + 3]; delete x.unplaced; }   // floods still waiting line up beside it
        else { x.pos = [x.pos[0] + dx, x.pos[1], x.pos[2] + dz]; if (x.aim) x.aim = [x.aim[0] + dx, x.aim[1], x.aim[2] + dz]; } });
      L.pos = np; L.aim = L.aim ? [L.aim[0]+dx, L.aim[1], L.aim[2]+dz] : [np[0], 0, np[2]+3];
      delete L.unplaced; tool = null; toast(o.k === 'ceiling' ? 'Placed. Drag it to fine-tune' : 'Placed. Drag the orange ring to aim it'); }
    else if (tool === 'aim') { L.aim = [p.x, p.y, p.z]; tool = null; }
    else if (tool === 'draw') { const h = $('#height') ? +$('#height').value : 1.2;
      drawPts.push(onGround ? [p.x, Math.max(ground + .2, h), p.z] : [mount.x, mount.y, mount.z]); if (drawPts.length >= 2) { L.path = drawPts.slice(); delete L.unplaced; delete L.wrap; } }
    buildLights(); return;
  }
  const hit = ray.intersectObjects(pickLights, false)[0];
  if (hit) mySheet = false; if (!hit && mySheet) return; cpart = 'both';
  sel = hit ? { id:hit.object.userData.id, head:hit.object.userData.head } : null; tool = null; gScenes = null; onlyPart = false; painting = false;
  refreshSelection(); renderPlaceList(); if (sel) focusUnit(selUnit()); else leaveEdit();
});

function ringSegs(d) { const n = segCount(d), a = []; for (let i = 0; i < n; i++) a.push(i); return a; }
function applyColour(c) {
  const o = selUnit(); if (!o) return;
  if (o.k === 'ceiling' && cpart === 'ring') { setSegment(o.id, ringSegs(dev(o.id)), c); return; }
  if (o.k === 'ceiling' && cpart === 'main') { const d = dev(o.id), st = d.state || (d.state = {});
    if (!st.segments) { const cur = st.colorTemInKelvin ? k2rgb(st.colorTemInKelvin) : (st.color || { r:255, g:200, b:150 }); st.segments = ringSegs(d).map(() => cur); }   // keep the ring as it is
    setLight(o.id, { on:true, color:c, keepSeg:true, keepFx:true }); return; }
  if (onlyPart && o.head != null) { const d = dev(o.id), n = segCount(d), per = n / specOf(d.sku).heads, segs = [];
    for (let i = Math.floor(o.head*per); i < Math.floor((o.head+1)*per); i++) segs.push(i); setSegment(o.id, segs.length ? segs : [o.head], c); }
  else setLight(o.id, { on:true, color:c });
}
const KINDS = [{ id:'scenes', n:'Scenes' }, { id:'diy', n:'My DIY' }, { id:'snapshots', n:'Snapshots' }, { id:'music', n:'Music mode' }];
const kindAvail = (d, k) => k === 'scenes' ? d.hasLightScenes !== false : k === 'diy' ? !!d.hasDiy : k === 'snapshots' ? !!(d.snapshots && d.snapshots.length) : !!(d.music && d.music.length);
const GRADS = [{ n:'Sunset', c:['#ff5a14','#ff2a6d','#a020f0'] }, { n:'Ocean', c:['#0a3dff','#00b4d8','#48cae4'] }, { n:'Fire', c:['#ff2a00','#ff7a00','#ffc23a'] },
  { n:'Forest', c:['#1f8a2e','#7bc043','#c8e06b'] }, { n:'Rainbow', c:['#ff2a2a','#ffb000','#30d158','#2a5cff','#c81ea0'] }, { n:'BLANK', c:['#ffffff','#9aa0a6','#ffffff'] }];
async function loadGovee(id, kind) {
  gScenes = { id, kind, list:[] }; renderSheet(); const d = dev(id);
  if (!LIVE) gScenes.list = kind === 'snapshots' ? d.snapshots : kind === 'music' ? d.music : (DEMO_GOVEE[kind] || []).map((name, value) => ({ name, value }));
  else { try { const r = await (await api('/api/govee-scenes?kind=' + kind + '&id=' + encodeURIComponent(id))).json(); gScenes.list = r.scenes || [];
    if (!gScenes.list.length) gScenes.msg = r.error === 'no API key' ? 'Start the Mac program with your Govee API key to load these.' : 'Nothing saved for this light in the Govee app yet.'; } catch { gScenes.msg = 'Couldn’t reach Govee.'; } }
  if (sel && sel.id === id && gScenes && gScenes.kind === kind) renderSheet();
}
const rgbOf = c => ({ r:parseInt(c.slice(1,3),16), g:parseInt(c.slice(3,5),16), b:parseInt(c.slice(5,7),16) });
document.addEventListener('click', async e => {
  const pw = e.target.closest('i[data-tg]');
  if (pw && sel) { const d = dev(sel.id), cur = ((d.state||{}).toggles||{})[pw.dataset.tg] !== 0; setToggle(sel.id, pw.dataset.tg, !cur); renderSheet(); return; }
  const t = e.target.closest('button,input') || e.target;
  if (!e.target.closest('.pickwrap')) $('#lmenu').hidden = true;
  if (t.id === 'pick') { const m = $('#lmenu'); m.hidden = !m.hidden; if (!m.hidden) renderPlaceList(); return; }
  if (t.closest && t.closest('#lmenu')) $('#lmenu').hidden = true;
  if (t.dataset.all !== undefined) { mySheet = false; painting = false; sel = null; tool = null; gScenes = null; allOpen = true; refreshSelection(); renderPlaceList(); leaveEdit(); return; }
  if (t.id === 'allClose') { allOpen = false; renderSheet(); renderPlaceList(); return; }
  if (t.id === 'tunSet') { REMOTE = Object.assign(REMOTE || {}, { setup:true }); renderSheet(); setTimeout(() => $('#tunTok')?.focus(), 50); return; }
  if (t.id === 'tunCancel') { REMOTE.setup = false; renderSheet(); return; }
  if (t.id === 'tunSave') { const tok = $('#tunTok').value; const r = await api('/api/remote', { token:tok }), j = await r.json();
    if (!r.ok) return toast(j.error || 'Could not save'); REMOTE = null; toast('Saved. Connecting… (first time takes a minute)'); renderSheet(); return; }
  if (t.id === 'tunOff') { if (!confirm('Turn off access from outside Hideout?')) return; await api('/api/remote', { off:true }); REMOTE = null; renderSheet(); return; }
  if (t.id === 'macCheck') { toast('Checking GitHub…'); try { const j = await (await api('/api/check-update', {})).json();
      if (j.error) toast('Couldn\'t check: ' + j.error); else if (j.installing) { toast(`Installing version ${j.latest}… the page reloads by itself`); setTimeout(() => location.reload(), 9000); } else toast(`Up to date (version ${j.version})`);
    } catch { toast('Could not reach the Mac'); } MACINFO = null; return; }
  if (t.id === 'macRestart') { if (!confirm('Restart the lights program on the Mac? The lights keep their look.')) return; await api('/api/restart', {}); toast('Restarting…'); setTimeout(() => location.reload(), 5000); return; }
  if (t.id === 'posCopy') { const txt = positionsText(); try { await navigator.clipboard.writeText(txt); toast('Positions copied. Paste them on the Mac page, or in the chat'); }
    catch { posPaste = false; renderSheet(); const ta = document.createElement('textarea'); ta.className = 'txt'; ta.rows = 3; ta.value = txt; ta.readOnly = true; $('#sheet').appendChild(ta); ta.focus(); ta.select(); toast('Select all and copy this text'); } return; }
  if (t.id === 'posPaste') { posPaste = true; renderSheet(); setTimeout(() => $('#posText')?.focus(), 50); return; }
  if (t.id === 'posCancel') { posPaste = false; renderSheet(); return; }
  if (t.id === 'posApply') { const txt = $('#posText').value; posPaste = false; renderSheet(); importPositions(txt); return; }
  if (t.dataset.tab) return openTab(t.dataset.tab);
  if (t.dataset.scene) { const id = t.dataset.scene;     // tapping the saved scene you're on again, after changing lights, saves the changes into it
    if (id.startsWith('my:') && lastMy === id && myDirty) { const m = updateMyScene(id.slice(3)); myDirty = false; currentScene = id; renderScenes(false); if (m) toast(`Updated “${m.name}” with your changes`); return; }
    lastMy = id.startsWith('my:') ? id : null; myDirty = false; return runScene(id); }
  if (t.dataset.sel !== undefined) { allOpen = false; mySheet = false; cpart = 'both'; sel = { id:t.dataset.sel, head:t.dataset.head === '' ? null : +t.dataset.head }; tool = null; drawPts = []; gScenes = null; onlyPart = false;
    refreshSelection(); renderPlaceList(); focusUnit(selUnit());
    if (!placing && selUnit()?.L.unplaced) toast('Not placed yet: tap Place lights to put it where it really is'); return; }
  if (t.id === 'close') { sel = null; tool = null; gScenes = null; painting = false; refreshSelection(); renderPlaceList(); leaveEdit(); return; }
  if (t.id === 'tog') { const d = dev(sel.id); setLight(sel.id, { on: (d.state?.onOff === 0) }); renderSheet(); return; }
  if (t.dataset.part !== undefined) { onlyPart = t.dataset.part === '1'; renderSheet(); return; }
  if (t.dataset.c) { if (painting) { paintColor = rgbOf(t.dataset.c); renderSheet(); return; } return applyColour(rgbOf(t.dataset.c)); }
  if (t.id === 'paint') { painting = !painting; renderSheet(); return; }
  if (t.dataset.tg) { const d = dev(sel.id), cur = ((d.state||{}).toggles||{})[t.dataset.tg] !== 0; setToggle(sel.id, t.dataset.tg, !cur); renderSheet(); return; }
  if (t.id === 'autoc') { const d = dev(sel.id), st = d.state; st.music = Object.assign({}, st.music, { autoColor: st.music?.autoColor === 0 ? 1 : 0 }); runGoveeScene(sel.id, musicNow(st), 'music', undefined, partOf()); renderSheet(); return; }
  if (t.dataset.mc) { const d = dev(sel.id), st = d.state; runGoveeScene(sel.id, musicNow(st), 'music', { autoColor:0, rgb:rgbOf(t.dataset.mc) }, partOf()); return; }
  if (t.dataset.music !== undefined) { musicAll(); return; }
  if (t.dataset.k) { const o = selUnit(), d = dev(sel.id);
    if (o && o.k === 'ceiling' && cpart === 'ring') { setSegment(sel.id, ringSegs(d), k2rgb(+t.dataset.k)); renderSheet(); return; }
    if (o && o.k === 'ceiling' && cpart === 'main') { const st = d.state || (d.state = {}); if (!st.segments) { const cur = st.colorTemInKelvin ? k2rgb(st.colorTemInKelvin) : (st.color || { r:255, g:200, b:150 }); st.segments = ringSegs(d).map(() => cur); }
      setLight(sel.id, { on:true, kelvin:+t.dataset.k, keepSeg:true, keepFx:true }); renderSheet(); return; }
    setLight(sel.id, { on:true, kelvin:+t.dataset.k }); renderSheet(); return; }
  if (t.id === 'mini') { mini = !mini; renderSheet(); return; }
  if (t.id === 'info') { showCans = !showCans; renderSheet(); return; }
  if (t.id === 'copy') { copyOpen = !copyOpen; renderSheet(); return; }
  if (t.dataset.copy) { const d = dev(sel.id), to = t.dataset.copy === '*' ? twins(d) : [dev(t.dataset.copy)];
    to.forEach(x => copyLook(d.id, x.id)); copyOpen = false; toast(`Copied to ${to.length > 1 ? 'all ' + to.length : to[0].name}`); renderSheet(); return; }
  if (t.dataset.cpart) { cpart = t.dataset.cpart; renderSheet(); return; }
  if (t.id === 'myNew') { mySheet = true; sel = null; refreshSelection(); renderSheet(); setTimeout(() => $('#myName')?.focus(), 50); return; }
  if (t.id === 'myClose') { mySheet = false; renderSheet(); return; }
  if (t.dataset.eff) { myEffect = t.dataset.eff; renderSheet(); return; }
  if (t.id === 'mySave') { const m = saveMyScene(($('#myName').value || '').trim() || 'My scene', myEffect); $('#myName').value = ''; toast(`Saved "${m.name}"`); currentScene = 'my:' + m.id; runScene(currentScene); renderSheet(); return; }
  if (t.dataset.myrun) { lastMy = 'my:' + t.dataset.myrun; myDirty = false; runScene(lastMy); return; }
  if (t.dataset.mydel) { deleteMyScene(t.dataset.mydel); renderSheet(); return; }
  if (t.id === 'gsc') { if (gScenes && gScenes.id === sel.id) { gScenes = null; renderSheet(); return; }
    const d = dev(sel.id); return loadGovee(sel.id, KINDS.find(k => kindAvail(d, k.id))?.id || 'scenes'); }
  if (t.dataset.gk) return loadGovee(sel.id, t.dataset.gk);
  if (t.dataset.gs !== undefined) { runGoveeScene(sel.id, gScenes.list[+t.dataset.gs], gScenes.kind, undefined, partOf());  renderSheet(); return; }
  if (t.dataset.grad !== undefined) { applyGradient(sel.id, GRADS[+t.dataset.grad].c.map(rgbOf)); renderSheet(); return; }
  if (t.id === 'findIt') { const o = selUnit(); if (o) { findLight(o.id); toast('Blinking the real light…'); } return; }
  if (t.dataset.aimg !== undefined) { aimGround = t.dataset.aimg === '1'; renderSheet(); return; }
  if (t.dataset.grp !== undefined) { groupKit = t.dataset.grp === '1'; renderSheet(); return; }
  if (t.dataset.nudge) { const o = selUnit(); if (!o) return; const k = t.dataset.nudge, s = nudgeStep;
    if (k === 'step') { nudgeStep = STEPS[(STEPS.indexOf(nudgeStep) + 1) % STEPS.length]; renderSheet(); return; }
    nudge(o, k === 'fwd' ? s : k === 'back' ? -s : 0, k === 'right' ? s : k === 'left' ? -s : 0, k === 'up' ? s : k === 'down' ? -s : 0, k === 'turnL' ? -15 : k === 'turnR' ? 15 : 0);
    renderSheet(); return; }
  if (t.dataset.tool) {
    const tl = t.dataset.tool;
    if (tl === 'draw' && tool === 'draw') { tool = null; if (drawPts.length >= 2) toast('Line saved — tap Done when finished'); drawPts = []; renderPlaceList(); }
    else { tool = tl; if (tl === 'draw') drawPts = []; }
    renderSheet(); return;
  }
});
let thr; const throttle = fn => { clearTimeout(thr); thr = setTimeout(fn, 70); };
document.addEventListener('change', async e => {     // Update…: send a new Hideout Lights zip to the Mac, which installs it and restarts
  if (e.target.id !== 'updFile' || !e.target.files[0]) return;
  const f = e.target.files[0]; if (!confirm(`Install ${f.name} on the Mac? Your positions and scenes are kept.`)) return;
  toast('Sending the update…');
  try { const r = await fetch('/api/update', { method:'POST', headers:{ 'x-pin':PIN, 'Content-Type':'application/zip' }, body:f }), j = await r.json();
    if (!r.ok) return toast(j.error === 'pin' ? 'Wrong PIN' : (j.error || 'Update failed'));
    toast(`Installed (${j.files} files). Restarting…`); setTimeout(() => location.reload(true), 6000);
  } catch { toast('Could not reach the Mac'); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'bri') throttle(() => setLight(sel.id, { on:true, brightness:+t.value }));
  if (t.id === 'briMain') { briDrag = Date.now(); $('#briVal').textContent = t.value + '%'; const tg = briTarget();
    throttle(() => tg.id === 'all' ? setLight('all', { brightness:+t.value }) : setLight(tg.id, { on:true, brightness:+t.value })); }
  if (t.id === 'bpm') { BPM = +t.value; $('#bv').textContent = BPM; }
  if (t.id === 'sens') { $('#sv').textContent = t.value; const d = dev(sel.id), st = d.state; st.music = Object.assign({}, st.music, { sensitivity:+t.value });
    throttle(() => runGoveeScene(sel.id, musicNow(st), 'music', undefined, partOf())); }
  if (t.id === 'pick') { const c = t.value; throttle(() => applyColour(rgbOf(c))); }
  if (t.id === 'height') {
    const L = selUnit().L, h = +t.value; $('#hv').textContent = h.toFixed(1);
    if (L.wrap) { L.wrap.top = h; L.path = wrapPath(L.wrap.tree, h, selUnit().realLen) || L.path; }
    else { if (L.path) L.path = L.path.map(p => [p[0], h, p[2]]); if (L.pos) L.pos[1] = h; }
    throttle(() => { buildLights(); });
  }
});
// keep the sheet in step when a rebuild happens (placing) without losing the open panel
const _build = buildLights; buildLights = function () { _build(); renderSheet(); };

// ---- main view: tap to glide back to it; the first tap (or a long press) saves the current view ----
let glide = null;
function goView(v, instant) {
  if (!v) return; const p = new THREE.Vector3(...v.p), t = new THREE.Vector3(...v.t);
  if (instant) { camera.position.copy(p); controls.target.copy(t); controls.update(); return; }
  glide = { p0:camera.position.clone(), t0:controls.target.clone(), p, t, s:performance.now() };
}
function saveView() { layout.__view = { p:camera.position.toArray(), t:controls.target.toArray() }; saveLayout(); toast('Saved as your main view'); }
{ const hb = $('#homeBtn'); let held = null, longDone = false;
  hb.addEventListener('pointerdown', () => { longDone = false; held = setTimeout(() => { longDone = true; saveView(); }, 650); });
  ['pointerup','pointerleave','pointercancel'].forEach(ev => hb.addEventListener(ev, () => clearTimeout(held)));
  hb.addEventListener('click', () => { if (longDone) return; if (placing) $('#placeBtn').click(); panelOffset(false); controls.maxPolarAngle = 1.45; beforeEdit = null; if (layout.__view) goView(layout.__view); else saveView(); });
  hb.addEventListener('contextmenu', e => e.preventDefault()); }
const _tick = tick; tick = function () { if (glide) { const f = Math.min(1, (performance.now() - glide.s) / 900), e = f < .5 ? 2*f*f : 1 - Math.pow(-2*f + 2, 2)/2;
  camera.position.lerpVectors(glide.p0, glide.p, e); controls.target.lerpVectors(glide.t0, glide.t, e); if (f >= 1) glide = null; } _tick(); };
init().then(() => { if (layout.__view) goView(layout.__view, true); });
