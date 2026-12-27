/* Hideout toolbox, simple version: the garden in line art; select, move and turn the objects and the lights. Saves by itself.
   garden.json = the 3D garden's own model cut into pieces (tb/bake.js): edges (e) and faces (f) per object id, int16 / scale, in the object's own frame.
   Positions come from the database: layouts/current (the master map, format unchanged) and kit/current (lights). World = plan metres. */
const $=id=>document.getElementById(id),clone=o=>JSON.parse(JSON.stringify(o)),clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),RAD=Math.PI/180;
const r2=v=>Math.round(v*100)/100,V3=(...a)=>new THREE.Vector3(...a),short=n=>n.replace(/\s*\(.*?\)\s*/g,' ').replace(/'/g,'').replace(/ copy$/,' 2').trim();
const ACC=0xff7a2f,WARM=0xffb46b,LINE=0xc2c9d6;
const SPEC={H7057:{k:'flood',n:'Flood kit'},H60A1:{k:'ceiling',n:'Ceiling light'},H7070:{k:'projector',n:'Projector'},H7020:{k:'string',n:'String lights',len:15},H61A8:{k:'rope',n:'Neon rope',len:10}};
const KIT0=[['H7057','BlueHut L flood'],['H7057','BlueHut R flood'],['H7057','Flood Lights live stag'],['H7057','Flood kit 4'],['H7070','Projector Light'],['H7020','String lights 1'],['H7020','String lights 2'],['H60A1','Ceiling Light A'],['H60A1','Ceiling Light B'],['H61A8','Outdoor Neon Light']].map(([sku,name],i)=>({id:'light-'+(i+1),k:'light',sku,name,at:null,hex:'#ffb46b',bri:70,on:true}));
const FIXED=new Set(['gate','entrance-path','mushroom']);          // part of the fixed garden, or no longer there

let map=clone(BASE),kit={items:clone(KIT0)},undoS=[],sel=null,mode=null,oneFlood=false,top_=false,G=null,db=null,canSave=false,at={map:null,kit:null};
const lights=()=>kit.items.filter(i=>i.k==='light'),kindOf=l=>(SPEC[l.sku]||SPEC.H60A1).k,isLine=l=>['string','rope'].includes(kindOf(l));
const objs=()=>map.objects.filter(o=>!FIXED.has(o.id)),objOf=id=>map.objects.find(o=>o.id===id),lightOf=id=>kit.items.find(o=>o.id===id);
const cur=()=>sel&&(sel.t==='o'?objOf(sel.id):lightOf(sel.id));
const say=t=>$('status').textContent=t;

/* ---------- ground ---------- */
const inP=(P,x,z)=>{let c=false;for(let i=0,j=P.length-1;i<P.length;j=i++){const[a,b]=P[i],[e,f]=P[j];if((b>z)!==(f>z)&&x<(e-a)*(z-b)/(f-b)+a)c=!c}return c};
const pDist=(P,x,z)=>Math.min(...P.map(([a,b],i)=>{const[c,d]=P[(i+1)%P.length],dx=c-a,dz=d-b,t=clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1),0,1);return Math.hypot(x-a-t*dx,z-b-t*dz)}));
function groundH(x,z){let h=0;for(const l of map.levels||[]){if(!l.elev)continue;const ins=inP(l.p,x,z),d=pDist(l.p,x,z),soft=l.type==='slope',ramp=l.type==='deck'?.2:l.type==='wall'?.35:1.5;let f;if(ins)f=soft?.6+.4*Math.min(1,d/1.6):1;else{if(d>ramp)continue;const t=1-d/ramp;f=(soft?.6:1)*t*t*(3-2*t)}h=Math.max(h,l.elev*f)}return h}

/* ---------- scene, drawn only when something changes ---------- */
const cv=$('gl'),R=new THREE.WebGLRenderer({canvas:cv,antialias:true});R.setPixelRatio(Math.min(devicePixelRatio||1,2));
const scene=new THREE.Scene();scene.background=new THREE.Color(0x0b0e14);const cam=new THREE.PerspectiveCamera(42,1,.3,300),ctl=new THREE.OrbitControls(cam,cv);ctl.minDistance=3;ctl.maxDistance=110;ctl.maxPolarAngle=1.48;ctl.screenSpacePanning=true;ctl.zoomSpeed=1.2;
let raf=0;const draw=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;R.render(scene,cam);tag()})};ctl.addEventListener('change',draw);
const face=new THREE.MeshBasicMaterial({color:0x171b23,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1.5,polygonOffsetUnits:2}),faceS=new THREE.MeshBasicMaterial({color:0x3a2316,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1.5,polygonOffsetUnits:2});
const lm=(c,o)=>new THREE.LineBasicMaterial({color:c,transparent:true,opacity:o}),lineO=lm(LINE,.8),lineS=lm(ACC,1),lineF=lm(LINE,.28),lineT=lm(0x8fae9c,.2),lineB=lm(0x9a8e7c,.5);
const geo=a=>new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(a,3));
const unpack=s=>{const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);const q=new Int16Array(u.buffer),f=new Float32Array(q.length);for(let i=0;i<q.length;i++)f[i]=q[i]/G.scale;return f};
const models=new Map(),fixed=new THREE.Group(),lightsG=new THREE.Group();scene.add(fixed,lightsG);
function buildGarden(){
 const B=map.boundary,xs=B.map(p=>p[0]),zs=B.map(p=>p[1]),x0=Math.min(...xs),z0=Math.min(...zs),st=.5,v=[];
 /* ground with its raised levels */
 for(let x=x0;x<Math.max(...xs);x+=st)for(let z=z0;z<Math.max(...zs);z+=st){if(!inP(B,x+st/2,z+st/2))continue;const h=(a,b)=>groundH(a,b)-.02,a=[x,h(x,z),z],b=[x+st,h(x+st,z),z],c=[x+st,h(x+st,z+st),z+st],d=[x,h(x,z+st),z+st];v.push(...a,...c,...b,...a,...d,...c)}
 fixed.add(new THREE.Mesh(geo(new Float32Array(v)),new THREE.MeshBasicMaterial({color:0x12151c,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:4,polygonOffsetUnits:8})));
 const loop=(P,y,m)=>fixed.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(P.map(p=>V3(p[0],y,p[1]))),m));loop(B,.02,lm(LINE,.75));for(const l of map.levels||[])if(l.elev)loop(l.p,l.elev*(l.type==='slope'?.6:1)+.02,lm(LINE,.35));
 const off=o=>{o.position.set(G.origin[0],0,G.origin[1]);fixed.add(o)},S=G.objects._static;off(new THREE.Mesh(geo(unpack(S.f)),face));off(new THREE.LineSegments(geo(unpack(S.e)),lineF));off(new THREE.LineSegments(geo(unpack(G.objects._crowns.e)),lineT));
 /* trunks as four lines each */
 const t=[];for(const k of G.trunks)for(const[a,b]of[[.2,0],[-.2,0],[0,.2],[0,-.2]])for(let i=1;i<k.pts.length;i++){const p=k.pts[i-1],q=k.pts[i];t.push(p[0]+a,p[1],p[2]+b,q[0]+a,q[1],q[2]+b)}fixed.add(new THREE.LineSegments(geo(new Float32Array(t)),lineB))}
