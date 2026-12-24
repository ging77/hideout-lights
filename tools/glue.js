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
// ---- line-art garden: no colours or textures, dark surfaces with light outlines, so the lights and where they land stand out ----
const LINEART = { face:0x2a2f39, line:0xb4bccb };
{ const done = new Set(), segs = [], v = new THREE.Vector3(), t0 = performance.now(), C = HGv.CEN;
  scene.updateMatrixWorld(true);
  scene.traverse(o => {
    if (o.isLine || o.isLineSegments) { o.visible = false; return; }                // the painting's own pencil strokes
    if (!o.isMesh || !o.material || o.isSprite) return;
    [].concat(o.material).forEach(m => { if (done.has(m) || m.isShaderMaterial || m.isSpriteMaterial || m.isPointsMaterial) return; done.add(m);
      if (m.color) m.color.set(LINEART.face); m.map = null; m.vertexColors = false; if (m.emissive) m.emissive.set(0); m.emissiveMap = null; m.needsUpdate = true; });
    if (o.isInstancedMesh || !o.visible) return;
    const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (tris > 6000) return;                                                         // terrain and dense foliage: surfaces only
    if (!g.boundingSphere) g.computeBoundingSphere();
    v.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld); if (Math.hypot(v.x - C.x, v.z - C.z) > 75) return;
    const e = new THREE.EdgesGeometry(g, 28), p = e.attributes.position;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); segs.push(v.x, v.y, v.z); }
    e.dispose();
  });
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color:LINEART.line, transparent:true, opacity:.5, fog:true, depthWrite:false }));
  lines.renderOrder = 1; scene.add(lines); globalThis.LINEART_LINES = lines;
  console.log('line art', (segs.length / 6) | 0, 'edges in', Math.round(performance.now() - t0), 'ms');
  crownMat.opacity = .35; }
const hemi = HGv.hemi, HEMI0 = hemi.intensity, moon = HGv.sun, MOON0 = moon.intensity;

// filmic tone mapping keeps bright floods from burning the ground to white
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = 1.45; controls.minDistance = 2; controls.maxDistance = 110;
controls.target.copy(toWorld(new THREE.Vector3(10, 0, 22))); camera.position.copy(toWorld(new THREE.Vector3(30, 24, 52))); controls.update();
const CENTER = controls.target.clone();
globalThis.HLDBG = { controls, get layout(){ return layout; }, get devices(){ return devices; } };
