// ======================= HIDEOUT LIGHTS on the real garden scene =======================
// The garden page (wc_index.html, built from Franco's plan editor layout) builds the scene and hands it over in globalThis.HG.
// Light positions are kept in plan metres (the editor's coordinates); the lights group sits at -(HX,HZ) so plan coords map onto the scene.
const HGv = globalThis.HG;
const $ = s => document.querySelector(s);
const scene = HGv.scene, camera = HGv.cam, renderer = HGv.renderer, HX = HGv.HX, HZ = HGv.HZ;
const levelHeight = (x, z) => HGv.groundH(x - HX, z - HZ);          // plan coords in, ground height out
const toPlan = v => new THREE.Vector3(v.x + HX, v.y, v.z + HZ);
const toWorld = v => new THREE.Vector3(v.x - HX, v.y, v.z - HZ);
const LG = new THREE.Group(); LG.position.set(-HX, 0, -HZ); scene.add(LG);

// ---- night, with only the Govee lights doing the lighting ----
HGv.stop(); HGv.setDusk(true);
HGv.UP.uUp.value = 0; (globalThis.UPPOOLS || []).forEach(g => g.visible = false);     // the painting's made-up coloured uplights
HGv.hutLamp.intensity = 0; HGv.barLamp.intensity = 0;
HGv.SPRITES.forEach(s => s.visible = false);
HGv.BULBS.forEach(b => b.visible = false);                                            // the painting's festoons: the Govee strings replace them
scene.fog.density = .006; scene.fog.color.set(0x070b16);
// moonlit night: just enough ambient to make out the garden, the Govee lights do the rest
HGv.hemi.color.set(0x34466e); HGv.hemi.groundColor.set(0x0e0b08); HGv.hemi.intensity = .32;
HGv.sun.color.set(0x8aa0d0); HGv.sun.intensity = .16; HGv.sun.position.set(HGv.CEN.x + 18, 40, HGv.CEN.z - 22);
// per-pixel lighting so beams and pools of light read properly on big surfaces
{ const swap = new Map();
  scene.traverse(o => { const m = o.material; if (!o.isMesh || !m || !m.isMeshLambertMaterial) return;
    if (!swap.has(m)) { const p = new THREE.MeshPhongMaterial({ color:m.color, map:m.map, vertexColors:m.vertexColors, emissive:m.emissive, emissiveMap:m.emissiveMap,
        transparent:m.transparent, opacity:m.opacity, side:m.side, alphaTest:m.alphaTest, depthWrite:m.depthWrite, shininess:6, specular:0x101010, fog:m.fog });
      swap.set(m, p); }
    o.material = swap.get(m); });
  HGv.CANO.material = HGv.CANO.material; }
const crowns = HGv.CANO, crownMat = crowns.material; crownMat.transparent = true;
// ---- line-art garden, built for speed: every static surface merged into a few dark chunks + one set of outlines,
//      no shadows, no real-time lights (each light draws its own glow and pool instead) ----
const LINEART = { face:0x1c2028, line:0xc2c9d6 };
{ const t0 = performance.now(), C = HGv.CEN, v = new THREE.Vector3(), nm = new THREE.Matrix3(), CH = 22;
  renderer.shadowMap.enabled = false;
  try { HGv.SIMBA && HGv.SIMBA.root && HGv.SIMBA.root.parent && HGv.SIMBA.root.parent.remove(HGv.SIMBA.root); } catch {}   // the dog stays out of the lights view
  scene.updateMatrixWorld(true);
  const chunks = new Map(), segs = [], drop = [];
  scene.traverse(o => {
    if (o.isLight && !o.isHemisphereLight && !o.isDirectionalLight) { o.visible = false; return; }
    if (o.isLine || o.isLineSegments) { drop.push(o); return; }                       // the painting's own pencil strokes
    o.castShadow = o.receiveShadow = false;
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isSprite || !o.material) return;
    const m0 = [].concat(o.material)[0]; if (m0.isShaderMaterial || m0.isPointsMaterial) return;
    let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
    drop.push(o); if (!vis || m0.visible === false || m0.opacity === 0) return;
    const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, idx = g.index, n = idx ? idx.count : pos.count;
    if (!g.boundingSphere) g.computeBoundingSphere();
    v.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld); const far = Math.hypot(v.x - C.x, v.z - C.z);
    if (far > 140) return;                                                            // far-away neighbourhood: leave out
    const key = Math.floor(v.x / CH) + ',' + Math.floor(v.z / CH);
    let ch = chunks.get(key); if (!ch) chunks.set(key, ch = { p:[], n:[] });
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < n; i++) { const j = idx ? idx.getX(i) : i;
      v.fromBufferAttribute(pos, j).applyMatrix4(o.matrixWorld); ch.p.push(v.x, v.y, v.z);
      if (nor) { v.fromBufferAttribute(nor, j).applyMatrix3(nm).normalize(); ch.n.push(v.x, v.y, v.z); } else ch.n.push(0, 1, 0); }
    if (far < 75 && n / 3 <= 6000) {                                                  // outlines for buildings, huts, furniture, trunks
      const e = new THREE.EdgesGeometry(g, 28), ep = e.attributes.position;
      for (let i = 0; i < ep.count; i++) { v.fromBufferAttribute(ep, i).applyMatrix4(o.matrixWorld); segs.push(v.x, v.y, v.z); }
      e.dispose(); }
  });
  drop.forEach(o => o.parent && o.parent.remove(o));
  const faceMat = new THREE.MeshBasicMaterial({ color:LINEART.face });
  chunks.forEach(ch => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(ch.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(ch.n, 3));
    g.computeBoundingSphere(); g.computeBoundingBox(); const m = new THREE.Mesh(g, faceMat); m.matrixAutoUpdate = false; m.userData.garden = true; scene.add(m); });
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color:LINEART.line, transparent:true, opacity:.5, depthWrite:false }));
  lines.renderOrder = 1; lines.matrixAutoUpdate = false; scene.add(lines); globalThis.LINEART_LINES = lines;
  scene.traverse(o => { if (o.isInstancedMesh && o.material && o.material !== crownMat) o.material = new THREE.MeshBasicMaterial({ color:LINEART.face, transparent:true, opacity:.3, depthWrite:false }); });   // other trees and hedges: faint, see-through
  try { HGv.SIMBA && HGv.SIMBA.root && (HGv.SIMBA.root.visible = false); } catch {}
  console.log('line art:', chunks.size, 'chunks,', (segs.length / 6) | 0, 'edges,', Math.round(performance.now() - t0), 'ms');
  crownMat.opacity = .16; crownMat.depthWrite = false; }
const hemi = HGv.hemi, HEMI0 = hemi.intensity, moon = HGv.sun, MOON0 = moon.intensity;

// filmic tone mapping keeps bright floods from burning the ground to white
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = 1.45; controls.minDistance = 2; controls.maxDistance = 110;
controls.target.copy(toWorld(new THREE.Vector3(10, 0, 22))); camera.position.copy(toWorld(new THREE.Vector3(30, 24, 52))); controls.update();
const CENTER = controls.target.clone();
globalThis.HLDBG = { controls, get layout(){ return layout; }, get devices(){ return devices; } };