function buildObjects(){for(const[id,g]of models)if(!objOf(id)){scene.remove(g);models.delete(id)}
 for(const o of objs()){let g=models.get(o.id);if(!g){g=new THREE.Group();const m=G.objects[o.id];if(m){g.add(new THREE.Mesh(geo(unpack(m.f)),face),new THREE.LineSegments(geo(unpack(m.e)),lineO))}
   else{const h=o.cat==='surface'?.02:o.cat==='structure'?2.4:.8,b=new THREE.BoxGeometry(o.w,h,o.d).translate(0,h/2,0);g.add(new THREE.Mesh(b,face),new THREE.LineSegments(new THREE.EdgesGeometry(b),lineO))}
   const bx=new THREE.Box3().setFromObject(g);bx.max.y=Math.min(bx.max.y,Math.max(.12,2.7));bx.min.y=0;const s=bx.getSize(V3()).max(V3(.5,.12,.5)),c=bx.getCenter(V3());const hit=new THREE.Mesh(new THREE.BoxGeometry(s.x,s.y,s.z),new THREE.MeshBasicMaterial({visible:false}));hit.position.copy(c);hit.userData.id=o.id;g.userData={hit,h:bx.max.y};g.add(hit);scene.add(g);models.set(o.id,g)}
  g.position.set(o.x,groundH(o.x,o.z)+(o.cat==='surface'?.01:0),o.z);g.rotation.y=-o.rot*RAD;const on=sel&&sel.t==='o'&&sel.id===o.id;g.children[0].material=on?faceS:face;g.children[1].material=on?lineS:lineO}}

