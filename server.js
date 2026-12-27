// Hideout Lights — local bridge for Govee lights
// Runs on the Hideout MacBook. No extra packages needed: `node server.js`
// Phones on the same Wi-Fi open  http://<mac-name>.local:8080

const dgram = require('dgram');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT || 8080);
let VERSION = 'dev'; try { VERSION = fs.readFileSync(path.join(__dirname, 'VERSION'), 'utf8').trim(); } catch {}   // shown on the page; set by each release
const STARTED = Date.now();
const API_KEY = process.env.GOVEE_API_KEY || '';           // optional: cloud control for non-LAN lights (H7020)
const CLOUD = 'https://openapi.api.govee.com/router/api/v1';
const MULTICAST = '239.255.255.250';

// Friendly names. Edit freely — matched by model (sku), in order found.
const NAMES = {
  H60A1: ['Ceiling light 1', 'Ceiling light 2', 'Ceiling light 3', 'Ceiling light 4', 'Ceiling light 5', 'Ceiling light 6'],
  H7057: ['Flood kit 1', 'Flood kit 2', 'Flood kit 3', 'Flood kit 4'],
  H7070: ['Projector'],
  H7020: ['String lights 1', 'String lights 2'],
  H61A8: ['Neon rope'],
};
const LAYOUT_FILE = path.join(__dirname, 'layout.json');        // where each light sits in the 3D view
const MYSCENES_FILE = path.join(__dirname, 'myscenes.json');    // your own scenes, saved from the page
const TOOLBOX_FILE = path.join(__dirname, 'toolbox.json');     // the toolbox page's map and light positions
let TOOLBOX = {}; try { TOOLBOX = JSON.parse(fs.readFileSync(TOOLBOX_FILE, 'utf8')); } catch {}
let MYSCENES = []; try { MYSCENES = JSON.parse(fs.readFileSync(MYSCENES_FILE, 'utf8')); } catch {}

// ---------- device registry ----------
const devices = new Map(); // id -> {id, name, sku, ip, via:'lan'|'cloud', state, lastSeen, online}
const appNames = new Map();
const capsById = new Map(); // id -> Govee capabilities (from the cloud list)
const cloudErrors = [];   // last few Govee cloud errors (shown in diagnostics)
const lanReplies = new Map(); // every Govee LAN reply we've had (for diagnostics)
let lastArp = new Map(); // id -> name from the Govee app (filled from the cloud list)
const nameCount = {};
function friendlyName(sku) {
  const list = NAMES[sku] || [];
  const n = nameCount[sku] = (nameCount[sku] || 0) + 1;
  return list[n - 1] || `${sku} ${n}`;
}

// ---------- LAN (UDP) ----------
const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
sock.on('message', (buf, rinfo) => {
  let m; try { m = JSON.parse(buf.toString()).msg; } catch { return; }
  if (!m) return;
  if (m.cmd === 'scan') {
    const d = m.data;
    lanReplies.set(d.device, { ip: d.ip, sku: d.sku, from: rinfo.address, at: Date.now() });
    const known = devices.get(d.device);
    if (!known) {
      devices.set(d.device, { id: d.device, name: appNames.get(d.device) || friendlyName(d.sku), sku: d.sku, ip: d.ip, via: 'lan', state: {}, lastSeen: Date.now() });
      console.log(`found ${d.sku} at ${d.ip}`);
    } else {
      known.ip = d.ip; known.lastSeen = Date.now();
      if (known.via !== 'lan') { known.via = 'lan'; console.log(`${known.name} is now local at ${d.ip}`); } // came back on the Wi-Fi later
    }
    send(d.ip, 'devStatus', {});
  } else if (m.cmd === 'devStatus') {
    for (const d of devices.values()) if (d.ip === rinfo.address) {
      d.state = Object.assign(d.state || {}, m.data); d.lastSeen = Date.now();
      if (d.want && d.verifyT) { if (lanMatches(d)) { d.want = null; clearTimeout(d.verifyT); d.verifyT = null; } else { clearTimeout(d.verifyT); retryLan(d); } }
    }
  }
});
sock.bind(4002, () => {
  try { sock.addMembership(MULTICAST); } catch (e) { console.warn('multicast join failed:', e.message); }
  scan(); setInterval(scan, 60_000);
  setInterval(() => { for (const d of devices.values()) if (d.via === 'lan') send(d.ip, 'devStatus', {}); }, 15_000);
});
function scan() {
  sock.send(JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } }), 4001, MULTICAST);
  // fallback for flaky multicast: GOVEE_IPS=192.168.1.20,192.168.1.21
  for (const ip of (process.env.GOVEE_IPS || '').split(',').filter(Boolean))
    sock.send(JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } }), 4001, ip.trim());
}
function send(ip, cmd, data) {
  sock.send(JSON.stringify({ msg: { cmd, data } }), 4003, ip);
}
// Each light gets its own outbox: messages go out ~70ms apart (Govee lights drop bursts),
// in a fixed order (on/off → colour → brightness), and only the newest of each kind is kept.
const LAN_GAP = 70, LAN_ORDER = ['turn', 'colorwc', 'brightness'];
const lanOut = new Map(); // id -> { jobs: Map(cmd -> data), timer }
function lanSend(d, cmd, data) {
  let o = lanOut.get(d.id); if (!o) lanOut.set(d.id, o = { jobs: new Map(), timer: null });
  o.jobs.set(cmd, data);
  if (!o.timer) pumpLan(d, o);
}
function pumpLan(d, o) {
  const cmd = LAN_ORDER.find(c => o.jobs.has(c)) || o.jobs.keys().next().value;
  if (cmd === undefined) { o.timer = null; return; }
  const data = o.jobs.get(cmd); o.jobs.delete(cmd);
  send(d.ip, cmd, data);
  o.timer = setTimeout(() => pumpLan(d, o), LAN_GAP);
}
// After a change, ask the light what it's showing; if it didn't take the change, send it again (up to 5 times).
function expectLan(d, a) {
  const w = d.want ? { ...d.want } : {};
  if ('on' in a) w.on = a.on ? 1 : 0;
  if (a.brightness) w.brightness = clamp(Math.round(a.brightness), 1, 100);
  if (a.color) { w.color = a.color; delete w.kelvin; }
  if (a.kelvin) { w.kelvin = clamp(a.kelvin, 2000, 9000); delete w.color; }
  w.tries = 0; d.want = w;
  clearTimeout(d.verifyT); d.verifyT = setTimeout(() => verifyLan(d), 900);
}
function verifyLan(d) {
  if (!d.want) return;
  send(d.ip, 'devStatus', {});
  clearTimeout(d.verifyT); d.verifyT = setTimeout(() => d.want && retryLan(d), 800);   // no answer at all → resend
}
function lanMatches(d) {
  const w = d.want, st = d.state || {};
  if ('on' in w && st.onOff !== w.on) return false;
  if (w.on === 0) return true;
  if (w.brightness && Math.abs((st.brightness || 0) - w.brightness) > 3) return false;
  if (w.color) { const c = st.color || {}; if (st.colorTemInKelvin > 0 || ['r', 'g', 'b'].some(k => Math.abs((c[k] || 0) - w.color[k]) > 12)) return false; }
  if (w.kelvin && Math.abs((st.colorTemInKelvin || 0) - w.kelvin) > 150) return false;
  return true;
}
function retryLan(d) {
  const w = d.want; if (!w) return;
  if (w.tries >= 5) { console.log(`${d.name}: didn't take the change after 5 tries (weak Wi-Fi?)`); d.want = null; return; }
  w.tries++;
  if ('on' in w) lanSend(d, 'turn', { value: w.on });
  if (w.on !== 0) {
    if (w.color) lanSend(d, 'colorwc', { color: w.color, colorTemInKelvin: 0 });
    if (w.kelvin) lanSend(d, 'colorwc', { color: { r: 0, g: 0, b: 0 }, colorTemInKelvin: w.kelvin });
    if (w.brightness) lanSend(d, 'brightness', { value: w.brightness });
  }
  clearTimeout(d.verifyT); d.verifyT = setTimeout(() => verifyLan(d), 900);
}

