"""Builds the Hideout Lights page on the real garden scene.
In:  /home/claude/garden/wc_index.html (garden build from Franco's editor layout) + the lights module pieces in this folder.
Out: /home/claude/hideout-lights/public/index.html  (three.js and OrbitControls load from ./vendor so it works offline on the Mac)."""
import re
G = open('/home/claude/garden/wc_index.html').read()
def R(a, b, n=1):
    global G
    assert G.count(a) >= 1, a[:80]
    G = G.replace(a, b, n)

# libraries from the local vendor folder
R('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
  '<script src="vendor/three.min.js"></script><script src="vendor/OrbitControls.js"></script>')
# page title / search text
G = re.sub(r'<title>.*?</title>', '<title>Hideout Lights</title>', G, 1)
G = re.sub(r'<meta name="claude:search" content="[^"]*">', '<meta name="claude:search" content="A night-time 3D model of an outdoor garden venue under pine trees with its smart lights glowing in place. Tap a light to change its colour and brightness, run lighting scenes like sunset or bonfire flicker, or place and aim each light on the plan or in 3D, including wrapping a neon rope round a tree trunk. Works like a lighting desk preview for a venue.">', G, 1)
# no garden sound in the lights view
R('<head>', '<head><script>try{localStorage.setItem("hideoutSound2","off")}catch(e){}</script>')
# hide the walk-through's own interface
R('</head>', '<style>#top,#cap,#dots,#next,#tag,#foot,#form,#mhint,#menu{display:none!important}</style></head>')
# record each garden pine's real trunk curve, so the neon can coil round it
R("addGeo(ACC.bark,new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0,.2,.4,.6,.8,1].map(at)),20,.22,7,false),BK,I);",
  "addGeo(ACC.bark,new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0,.2,.4,.6,.8,1].map(at)),20,.22,7,false),BK,I);if(dim===1)(globalThis.TRUNKS=globalThis.TRUNKS||[]).push({id,h,pts:[0,.1,.2,.3,.4,.5,.6,.7,.8,.9,1].map(at)});")
# hand the scene over, and let the lights view take over the frame (direct night render, free camera)
import json as _json
_B = _json.load(open('/home/claude/garden/layout_v13.json'))['boundary']
R("window.__garden={", "globalThis.HL_BOUNDARY=" + _json.dumps(_B) + ";window.__garden={")
R("window.__garden={",
  "globalThis.HG={scene,cam,renderer,groundH,HX,HZ,TREEDATA,TREES,hemi,sun,UP,hutLamp,barLamp,BULBS,SPRITES,CANO,BARKO,CEN,setDusk:d=>{DUSK=d;applyLight(true)},stop:()=>{started=false;document.body.classList.remove('on')},SIMBA};window.__garden={")
R("watchQuality(dt);stepLight(dt);",
  "watchQuality(dt);stepLight(dt);if(globalThis.HGFRAME){HGFRAME(dt);return}")

css = open('ui.css').read()
ui = open('ui.html').read()
js = open('glue.js').read() + '\n' + open('r1.js').read() + '\n' + open('r2.js').read()
tail = css + '\n' + ui + '\n<script>{\n' + js + '\n}</script>\n'
k = G.rindex('</body>')
G = G[:k] + tail + G[k:]
open('/home/claude/hideout-lights/public/index.html', 'w').write(G)
print('ok', len(G))