/* ---------- lights ---------- */
const TX=(()=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d'),q=g.createRadialGradient(32,32,0,32,32,32);q.addColorStop(0,'#fff');q.addColorStop(.3,'rgba(255,255,255,.5)');q.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=q;g.fillRect(0,0,64,64);return new THREE.CanvasTexture(c)})();
const trunkOf=id=>G.trunks.find(t=>t.id===id),wrapOf=l=>l.at&&l.at.wrap&&trunkOf(l.at.wrap.treeId);
/* the same coil as Hideout Lights draws, along the real trunk */
function wrapPath(T,top,len){const c=new THREE.CatmullRomCurve3(T.pts.map(p=>V3(...p))),N=240,s=[];for(let i=0;i<=N;i++)s.push(c.getPoint(i/N));const h1=Math.max(.7,Math.min(top,s[N].y-s[0].y-.5));let u0=0,u1=1,span=0;for(let i=0;i<=N;i++){const h=s[i].y-s[0].y;if(h<.3)u0=i/N;if(h<h1)u1=i/N}
 for(let i=Math.round(u0*N);i<Math.round(u1*N);i++)span+=s[i].distanceTo(s[i+1]);const rad=.27,turns=Math.sqrt(Math.max(.01,len*len-span*span))/(2*Math.PI*rad),M=Math.max(40,Math.round(turns*16)),out=[];
 for(let i=0;i<=M;i++){const f=i/M,u=u0+(u1-u0)*f,p=c.getPoint(u),t=c.getTangent(u),n1=V3().crossVectors(t,Math.abs(t.y)>.95?V3(1,0,0):V3(0,1,0)).normalize(),n2=V3().crossVectors(t,n1),a=f*turns*2*Math.PI;p.addScaledVector(n1,Math.cos(a)*rad).addScaledVector(n2,Math.sin(a)*rad);out.push([r2(p.x),r2(p.y),r2(p.z)])}return out}
const pathOf=l=>{const w=wrapOf(l);return w?wrapPath(w,l.at.wrap.top,SPEC[l.sku].len):l.at&&l.at.path||[]};
const lamps=l=>!l.at?[]:l.at.heads?l.at.heads.map((h,i)=>({...h,i})):l.at.pos?[{...l.at,i:null}]:[];
const placed=l=>lamps(l).length||pathOf(l).length>1,plen=P=>P.reduce((s,p,i)=>i?s+Math.hypot(p[0]-P[i-1][0],p[1]-P[i-1][1],p[2]-P[i-1][2]):0,0);
let WC=WARM,KB=1;const tint=(l,i,n)=>{const t=window.LOCAL&&LOCAL.tint(l,i,n);WC=t?t.c:WARM;KB=t?t.k:1};
let spots=[];                                   // things to grab near the finger: {p:Vector3,id,what:'light'|'aim'|'pt',i}
function buildLights(){lightsG.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});lightsG.clear();spots=[];
 const add=(c,o)=>({map:TX,color:c,transparent:true,opacity:o*KB,blending:THREE.AdditiveBlending,depthWrite:false}),glow=(p,s,o)=>{const m=new THREE.Sprite(new THREE.SpriteMaterial(add(WC,o)));m.scale.setScalar(s);m.position.set(...p);lightsG.add(m)},pool=(x,z,rx,rz,a,o)=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial(add(WC,o)));m.rotation.set(-Math.PI/2,0,-a);m.scale.set(rx,rz,1);m.position.set(x,groundH(x,z)+.05,z);lightsG.add(m)};
 const line=(P,c)=>lightsG.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(P.map(p=>V3(...p))),new THREE.LineBasicMaterial({color:c}))),ball=(p,r,c)=>{const m=new THREE.Mesh(new THREE.SphereGeometry(r,12,9),new THREE.MeshBasicMaterial({color:c}));m.position.set(...p);lightsG.add(m)};
 const ringAt=(p,r)=>{const m=new THREE.Mesh(new THREE.TorusGeometry(r,.05,8,36),new THREE.MeshBasicMaterial({color:ACC,depthTest:false}));m.rotation.x=Math.PI/2;m.position.set(p[0],p[1]+.08,p[2]);m.renderOrder=9;lightsG.add(m)};
 for(const l of lights()){tint(l);const on=sel&&sel.t==='k'&&sel.id===l.id,k=kindOf(l);
  if(isLine(l)){const P=pathOf(l);if(P.length<2)continue;const w=wrapOf(l),c=new THREE.CatmullRomCurve3(P.map(p=>V3(...p)),false,'centripetal'),n=k==='string'?15:12;
   lightsG.add(new THREE.Mesh(new THREE.TubeGeometry(c,Math.min(420,P.length*8),k==='rope'?.04:.015,5,false),new THREE.MeshBasicMaterial({color:on?ACC:k==='rope'?WC:0x8b93a1})));
   for(let i=0;i<n;i++){tint(l,i,n);const p=c.getPointAt((i+.5)/n).toArray();if(k==='string')ball(p,.07,0xffe0b8);glow(p,k==='string'?.9:1.1,.6);if(!w)pool(p[0],p[2],1.5,1.5,0,.22);spots.push({p:V3(...p),id:l.id,what:'light',i:null})}
   if(w)pool(P[0][0],P[0][2],2,2,0,.5);else if(on)P.forEach((p,i)=>{ball(p,.13,ACC);spots.push({p:V3(...p),id:l.id,what:'pt',i})});continue}
  for(const{pos,aim,i}of lamps(l)){if(i!=null)tint(l,i,4);const here=on&&(!oneFlood||i==null||i===sel.head);spots.push({p:V3(...pos),id:l.id,what:'light',i});glow(pos,1.1,.8);
   if(k==='ceiling'){const m=new THREE.Mesh(new THREE.CylinderGeometry(.16,.16,.06,20),new THREE.MeshBasicMaterial({color:here?ACC:0xffe0b8,depthTest:false,transparent:true}));m.position.set(...pos);lightsG.add(m);pool(pos[0],pos[2],2.8,2.8,0,.6);if(on)line([pos,[pos[0],groundH(pos[0],pos[2]),pos[2]]],ACC);continue}
   const a=V3(...pos),b=V3(...aim),D=Math.hypot(b.x-a.x,b.z-a.z),an=Math.atan2(b.z-a.z,b.x-a.x),L=Math.max(.3,a.distanceTo(b)),bx=new THREE.BoxGeometry(.5,.38,.16),m=new THREE.Mesh(bx,new THREE.MeshBasicMaterial({color:here?0x5a2c10:0x2b2620,depthTest:false,transparent:true}));m.add(new THREE.LineSegments(new THREE.EdgesGeometry(bx),new THREE.LineBasicMaterial({color:here?ACC:0xffe0b8,depthTest:false,transparent:true})));{const g=new THREE.PlaneGeometry(.38,.26).translate(0,0,.085),f=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:here?ACC:0xffe0b8,depthTest:false,transparent:true}));f.renderOrder=2;m.add(f)}m.renderOrder=1;m.position.copy(a);m.lookAt(b);lightsG.add(m);
   const g=new THREE.ConeGeometry(.35+L*.2,L,20,1,true);g.translate(0,-L/2,0);const q=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:WC,transparent:true,opacity:.07*KB,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));q.position.copy(a);q.quaternion.setFromUnitVectors(V3(0,-1,0),b.clone().sub(a).normalize());lightsG.add(q);if(isUp(aim))glow(aim,1.6+L*.25,.55);else pool(aim[0],aim[2],1.2+D*.25,.9+D*.18,an,.6);
   if(here){line([pos,aim],ACC);ringAt(aim,.36);spots.push({p:b,id:l.id,what:'aim',i})}}}
 if(mode&&mode.pts){mode.pts.forEach(p=>ball(p,.13,ACC));if(mode.pts.length>1)line(mode.pts,ACC)}}
const mean=P=>[0,1,2].map(i=>P.reduce((a,p)=>a+p[i],0)/P.length);
function refresh(){if(!G)return;buildObjects();buildLights();sheet();lift();draw()}

/* ---------- views ---------- */
function mid(){const B=map.boundary,x=B.map(p=>p[0]),z=B.map(p=>p[1]);return[(Math.min(...x)+Math.max(...x))/2,(Math.min(...z)+Math.max(...z))/2,Math.max(...x)-Math.min(...x),Math.max(...z)-Math.min(...z)]}
function home(){const[x,z,w,d]=mid(),as=cam.aspect,M=THREE.MOUSE,T=THREE.TOUCH;
 if(top_){const H=Math.max(d/as*0+d,w/as)*.5*1.16/Math.tan(cam.fov/2*RAD);ctl.enableRotate=false;ctl.mouseButtons.LEFT=M.PAN;ctl.touches.ONE=T.PAN;ctl.target.set(x,0,z);cam.position.set(x,H,z+.02)}
 else{const k=as<1?clamp(1.1/as,1,1.9):1;ctl.enableRotate=true;ctl.mouseButtons.LEFT=M.ROTATE;ctl.touches.ONE=T.ROTATE;ctl.target.set(x+1,0,z);cam.position.set(x+19*k,26*k,z+30*k)}ctl.update();draw()}