// ---------- Cloud (only if API key set; slow, rate-limited — scenes only, no fast effects) ----------
async function cloud(pathname, body) {
  const r = await fetch(CLOUD + pathname, {
    method: body ? 'POST' : 'GET',
    headers: { 'Govee-API-Key': API_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) {
    const why = r.status === 401 || r.status === 403 ? 'Govee rejected the API key (check GOVEE_API_KEY)'
      : r.status === 429 ? 'Govee rate limit hit, wait a minute' : `Govee error ${r.status}`;
    throw new Error(`${why}${text ? ': ' + text.slice(0, 200) : ''}`);
  }
  try { return JSON.parse(text); } catch { throw new Error(`Govee sent an unreadable reply (HTTP ${r.status})`); }
}
// Only show these lights (names as set in the Govee app, comma-separated), e.g.
//   ONLY="Hideout ceiling,Hideout flood 1" node server.js
// Leave empty to show every light on the Govee account.
const ONLY = (process.env.ONLY || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const COVERED = new Set(['powerSwitch', 'brightness', 'colorRgb', 'colorTemperatureK', 'segmentedColorRgb', 'segmentedBrightness', 'lightScene', 'diyScene', 'snapshot', 'musicMode', 'online']);
function parseCaps(caps = []) {
  const out = {};
  const seg = caps.find(c => c.instance === 'segmentedColorRgb');
  const f = seg?.parameters?.fields?.find(x => x.fieldName === 'segment');
  out.segments = f ? (f.elementRange ? f.elementRange.max - f.elementRange.min + 1 : (f.options?.length || f.size?.max || 0)) : 0;
  out.hasLightScenes = caps.some(c => c.instance === 'lightScene');
  out.hasDiy = caps.some(c => c.instance === 'diyScene');
  const snap = caps.find(c => c.instance === 'snapshot');
  out.snapshots = (snap?.parameters?.options || []).map(o => ({ name: o.name, value: o.value }));
  const mus = caps.find(c => c.instance === 'musicMode');
  const mf = mus?.parameters?.fields?.find(x => x.fieldName === 'musicMode');
  out.music = (mf?.options || []).map(o => ({ name: o.name, value: o.value }));
  out.toggles = caps.filter(c => c.type === 'devices.capabilities.toggle').map(c => c.instance);
  out.hasScenes = out.hasLightScenes || out.hasDiy || out.snapshots.length > 0 || out.music.length > 0;
  out.extra = caps.filter(c => !COVERED.has(c.instance)).map(c => ({ type: c.type, instance: c.instance, parameters: c.parameters || {} }));   // everything else this model can do
  out.cloud = true;
  return out;
}
async function loadCloudDevices() {
  if (!API_KEY) return;
  try {
    const res = await cloud('/user/devices');
    if (!res.data) console.warn('cloud device list:', res.message || res.msg || JSON.stringify(res));
    for (const d of res.data || []) {
      if (d.sku === 'GeneralGroup' || (d.type && d.type !== 'devices.types.light')) continue; // skip Govee groups / non-lights
      const appName = (d.deviceName || '').trim();
      if (appName) appNames.set(d.device, appName);
      const known = devices.get(d.device);
      if (d.capabilities) capsById.set(d.device, d.capabilities);
      if (known) { if (appName) known.name = appName; Object.assign(known, parseCaps(d.capabilities)); continue; }  // found on LAN already: just give it its Govee app name
      if (ONLY.length && !ONLY.includes(appName.toLowerCase())) { console.log(`  skipped ${d.sku} "${appName}"`); continue; }
      const name = appName || friendlyName(d.sku);
      devices.set(d.device, { id: d.device, name, sku: d.sku, via: 'cloud', state: {}, ...parseCaps(d.capabilities) });
      console.log(`cloud device ${d.sku} "${name}"`);
    }
  } catch (e) {
    console.warn('cloud device list failed:', e.message, '— retrying in 60s');
    setTimeout(loadCloudDevices, 60_000);
  }
}
setTimeout(loadCloudDevices, 4000); // after LAN scan, so LAN wins

// Ask Govee every 3 minutes whether each cloud light is online and on/off.
// (Govee allows ~10,000 requests a day; 11 lights every 3 min is about 5,300.)
async function refreshCloudState() {
  for (const d of devices.values()) {
    if (d.via !== 'cloud' || (presenceReady && !isHere(d) && !unconfirmed(d))) continue;  // don't spend Govee requests on lights that aren't here
    try {
      const r = await cloud('/device/state', { requestId: `s-${Date.now()}`, payload: { sku: d.sku, device: d.id } });
      for (const c of (r.payload && r.payload.capabilities) || []) {
        const v = c.state && c.state.value;
        if (c.instance === 'online') d.online = v === true || v === 'true' || v === 1;
        if (c.instance === 'powerSwitch' && v !== '' && v != null) d.state.onOff = Number(v) ? 1 : 0;
        if (c.instance === 'brightness' && typeof v === 'number') d.state.brightness = v;
        if (c.instance === 'colorRgb' && typeof v === 'number' && v > 0) d.state.color = { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
      }
      d.checkedAt = Date.now();
    } catch (e) { console.warn(`cloud state ${d.name}:`, e.message); }
  }
}
setTimeout(refreshCloudState, 10_000);
setInterval(refreshCloudState, 3 * 60_000);

// What the page shows for each light
// ---------- Who is actually at Hideout? ----------
// A Govee device id ends in the light's Wi-Fi hardware address (e.g. ..:98:17:3C:2D:84:6A).
// Every minute the Mac knocks on every address on the Wi-Fi (a tiny UDP packet makes the Mac learn each
// device's hardware address), reads its address table, then pings each light it recognises.
// A light counts as "here" only if it answered a ping (or a local Govee message) in the last 2½ minutes.
const { execFile } = require('child_process');
const knock = dgram.createSocket('udp4');
let presenceReady = false;
const macOf = d => d.id.split(':').slice(-6).map(x => x.toLowerCase().padStart(2, '0')).join(':');
function subnet() {
  const i = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
  return i ? i.address.split('.').slice(0, 3).join('.') : null;
}
// Govee ids often carry the Bluetooth address, which is the Wi-Fi address +1..+3 in the last byte.
// So match the first 5 bytes exactly and allow the last byte to differ by up to 4.
function findIp(arp, mac) {
  if (arp.has(mac)) return arp.get(mac);
  const head = mac.slice(0, 14), last = parseInt(mac.slice(15), 16);
  let best = null, bestGap = 99;
  for (const [m, ip] of arp) {
    if (m.slice(0, 14) !== head) continue;
    const gap = Math.abs(parseInt(m.slice(15), 16) - last);
    if (gap <= 4 && gap < bestGap) { best = ip; bestGap = gap; }
  }
  return best;
}
function arpTable() {
  return new Promise(res => execFile('arp', ['-an'], { timeout: 5000 }, (err, out) => {
    const map = new Map();
    for (const line of String(out || '').split('\n')) {
      const m = line.match(/\((\d+\.\d+\.\d+\.\d+)\) at ([0-9a-f:]+)/i);
      if (m && m[2].includes(':')) map.set(m[2].split(':').map(x => x.toLowerCase().padStart(2, '0')).join(':'), m[1]);
    }
    res(map);
  }));
}
function ping(ip) {
  const args = process.platform === 'darwin' ? ['-c', '1', '-t', '1', ip] : ['-c', '1', '-W', '1', ip];
  return new Promise(res => execFile('ping', args, { timeout: 3000 }, err => res(!err)));
}
const knownMacs = new Map(); // mac -> { ip, at }  — remembered for 10 min so one missed reply doesn't drop a light
async function checkPresence() {
  const net = subnet();
  const scanMsg = JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } });
  if (net) {
    // Ask every address "are you a Govee light?" — twice, because lights far from the router are slow to wake up.
    // (Sending to an address also makes the Mac learn that device's hardware address.)
    for (let round = 0; round < 2; round++) {
      for (let i = 1; i < 255; i++) sock.send(scanMsg, 4001, `${net}.${i}`);
      await sleep(round === 0 ? 1500 : 3000);
    }
  }
  const fresh = await arpTable();
  const now = Date.now();
  for (const [mac, ip] of fresh) knownMacs.set(mac, { ip, at: now });
  for (const [mac, v] of knownMacs) if (now - v.at > 10 * 60_000) knownMacs.delete(mac);
  const arp = new Map([...knownMacs].map(([mac, v]) => [mac, v.ip]));
  lastArp = arp;
  await Promise.all([...devices.values()].map(async d => {
    const ip = (d.via === 'lan' && d.ip) || findIp(arp, macOf(d));
    if (!ip) {
      if (d.wifiIp) console.log(`presence: ${d.name} no longer on the Wi-Fi`);
      else if (!d.unmatchedLogged) { d.unmatchedLogged = true; console.log(`presence: ${d.name} — can't match it on the Wi-Fi (id ${d.id}); using Govee's online status`); }
      d.wifiIp = null; return;
    }
    if (d.wifiIp !== ip) console.log(`presence: ${d.name} is at ${ip}`);
    d.wifiIp = ip;
    if ((await ping(ip)) || (await ping(ip))) { d.hereAt = Date.now(); d.matchedEver = true; }
    else if (!d.pingWarned) { d.pingWarned = true; console.log(`presence: ${d.name} at ${ip} did not answer ping`); }
    // a light that is on the Wi-Fi but still going through the cloud: try to talk to it directly
    if (d.via === 'cloud') sock.send(JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } }), 4001, ip);
  }));
  // Which Govee devices on the Wi-Fi are NOT yet talking to us locally?
  // Govee Wi-Fi chips use a few makers' address prefixes; learn them from the lights that do answer.
  const lanIps = new Set([...devices.values()].filter(d => d.via === 'lan').map(d => d.ip));
  for (const [mac, ip] of arp) if (lanIps.has(ip)) goveePrefixes.add(mac.slice(0, 8));
  setTimeout(() => { const u = unaccountedNow().join(); if (u !== lastUnaccounted) { lastUnaccounted = u;
    if (u) console.log(`presence: Govee devices on the Wi-Fi not answering locally: ${u}`); } }, 3000);
  presenceReady = true;
}
// prefixes seen on Govee lights at Hideout (more are learned automatically)
const goveePrefixes = new Set(['98:17:3c', '5c:e7:53', 'd4:ad:fc', 'd0:c9:07', 'a4:c1:38', 'c4:4f:33', '60:74:f4']);
let lastUnaccounted = '';
// Govee devices on the Wi-Fi that we can't tie to a light yet (worked out fresh each time it's asked)
function unaccountedNow() {
  const lanIps = new Set([...devices.values()].filter(d => d.via === 'lan').map(d => d.ip));
  const matchedIps = new Set([...devices.values()].map(d => d.wifiIp).filter(Boolean));
  return [...lastArp].filter(([mac, ip]) => goveePrefixes.has(mac.slice(0, 8)) && !lanIps.has(ip) && !matchedIps.has(ip)).map(([, ip]) => ip);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(checkPresence, 5000);
setInterval(checkPresence, 30_000);   // every 30s: a light that gets plugged in shows up within about half a minute

function isHere(d) {
  const now = Date.now();
  if (d.via === 'lan') return now - (d.lastSeen || 0) < 50_000;
  return now - (d.hereAt || 0) < 150_000;                     // matched on the Wi-Fi and answered a ping
}
// A cloud light we have never been able to see on the Wi-Fi: we can't know if it's really there or on.
const unconfirmed = d => d.via === 'cloud' && !d.matchedEver && !isHere(d) && unaccountedNow().length > 0;
function statusOf(d) {
  if (unconfirmed(d)) return d.online === false ? 'away' : 'unconfirmed';
  if (!isHere(d)) return presenceReady ? 'away' : 'checking';
  return d.state.onOff === 1 ? 'on' : d.state.onOff === 0 ? 'off' : 'unknown';
}
function missingLights() {
  if (!ONLY.length) return [];
  const have = new Set([...devices.values()].map(d => d.name.toLowerCase()));
  return ONLY.filter(n => !have.has(n)).map(n => process.env.ONLY.split(',').map(s => s.trim()).find(s => s.toLowerCase() === n) || n);
}

// Each light has its own little queue. All lights are sent to AT THE SAME TIME (parallel);
// within one light, commands go in order (on → colour → brightness) so a light never gets a colour before it's on.
// If a newer value for the same light+setting is still waiting, it replaces the old one (keeps sliders from flooding Govee).
const cloudQueues = new Map(); // deviceId -> { jobs: [], busy }
function cloudControl(d, type, instance, value) {
  let q = cloudQueues.get(d.id); if (!q) cloudQueues.set(d.id, q = { jobs: [], busy: false });
  const waiting = instance !== 'segmentedColorRgb' && q.jobs.find(j => j.instance === instance);   // painted parts each get their own call
  if (waiting) waiting.value = value; else q.jobs.push({ d, type, instance, value });
  pumpCloud(q);
}
async function pumpCloud(q) {
  if (q.busy) return; q.busy = true;
  while (q.jobs.length) {
    const j = q.jobs.shift();
    try {
      const r = await cloud('/device/control', {
        requestId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        payload: { sku: j.d.sku, device: j.d.id, capability: { type: j.type, instance: j.instance, value: j.value } },
      });
      if (r.code && r.code !== 200) { console.warn(`cloud ${j.d.name} ${j.instance}: ${r.msg || r.message || r.code}`); cloudErrors.unshift({ at: new Date().toLocaleTimeString(), light: j.d.name, what: j.instance, error: r.msg || r.message || r.code }); cloudErrors.length = Math.min(cloudErrors.length, 20); }
      else if (j.instance === 'musicMode') j.d.musicOk = Date.now();
    } catch (e) { console.warn(`cloud ${j.d.name} failed:`, e.message); cloudErrors.unshift({ at: new Date().toLocaleTimeString(), light: j.d.name, what: j.instance, error: e.message }); cloudErrors.length = Math.min(cloudErrors.length, 20); }
  }
  q.busy = false;
}

// ---------- unified actions ----------
// Keep our own record of each light's look (used for the page, "Colours now" and saved looks)
function remember(d, a) {
  const st = d.state || (d.state = {});
  if ('on' in a) st.onOff = a.on ? 1 : 0;
  if (a.brightness) st.brightness = Math.round(a.brightness);
  // a new colour clears painted parts and Govee scenes, unless only the ceiling's main light changed (keepFx) or parts stay (keepSeg)
  const clr = () => { if (!a.keepSeg) delete st.segments; if (!a.keepFx) { delete st.goveeScene; delete st.goveeKind; } delete st.mainFx; };
  if (a.color) { st.color = a.color; st.colorTemInKelvin = 0; clr(); }
  if (a.kelvin) { st.colorTemInKelvin = a.kelvin; clr(); }
}
function apply(d, a, fromEffect = false) {
  if (fromEffect && leftOut(d)) return;               // left out while an effect was running
  if (d.via === 'lan') {
    const fresh = Date.now() - (d.lastSeen || 0) < 20_000;
    const alreadyOn = fresh && d.state.onOff === 1 && !(d.want && d.want.on === 0);
    if ('on' in a && !(a.on && alreadyOn)) lanSend(d, 'turn', { value: a.on ? 1 : 0 });
    if (a.color) lanSend(d, 'colorwc', { color: a.color, colorTemInKelvin: 0 });
    if (a.kelvin) lanSend(d, 'colorwc', { color: { r: 0, g: 0, b: 0 }, colorTemInKelvin: clamp(a.kelvin, 2000, 9000) });
    if ('brightness' in a && Math.round(a.brightness) !== d.state.brightness) lanSend(d, 'brightness', { value: clamp(Math.round(a.brightness), 1, 100) });
    if (!fromEffect) expectLan(d, a);
    remember(d, a);
  } else {
    if (fromEffect) return;                    // never stream effects to the cloud
    // skip a "turn on" if WE turned it on in the last 5 minutes — saves a round trip to Govee per light.
    // (Older than that, someone may have switched it off in the Govee app, so we send it again.)
    const alreadyOn = d.state.onOff === 1 && Date.now() - (d.onAt || 0) < 5 * 60_000;
    remember(d, a);
    if (a.on === true && !alreadyOn) d.onAt = Date.now();
    if ('on' in a && !(a.on && alreadyOn)) cloudControl(d, 'devices.capabilities.on_off', 'powerSwitch', a.on ? 1 : 0);
    if ('brightness' in a) cloudControl(d, 'devices.capabilities.range', 'brightness', clamp(Math.round(a.brightness), 1, 100));
    if (a.color) cloudControl(d, 'devices.capabilities.color_setting', 'colorRgb', (a.color.r << 16) | (a.color.g << 8) | a.color.b);
    if (a.kelvin) cloudControl(d, 'devices.capabilities.color_setting', 'colorTemperatureK', a.kelvin);
  }
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Every light has a switch: change with the others, or be left out of everything that works on all the lights together (scenes, colour, brightness, music, All off).
const GENERAL_FILE = path.join(__dirname, 'general.json');
const general = { out: null }; try { Object.assign(general, JSON.parse(fs.readFileSync(GENERAL_FILE, 'utf8'))); } catch {}
const leftOut = d => !!d && (Array.isArray(general.out) ? general.out.includes(d.id) : general.floods === false && d.sku === 'H7057');   // before the switches there was one choice for all the floods
const onlyLeftOut = ids => Array.isArray(ids) && ids.length > 0 && ids.every(i => leftOut(devices.get(i)));   // working on left-out lights alone: the others keep their scene
const targets = ids => ids === 'all' || !ids ? [...devices.values()].filter(d => (!presenceReady || isHere(d)) && !leftOut(d)) : ids.map(i => devices.get(i)).filter(Boolean);

// ---------- scenes & effects ----------
let effectTimer = null, currentScene = null;
function stopEffect() { clearInterval(effectTimer); effectTimer = null; }
function runEffect(ms, fn) { stopEffect(); let t = 0; effectTimer = setInterval(() => { t += ms; fn(t); }, ms); }
const rnd = (a, b) => a + Math.random() * (b - a);
const hsv = (h, s = 1, v = 1) => { const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return { r: f(5), g: f(3), b: f(1) }; };

const SCENES = {
  warm:    { label: 'Warm',      run: ds => ds.forEach(d => apply(d, { on: true, kelvin: 2700, brightness: 70 })) },
  sunset:  { label: 'Sunset',    run: ds => { const c = [{ r: 255, g: 90, b: 20 }, { r: 255, g: 40, b: 60 }, { r: 200, g: 30, b: 120 }, { r: 255, g: 140, b: 30 }]; ds.forEach((d, i) => apply(d, { on: true, color: c[i % c.length], brightness: 60 })); } },
  bonfire: { label: 'Bonfire',   run: ds => { ds.forEach(d => apply(d, { on: true })); runEffect(180, () => ds.forEach(d => { if (Math.random() < 0.6) apply(d, { color: { r: 255, g: Math.round(rnd(40, 120)), b: Math.round(rnd(0, 15)) }, brightness: rnd(35, 100) }, true); })); } },
  blank:   { label: 'BLANK',     run: ds => ds.forEach(d => apply(d, { on: true, kelvin: 6500, brightness: 100 })) },
  pulse:   { label: 'Pulse',     run: ds => { ds.forEach(d => apply(d, { on: true, color: { r: 255, g: 255, b: 255 } })); runEffect(200, t => { const b = 15 + 85 * (0.5 + 0.5 * Math.sin(t / 600)); ds.forEach(d => apply(d, { brightness: b }, true)); }); } },
  rainbow: { label: 'Slow colour', run: ds => { ds.forEach(d => apply(d, { on: true, brightness: 80 })); runEffect(400, t => ds.forEach((d, i) => apply(d, { color: hsv((t / 60 + i * 70) % 360) }, true))); } },
  chill:   { label: 'Chill blue', run: ds => ds.forEach((d, i) => apply(d, { on: true, color: i % 2 ? { r: 20, g: 60, b: 255 } : { r: 0, g: 160, b: 200 }, brightness: 45 })) },
  off:     { label: 'All off',   run: ds => ds.forEach(d => apply(d, { on: false })) },
};

// ---------- Colours & saved looks ----------
function kelvinRgb(k) {                       // rough colour of a white temperature, for the screen only
  const t = k / 100; let r, g, b;
  r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = v => Math.max(0, Math.min(255, Math.round(v)));
  return { r: c(r), g: c(g), b: c(b) };
}
function shownColor(d) {
  const k = d.state.colorTemInKelvin;
  if (k && k > 0) return kelvinRgb(k);
  return d.state.color || null;
}
const PRESETS_FILE = path.join(__dirname, 'saved-looks.json');
let presets = [];
try { presets = JSON.parse(fs.readFileSync(PRESETS_FILE, 'utf8')); } catch {}
function savePresets() { fs.writeFile(PRESETS_FILE, JSON.stringify(presets, null, 2), e => e && console.warn('could not save looks:', e.message)); }
function snapshot() {
  return [...devices.values()].filter(d => !['away', 'unconfirmed', 'checking'].includes(statusOf(d))).map(d => {
    const k = d.state.colorTemInKelvin;
    return { id: d.id, name: d.name, on: d.state.onOff !== 0, brightness: d.state.brightness || 70,
      ...(k && k > 0 ? { kelvin: k } : d.state.color ? { color: d.state.color } : {}) };
  });
}
function presetSwatches(p) {
  return p.lights.filter(l => l.on).map(l => l.kelvin ? kelvinRgb(l.kelvin) : l.color).filter(Boolean);
}
function applyPreset(p) {
  stopEffect(); currentScene = 'look:' + p.id;
  for (const l of p.lights) {
    const d = devices.get(l.id); if (!d || leftOut(d)) continue;
    if (!l.on) { apply(d, { on: false }); continue; }
    apply(d, { on: true, ...(l.kelvin ? { kelvin: l.kelvin } : l.color ? { color: l.color } : {}), brightness: l.brightness });
  }
}

// ---------- Music (each light's own microphone) ----------
// Floods, the neon and the string lights have a built-in mic and "music modes". Govee only lets us start those
// through its cloud, so starting/changing music mode takes a second or two per light. Ceiling lights and the
// projector don't offer music mode to other apps.
const MUSIC_FILE = path.join(__dirname, 'music-settings.json');
const music = { enabled: false, style: 'Rolling', sensitivity: 70, autoColor: true, color: { r: 255, g: 80, b: 0 }, ids: 'all' };
try { Object.assign(music, JSON.parse(fs.readFileSync(MUSIC_FILE, 'utf8')), { enabled: false }); } catch {}
const saveMusic = () => fs.writeFile(MUSIC_FILE, JSON.stringify({ ...music, enabled: undefined }, null, 2), () => {});
let musicSnapshot = null;
function musicModes(d) {                       // [{ name, value }] or []
  const c = (capsById.get(d.id) || []).find(c => c.instance === 'musicMode');
  const f = c && c.parameters && (c.parameters.fields || []).find(x => x.fieldName === 'musicMode');
  return (f && f.options) || [];
}
// Styles have different names on different models; if a light doesn't have the chosen one, use the closest.
const STYLE_FALLBACK = {
  Energic: ['Energic', 'Shiny', 'Hopping'], Rhythm: ['Rhythm', 'Hopping', 'Shiny'], Spectrum: ['Spectrum', 'Colorful', 'Flow'],
  Rolling: ['Rolling'], Waves: ['Waves', 'Fountain', 'Rolling'], Shiny: ['Shiny', 'Energic'], Hopping: ['Hopping', 'Rhythm'],
  Flow: ['Flow', 'Spectrum', 'Rolling'], Colorful: ['Colorful', 'Spectrum'], Separation: ['Separation', 'Spectrum', 'Colorful'],
  PianoKeys: ['PianoKeys', 'Hopping', 'Rhythm'], Fountain: ['Fountain', 'Waves', 'Rolling'], DayAndNight: ['DayAndNight', 'Flow', 'Rolling'],
  Sprouting: ['Sprouting', 'Waves', 'Rolling'],
};
function modeFor(d, style) {
  const modes = musicModes(d); if (!modes.length) return null;
  for (const n of (STYLE_FALLBACK[style] || [style])) { const m = modes.find(x => x.name === n); if (m) return m; }
  return modes[0];
}
const musicLights = () => targets(Array.isArray(music.ids) && music.ids.length ? music.ids : 'all').filter(d => isHere(d) && musicModes(d).length);
function sendMusic() {
  const rgb = (music.color.r << 16) | (music.color.g << 8) | music.color.b;
  for (const d of musicLights()) {
    const m = modeFor(d, music.style); if (!m) continue;
    d.musicMode = m.name;
    cloudControl(d, 'devices.capabilities.music_setting', 'musicMode',
      { musicMode: m.value, sensitivity: music.sensitivity, autoColor: music.autoColor ? 1 : 0, ...(music.autoColor ? {} : { rgb }) });
  }
}
function musicOn() {
  stopEffect(); currentScene = null;
  if (!music.enabled) musicSnapshot = snapshot();          // remember the look, to put it back afterwards
  music.enabled = true; sendMusic();
  console.log(`music: ${music.style} on ${musicLights().map(d => d.name).join(', ')}`);
}
function musicOff(restore = true) {
  if (!music.enabled) return;
  music.enabled = false;
  for (const d of devices.values()) if (!leftOut(d)) d.musicMode = null;
  // a normal colour command takes a light out of music mode
  if (restore && musicSnapshot) applyPreset({ id: 'music-restore', lights: musicSnapshot.filter(l => devices.get(l.id) && musicModes(devices.get(l.id)).length) });
  if (restore) currentScene = null;
  musicSnapshot = null; console.log('music: off');
}
function musicInfo() {
  const lights = [...devices.values()].filter(d => isHere(d) && musicModes(d).length);
  const styles = [...new Set(lights.flatMap(d => musicModes(d).map(m => m.name)))];
  return { ...music, styles, lights: lights.map(d => ({ id: d.id, name: d.name, mode: d.musicMode || null })),
    noMusic: [...devices.values()].filter(d => isHere(d) && !musicModes(d).length).map(d => d.name) };
}

// ---------- Your own scenes (from the 3D page): each light's look, then an optional movement ----------
function sendSegments(d, segs) {          // neighbouring parts of the same colour go in one cloud call
  if (!API_KEY || !segs || !segs.length) return; const st = d.state || (d.state = {}); st.segments = segs.slice();
  let i = 0; while (i < segs.length) { const c = segs[i]; if (!c) { i++; continue; } const run = [i]; while (i+1 < segs.length && segs[i+1] && segs[i+1].r === c.r && segs[i+1].g === c.g && segs[i+1].b === c.b) run.push(++i); i++;
    cloudControl(d, 'devices.capabilities.segment_color_setting', 'segmentedColorRgb', { segment: run, rgb: (c.r << 16) | (c.g << 8) | c.b }); }
}
function shiftHue(c, deg) { const r = c.r/255, g = c.g/255, b = c.b/255, mx = Math.max(r,g,b), mn = Math.min(r,g,b), l = (mx+mn)/2, dd = mx-mn;
  let h = 0, s2 = dd ? dd/(1 - Math.abs(2*l - 1)) : 0; if (dd) h = mx === r ? ((g-b)/dd) % 6 : mx === g ? (b-r)/dd + 2 : (r-g)/dd + 4; h = (h*60 + deg + 720) % 360;
  const C = (1 - Math.abs(2*l - 1))*s2, X = C*(1 - Math.abs((h/60) % 2 - 1)), m = l - C/2, [a1,b1,c1] = h<60?[C,X,0]:h<120?[X,C,0]:h<180?[0,C,X]:h<240?[0,X,C]:h<300?[X,0,C]:[C,0,X];
  return { r: Math.round((a1+m)*255), g: Math.round((b1+m)*255), b: Math.round((c1+m)*255) }; }
function runMyScene(sc) {
  const ds = [];
  for (const [id, L] of Object.entries(sc.lights || {})) { const d = devices.get(id); if (!d || leftOut(d)) continue; ds.push([d, L]);
    if (L.on === false) { apply(d, { on: false }); continue; }
    apply(d, Object.assign({ on: true, brightness: L.brightness || 70 }, L.kelvin ? { kelvin: L.kelvin } : { color: L.color || { r: 255, g: 200, b: 150 } }));
    if (L.segments) sendSegments(d, L.segments); }
  const live = ds.filter(([d, L]) => L.on !== false && d.via === 'lan');
  if (sc.effect === 'flicker') runEffect(180, () => live.forEach(([d, L]) => { if (Math.random() < .6) apply(d, { brightness: (L.brightness || 70) * rnd(.45, 1) }, true); }));
  if (sc.effect === 'pulse') runEffect(200, t => live.forEach(([d, L]) => apply(d, { brightness: (L.brightness || 70) * (.2 + .8*(.5 + .5*Math.sin(t/600))) }, true)));
  if (sc.effect === 'drift') runEffect(500, t => live.forEach(([d, L], i) => { if (!L.kelvin) apply(d, { color: shiftHue(L.color || { r:255, g:200, b:150 }, Math.sin(t/4000 + i)*35), keepSeg: true }, true); }));
}
const sceneCache = new Map();
async function goveeScenes(d, kind = 'scenes') {
  if (kind === 'snapshots') return d.snapshots || [];
  if (kind === 'music') return d.music || [];
  const key = d.id + kind; if (sceneCache.has(key)) return sceneCache.get(key);
  const r = await cloud(kind === 'diy' ? '/device/diy-scenes' : '/device/scenes', { requestId: String(Date.now()), payload: { sku: d.sku, device: d.id } });
  const opts = r.payload?.capabilities?.[0]?.parameters?.options || [];
  sceneCache.set(key, opts); return opts;
}
// what the page gets for each light (without internal timers)
const HIDDEN = new Set(['want', 'verifyT', 'unmatchedLogged', 'pingWarned']);
const forPage = d => Object.fromEntries(Object.entries(d).filter(([k]) => !HIDDEN.has(k)));

// ---------- Updates from the page (a zip sent from a phone or any Mac; no Terminal needed) ----------
const zlib = require('zlib'); const gzCache = new Map();
const KEEP = new Set(['layout.json', 'toolbox.json', 'layout-before-toolbox.json', 'myscenes.json', 'music-settings.json', 'saved-looks.json']);   // your data: never replaced
function unzip(buf) {                       // minimal zip reader: stored + deflated files
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('not a zip file');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = [];
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('damaged zip');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8'); p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.slice(start, start + csize);
    out.push({ name, data: method === 0 ? data : method === 8 ? zlib.inflateRawSync(data) : null });
  }
  return out;
}
function installUpdate(buf) {
  const files = unzip(buf).filter(f => f.data && !/(^|\/)(__MACOSX|\.DS_Store)/.test(f.name));
  const rel = f => f.name.replace(/^hideout-lights[^/]*\//, '');
  const ok = files.map(f => ({ ...f, rel: path.normalize(rel(f)) })).filter(f => !f.rel.startsWith('..') && !path.isAbsolute(f.rel) && !KEEP.has(f.rel)
    && (/^(server\.js|start\.sh|README\.md|install\.command|VERSION)$/.test(f.rel) || /^(public|tools)\//.test(f.rel)));
  if (!ok.some(f => f.rel === 'server.js' || f.rel === 'public/index.html')) throw new Error('this zip is not a Hideout Lights update');
  const backup = path.join(__dirname, 'previous-version'); fs.rmSync(backup, { recursive: true, force: true });
  for (const f of ok) {                       // keep the replaced files, in case the update needs undoing
    const dst = path.join(__dirname, f.rel), old = path.join(backup, f.rel);
    if (fs.existsSync(dst)) { fs.mkdirSync(path.dirname(old), { recursive: true }); fs.copyFileSync(dst, old); }
  }
  for (const f of ok) { const dst = path.join(__dirname, f.rel); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst + '.new', f.data); fs.renameSync(dst + '.new', dst); }
  return ok.length;
}

// ---------- Auto-update from GitHub (github.com/ging77/hideout-lights) ----------
// Every 10 minutes the Mac reads the VERSION file there; if it's different, it downloads the new version,
// installs it (your positions, scenes and settings are kept) and restarts. Turn off with NO_AUTO_UPDATE=1.
const REPO = process.env.UPDATE_REPO || 'ging77/hideout-lights', BRANCH = process.env.UPDATE_BRANCH || 'main';
const updateInfo = { checkedAt: 0, latest: null, error: null, installing: false };
async function checkForUpdate(install = true) {
  if (updateInfo.installing) return updateInfo;
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/VERSION?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 404 ? 'no release on GitHub yet' : `GitHub ${r.status}`);
    updateInfo.latest = (await r.text()).trim(); updateInfo.checkedAt = Date.now(); updateInfo.error = null;
    if (install && updateInfo.latest && updateInfo.latest !== VERSION) {
      updateInfo.installing = true; console.log(`update: ${VERSION} -> ${updateInfo.latest}, downloading...`);
      const z = await fetch(`https://codeload.github.com/${REPO}/zip/refs/heads/${BRANCH}`);
      if (!z.ok) throw new Error(`download failed (${z.status})`);
      const n = installUpdate(Buffer.from(await z.arrayBuffer()));
      console.log(`update installed (${n} files), restarting...`); setTimeout(() => process.exit(75), 500);
    }
  } catch (e) { updateInfo.installing = false; updateInfo.error = e.message; updateInfo.checkedAt = Date.now(); }
  return updateInfo;
}
if (!process.env.NO_AUTO_UPDATE) { setTimeout(checkForUpdate, 20_000); setInterval(checkForUpdate, 10 * 60_000); }

// ---------- Away from Hideout: a Cloudflare Tunnel (only people you allow in Cloudflare Access can reach the page) ----------
// The tunnel token is pasted once in the page (All lights → Away from Hideout). The Mac downloads cloudflared by itself and keeps it running.
const { spawn } = require('child_process');
const TUNNEL_TOKEN_FILE = path.join(os.homedir(), '.hideout-tunnel-token'), CF_BIN = path.join(__dirname, 'bin', 'cloudflared');
const tunnel = { proc: null, state: 'off', note: '', since: 0 };
async function ensureCloudflared() {
  if (fs.existsSync(CF_BIN)) return CF_BIN;
  fs.mkdirSync(path.dirname(CF_BIN), { recursive: true });
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  tunnel.state = 'downloading'; tunnel.note = 'Downloading the secure tunnel program…';
  const r = await fetch(`https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-${arch}.tgz`);
  if (!r.ok) throw new Error(`couldn't download cloudflared (${r.status})`);
  const tgz = path.join(path.dirname(CF_BIN), 'cloudflared.tgz'); fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
  await new Promise((ok, no) => execFile('tar', ['-xzf', tgz, '-C', path.dirname(CF_BIN)], e => e ? no(e) : ok()));
  fs.rmSync(tgz, { force: true }); fs.chmodSync(CF_BIN, 0o755); return CF_BIN;
}
async function startTunnel() {
  let token = ''; try { token = fs.readFileSync(TUNNEL_TOKEN_FILE, 'utf8').trim(); } catch {}
  if (!token || tunnel.proc) return;
  try { await ensureCloudflared(); } catch (e) { tunnel.state = 'error'; tunnel.note = e.message; return; }
  tunnel.state = 'starting'; tunnel.note = ''; tunnel.since = Date.now();
  const p = spawn(CF_BIN, ['tunnel', '--no-autoupdate', 'run', '--token', token], { stdio: ['ignore', 'pipe', 'pipe'] }); tunnel.proc = p;
  const watch = b => { const t = b.toString(); if (/Registered tunnel connection/i.test(t)) { tunnel.state = 'on'; tunnel.note = ''; }
    if (/Unauthorized|invalid token|Provided Tunnel token is not valid/i.test(t)) { tunnel.state = 'error'; tunnel.note = 'Cloudflare refused the token'; } };
  p.stdout.on('data', watch); p.stderr.on('data', watch);
  p.on('error', e => { tunnel.proc = null; tunnel.state = 'error'; tunnel.note = e.message; });
  p.on('exit', code => { tunnel.proc = null; if (tunnel.state !== 'error') { tunnel.state = 'restarting'; } setTimeout(startTunnel, tunnel.state === 'error' ? 5 * 60_000 : 10_000); });
}
const stopTunnel = () => { if (tunnel.proc) { tunnel.state = 'off'; tunnel.proc.removeAllListeners('exit'); tunnel.proc.kill(); tunnel.proc = null; } };
process.on('exit', () => { try { tunnel.proc && tunnel.proc.kill(); } catch {} });
setTimeout(startTunnel, 3000);

// ---------- HTTP ----------
// ---------- PIN (the Wi-Fi is shared with guests) ----------
// Set with HIDEOUT_PIN, or put the PIN in the file ~/.hideout-pin (start.sh does this).
const PIN = (process.env.HIDEOUT_PIN || '').trim();
const crypto = require('crypto');
// a request through the secure tunnel also arrives from the Mac itself, so it's only "the Mac" when no proxy added its headers
const viaProxy = req => !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.headers['cf-ray']);
const isMacItself = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') && !viaProxy(req);
const clientIp = req => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const failures = new Map(); // ip -> { n, until }
function pinOk(req) {
  if (!PIN) return true;
  if (isMacItself(req)) return true;                // the Mac itself
  const ip = clientIp(req);
  const f = failures.get(ip);
  if (f && f.until > Date.now()) return 'locked';
  const given = Buffer.from(String(req.headers['x-pin'] || ''));
  const want = Buffer.from(PIN);
  const ok = given.length === want.length && crypto.timingSafeEqual(given, want);
  if (ok) { failures.delete(ip); return true; }
  if (req.headers['x-pin']) {                       // count only real attempts
    const n = (f ? f.n : 0) + 1;
    failures.set(ip, { n, until: n >= 5 ? Date.now() + 10 * 60_000 : 0 });   // 5 wrong → locked 10 min
    if (n >= 5) console.warn(`PIN: ${ip} locked for 10 minutes after 5 wrong tries`);
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  const body = () => new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });

  if (url.pathname.startsWith('/api/')) {
    const ok = pinOk(req);
    if (ok === 'locked') return json({ error: 'locked' }, 429);
    if (!ok) return json({ error: 'pin' }, 401);
  }

  if (url.pathname === '/api/info') {
    const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    return json({ version: VERSION, startedAt: STARTED, update: { repo: REPO, latest: updateInfo.latest, checkedAt: updateInfo.checkedAt, error: updateInfo.error, auto: !process.env.NO_AUTO_UPDATE }, mac: os.hostname().replace(/\.local$/, ''), addresses: [`http://${os.hostname().replace(/\.local$/, '')}.local:${PORT}`, ...ips.map(ip => `http://${ip}:${PORT}`)], pin: !!PIN, key: !!API_KEY });
  }
  if (url.pathname === '/api/update' && req.method === 'POST') {
    const local = isMacItself(req);
    if (!PIN && !local) return json({ error: 'Set a PIN on the Mac before updating from another device.' }, 403);
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size < 40e6) chunks.push(c); });
    req.on('end', () => {
      try { const n = installUpdate(Buffer.concat(chunks)); console.log(`update installed (${n} files) — restarting…`); json({ ok: true, files: n }); setTimeout(() => process.exit(75), 600); }
      catch (e) { json({ error: e.message }, 400); }
    });
    return;
  }
  if (url.pathname === '/api/remote' && req.method === 'GET') return json({ configured: fs.existsSync(TUNNEL_TOKEN_FILE), state: tunnel.state, note: tunnel.note, viaTunnel: viaProxy(req) });
  if (url.pathname === '/api/remote' && req.method === 'POST') {
    const { token, off } = await body();
    if (!PIN && !isMacItself(req)) return json({ error: 'Set a PIN on the Mac first.' }, 403);
    if (off) { stopTunnel(); fs.rmSync(TUNNEL_TOKEN_FILE, { force: true }); return json({ ok: true }); }
    const t = String(token || '').trim().replace(/^.*--token\s+/, '').replace(/^.*install\s+/, '').trim();   // also accepts the whole command Cloudflare shows
    if (!/^[A-Za-z0-9_\-=.]{40,}$/.test(t)) return json({ error: 'That doesn\'t look like a tunnel token.' }, 400);
    fs.writeFileSync(TUNNEL_TOKEN_FILE, t, { mode: 0o600 }); stopTunnel(); startTunnel(); return json({ ok: true });
  }
  if (url.pathname === '/api/check-update' && req.method === 'POST') { const i = await checkForUpdate(true); return json({ version: VERSION, latest: i.latest, error: i.error, installing: i.installing }); }
  if (url.pathname === '/api/restart' && req.method === 'POST') { json({ ok: true }); setTimeout(() => process.exit(75), 300); return; }
  if (url.pathname === '/api/probe') {               // diagnostics: /api/probe?ips=192.168.1.117,192.168.1.124
    const ips = (url.searchParams.get('ips') || '').split(',').map(x => x.trim()).filter(x => /^\d+\.\d+\.\d+\.\d+$/.test(x)).slice(0, 20);
    const before = new Map(lanReplies);
    const scanMsg = JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } });
    for (const ip of ips) { sock.send(scanMsg, 4001, ip); knock.send(Buffer.from([0]), 9, ip, () => {}); }
    const pings = await Promise.all(ips.map(async ip => [ip, await ping(ip), await ping(ip)]));
    await sleep(1500);
    const arp = await arpTable();
    const byIp = new Map([...arp].map(([m, i]) => [i, m]));
    return json(pings.map(([ip, p1, p2]) => ({ ip, ping: p1 || p2, arpMac: byIp.get(ip) || null,
      goveeReply: [...lanReplies].filter(([id, r]) => r.ip === ip && (!before.get(id) || before.get(id).at !== r.at)).map(([id, r]) => ({ id, sku: r.sku })) })));
  }
  if (url.pathname === '/api/diag') {
    const now = Date.now(), ago = t => t ? Math.round((now - t) / 1000) + 's ago' : null;
    return json({
      cloudErrors, subnet: subnet(), presenceReady, unaccounted: unaccountedNow(),
      devices: [...devices.values()].map(d => ({ name: d.name, sku: d.sku, id: d.id, via: d.via, ip: d.ip || null, wifiIp: d.wifiIp || null,
        status: statusOf(d), online: d.online, matchedEver: !!d.matchedEver, lanSeen: ago(d.lastSeen), pinged: ago(d.hereAt), cloudChecked: ago(d.checkedAt) })),
      musicCaps: Object.fromEntries([...devices.values()].map(d => [d.sku + ' ' + d.name, (capsById.get(d.id) || []).filter(c => /music|scene|segment/i.test(c.type + c.instance)).map(c => ({ type: c.type, instance: c.instance, parameters: c.parameters }))])),
      lanReplies: [...lanReplies].map(([id, r]) => ({ id, ...r, at: ago(r.at) })),
      arp: [...lastArp].map(([mac, ip]) => ({ mac, ip })).sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true })),
    });
  }
  if (url.pathname === '/api/state') return json({ version: VERSION, music: musicInfo(), looks: presets.map(p => ({ id: p.id, name: p.name, swatches: presetSwatches(p), count: p.lights.length })), devices: [...devices.values()].map(d => ({ ...forPage(d), status: statusOf(d), shown: shownColor(d), together: !leftOut(d) })), missing: missingLights(), scenes: [...Object.entries(SCENES).map(([id, s]) => ({ id, label: s.label })), ...MYSCENES.map(m => ({ id: 'my:' + m.id, label: m.name, mine: true }))], scene: currentScene });
  if (url.pathname === '/api/general' && req.method === 'POST') {
    const { id, together } = await body(); if (!devices.has(id) || typeof together !== 'boolean') return json({ error: 'bad' }, 400);
    const out = new Set(Array.isArray(general.out) ? general.out : [...devices.values()].filter(leftOut).map(d => d.id));
    if (together) out.delete(id); else out.add(id);
    general.out = [...out]; delete general.floods;
    try { fs.writeFileSync(GENERAL_FILE, JSON.stringify(general)); } catch (e) { return json({ error: e.message }, 500); }
    return json({ ok: true, out: general.out });
  }
  if (url.pathname === '/api/music' && req.method === 'POST') {
    const b = await body();
    if (typeof b.style === 'string') music.style = b.style.slice(0, 30);
    if (Number.isFinite(+b.sensitivity)) music.sensitivity = Math.max(0, Math.min(100, Math.round(+b.sensitivity)));
    if (typeof b.autoColor === 'boolean') music.autoColor = b.autoColor;
    if (b.color && Number.isFinite(b.color.r)) music.color = { r: b.color.r | 0, g: b.color.g | 0, b: b.color.b | 0 };
    if ('ids' in b) music.ids = Array.isArray(b.ids) && b.ids.length ? b.ids.map(String) : 'all';
    if (b.enabled === true) musicOn();
    else if (b.enabled === false) musicOff(true);
    else if (music.enabled) sendMusic();               // a setting changed while music is playing: update the lights
    saveMusic(); return json({ ok: true, music: musicInfo() });
  }
  if (url.pathname === '/api/scene' && req.method === 'POST') {
    const { id, ids } = await body();
    if (String(id).startsWith('my:')) { const m = MYSCENES.find(x => 'my:' + x.id === id); if (!m) return json({ error: 'no scene' }, 404); musicOff(false); stopEffect(); currentScene = id; runMyScene(m); return json({ ok: true }); }
    const s = SCENES[id]; if (!s) return json({ error: 'no scene' }, 404);
    musicOff(false); stopEffect(); currentScene = id; s.run(targets(ids)); return json({ ok: true });
  }
  if (url.pathname === '/api/looks/save' && req.method === 'POST') {
    const { name } = await body();
    const clean = String(name || '').trim().slice(0, 40); if (!clean) return json({ error: 'name' }, 400);
    const lights = snapshot().filter(l => !leftOut(devices.get(l.id))); if (!lights.length) return json({ error: 'no lights' }, 400);
    const existing = presets.find(p => p.name.toLowerCase() === clean.toLowerCase());
    if (existing) { existing.lights = lights; existing.savedAt = Date.now(); }
    else presets.push({ id: Date.now().toString(36), name: clean, lights, savedAt: Date.now() });
    savePresets(); console.log(`saved look "${clean}" (${lights.length} lights)`); return json({ ok: true });
  }
  if (url.pathname === '/api/looks/apply' && req.method === 'POST') {
    const { id } = await body(); const p = presets.find(x => x.id === id); if (!p) return json({ error: 'no look' }, 404);
    musicOff(false); applyPreset(p); return json({ ok: true });
  }
  if (url.pathname === '/api/looks/delete' && req.method === 'POST') {
    const { id } = await body(); presets = presets.filter(x => x.id !== id); savePresets(); return json({ ok: true });
  }
  if (url.pathname === '/api/set' && req.method === 'POST') {
    const { ids, ...a } = await body();
    const onlyBri = Object.keys(a).length && Object.keys(a).every(k => k === 'brightness');   // the overall brightness slider: scenes keep running, lights that are off stay off
    if (onlyBri && (!ids || ids === 'all')) { targets('all').filter(d => d.state.onOff !== 0).forEach(d => apply(d, a)); return json({ ok: true }); }
    if ((!ids || ids === 'all' || a.color || a.kelvin) && !onlyLeftOut(ids)) { stopEffect(); currentScene = null; }
    if ((a.color || a.kelvin) && music.enabled && (!ids || ids === 'all')) musicOff(false);
    if (a.color || a.kelvin) targets(ids).forEach(d => { d.musicMode = null; });
    targets(ids).forEach(d => apply(d, a)); return json({ ok: true });
  }
  // ----- 3D page: layout, your scenes, Govee scenes, music per light, painted parts, part switches -----
  if (url.pathname === '/api/layout' && req.method === 'GET') { fs.readFile(LAYOUT_FILE, 'utf8', (e, t) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(e ? '{}' : t); }); return; }
  if (url.pathname === '/api/layout' && req.method === 'POST') { const lay = await body(); fs.writeFile(LAYOUT_FILE, JSON.stringify(lay, null, 1), () => {}); return json({ ok: true }); }
  // ----- the toolbox page: the map (objects) and where the lights are, saved on this Mac -----
  if (url.pathname === '/api/toolbox' && req.method === 'GET') return json(TOOLBOX);
  if (url.pathname === '/api/toolbox' && req.method === 'POST') {
    const { path: p, data } = await body(); if (!['layouts/current', 'kit/current', 'versions/before-last-session'].includes(p) || !data || typeof data !== 'object') return json({ error: 'bad' }, 400);
    TOOLBOX[p] = data; const tmp = TOOLBOX_FILE + '.tmp';
    try { fs.writeFileSync(tmp, JSON.stringify(TOOLBOX)); fs.renameSync(tmp, TOOLBOX_FILE); } catch (e) { return json({ error: e.message }, 500); }
    return json({ ok: true });
  }
  if (url.pathname === '/api/layout-from-map' && req.method === 'POST') {   // the light controls page follows the map
    const pos = await body(); let lay = {}; try { lay = JSON.parse(fs.readFileSync(LAYOUT_FILE, 'utf8')); } catch {}
    const keep = path.join(__dirname, 'layout-before-toolbox.json'); if (Object.keys(lay).length && !fs.existsSync(keep)) fs.writeFileSync(keep, JSON.stringify(lay, null, 1));
    for (const [id, at] of Object.entries(pos)) if (devices.has(id) && at && typeof at === 'object') lay[id] = at;
    fs.writeFileSync(LAYOUT_FILE, JSON.stringify(lay, null, 1)); return json({ ok: true });
  }
  if (url.pathname === '/api/my-scenes' && req.method === 'GET') return json(MYSCENES);
  if (url.pathname === '/api/my-scenes' && req.method === 'POST') { const list = await body(); if (Array.isArray(list)) { MYSCENES = list; fs.writeFile(MYSCENES_FILE, JSON.stringify(list, null, 1), () => {}); } return json({ ok: true }); }
  if (url.pathname === '/api/govee-scenes') {
    const d = devices.get(url.searchParams.get('id'));
    if (!d || !API_KEY) return json({ scenes: [], error: API_KEY ? 'unknown light' : 'no API key' });
    try { return json({ scenes: (await goveeScenes(d, url.searchParams.get('kind') || 'scenes')).map(o => ({ name: o.name, value: o.value })) }); } catch (e) { return json({ scenes: [], error: e.message }); }
  }
  if (url.pathname === '/api/govee-scene' && req.method === 'POST') {
    const { id, name, value, kind = 'scenes', sensitivity = 100, autoColor = 1, rgb, part = 'both' } = await body(); const d = devices.get(id); if (!d || !API_KEY) return json({ error: 'not available' }, 400);
    if (!leftOut(d)) { musicOff(false); stopEffect(); currentScene = null; }
    if (kind === 'music') { const v = { musicMode: value, sensitivity, autoColor }; if (!autoColor && rgb) v.rgb = (rgb.r << 16) | (rgb.g << 8) | rgb.b;
      cloudControl(d, 'devices.capabilities.music_setting', 'musicMode', v); d.musicMode = name; Object.assign(d.state || (d.state = {}), { music: { sensitivity, autoColor, rgb } }); }
    else cloudControl(d, 'devices.capabilities.dynamic_scene', kind === 'diy' ? 'diyScene' : kind === 'snapshots' ? 'snapshot' : 'lightScene', value);
    const st = d.state || (d.state = {}); st.onOff = 1;   // ceiling light: the ring and the main light each keep their own effect or colour
    if (part !== 'main') { Object.assign(st, { goveeScene: name, goveeKind: kind, goveeValue: value }); delete st.segments; }
    if (part === 'main' || (part === 'both' && d.sku === 'H60A1')) st.mainFx = { name, kind, value }; else if (part === 'ring') delete st.mainFx;
    return json({ ok: true });
  }
  // a light's own special settings, exactly as Govee lists them for that model
  if (url.pathname === '/api/light-settings' && req.method === 'GET') {
    const d = devices.get(url.searchParams.get('id')); if (!d) return json({ error: 'unknown light' }, 404);
    if (!API_KEY) return json({ extra: [], values: {}, all: [], error: 'no API key' });
    const values = {}; let error = null;
    try { const r = await cloud('/device/state', { requestId: `v-${Date.now()}`, payload: { sku: d.sku, device: d.id } });
      for (const c of (r.payload && r.payload.capabilities) || []) if (c.state && c.state.value !== '' && c.state.value != null) values[c.instance] = c.state.value; } catch (e) { error = e.message; }
    return json({ sku: d.sku, name: d.name, extra: d.extra || [], values: { ...values, ...((d.state || {}).extra || {}) }, all: (capsById.get(d.id) || []).map(c => ({ type: c.type, instance: c.instance, parameters: c.parameters })), error });
  }
  if (url.pathname === '/api/light-setting' && req.method === 'POST') {
    const { id, instance, value } = await body(); const d = devices.get(id), c = d && (d.extra || []).find(x => x.instance === instance);
    if (!c || !API_KEY || value === undefined) return json({ error: 'not available' }, 400);
    cloudControl(d, c.type, c.instance, value); const st = d.state || (d.state = {}); st.extra = Object.assign(st.extra || {}, { [instance]: value });
    if (c.type.endsWith('.toggle')) st.toggles = Object.assign(st.toggles || {}, { [instance]: value });
    return json({ ok: true });
  }
  if (url.pathname === '/api/light-refresh' && req.method === 'POST') {      // new DIY effects and snapshots made in the Govee app
    const { id } = await body(); for (const k of [...sceneCache.keys()]) if (k.startsWith(id)) sceneCache.delete(k);
    await loadCloudDevices(); return json({ ok: true });
  }
  if (url.pathname === '/api/toggle' && req.method === 'POST') {
    const { id, instance, value } = await body(); const d = devices.get(id); if (!d || !API_KEY) return json({ error: 'not available' }, 400);
    cloudControl(d, 'devices.capabilities.toggle', instance, value ? 1 : 0);
    const st = d.state || (d.state = {}); st.toggles = Object.assign(st.toggles || {}, { [instance]: value ? 1 : 0 }); return json({ ok: true });
  }
  if (url.pathname === '/api/gradient' && req.method === 'POST') {
    const { id, colors } = await body(); const d = devices.get(id); if (!d || !API_KEY || !colors?.length) return json({ error: 'not available' }, 400);
    const n = d.segments || 15, st = d.state || (d.state = {}); st.onOff = 1; delete st.goveeScene; st.segments = [];
    for (let b = 0; b < colors.length; b++) {
      const segs = []; for (let i = Math.floor(b*n/colors.length); i < Math.floor((b+1)*n/colors.length); i++) { segs.push(i); st.segments[i] = colors[b]; }
      const c = colors[b]; cloudControl(d, 'devices.capabilities.segment_color_setting', 'segmentedColorRgb', { segment: segs, rgb: (c.r << 16) | (c.g << 8) | c.b });
    }
    return json({ ok: true });
  }
  if (url.pathname === '/api/segment' && req.method === 'POST') {
    const { id, segments, color } = await body(); const d = devices.get(id); if (!d || !API_KEY || !color || !Array.isArray(segments)) return json({ error: 'not available' }, 400);
    cloudControl(d, 'devices.capabilities.segment_color_setting', 'segmentedColorRgb', { segment: segments, rgb: (color.r << 16) | (color.g << 8) | color.b });
    const st = d.state || (d.state = {}); st.onOff = 1; delete st.goveeScene;
    const n = Math.max(d.segments || 0, ...segments.map(x => x + 1)); st.segments = st.segments || [];
    for (let i = 0; i < n; i++) if (!st.segments[i]) st.segments[i] = st.color || { r: 255, g: 255, b: 255 };
    segments.forEach(i => st.segments[i] = color); return json({ ok: true });
  }
  if (url.pathname === '/api/rescan' && req.method === 'POST') { scan(); loadCloudDevices(); setTimeout(refreshCloudState, 3000); return json({ ok: true }); }

  const file = path.join(__dirname, 'public', url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^(\.\.[\/\\])+/, ''));
  if (!file.startsWith(path.join(__dirname, 'public'))) return json({ error: 'no' }, 403);
  fs.readFile(file, (err, data) => {
    if (err) return json({ error: 'not found' }, 404);
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' }[path.extname(file)] || 'application/octet-stream';
    if (/gzip/.test(req.headers['accept-encoding'] || '') && /html|javascript|css|json/.test(type)) {   // sent compressed: three.js 600 KB → ~150 KB
        const k = file + ':' + data.length; let gz = gzCache.get(k); if (!gz) { gz = zlib.gzipSync(data, { level: 9 }); gzCache.set(k, gz); }
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' }); res.end(gz); }
      else { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(data); }   // phones always check for a newer page
  });
});
// Restart automatically when server.js or the page is updated (start.sh starts it again).
for (const f of [__filename, path.join(__dirname, 'public', 'index.html')]) {
  let t; try { fs.watch(f, () => { clearTimeout(t); t = setTimeout(() => { console.log('update found — restarting…'); process.exit(75); }, 800); }); } catch {}
}
server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log(`Hideout Lights running.\n  On phones (same Wi-Fi): http://${os.hostname().replace(/\.local$/, '')}.local:${PORT}`);
  ips.forEach(ip => console.log(`  or http://${ip}:${PORT}`));
  if (!API_KEY) console.log('  (no GOVEE_API_KEY set — non-LAN lights like H7020 will not show)');
  console.log(PIN ? '  PIN is on.' : '  WARNING: no PIN set — anyone on the Wi-Fi can control the lights.');
});
