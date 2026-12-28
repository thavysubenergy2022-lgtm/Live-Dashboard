/* solar-core.js — ຂໍ້ມູນຈຳລອງ + ການຄຳນວນ ທີ່ໃຊ້ຮ່ວມກັນ (ຖອດຈາກ solar.html) */
const CFG = {
  UTILITY_MIN_KWP: 1000,     // ≥ 1 MWp = Solar Farm (Utility)
  RES_MAX_KWP: 30,           // ≤ 30 kWp = Residential, ລະຫວ່າງ 30 kWp – 1 MWp = C&I
  PEER_WARN: 0.85,           // String ຕ່ຳກວ່າ 85% ຂອງຄ່າກາງໃນໂຄງການ = ເຝົ້າລະວັງ
  PEER_CRIT: 0.5,
  WEEK_DROP: 0.90,           // ຕົກລົງ > 10% ທຽບອາທິດກ່ອນ (ປັບຕາມອາກາດ) = ເຝົ້າລະວັງ
  REFRESH_MS: 5 * 60 * 1000
};
const SEGS = { utility: ['Utility · Solar Farm', '#2f80c9'], ci: ['C&I Rooftop', '#8e5bd0'], res: ['Residential', '#e38a2b'] };
const STS = { OPERATE: 'ກຳລັງຜະລິດ', PARTIAL: 'ຜະລິດບາງສ່ວນ', STOPPED: 'ຢຸດຜະລິດ' };
const LMON = ['ມັງກອນ','ກຸມພາ','ມີນາ','ເມສາ','ພຶດສະພາ','ມິຖຸນາ','ກໍລະກົດ','ສິງຫາ','ກັນຍາ','ຕຸລາ','ພະຈິກ','ທັນວາ'];
const MODE = new URLSearchParams(location.search).get('live') === '1' ? 'live' : 'demo';
let DATA = null;

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, d = 0) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtE = kWh => kWh >= 1e6 ? [fmt(kWh / 1e6, 2), 'GWh'] : kWh >= 1e4 ? [fmt(kWh / 1e3, 1), 'MWh'] : [fmt(kWh, 0), 'kWh'];
const fmtP = kW => kW >= 1000 ? [fmt(kW / 1000, 2), 'MW'] : [fmt(kW, 0), 'kW'];
const median = a => { const s = a.filter(x => isFinite(x)).sort((x, y) => x - y); if (!s.length) return 0; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sum = a => a.reduce((x, y) => x + y, 0);
const seg = p => p.kWp >= CFG.UTILITY_MIN_KWP ? 'utility' : p.kWp > CFG.RES_MAX_KWP ? 'ci' : 'res';
const LS = { get(k, d){ try { const v = localStorage.getItem(k); return v === null ? d : v; } catch(e){ return d; } }, set(k, v){ try { localStorage.setItem(k, v); } catch(e){} } };

function rng(seed){ return function(){ seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function genDemo(){
  const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dateAgo = n => { const d = new Date(today); d.setDate(d.getDate() - n); return d; };
  const N = 75, R = rng(7);
  const W = []; for (let i = 0; i < N; i++){ const r = rng(1000 + i)(); W[i] = r < .14 ? .45 + r * 2 : .86 + (r - .14) * .17; }   // ປັດໄຈອາກາດ (0.45–1.0)
  // [id, ຊື່, ສະຖານທີ່, kWp, AC kW, lat, lng, [[inv, ຈຳນວນ string]], fault[], offline[]]
  const def = [
    ['NAMPA', 'Nampa Solar Farm', 'ຕົວຢ່າງພິກັດ', 3610, 3000, 19.12, 102.55, [['INV01',24],['INV02',24],['INV03',24],['INV04',24],['INV05',24],['INV06',24],['INV07',28],['INV08',28],['INV09',26]],
      [{ inv: 'INV07', st: 12, f: 0, since: 9 }, { inv: 'INV02', st: 5, f: .72, since: 40 }, { inv: 'INV04', st: 19, f: .8, since: 5 }], []],
    ['PHONSAVANH', 'Phonsavanh Solar Farm', 'ຜ່ອນສະຫວັນ', 2410, 2000, 19.45, 103.19, [['INV01',25],['INV02',24],['INV03',26],['INV04',26],['INV05',24],['INV06',26]],
      [{ inv: 'INV03', st: 8, f: .55, since: 6 }], [{ inv: 'INV05', since: 2 }]],
    ['THABOK', 'Thabok Solar Farm', 'ຕົວຢ່າງພິກັດ', 3000, 2500, 18.42, 102.62, [['INV01',20],['INV02',24],['INV03',24],['INV04',24],['INV05',24],['INV06',24],['INV07',24],['INV08',24]],
      [{ inv: 'INV03', st: 7, f: .5, since: 4 }, { inv: 'INV06', st: 14, f: .86, since: 30 }], []],
    ['CI1', 'ໂຮງງານ A (C&I)', 'ວຽງຈັນ', 480, 400, 17.97, 102.63, [['INV01',12],['INV02',12]], [], []],
    ['CI2', 'ຫ້າງສັບພະສິນຄ້າ B (C&I)', 'ວຽງຈັນ', 250, 200, 17.93, 102.60, [['INV01',10]], [{ inv: 'INV01', st: 4, f: .78, since: 12 }], []],
    ['CI3', 'ໂຮງແຮມ C (C&I)', 'ຫຼວງພະບາງ', 120, 100, 19.89, 102.14, [['INV01',6]], [], []],
    ['CI4', 'ໂຮງງານນ້ຳດື່ມ D (C&I)', 'ສະຫວັນນະເຂດ', 600, 500, 16.56, 104.75, [['INV01',16],['INV02',16]], [], [{ inv: 'INV01', since: 0 }, { inv: 'INV02', since: 0 }]],
    ['RS1', 'ບ້ານພັກ 1 (Residential)', 'ວຽງຈັນ', 10, 8, 17.99, 102.65, [['INV01',2]], [], []],
    ['RS2', 'ບ້ານພັກ 2 (Residential)', 'ປາກເຊ', 15, 12, 15.12, 105.80, [['INV01',3]], [], []],
    ['RS3', 'ບ້ານພັກ 3 (Residential)', 'ຫຼວງພະບາງ', 8, 6, 19.86, 102.12, [['INV01',2]], [], []]
  ];
  const Y0 = 4.7, SUN = h => Math.max(0, Math.sin(Math.PI * (h - 6.2) / 11.6));
  const HOUR = 11.5, FRAC = .3;   // ເວລາຈຳລອງ 11:30, ຜະລິດສະສົມມື້ນີ້ ~30% ຂອງວັນ
  const projects = [], alarms = [];
  def.forEach((d, pi) => {
    const [id, name, place, kWp, ac, lat, lng, cfg, faults, offl] = d;
    const rr = rng(100 + pi), tot = sum(cfg.map(c => c[1])), sk = kWp / tot;
    const sf = (inv, n, ago) => { let f = 1;
      const base = 0.985 + rng(pi * 1000 + inv.charCodeAt(3) * 37 + n)() * 0.03; f *= base;
      faults.forEach(x => { if (x.inv === inv && x.st === n && ago <= x.since) f *= x.f; });
      offl.forEach(o => { if (o.inv === inv && ago <= o.since) f = 0; });
      return f; };
    const daily = {};
    const invs = cfg.map(([iv, ns]) => {
      const strings = []; for (let n = 1; n <= ns; n++){
        const wk = []; for (let a = 14; a >= 1; a--) wk.push(sk * Y0 * .9 * W[a] * sf(iv, n, a));
        const pw = sk * .86 * SUN(HOUR) * W[0] * sf(iv, n, 0);
        const v = pw > 0 ? 24 * 33 * (.985 - .01 * W[0]) : 0;
        strings.push({ n, kWp: sk, vDC: v, iDC: v ? pw * 1000 / v : 0, powerKW: pw, wk });
      }
      const status = offl.some(o => o.inv === iv && o.since >= 0) ? 'OFFLINE' : 'OK';
      return { id: iv, kWp: ns * sk, status, powerKW: sum(strings.map(s => s.powerKW)), strings };
    });
    for (let a = 0; a < N; a++){ let e = 0; cfg.forEach(([iv, ns]) => { for (let n = 1; n <= ns; n++) e += sk * Y0 * .9 * W[a] * sf(iv, n, a); });
      daily[iso(dateAgo(a))] = Math.round(e * (a === 0 ? FRAC : 1)); }
    const off = invs.filter(i => i.status === 'OFFLINE').length;
    const status = off === invs.length ? 'STOPPED' : off ? 'PARTIAL' : 'OPERATE';
    const powerKW = Math.min(ac, sum(invs.map(i => i.powerKW)));
    projects.push({ id, name, place, kWp, acKW: ac, lat, lng, status, powerKW, todayKWh: daily[iso(today)], daily, inverters: invs });
    const at = h => { const t = new Date(today); t.setHours(h, Math.floor(rr() * 50)); return t.toISOString(); };
    invs.filter(i => i.status === 'OFFLINE').forEach(i => alarms.push({ id: `${id}-${i.id}-off`, pid: id, device: i.id, level: 'critical',
      msg: status === 'STOPPED' ? 'Grid fault — Inverter ຕັດການເຊື່ອມຕໍ່ ທັງລະບົບຢຸດຜະລິດ' : 'Inverter ອອບລາຍ / ຢຸດເຮັດວຽກ (ບໍ່ມີຂໍ້ມູນ)', time: at(8 + pi % 2) }));
    faults.forEach(x => { if (x.since > 14) return;
      alarms.push({ id: `${id}-${x.inv}-${x.st}`, pid: id, device: `${x.inv}-ST${pad(x.st)}`, level: x.f === 0 ? 'critical' : x.f < .7 ? 'warning' : 'info',
        msg: x.f === 0 ? 'String ບໍ່ມີກະແສ (0 A) — ສົງໄສ Fuse ຂາດ / ສາຍ DC ຫຼຸດ' : `String ຜະລິດຕ່ຳກວ່າໝູ່ ~${Math.round((1 - x.f) * 100)}%`, time: at(7 + pi % 3) }); });
  });
  alarms.push({ id: 'NAMPA-soil', pid: 'NAMPA', device: 'ທັງໂຄງການ', level: 'info', msg: 'Yield ຄ່ອຍໆຕົກ 3% ໃນ 3 ອາທິດ — ພິຈາລະນາລ້າງແຜງຕາມແຜນ O&M', time: new Date(today.getTime() + 7 * 36e5).toISOString() });
  const asOf = new Date(today); asOf.setHours(11, 30);
  return { asOf: asOf.toISOString(), projects, alarms };
}

let SEGF='all',STF='all';
const projOf = id => DATA.projects.find(p => p.id === id);
const visible = () => DATA.projects;
const monthSum = (p, y, m, upto) => { let s = 0; const last = new Date(y, m + 1, 0).getDate(); for (let d = 1; d <= Math.min(upto || last, last); d++) s += p.daily[`${y}-${pad(m + 1)}-${pad(d)}`] || 0; return s; };
function stats(p){
  const t = new Date(DATA.asOf), y = t.getFullYear(), m = t.getMonth(), d = t.getDate();
  const pm = new Date(y, m - 1, 1);
  const mtd = monthSum(p, y, m, d), prev = monthSum(p, pm.getFullYear(), pm.getMonth(), d);
  return { today: p.todayKWh, mtd, prev, delta: prev ? (mtd / prev - 1) : null, yieldMtd: mtd / p.kWp, yieldToday: p.todayKWh / p.kWp };
}
const dHtml = d => d === null ? '<span class="d-0">—</span>' : `<span class="${d > .005 ? 'd-up' : d < -.005 ? 'd-dn' : 'd-0'}">${d > .005 ? '▲' : d < -.005 ? '▼' : '■'} ${fmt(Math.abs(d) * 100, 1)}%</span>`;
function strWeek(s){ const tw = sum(s.wk.slice(7)), lw = sum(s.wk.slice(0, 7)); return { tw, lw, ty: tw / s.kWp, ly: lw / s.kWp }; }
/* ແຍກ "ຈຳກັດກຳລັງຕາມໂຫຼດ (curtailment)" ອອກຈາກ "String ເສຍ":
 *  ① ຕອນນີ້: ກາງວັນ, Inverter ຍັງຜະລິດ ແຕ່ບາງ String ກະແສ≈0 ໃນຂະນະທີ່ ແຮງດັນ DC ຄ້າງສູງ (≈Voc) = Inverter ບໍ່ດຶງ ບໍ່ແມ່ນສາຍຂາດ/Fuse ຂາດ (ຖ້າຂາດ ແຮງດັນຈະ≈0)
 *  ② ຍ້ອນຫຼັງ 7 ມື້: String ຕ່ຳບາງມື້ ແຕ່ກັບມາປົກກະຕິບາງມື້ (ຕາມໂຫຼດ) — ຄວາມເສຍຈິງຈະຕ່ຳທຸກມື້ຢ່າງສະໝ່ຳສະເໝີ */
function limitNow(p){
  const t = new Date(DATA.asOf), h = t.getHours() + t.getMinutes() / 60, res = {};
  if (h < 9 || h > 15) return res;
  p.inverters.forEach(i => {
    if (i.status === 'OFFLINE' || !(i.powerKW > 0)) return;
    const act = i.strings.filter(s => s.iDC > 1 && s.powerKW > .05); if (!act.length) return;
    const vAct = median(act.map(s => s.vDC)), idle = i.strings.filter(s => s.iDC < .3 && s.powerKW < .02);
    const held = idle.filter(s => s.vDC >= Math.max(150, vAct * .7));
    if (held.length && held.length >= idle.length * .7) res[i.id] = new Set(held.map(s => s.n));
  });
  return res;
}
function limitVaries(x, dayMed){
  let low = 0, ok = 0;
  for (let d = 7; d < 14; d++) { const m = dayMed[d]; if (!(m > 0) || !x.s.kWp) continue; const r = (x.s.wk[d] / x.s.kWp) / m; if (r < .85) low++; else if (r >= .9) ok++; }
  return low >= 2 && ok >= 2;
}
function analyse(p){   // ວິເຄາະ string ເຂົ້າ watchlist
  const ss = []; p.inverters.forEach(i => i.strings.forEach(s => ss.push({ inv: i, s, w: strWeek(s) })));
  const mT = median(ss.map(x => x.w.ty)), mL = median(ss.map(x => x.w.ly)), out = [];
  const LN = limitNow(p), dayMed = []; for (let d = 7; d < 14; d++) dayMed[d] = median(ss.map(x => x.s.wk[d] / (x.s.kWp || 1)));
  ss.forEach(x => { x.lim = (LN[x.inv.id] && LN[x.inv.id].has(x.s.n)) ? 'now' : (limitVaries(x, dayMed) ? 'var' : null); });
  ss.forEach(x => { x.peer = mT ? x.w.ty / mT : 1; x.chg = x.w.ly > 0 && mL > 0 ? (x.w.ty / x.w.ly) / (mT / mL) : null; });
  p.inverters.forEach(i => { if (i.status === 'OFFLINE') out.push({ p, inv: i.id, st: null, level: 'critical', why: 'Inverter ອອບລາຍ — ບໍ່ມີການຜະລິດ', hint: 'ກວດສະຖານະ Inverter, Breaker AC, ການສື່ສານ (Data logger)', tw: sum(i.strings.map(s => strWeek(s).tw)), lw: sum(i.strings.map(s => strWeek(s).lw)), pct: null }); });
  ss.filter(x => x.inv.status !== 'OFFLINE').forEach(x => {
    const lowPeer = x.peer < CFG.PEER_WARN, drop = x.chg !== null && x.chg < CFG.WEEK_DROP;
    if (!lowPeer && !drop) return;
    const crit = x.peer < CFG.PEER_CRIT;
    let hint = x.peer < .1 ? 'ເບິ່ງ Fuse / ສາຍ DC / ຂົ້ວ MC4 ຫຼຸດ ຫຼື ຂາດ' : x.peer < .75 ? 'ສົງໄສແຜງເສຍ / Bypass diode / ເງົາບັງ / MC4 ຕິດຕໍ່ບໍ່ດີ' : lowPeer ? 'ສົງໄສຝຸ່ນ / ເງົາບັງ / ແຜງເສື່ອມ — ວັດ IV Curve ປຽບທຽບ' : 'ເລີ່ມຕົກ — ຕິດຕາມຕໍ່ ແລະ ກວດຫຼັງອາທິດໜ້າ';
    if (x.lim) { out.push({ p, inv: x.inv.id, st: x.s.n, level: 'info', lim: x.lim,
      why: (x.lim === 'now' ? 'ຈຳກັດກຳລັງຕາມໂຫຼດ — ກະແສ≈0 ແຕ່ແຮງດັນ DC ຍັງສູງ' : 'ຜະລິດຕ່ຳບາງມື້ ກັບມາປົກກະຕິບາງມື້ (ສົງໄສຈຳກັດຕາມໂຫຼດ)') + ' · ບໍ່ແມ່ນຄວາມຜິດພາດ',
      hint: 'ກວດ Export/Zero-export limit ແລະ ໂຫຼດ. ຖ້າໂຫຼດເພີ່ມແລ້ວກັບມາຜະລິດ = ປົກກະຕິ. ຖ້າແຮງດັນ DC≈0 ຫຼື ຕ່ຳທຸກມື້ ຈຶ່ງກວດ MC4/Fuse', tw: x.w.tw, lw: x.w.lw, pct: x.peer }); return; }
    out.push({ p, inv: x.inv.id, st: x.s.n, level: crit ? 'critical' : lowPeer ? 'warning' : 'info',
      why: lowPeer ? `ຕ່ຳກວ່າຄ່າກາງຂອງໂຄງການ ${fmt((1 - x.peer) * 100, 0)}%` : `ຕົກລົງ ${fmt((1 - x.chg) * 100, 0)}% ທຽບອາທິດກ່ອນ (ປັບຕາມອາກາດ)`,
      hint, tw: x.w.tw, lw: x.w.lw, pct: x.peer });
  });
  return { ss, mT, mL, watch: out };
}


/* ---------- ຈັດອັນດັບ Inverter / String ທີ່ຜະລິດຕ່ຳສຸດ (ທຽບຄ່າກາງພາຍໃນໂຄງການດຽວກັນ) ---------- */
function lowRank(){
  const inv = [], str = [];
  DATA.projects.forEach(p => {
    const A = analyse(p);
    const rows = p.inverters.map(i => { const w = i.strings.map(strWeek); return { i, off: i.status === 'OFFLINE', ty: sum(w.map(x => x.tw)) / i.kWp, ly: sum(w.map(x => x.lw)) / i.kWp, loss0: 0 }; });
    const live = rows.filter(r => !r.off), mT = median(live.map(r => r.ty)), mL = median(live.map(r => r.ly));
    if (rows.length >= 2 && mT) rows.forEach(r => { const ratio = r.off ? 0 : r.ty / mT, lr = mL ? r.ly / mL : null;
      inv.push({ p, inv: r.i.id, off: r.off, y: r.ty, med: mT, ratio, lastRatio: lr, loss: Math.max(0, mT - (r.off ? 0 : r.ty)) * r.i.kWp, tag: r.off ? 'off' : ratio < .9 ? (lr !== null && lr < .9 ? 'persist' : 'new') : 'ok' }); });
    if (A.ss.length >= 4 && A.mT) A.ss.forEach(x => { if (x.inv.status === 'OFFLINE') return;
      const lr = A.mL ? x.w.ly / A.mL : null;
      str.push({ p, inv: x.inv.id, st: x.s.n, y: x.w.ty, med: A.mT, ratio: x.peer, lastRatio: lr, chg: x.chg, tw: x.w.tw, lw: x.w.lw,
        loss: Math.max(0, A.mT - x.w.ty) * x.s.kWp, tag: x.lim ? 'limit' : x.peer < .9 ? (lr !== null && lr < .9 ? 'persist' : 'new') : 'ok' }); });
  });
  const by = (a, b) => a.ratio - b.ratio || b.loss - a.loss;
  return { inverters: inv.sort(by), strings: str.sort(by) };
}