function size(){const w=innerWidth,h=innerHeight;if(!w||!h)return;R.setSize(w,h,false);const was=cam.aspect;cam.aspect=w/h;shiftY=-1;cam.updateProjectionMatrix();lift();if(Math.abs(was-cam.aspect)>.25)home();draw()}
addEventListener('resize',size);
$('above').onclick=()=>{top_=!top_;$('above').setAttribute('aria-pressed',top_);for(const b of document.querySelectorAll('[data-go^=turn]'))b.disabled=top_;home()};
/* the arrows: hold to keep going. Speed follows how far away you are */
function go(k,dt){const[x,z,w,d]=mid(),o=cam.position.clone().sub(ctl.target),L=o.length(),t=ctl.target;
 if(k==='in'||k==='out')o.setLength(clamp(L*Math.exp((k==='in'?-1:1)*dt*1.3),ctl.minDistance,ctl.maxDistance));
 else if(k==='turnL'||k==='turnR'){if(!top_)o.applyAxisAngle(V3(0,1,0),(k==='turnL'?-1:1)*dt*1.2)}
 else{const f=top_?V3(0,0,-1):V3(-o.x,0,-o.z).normalize(),s=V3(-f.z,0,f.x),v=clamp(L*.55,3,24)*dt;t.addScaledVector(k==='up'||k==='down'?f:s,(k==='up'||k==='right'?1:-1)*v);t.x=clamp(t.x,x-w/2-3,x+w/2+3);t.z=clamp(t.z,z-d/2-3,z+d/2+3)}
 cam.position.copy(t).add(o);ctl.update();draw()}
{let held=null,last=0;const step=n=>{if(!held)return;go(held,Math.min(.05,(n-last)/1000));last=n;requestAnimationFrame(step)},stop=()=>held=null,P=$('pad');
 P.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-go]');if(!b||!G)return;e.preventDefault();closeMenus();b.setPointerCapture(e.pointerId);const was=held;held=b.dataset.go;last=performance.now();go(held,.05);if(!was)requestAnimationFrame(step)});
 for(const n of['pointerup','pointercancel','lostpointercapture'])P.addEventListener(n,stop);addEventListener('blur',stop);P.addEventListener('contextmenu',e=>e.preventDefault());P.addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b&&e.detail===0&&G)go(b.dataset.go,.2)})}
/* on a phone the panel sits under the arrows */
const phone=()=>innerWidth<=560,lift=()=>{const S=$('sheet'),h=phone()&&!S.hidden?S.offsetHeight+24:0;$('pad').style.bottom=h?h+'px':'';const off=h?Math.min(innerHeight*.36,(h+80)/2):0;if(off!==shiftY){shiftY=off;off?cam.setViewOffset(innerWidth,innerHeight,0,off,innerWidth,innerHeight):cam.clearViewOffset();draw()}};let shiftY=0;new ResizeObserver(lift).observe($('sheet'));
function lookAt(p){const q=V3(...p),s=q.clone().project(cam);const low=phone()?1-2*(innerHeight-$('sheet').offsetHeight-150)/innerHeight:-.6;if(s.x>-.8&&s.x<(phone()?.8:.35)&&s.y>low&&s.y<.7)return draw();const d=q.sub(ctl.target);d.y=0;ctl.target.add(d);cam.position.add(d);ctl.update();draw()}
function tag(){const o=cur(),T=$('tag');let p=null;if(o&&G){if(sel.t==='o'){const g=models.get(o.id);p=g&&V3(o.x,g.position.y+g.userData.h+.3,o.z)}else{const L=lamps(o),P=pathOf(o);p=L.length?V3(...mean(L.map(q=>q.pos))):P.length?V3(...P[Math.floor(P.length/2)]):null;if(p)p.y+=.4}}
 if(p)p.project(cam);T.hidden=!p||p.z>1;if(!T.hidden){T.textContent=short(o.name);T.style.transform=`translate(${(p.x+1)/2*innerWidth}px,${(1-p.y)/2*innerHeight}px) translate(-50%,-130%)`}}

/* ---------- the panel for what is selected ---------- */
const el=(h)=>{const t=document.createElement('template');t.innerHTML=h.trim();return t.content.firstChild};
function sheet(){const S=$('sheet'),o=cur(),H=$('hint');S.textContent='';S.hidden=!o&&!mode;H.hidden=!!o||!!mode;
 if(mode){S.append(el('<div class="row"><span class="name"></span></div>'));S.querySelector('.name').textContent=mode.t+(mode.pts&&mode.pts.length>1?` ${plen(mode.pts).toFixed(1)} m of ${mode.len} m`:'');const r=S.firstChild;if(mode.pts)r.append(btn('Finish',()=>{const p=mode.pts,l=cur();endMode();push();l.at={path:p};done('kit')},mode.pts.length<2));r.append(btn('Cancel',()=>{endMode();refresh()}));return}
 if(!o){const n=lights().filter(l=>!placed(l)).length;H.textContent='Tap anything to select it, then drag it.'+(n?` ${n} lights still to place: open Find.`:'');return}
 const r=el('<div class="row"><span class="name"></span></div>');r.firstChild.textContent=short(o.name);const x=btn('×',()=>{sel=null;refresh()});x.className='x';x.ariaLabel='Close';
 if(sel.t==='o'){r.append(...turners(),x);S.append(r,mover());return}
 if(placed(o)&&!wrapOf(o)&&kindOf(o)!=='ceiling')r.append(...turners());r.append(x);S.append(r);const l=o,k=kindOf(l),P=pathOf(l),w=wrapOf(l),row=el('<div class="row"></div>');
 if(isLine(l)){if(placed(l)&&!w)S.append(mover());row.append(btn(placed(l)?'Draw again':'Draw its line',()=>start({t:'Tap along its line.',pts:[],y:k==='string'?2.6:1.2,len:SPEC[l.sku].len})),btn('Wrap round a tree',()=>start({t:'Tap the tree it goes round.',wrap:1})));S.append(row);if(!placed(l))return;
  S.append(slider(w?'Wraps up to':'Height',w?l.at.wrap.top:P[0][1],w?.8:0,w?6:8,v=>{if(l.at.wrap)l.at.wrap.top=v;else l.at.path=l.at.path.map(p=>[p[0],v,p[2]])}));return}
 if(!placed(l)){start({t:'Tap where it goes.',place:1});return}
 S.append(mover());if(l.at.heads){const a=btn('All 4 floods',()=>{oneFlood=false;refresh()}),b=btn('One flood',()=>{oneFlood=true;sel.head=sel.head??0;refresh()});a.setAttribute('aria-pressed',!oneFlood);b.setAttribute('aria-pressed',oneFlood);row.append(a,b);S.append(row)}
 const L=lamps(l);S.append(slider('Height',(L[oneFlood?sel.head??0:0]||L[0]).pos[1],0,8,v=>{const H=l.at.heads;if(!H){l.at.pos[1]=v;return}if(oneFlood){H[sel.head??0].pos[1]=v;return}const d=v-H[0].pos[1];H.forEach(h=>h.pos[1]=r2(Math.max(0,h.pos[1]+d)))}));if(k!=='ceiling'){const A=el('<div class="row"><span class="lab">Aim at</span></div>'),mine=()=>l.at.heads?l.at.heads.filter((h,i)=>!oneFlood||i===(sel.head??0)):[l.at],up=isUp(mine()[0].aim);
  const set=(n,u)=>{const b=btn(n,()=>{push();for(const h of mine()){const g=groundH(h.aim[0],h.aim[2]);h.aim=[h.aim[0],r2(u?g+6.5:g),h.aim[2]]}done('kit')});b.setAttribute('aria-pressed',up===u);A.append(b)};set('Ground',false);set('Trees',true);S.append(A,el('<p style="margin:8px 0 0">Drag the orange ring, or tap Aim and use the arrows.</p>'))}}
function btn(t,f,d){const b=document.createElement('button');b.textContent=t;b.onclick=f;b.disabled=!!d;return b}
function slider(n,v,a,b,f){const L=el(`<label><span></span><input type="range" min="${a}" max="${b}" step="0.1"></label>`),i=L.lastChild,t=()=>L.firstChild.textContent=`${n} ${(+i.value).toFixed(1)} m`;i.value=v;t();let first=true;i.oninput=()=>{if(first){push();first=false}f(+i.value);t();buildLights();draw()};i.onchange=()=>{first=true;save('kit')};return L}
let arrowsAim=false;const aims=l=>['flood','projector'].includes(kindOf(l)),onG=(old,n)=>{if(!isUp(old))n[1]=r2(groundH(n[0],n[2]));return n};
const isUp=a=>a[1]>groundH(a[0],a[2])+1.2;           // aimed up into the trees, not at the ground
function turn(d){const o=cur();if(Date.now()-lastTurn>800||turnId!==sel.id)push();lastTurn=Date.now();turnId=sel.id;
 if(sel.t==='o'){o.rot=r2((o.rot+d*5+540)%360-180);buildObjects();draw();save('map');return}
 /* a kit or a string turns as one thing round its middle, beams with it. One flood or the projector turns on its spot. With Aim on, only the beams swing */
 const c=Math.cos(d*5*RAD),s=Math.sin(d*5*RAD),spin=(p,m)=>[p3(m[0]+(p[0]-m[0])*c-(p[2]-m[2])*s),p[1],p3(m[2]+(p[0]-m[0])*s+(p[2]-m[2])*c)],A=o.at;
 if(A.path){const m=mean(A.path);A.path=A.path.map(p=>spin(p,m))}else if(A.heads&&!oneFlood&&!arrowsAim){const m=mean(A.heads.map(h=>h.pos));A.heads.forEach(h=>{h.aim=onG(h.aim,spin(h.aim,m));h.pos=spin(h.pos,m)})}
 else(A.heads||[A]).forEach((h,i)=>{if(!A.heads||!oneFlood||i===(sel.head??0))h.aim=onG(h.aim,spin(h.aim,h.pos))});buildLights();draw();save('kit')}let lastTurn=0,turnId='';const p3=v=>Math.round(v*1000)/1000;
function start(m){mode=m;sheet();buildLights();draw()}function endMode(){mode=null}

/* ---------- changing things ---------- */
const snap=v=>Math.round(v/.05)*.05,mv=(p,dx,dz)=>[r2(p[0]+dx),p[1],r2(p[2]+dz)];
function push(){undoS.push(JSON.stringify([map.objects,kit.items]));if(undoS.length>100)undoS.shift();$('undo').disabled=false}
$('undo').onclick=()=>{if(!undoS.length)return;lastTurn=lastKey=0;[map.objects,kit.items]=JSON.parse(undoS.pop());$('undo').disabled=!undoS.length;endMode();if(!cur()||sel.t==='k'&&!placed(cur()))sel=null;refresh();save('map');save('kit')};
function done(w){refresh();save(w)}
const ray=new THREE.Raycaster(),ndc=e=>({x:e.clientX/innerWidth*2-1,y:1-e.clientY/innerHeight*2});
const plane=(e,y)=>{ray.setFromCamera(ndc(e),cam);const p=V3();return ray.ray.intersectPlane(new THREE.Plane(V3(0,1,0),-y),p)?p:null};
const floor=e=>{let p=plane(e,0);for(let i=0;i<4&&p;i++)p=plane(e,groundH(p.x,p.z));return p};
function spotAt(e,only){let b=null,bd=e.pointerType==='touch'?26:17;for(const s of spots){if(only&&s.id!==only)continue;const p=s.p.clone().project(cam);if(p.z>1)continue;const d=Math.hypot((p.x+1)/2*innerWidth-e.clientX,(1-p.y)/2*innerHeight-e.clientY)-(s.what==='light'?0:7);if(d<bd){bd=d;b=s}}return b}
function objAt(e){ray.setFromCamera(ndc(e),cam);const h=ray.intersectObjects([...models.values()].map(g=>g.userData.hit),false);if(!h.length)return null;const flat=q=>objOf(q.object.userData.id).cat==='surface';/* the smallest thing under the finger wins over a rug or a roof it stands under */
 const c=h.filter(q=>!flat(q));if(!c.length)return h[0];if(top_)return c.sort((a,b)=>vol(a)-vol(b))[0];return c[0]}
const vol=q=>{const g=q.object.geometry.parameters;return g.width*g.depth};
function hover(e){if(e.pointerType==='touch'||drag)return;cv.style.cursor=mode?'crosshair':spotAt(e)||objAt(e)?'pointer':'grab'}
let drag=null;
cv.addEventListener('pointerdown',e=>{closeMenus();if(!e.isPrimary){if(drag&&drag.go){[map.objects,kit.items]=JSON.parse(undoS.pop());drag=null;refresh()}else drag=null;return}cv.focus({preventScroll:true});drag={x:e.clientX,y:e.clientY,moved:false};if(mode||!sel||!G)return;const o=cur();
 if(sel.t==='k'){const s=spotAt(e,sel.id);if(!s||wrapOf(o)&&s.what==='light')return;const y=s.p.y,p=plane(e,y);if(!p)return;if(s.what==='light'&&oneFlood&&s.i!=null&&s.i!==sel.head)return;Object.assign(drag,{go:s.what,i:s.i,y,p0:p,o0:clone(o)})}
 else{if(spotAt(e))return;const h=objAt(e);if(!h||h.object.userData.id!==sel.id)return;const p=plane(e,h.point.y);if(!p)return;Object.assign(drag,{go:'obj',y:h.point.y,p0:p,o0:clone(o)})}
 ctl.enabled=false},true);
cv.addEventListener('pointermove',e=>{if(!drag){hover(e);return}if(!e.isPrimary)return;if(!drag.moved){if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;drag.moved=true;if(drag.go)push()}if(!drag.go)return;const p=plane(e,drag.y),o=cur();if(!p)return;const B=map.boundary,dx=snap(p.x-drag.p0.x),dz=snap(p.z-drag.p0.z),A=drag.o0;if(Math.hypot(dx,dz)>80)return;
 if(drag.go==='obj'){o.x=r2(A.x+dx);o.z=r2(A.z+dz);buildObjects();draw();return}
 if(drag.go==='aim'){const f=q=>onG(q,mv(q,dx,dz));if(o.at.heads)o.at.heads.forEach((h,i)=>{if(!oneFlood||i===sel.head)h.aim=f(A.at.heads[i].aim)});else o.at.aim=f(A.at.aim)}
 else if(drag.go==='pt')o.at.path[drag.i]=mv(A.at.path[drag.i],dx,dz);
 else if(o.at.path)o.at.path=A.at.path.map(q=>mv(q,dx,dz));else if(o.at.heads)o.at.heads.forEach((h,i)=>{if(!oneFlood||i===sel.head){h.pos=mv(A.at.heads[i].pos,dx,dz);h.aim=mv(A.at.heads[i].aim,dx,dz)}});else{o.at.pos=mv(A.at.pos,dx,dz);o.at.aim=mv(A.at.aim,dx,dz)}
 buildLights();draw()});
const up=e=>{if(!e.isPrimary||!drag)return;const d=drag;drag=null;ctl.enabled=true;if(d.moved){if(d.go)done(d.go==='obj'?'map':'kit');return}if(e.type!=='pointerup'||!G)return;
 if(mode){tap(e);return}const s=spotAt(e);if(s){if(sel&&sel.id===s.id&&s.what!=='light')return;const same=sel&&sel.id===s.id;if(!same)oneFlood=false;sel={t:'k',id:s.id,head:s.i};refresh();return}const h=objAt(e);sel=h?{t:'o',id:h.object.userData.id}:null;refresh()};
cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
function nearTrunk(e){let b=null,bd=34;for(const t of G.trunks)for(const q of t.pts.slice(0,top_?1:6)){const p=V3(...q).project(cam),d=Math.hypot((p.x+1)/2*innerWidth-e.clientX,(1-p.y)/2*innerHeight-e.clientY);if(d<bd){bd=d;b=t}}return b}
function tap(e){const l=cur();if(mode.wrap){const t=nearTrunk(e);if(!t){mode.t='Tap closer to a trunk.';sheet();return}endMode();push();l.at={wrap:{treeId:t.id,top:2.6}};done('kit');return}
 const p=floor(e);if(!p)return;const x=r2(snap(p.x)),z=r2(snap(p.z)),g=groundH(x,z);if(mode.pts){mode.pts.push([x,r2(g+mode.y),z]);sheet();buildLights();draw();return}
 const k=kindOf(l),y=r2(g+(k==='ceiling'?2.3:.35)),[mx,mz]=mid(),a=Math.atan2(mz-z,mx-x),ax=x+Math.cos(a)*3,az=z+Math.sin(a)*3,one=i=>{const q=(i-1.5)*.6,u=ax-Math.sin(a)*q*1.6,w=az+Math.cos(a)*q*1.6;return{pos:[r2(x-Math.sin(a)*q),y,r2(z+Math.cos(a)*q)],aim:[r2(u),r2(groundH(u,w)),r2(w)]}};
 endMode();push();l.at=k==='flood'?{heads:[0,1,2,3].map(one)}:{pos:[x,y,z],aim:k==='ceiling'?[x,0,z]:[r2(ax),r2(groundH(ax,az)),r2(az)]};done('kit')}
/* move the selected thing by s metres, left/right/away/closer as you are looking at it */
let lastKey=0,lastId='';function nudge(k,s){const o=cur();if(!o||sel.t==='k'&&(!o.at||o.at.wrap))return;const aim=sel.t==='k'&&arrowsAim&&aims(o);if(Date.now()-lastKey>900||lastId!==sel.id)push();lastKey=Date.now();lastId=sel.id;
 const c=cam.position.clone().sub(ctl.target),f=top_?V3(0,0,-1):V3(-c.x,0,-c.z).normalize(),d=(k==='up'||k==='down'?f:V3(-f.z,0,f.x)).multiplyScalar((k==='up'||k==='right'?1:-1)*s),q=p=>mv(p,d.x,d.z);
 if(sel.t==='o'){o.x=r2(o.x+d.x);o.z=r2(o.z+d.z);buildObjects();draw();save('map');return}
 const A=o.at;if(aim)(A.heads||[A]).forEach((h,i)=>{if(!A.heads||!oneFlood||i===sel.head)h.aim=onG(h.aim,q(h.aim))});else if(A.path)A.path=A.path.map(q);else(A.heads||[A]).forEach((h,i)=>{if(!A.heads||!oneFlood||i===sel.head){h.pos=q(h.pos);h.aim=q(h.aim)}});buildLights();draw();save('kit')}
function hold(label,f){let tm=0;const b=btn(label,e=>{if(e.detail===0)f()}),stop=()=>{clearTimeout(tm);tm=0},again=()=>{if(!b.isConnected)return;f();tm=setTimeout(again,60)};
 b.style.touchAction='none';b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);stop();f();tm=setTimeout(again,350)});for(const n of['pointerup','pointercancel','lostpointercapture'])b.addEventListener(n,stop);b.addEventListener('contextmenu',e=>e.preventDefault());return b}
const turners=()=>{const a=hold('⟲',()=>turn(-1)),b=hold('⟳',()=>turn(1));a.ariaLabel='Turn left';b.ariaLabel='Turn right';return[a,b]};
function mover(){const r=el('<div class="row mover" role="group" aria-label="Move it"></div>');if(sel.t==='k'&&aims(cur())){const s=el('<div class="two"></div>');for(const[n,v]of[['Move',false],['Aim',true]]){const b=btn(n,()=>{arrowsAim=v;sheet()});b.setAttribute('aria-pressed',arrowsAim===v);s.append(b)}r.append(s)}else r.append(el('<span>Move</span>'));
 for(const[k,s,n]of[['left','←','left'],['up','↑','away from you'],['down','↓','towards you'],['right','→','right']]){const b=hold(s,()=>nudge(k,.05));b.ariaLabel='Move it '+n;
  r.append(b)}
 return r}
document.addEventListener('keydown',e=>{if(e.target.matches('input,textarea'))return;if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$('undo').click();return}if(e.key==='Escape'){if(!$('list').hidden||!$('more').hidden)closeMenus();else if(mode)endMode();else sel=null;refresh();return}
 const s=e.shiftKey?.5:.05,m={ArrowLeft:[-s,0],ArrowRight:[s,0],ArrowUp:[0,-s],ArrowDown:[0,s]}[e.key],o=cur();if(m&&!o&&!mode&&G&&!e.target.matches('.menu button')){e.preventDefault();go({ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'}[e.key],.08);return}if(!m||!o||mode||e.target.matches('.menu button'))return;e.preventDefault();
 nudge({ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'}[e.key],s)});

/* ---------- menus ---------- */
function closeMenus(){for(const[m,b]of[['list','pick'],['more','dots']]){$(m).hidden=true;$(b).setAttribute('aria-expanded',false)}}
$('pick').onclick=()=>{const o=$('list').hidden;closeMenus();if(!o)return;const L=$('list');L.textContent='';L.hidden=false;$('pick').setAttribute('aria-expanded',true);const h=t=>L.append(el(`<h2>${t}</h2>`)),it=(o,t,s)=>{const b=btn(short(o.name),()=>{closeMenus();endMode();oneFlood=false;sel={t,id:o.id,head:null};refresh();const p=t==='o'?[o.x,0,o.z]:lamps(o)[0]?.pos||pathOf(o)[0];if(p)lookAt(p)});if(s)b.append(el(`<small>${s}</small>`));L.append(b)};
 h('Lights');lights().forEach(l=>it(l,'k',placed(l)?'':'to place'));h('Objects');objs().slice().sort((a,b)=>short(a.name).localeCompare(short(b.name))).forEach(o=>it(o,'o'))};
$('dots').onclick=()=>{const o=$('more').hidden;closeMenus();if(!o)return;const M=$('more');M.hidden=false;$('dots').setAttribute('aria-expanded',true);M.textContent='';
 M.append(el('<h2>Copy positions between the two pages</h2>'),btn(window.LOCAL?'Paste from the online toolbox':'Paste from the page at Hideout',()=>{M.textContent='';const t=el('<textarea rows="3" aria-label="Copied positions" placeholder="On the other page: ⋯, Copy. Then paste here"></textarea>');M.append(t,btn('Put them in place',()=>{if(importPos(t.value))closeMenus()}));t.focus()}),btn(window.LOCAL?'Copy for the online toolbox':'Copy for the page at Hideout',async()=>{const t=exportPos();try{await navigator.clipboard.writeText(t);say('Copied');closeMenus()}catch(e){const a=el('<textarea rows="4" readonly aria-label="Positions"></textarea>');a.value=t;M.append(a);a.select()}}))};
/* the same text as Copy and Paste in Hideout Lights */
const ok3=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite),rd=p=>p.map(r2);
function clean(a,sku){const k=(SPEC[sku]||{}).k;if(!a||typeof a!=='object')return null;if(k==='flood'){const H=(a.heads||[]).slice(0,4).map(h=>h&&!h.unplaced&&ok3(h.pos)?{pos:rd(h.pos),aim:ok3(h.aim)?rd(h.aim):[r2(h.pos[0]),0,r2(h.pos[2]+3)]}:null),f=H.find(Boolean);if(!f)return null;while(H.length<4)H.push(null);return{heads:H.map((h,i)=>h||{pos:mv(f.pos,i*.6,0),aim:mv(f.aim,i*.6,0)})}}
 if(a.unplaced)return null;if(k==='string'||k==='rope'){const t=a.wrap&&G.trunks[a.wrap.tree];if(t)return{wrap:{treeId:t.id,top:+a.wrap.top||2.6}};const P=(a.path||[]).filter(ok3).map(rd);return P.length>1?{path:P}:null}return ok3(a.pos)?{pos:rd(a.pos),aim:ok3(a.aim)?rd(a.aim):[r2(a.pos[0]),0,r2(a.pos[2])]}:null}
function importPos(t){let d;try{d=JSON.parse(t.trim())}catch(e){}if(!d||!Array.isArray(d.lights)){say("That isn't a copy from the toolbox");return false}push();const used=new Set(),L=lights(),rest=[];let n=0;const put=(l,x)=>{used.add(l.id);l.name=String(x.name||l.name).slice(0,60);const c=clean(x.at,x.sku);if(c){l.at=c;n++}};
 for(const x of d.lights){const l=L.find(l=>!used.has(l.id)&&l.sku===x.sku&&l.name.toLowerCase()===String(x.name).toLowerCase());l?put(l,x):rest.push(x)}
 rest.forEach((x,i)=>{if(!SPEC[x.sku])return;let l=L.find(l=>!used.has(l.id)&&l.sku===x.sku);if(!l){l={id:'light-'+Date.now().toString(36)+i,k:'light',sku:x.sku,name:SPEC[x.sku].n,at:null,hex:'#ffb46b',bri:70,on:true};kit.items.push(l)}put(l,x)});let m=0;if(Array.isArray(d.objects))for(const x of d.objects){const o=objOf(x.id);if(o&&[x.x,x.z,x.rot].every(Number.isFinite)){o.x=x.x;o.z=x.z;o.rot=x.rot;m++}}sel=null;done('kit');if(m)save('map');say(n+' lights'+(m?' and '+m+' objects':'')+' in place');return true}
function exportPos(){return JSON.stringify({hideoutPositions:1,view:null,objects:objs().map(o=>({id:o.id,x:o.x,z:o.z,rot:o.rot})),lights:lights().filter(placed).map(l=>{const w=wrapOf(l);return{name:l.name,sku:l.sku,at:w?{wrap:{tree:G.trunks.indexOf(w),top:l.at.wrap.top},path:pathOf(l)}:l.at}})})}

/* ---------- saves by itself ---------- */
const need=new Set();let tm=0,busy=false,backed=false;
function save(w){need.add(w);if(!canSave){say(db===null?'Not signed in, not saved':'Not saved');return}say('Saving…');clearTimeout(tm);tm=setTimeout(flush,700)}
async function flush(){if(busy||!need.size||!canSave)return;busy=true;const todo=[...need];need.clear();try{for(const w of todo){const path=w==='map'?'layouts/current':'kit/current',s=await db.doc(path).get();if(s.exists&&(s.data().savedAt??null)!==at[w]){canSave=false;say('Changed on another device. Reload this page');busy=false;return}
   const now=new Date().toISOString();if(w==='map'&&s.exists&&!backed){await db.doc('versions/before-last-session').set({name:'Before the last editing session',at:s.data().savedAt||now,map:clone(s.data())});backed=true}
   await db.doc(path).set({...clone(w==='map'?map:kit),savedAt:now});at[w]=now}say('Saved')}catch(e){todo.forEach(w=>need.add(w));say('Could not save. Trying again');clearTimeout(tm);tm=setTimeout(flush,5000)}busy=false;if(need.size&&canSave&&!tm)flush();else if(need.size&&canSave){clearTimeout(tm);tm=setTimeout(flush,900)}}
addEventListener('pagehide',flush);document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();else fresh()});
/* an open page follows changes saved elsewhere: checks when you come back to it and every 20 s, never over an unsaved change */
let looking=false;async function fresh(){if(!db||!G||looking||busy||need.size||drag||mode||document.hidden||at.map===undefined)return;looking=true;const was=JSON.stringify([map,kit]);
 try{const[m,k]=await Promise.all([db.doc('layouts/current').get(),db.doc('kit/current').get()]);const dm=m.exists?m.data():null,dk=k.exists?k.data():null,nm=dm&&(dm.savedAt??null)!==at.map,nk=dk&&(dk.savedAt??null)!==at.kit;
  if((nm||nk)&&!busy&&!need.size&&!drag&&!mode&&was===JSON.stringify([map,kit])){if(nm){map=clone(dm);at.map=map.savedAt??null}if(nk){kit=clone(dk);at.kit=kit.savedAt??null;kit.items=kit.items||[]}undoS.length=0;$('undo').disabled=true;if(sel&&!cur())sel=null;canSave=true;refresh();say('Updated to your latest save')}}catch(e){}looking=false}
addEventListener('focus',fresh);addEventListener('pageshow',fresh);setInterval(fresh,20000);

/* ---------- start ---------- */
(async()=>{for(const k of['roads','trees'])delete map[k];
 const g=fetch('garden.json').then(r=>r.json()),d=(async()=>{try{return await(window.claude?.use?window.claude.use('db'):null)}catch(e){return null}})();
 const start_=()=>{size();home();buildGarden();refresh()};
 try{G=await g}catch(e){say('The garden could not be loaded. Reload the page');return}
 const slow=setTimeout(()=>say('Still reaching your saved map…'),9000);db=await d||null;
 if(!db){clearTimeout(slow);start_();say('Sign in to Claude to save');return}
 try{const[m,k]=await Promise.all([db.doc('layouts/current').get(),db.doc('kit/current').get()]);if(m.exists){map=clone(m.data());at.map=map.savedAt??null}if(k.exists){kit=clone(k.data());at.kit=kit.savedAt??null;kit.items=kit.items||[]}canSave=m.exists;clearTimeout(slow);start_();say('')}catch(e){clearTimeout(slow);start_();say('Your saved map could not be loaded. Reload the page')}})();
