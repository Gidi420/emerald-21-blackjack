{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const SUITS = ['s','h','d','c'], SUITCH = ['♠','♥','♦','♣'];
const DECKS = 6, PEN = 0.75, MIN_BET = 5, START = 1000, DENOMS = [500,100,25,5];
const PIPS = {
  2:[[.5,0],[.5,1]], 3:[[.5,0],[.5,.5],[.5,1]], 4:[[0,0],[1,0],[0,1],[1,1]],
  5:[[0,0],[1,0],[.5,.5],[0,1],[1,1]], 6:[[0,0],[1,0],[0,.5],[1,.5],[0,1],[1,1]],
  7:[[0,0],[1,0],[.5,.25],[0,.5],[1,.5],[0,1],[1,1]], 8:[[0,0],[1,0],[.5,.25],[0,.5],[1,.5],[.5,.75],[0,1],[1,1]],
  9:[[0,0],[1,0],[0,1/3],[1,1/3],[.5,.5],[0,2/3],[1,2/3],[0,1],[1,1]],
  10:[[0,0],[1,0],[.5,1/6],[0,1/3],[1,1/3],[0,2/3],[1,2/3],[.5,5/6],[0,1],[1,1]]
};
const CATS = {hard:'Hard totals', soft:'Soft totals', pair:'Pair splitting', double:'Doubling down', insurance:'Insurance'};
const NAMES = {hit:'Hit', stand:'Stand', double:'Double', split:'Split', take:'Take insurance', decline:'Decline insurance'};
const VERB = {hit:'Hitting', stand:'Standing', double:'Doubling', split:'Splitting', take:'Taking insurance', decline:'Declining insurance'};
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, T = reduce ? 0.35 : 1;
const sleep = ms => new Promise(r => setTimeout(r, ms * T));
const money = v => (v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v * 100) / 100).toLocaleString('en-US', {minimumFractionDigits: Math.abs(v) % 1 ? 2 : 0, maximumFractionDigits: 2});
const pct = v => (v * 100).toFixed(1) + '%';
const evp = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1) + '%';
const sgnTC = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('em21_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('em21_' + k, JSON.stringify(v)); } catch (e) {} }
};
const freshStats = () => ({rounds:0, w:0, l:0, p:0, bj:0, net:0, wagered:0});
const S = {
  bank: store.get('bank', START), bet: 0, chips: [], lastBet: store.get('lastBet', 0),
  shoe: [], pos: 0, cut: 0, discards: 0, unseen: null, needShuffle: false,
  dealer: [], hands: [], active: 0, phase: 'bet', busy: false, ins: 0, insNet: 0,
  history: store.get('history', []), stats: store.get('stats', freshStats()),
  log: store.get('log', []), betLog: store.get('betLog', []),
  muted: store.get('muted', false), hud: store.get('hud', true), fb: store.get('fb', true),
  analysis: null, reqId: 0, round: store.get('round', 0), lastNet: store.get('lastNet', null), lastStake: store.get('lastStake', 0), note: ''
};

/* ---------- helpers ---------- */
const eRank = r => (r >= 9 ? 9 : r);
const cVal = r => (r === 0 ? 1 : r >= 9 ? 10 : r + 1);
function info(cards) { let h = 0, a = false; for (const c of cards) { h += cVal(c.r); if (c.r === 0) a = true; } const soft = a && h + 10 <= 21; return {total: soft ? h + 10 : h, soft, hard: h}; }
const isBJ = cards => cards.length === 2 && info(cards).total === 21;
const code = c => RANKS[c.r] + SUITCH[c.s] + '︎';
const codeHTML = c => `<span class="${c.s === 1 || c.s === 2 ? 'rd' : ''}">${code(c)}</span>`;
const upLabel = r => (r === 0 ? 'Ace' : String(cVal(r)));
function rnd(n) { try { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] % n; } catch (e) { return Math.floor(Math.random() * n); } }
function handDesc(cards) {
  const i = info(cards);
  if (cards.length === 2 && eRank(cards[0].r) === eRank(cards[1].r)) return cards[0].r === 0 ? 'a pair of Aces' : `a pair of ${cVal(cards[0].r)}s`;
  return (i.soft ? 'soft ' : 'hard ') + i.total;
}
function counts() {
  const u = S.unseen, n = u.reduce((a, b) => a + b, 0);
  const low = 120 - (u[1] + u[2] + u[3] + u[4] + u[5]), high = 120 - (u[0] + u[9]);
  const rc = low - high, tc = rc / Math.max(n / 52, 0.25);
  return {n, rc, tc, tens: u[9] / n};
}

/* ---------- sound ---------- */
const Snd = (() => {
  let ctx = null, noise = null, master = null;
  function init() {
    if (ctx) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = .55; master.connect(ctx.destination);
      const len = ctx.sampleRate * .6; noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ctx = null; }
  }
  function ok() { if (S.muted) return false; init(); if (!ctx) return false; if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return true; }
  function nz(t, dur, f, q, vol) {
    const s = ctx.createBufferSource(); s.buffer = noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .004); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    s.connect(bp); bp.connect(g); g.connect(master); s.start(t, Math.random() * .4); s.stop(t + dur + .03);
  }
  function tone(t, f, dur, vol, type, slide) {
    const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .006); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .03);
  }
  const arp = (notes, gap, vol) => { const t = ctx.currentTime; notes.forEach((f, i) => { tone(t + i * gap, f, .32, vol, 'triangle'); tone(t + i * gap, f * 2, .18, vol * .25, 'sine'); }); };
  return {
    init,
    card() { if (!ok()) return; const t = ctx.currentTime; nz(t, .07, 2600 + Math.random() * 600, .9, .55); nz(t + .012, .05, 6200, 1.3, .22); },
    flip() { if (!ok()) return; const t = ctx.currentTime; nz(t, .06, 4300, 1.4, .4); nz(t + .05, .04, 2500, 1, .2); },
    chip() { if (!ok()) return; const t = ctx.currentTime; tone(t, 2900 + Math.random() * 400, .13, .1, 'triangle'); tone(t + .04, 4100 + Math.random() * 400, .1, .07, 'triangle'); nz(t, .03, 5200, 2, .14); },
    win() { if (ok()) arp([784, 988, 1175, 1568], .085, .11); },
    bj() { if (ok()) arp([523, 659, 784, 1047, 1319, 1568], .07, .12); },
    lose() { if (!ok()) return; const t = ctx.currentTime; tone(t, 330, .28, .1, 'sine', 220); tone(t + .17, 247, .4, .09, 'sine', 160); },
    push() { if (!ok()) return; const t = ctx.currentTime; tone(t, 660, .16, .07); tone(t + .11, 660, .16, .05); },
    nudge() { if (!ok()) return; const t = ctx.currentTime; tone(t, 520, .12, .05, 'sine', 440); },
    shuffle() { if (!ok()) return; const t = ctx.currentTime; for (let i = 0; i < 18; i++) nz(t + i * .045, .06, 2200 + Math.random() * 1800, .8, .3); }
  };
})();

/* ---------- engine (Web Worker with main-thread fallback) ---------- */
const SRC = document.getElementById('engine-src').textContent;
let worker = null, wid = 0; const pending = new Map();
try {
  const glue = '\nonmessage=e=>{const d=e.data;let r;try{r=Engine.analyze(d.args);}catch(err){r={error:String(err)}}postMessage({id:d.id,r});};';
  worker = new Worker(URL.createObjectURL(new Blob([SRC + glue], {type: 'text/javascript'})));
  worker.onmessage = e => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); p.res(e.data.r); } };
  worker.onerror = () => { worker = null; for (const [id, p] of pending) { pending.delete(id); p.res(Engine.analyze(p.args)); } };
} catch (e) { worker = null; }
function analyze(args) {
  if (worker) return new Promise(res => { const id = ++wid; pending.set(id, {res, args}); worker.postMessage({id, args}); });
  return new Promise(res => setTimeout(() => res(Engine.analyze(args)), 0));
}

/* ---------- elements ---------- */
const tableEl = $('#table'), handsEl = $('#hands'), dealerCardsEl = $('#dealerCards'), shoeEl = $('#shoe'), trayEl = $('#tray'), hudEl = $('#hud');

/* ---------- shoe ---------- */
function buildShoe() {
  const a = []; let id = 0;
  for (let d = 0; d < DECKS; d++) for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) a.push({r, s, id: id++});
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  S.shoe = a; S.pos = 0; S.cut = Math.round(a.length * PEN) + rnd(13) - 6; S.discards = 0; S.needShuffle = false;
  S.unseen = [24,24,24,24,24,24,24,24,24,96];
}
function draw() {
  if (S.pos >= S.shoe.length) { buildShoe(); toast('Emergency reshuffle'); }
  const c = S.shoe[S.pos++];
  if (S.pos >= S.cut && !S.needShuffle) { S.needShuffle = true; toast('Cut card is out: shuffle after this round'); }
  return c;
}
const reveal = c => { if (!c.seen) { c.seen = true; S.unseen[eRank(c.r)]--; } };

/* ---------- card rendering ---------- */
function courtSVG(r, su) {
  const id = ['J','Q','K'][r - 10];
  return `<svg viewBox="0 0 60 90" preserveAspectRatio="none"><rect x=".6" y=".6" width="58.8" height="88.8" rx="2" fill="url(#courtbg)" stroke="#b8902f" stroke-width="1"/>
  <use href="#court-${id}" x="0" y="0" width="60" height="45"/><use href="#court-${id}" x="0" y="0" width="60" height="45" transform="rotate(180 30 45)"/>
  <line x1="3" y1="45" x2="57" y2="45" stroke="#b8902f" stroke-width=".6"/>
  <use href="#s-${su}" x="3.5" y="3.5" width="9" height="9"/><use href="#s-${su}" x="3.5" y="3.5" width="9" height="9" transform="rotate(180 30 45)"/></svg>`;
}
function faceHTML(c) {
  const rk = RANKS[c.r], su = SUITS[c.s];
  const idx = cls => `<div class="idx${c.r === 9 ? ' ten' : ''}${cls}"><b>${rk}</b><svg viewBox="0 0 100 100"><use href="#s-${su}"/></svg></div>`;
  let mid;
  if (c.r === 0) mid = `<div class="ace${su === 's' ? ' big' : ''}"><svg viewBox="0 0 100 100"><use href="#s-${su}"/></svg></div>`;
  else if (c.r >= 10) mid = `<div class="court">${courtSVG(c.r, su)}</div>`;
  else mid = `<div class="pips">${PIPS[c.r + 1].map(([x, y]) => `<svg class="pip${y > .5 ? ' flip' : ''}" style="left:${x * 100}%;top:${y * 100}%" viewBox="0 0 100 100"><use href="#s-${su}"/></svg>`).join('')}</div>`;
  return idx('') + mid + idx(' br');
}
function cardEl(c) {
  const el = document.createElement('div');
  el.className = 'card down' + (c.s === 1 || c.s === 2 ? ' red' : '');
  el.setAttribute('role', 'img');
  el.innerHTML = `<div class="rot"><div class="inner"><div class="face front">${faceHTML(c)}</div><div class="face back"></div></div></div>`;
  return el;
}

/* ---------- motion ---------- */
function flipLayout(mutate, newEl, fromRect) {
  const before = new Map($$('#table .card').map(c => [c, c.getBoundingClientRect()]));
  mutate();
  const moving = [];
  for (const [c, r0] of before) {
    if (!c.isConnected) continue;
    const r1 = c.getBoundingClientRect(), dx = r0.left - r1.left, dy = r0.top - r1.top;
    if (Math.abs(dx) < .5 && Math.abs(dy) < .5) continue;
    c.style.transition = 'none'; c.style.transform = `translate(${dx}px,${dy}px)`; moving.push(c);
  }
  if (newEl && fromRect) {
    const r1 = newEl.getBoundingClientRect();
    const dx = fromRect.left + fromRect.width / 2 - (r1.left + r1.width / 2), dy = fromRect.top + fromRect.height / 2 - (r1.top + r1.height / 2);
    newEl.style.transition = 'none'; newEl.style.transform = `translate(${dx}px,${dy}px) rotate(-28deg) scale(.82)`; moving.push(newEl);
  }
  void document.body.offsetWidth;
  for (const c of moving) { c.style.transition = `transform ${.48 * T}s cubic-bezier(.2,.75,.25,1)`; c.style.transform = ''; }
}
function chipFlight(denoms, from, to, stagger = 70) {
  const cx = r => r.left + r.width / 2, cy = r => r.top + r.height / 2;
  return Promise.all(denoms.slice(0, 6).map((d, i) => new Promise(res => {
    const el = document.createElement('div'); el.className = 'chip fly c' + d; el.innerHTML = `<span>${d}</span>`;
    el.style.left = (cx(from) - 22) + 'px'; el.style.top = (cy(from) - 22) + 'px';
    document.body.appendChild(el);
    setTimeout(() => {
      el.style.transition = `transform ${.55 * T}s cubic-bezier(.25,.8,.3,1)`;
      el.style.transform = `translate(${cx(to) - cx(from)}px,${cy(to) - cy(from)}px) rotate(${(Math.random() * 60 - 30) | 0}deg)`;
      Snd.chip();
    }, i * stagger * T + 20);
    setTimeout(() => { el.remove(); res(); }, (i * stagger + 640) * T);
  })));
}
function chipsFor(amount) { const out = []; let a = Math.floor(amount); for (const d of DENOMS) while (a >= d && out.length < 14) { out.push(d); a -= d; } return out; }

/* ---------- hands ---------- */
function newHand(bet, fromSplit = false) {
  const el = document.createElement('div'); el.className = 'hand';
  el.innerHTML = `<div class="cards"></div><div class="total"></div><div class="spot"><div class="stack"></div><b class="amt"></b></div>`;
  return {cards: [], bet, el, done: false, bust: false, fromSplit, splitAces: false, doubled: false, base: bet};
}
function mountHands() { handsEl.innerHTML = ''; S.hands.forEach(h => handsEl.appendChild(h.el)); }
function showTag(h, text, cls) { h.el.querySelector('.tag')?.remove(); const t = document.createElement('div'); t.className = 'tag ' + cls; t.textContent = text; h.el.appendChild(t); }

async function dealTo(target, {down = false, dbl = false} = {}) {
  const c = draw(), el = cardEl(c); c.el = el;
  if (dbl) el.classList.add('dbl');
  const container = target === 'dealer' ? dealerCardsEl : target.el.querySelector('.cards');
  const from = shoeEl.getBoundingClientRect();
  flipLayout(() => { container.appendChild(el); (target === 'dealer' ? S.dealer : target.cards).push(c); }, el, from);
  Snd.card();
  if (!down) { reveal(c); await sleep(110); el.classList.remove('down'); }
  await sleep(340);
  renderMeta();
  return c;
}
async function flipHole() {
  const c = S.dealer[1]; if (!c || c.seen) return;
  reveal(c); c.el.classList.remove('down'); Snd.flip(); await sleep(480); renderMeta();
}

/* ---------- rendering ---------- */
function tableBets() { return S.phase === 'bet' ? S.bet : S.hands.reduce((a, h) => a + h.bet, 0) + S.ins; }
function save() {
  store.set('bank', S.bank + (S.phase === 'bet' ? S.bet : 0) + (S.phase !== 'bet' && S.phase !== 'settle' ? tableBets() : 0));
  store.set('stats', S.stats); store.set('round', S.round);
}
let lastBank = null;
function renderTop() {
  const b = $('#bank'); b.textContent = money(S.bank);
  if (lastBank !== null && S.bank > lastBank + .001 && S.phase === 'settle') { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  lastBank = S.bank;
  $('#betv').textContent = money(tableBets());
  const tot = S.shoe.length, left = tot - S.pos;
  $('#shoeTxt').textContent = `${left} cards left · ${Math.round(S.pos / tot * 100)}% dealt`;
  $('#shoeFill').style.width = (S.pos / tot * 100) + '%';
  $('#cutMark').style.left = (S.cut / tot * 100) + '%';
  $('#shoeWarn').hidden = !S.needShuffle;
  $('#shoeLbl').textContent = 'Shoe ' + left;
  $('#trayLbl').textContent = 'Discards ' + S.discards;
  $('#pile').style.height = Math.min(100, S.discards / S.cut * 100) + '%';
  save();
}
function renderMeta() {
  handsEl.classList.toggle('many', S.hands.length > 2);
  S.hands.forEach((h, i) => {
    const t = h.el.querySelector('.total');
    if (h.cards.length) { const v = info(h.cards); t.textContent = isBJ(h.cards) && !h.fromSplit ? 'Blackjack' : v.total > 21 ? `Bust ${v.total}` : (v.soft && v.total < 21 ? `Soft ${v.total}` : String(v.total)); } else t.textContent = '';
    h.el.classList.toggle('active', S.phase === 'play' && i === S.active);
    const amt = S.phase === 'bet' ? S.bet : h.bet;
    h.el.querySelector('.stack').innerHTML = chipsFor(amt).map((d, k) => `<i class="chip c${d}" style="--i:${k}"></i>`).join('');
    h.el.querySelector('.amt').textContent = amt ? money(amt) : (S.phase === 'bet' ? 'Place bet' : '');
  });
  const vis = S.dealer.filter(c => c.seen);
  const dt = $('#dealerTotal');
  if (!vis.length) dt.textContent = '';
  else { const v = info(vis); dt.textContent = isBJ(S.dealer) && vis.length === 2 ? 'Blackjack' : v.total > 21 ? `Bust ${v.total}` : (v.soft && v.total < 21 ? `Soft ${v.total}` : String(v.total)); }
  renderTop();
}
function available(h) {
  if (!h || S.phase !== 'play') return {};
  const two = h.cards.length === 2, v = info(h.cards).total;
  return {
    hit: !h.splitAces && v < 21, stand: true,
    double: two && !h.splitAces && S.bank >= h.bet && v < 21,
    split: two && eRank(h.cards[0].r) === eRank(h.cards[1].r) && S.hands.length < 4 && !h.splitAces && S.bank >= h.bet
  };
}
function insInfo() { const n = S.unseen.reduce((a, b) => a + b, 0), p10 = S.unseen[9] / n; return {p10, ev: (3 * p10 - 1) / 2}; }
function renderControls() {
  const bet = S.phase === 'bet';
  $('#betCtl').hidden = !bet; $('#insCtl').hidden = S.phase !== 'insurance'; $('#playCtl').hidden = bet || S.phase === 'insurance';
  if (bet) {
    $('#rack').innerHTML = [5, 25, 100, 500].map((v, i) => `<button class="chip c${v}" data-chip="${v}" ${S.bank < v || S.busy ? 'disabled' : ''} aria-label="Bet ${v} dollars" title="${v} (${i + 1})"><span>${v}</span></button>`).join('');
    const canRebet = !S.bet && S.lastBet && S.bank >= S.lastBet;
    $('#bDeal').firstChild.textContent = S.bet ? 'Deal' : canRebet ? `Rebet ${money(S.lastBet)} & deal` : 'Deal';
    $('#bDeal').disabled = S.busy || !(S.bet >= MIN_BET || canRebet);
    $('#bUndo').disabled = $('#bClear').disabled = S.busy || !S.bet;
    $('#bReset').hidden = S.bank + S.bet >= MIN_BET;
  }
  const h = S.hands[S.active], av = available(h), best = S.hud && S.analysis ? S.analysis.best : null;
  $$('#playCtl .btn').forEach(b => { const a = b.dataset.act; b.disabled = S.busy || S.phase !== 'play' || !av[a]; b.classList.toggle('best', !b.disabled && a === best); });
  if (S.phase === 'insurance') {
    const ii = insInfo();
    $('#bInsY').disabled = S.busy || S.bank < S.hands[0].bet / 2;
    $('#bInsY').firstChild.textContent = `Take insurance (${money(S.hands[0].bet / 2)})`;
    $('#bInsY').classList.toggle('best', S.hud && ii.ev > 0); $('#bInsN').classList.toggle('best', S.hud && ii.ev <= 0);
  }
}
function tileHTML(key, o, isBest, sub) {
  return `<button class="tile${isBest ? ' best' : ''}" data-act="${key}" ${sub ? `title="${esc(sub)}"` : ''}>
    <div class="th"><span class="nm">${NAMES[key]}</span><span class="ev ${o.ev >= 0 ? 'pos' : 'neg'}">${evp(o.ev)}</span></div>
    <div class="bar"><i class="w" style="width:${o.w * 100}%"></i><i class="p" style="width:${o.p * 100}%"></i><i class="l" style="width:${o.l * 100}%"></i></div>
    <div class="wpl"><span class="w">W ${pct(o.w)}</span><span class="p">P ${pct(o.p)}</span><span class="l">L ${pct(o.l)}</span></div>
    ${isBest ? '<em>Optimal</em>' : ''}</button>`;
}
function renderHUD() {
  if (!S.hud) { hudEl.hidden = true; return; }
  hudEl.hidden = false;
  const k = counts();
  let html = '';
  if (S.phase === 'insurance') {
    const ii = insInfo();
    html = `<div class="hudh"><b>INSURANCE DECISION</b><span>P(dealer Blackjack) = ${pct(ii.p10)} · break-even 33.3%</span></div><div class="tiles">` +
      tileHTML('take', {ev: ii.ev, w: ii.p10, p: 0, l: 1 - ii.p10}, ii.ev > 0, 'EV in units of your main bet; insurance costs half the bet and pays 2 to 1') +
      tileHTML('decline', {ev: 0, w: 0, p: 1, l: 0}, ii.ev <= 0, 'No side bet') + `</div>`;
  } else if (S.phase === 'play') {
    const a = S.analysis, h = S.hands[S.active];
    if (!a) html = `<div class="calc"><i></i>Analysing ${k.n} unseen cards for ${esc(handDesc(h.cards))} vs ${upLabel(S.dealer[0].r)}…</div>`;
    else {
      const keys = ['hit', 'stand', 'double', 'split'].filter(x => a[x]);
      const d = a.dealer;
      html = `<div class="hudh"><b>LIVE ODDS · ${esc(handDesc(h.cards)).toUpperCase()} VS ${upLabel(S.dealer[0].r).toUpperCase()}</b><span>EV per $1 of original bet</span></div>
      <div class="tiles">${keys.map(x => tileHTML(x, a[x], x === a.best, x === 'split' ? 'Each split hand played optimally with double after split; further re-splits not modelled' : '')).join('')}</div>
      <div class="hudf"><span>Exact combinatorial analysis of <b>${k.n}</b> unseen cards</span><span>Dealer bust <b>${pct(d[5])}</b></span>
      <span class="dd">Dealer ${[17, 18, 19, 20, 21].map((t, i) => `<span>${t}: ${(d[i] * 100).toFixed(0)}%</span>`).join('')}</span>
      <span>Hi-Lo TC <b>${sgnTC(k.tc)}</b></span><span>${a.ms.toFixed(0)} ms</span></div>`;
    }
  } else if (S.phase === 'bet') {
    html = `<div class="hudh"><b>SHOE READ</b><span>Odds appear when it’s your move</span></div>
    <div class="hudf" style="margin-top:0"><span>Unseen <b>${k.n}</b></span><span>Ten-value density <b>${pct(k.tens)}</b></span><span>Hi-Lo running <b>${k.rc >= 0 ? '+' : ''}${k.rc}</b></span><span>True count <b>${sgnTC(k.tc)}</b></span><span>Approx. player edge <b>${evp((-0.5 + 0.5 * k.tc) / 100)}</b></span></div>`;
  } else html = `<div class="hudh"><b>${S.phase === 'dealer' ? 'DEALER PLAYING' : S.phase === 'settle' ? 'SETTLING' : S.phase === 'shuffle' ? 'SHUFFLING' : S.phase === 'peek' ? 'DEALER PEEKS' : 'DEALING'}</b><span>Hi-Lo TC ${sgnTC(k.tc)} · ${k.n} unseen</span></div>`;
  if (S.note && (S.phase === 'play' || S.phase === 'dealer')) html += `<div class="note">${S.note}</div>`;
  hudEl.innerHTML = html;
  const ah = S.phase === 'play' ? S.hands[S.active] : S.hands[0];
  if (ah) requestAnimationFrame(() => { const hr = ah.el.getBoundingClientRect(), ur = hudEl.getBoundingClientRect(); hudEl.style.setProperty('--cx', Math.max(16, Math.min(ur.width - 16, hr.left + hr.width / 2 - ur.left)) + 'px'); });
}
function renderAll() { renderMeta(); renderControls(); renderHUD(); }

let toastT;
function toast(msg, warn) { const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (warn ? ' warn' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', 1900); }
let ctT;
function coachToast(html, cls = '') { if (!S.fb) return; const t = $('#coachToast'); t.innerHTML = html; t.className = 'coachToast show ' + cls; clearTimeout(ctT); ctT = setTimeout(() => t.className = 'coachToast ' + cls, 4200); Snd.nudge(); }

/* ---------- analysis + decision logging ---------- */
async function requestAnalysis() {
  S.analysis = null; const id = ++S.reqId; renderHUD(); renderControls();
  if (S.phase !== 'play') return;
  const h = S.hands[S.active], av = available(h);
  const r = await analyze({pool: S.unseen.slice(), hand: h.cards.map(c => eRank(c.r)), up: eRank(S.dealer[0].r), canHit: !!av.hit, canDouble: !!av.double, canSplit: !!av.split});
  if (id !== S.reqId || S.phase !== 'play' || r.error) return;
  S.analysis = r; renderHUD(); renderControls();
}
function hitBustProb(cards) {
  const i = info(cards); if (i.soft) return 0;
  const n = S.unseen.reduce((a, b) => a + b, 0); let b = 0;
  for (let r = 0; r < 10; r++) if (i.hard + r + 1 > 21) b += S.unseen[r];
  return b / n;
}
function logDecision(action) {
  const k = counts();
  let rec;
  if (action === 'take' || action === 'decline') {
    const ii = insInfo(), evs = {take: {ev: ii.ev, w: ii.p10, p: 0, l: 1 - ii.p10}, decline: {ev: 0, w: 0, p: 1, l: 0}};
    const best = ii.ev > 0 ? 'take' : 'decline';
    rec = {cat: 'insurance', desc: handDesc(S.hands[0].cards), cards: S.hands[0].cards.map(code), up: 'Ace', upR: 0, action, best, evs, p10: ii.p10};
  } else {
    const a = S.analysis, h = S.hands[S.active];
    if (!a || !a[action]) return null;
    const isPair = h.cards.length === 2 && eRank(h.cards[0].r) === eRank(h.cards[1].r) && !!a.split;
    const evs = {}; for (const x of ['hit', 'stand', 'double', 'split']) if (a[x]) evs[x] = {ev: a[x].ev, w: a[x].w, p: a[x].p, l: a[x].l};
    const cat = isPair ? 'pair' : (a.best === 'double' || action === 'double') ? 'double' : info(h.cards).soft ? 'soft' : 'hard';
    rec = {cat, desc: handDesc(h.cards), cards: h.cards.map(code), total: info(h.cards).total, soft: info(h.cards).soft, up: upLabel(S.dealer[0].r), upR: eRank(S.dealer[0].r), action, best: a.best, evs, bust: a.dealer[5], hitBust: hitBustProb(h.cards)};
  }
  const bet = action === 'take' || action === 'decline' ? S.hands[0].bet : S.hands[S.active].base;
  rec.evLost = Math.max(0, rec.evs[rec.best].ev - rec.evs[action].ev);
  if (rec.evLost < 1e-4) rec.evLost = 0;
  Object.assign(rec, {round: S.round, bet, tc: +k.tc.toFixed(2), rc: k.rc, unseen: k.n, t: Date.now()});
  S.log.push(rec); if (S.log.length > 800) S.log.splice(0, S.log.length - 800);
  store.set('log', S.log);
  if (rec.evLost > 0) {
    const msg = `<b>Suboptimal:</b> ${VERB[action]} on ${esc(rec.desc)} vs ${rec.up} cost <b>−${rec.evLost.toFixed(2)} EV</b> (${money(-rec.evLost * bet)}). Best: ${NAMES[rec.best]}.`;
    S.note = msg; coachToast(msg);
  } else S.note = '';
  return rec;
}

/* ---------- betting ---------- */
function spotRect() { return S.hands[0].el.querySelector('.spot').getBoundingClientRect(); }
function addChip(v) {
  if (S.phase !== 'bet' || S.busy) return;
  if (S.bank < v) { toast('Not enough bankroll', 1); return; }
  const src = $(`#rack [data-chip="${v}"]`); const from = src ? src.getBoundingClientRect() : $('#bank').getBoundingClientRect();
  S.bank -= v; S.bet += v; S.chips.push(v);
  chipFlight([v], from, spotRect()).then(renderMeta);
  renderTop(); renderControls();
}
function undoChip() { if (S.phase !== 'bet' || S.busy || !S.chips.length) return; const v = S.chips.pop(); S.bank += v; S.bet -= v; chipFlight([v], spotRect(), $('#bank').getBoundingClientRect()); renderAll(); }
function clearBet() { if (S.phase !== 'bet' || S.busy || !S.bet) return; chipFlight(chipsFor(S.bet), spotRect(), $('#bank').getBoundingClientRect(), 40); S.bank += S.bet; S.bet = 0; S.chips = []; renderAll(); }
function rebet() { if (!S.lastBet || S.bank < S.lastBet) return false; S.bank -= S.lastBet; S.bet = S.lastBet; S.chips = chipsFor(S.lastBet).reverse(); chipFlight(chipsFor(S.lastBet), $('#bank').getBoundingClientRect(), spotRect(), 50); renderAll(); return true; }

function logBet(bet) {
  const k = counts(), prev = S.betLog.slice(-30), avg = prev.length ? prev.reduce((a, b) => a + b.bet, 0) / prev.length : bet;
  const rec = {round: S.round, bet, tc: +k.tc.toFixed(2), prevNet: S.lastNet, prevBet: S.lastStake, avg: +avg.toFixed(2), flags: []};
  if (S.lastNet != null && S.lastNet < 0 && S.lastStake > 0 && bet >= 2 * S.lastStake && k.tc <= 0.5)
    rec.flags.push({type: 'chase', text: `Bet raised ×${(bet / S.lastStake).toFixed(1)} to ${money(bet)} right after a ${money(S.lastNet)} loss, with the shoe at TC ${sgnTC(k.tc)}.`});
  if (prev.length >= 3 && k.tc <= -1 && bet >= 1.8 * avg)
    rec.flags.push({type: 'overneg', text: `Bet ${money(bet)} (${(bet / avg).toFixed(1)}× your average) into a low-card-rich shoe (TC ${sgnTC(k.tc)}).`});
  if (prev.length >= 3 && k.tc >= 2 && bet < avg)
    rec.flags.push({type: 'underpos', text: `Bet below average (${money(bet)}) when the shoe was ten-rich (TC ${sgnTC(k.tc)}), the moment the edge was on your side.`});
  S.betLog.push(rec); if (S.betLog.length > 800) S.betLog.splice(0, S.betLog.length - 800);
  store.set('betLog', S.betLog);
  const bad = rec.flags.find(f => f.type !== 'underpos');
  if (bad) setTimeout(() => coachToast(`<b>${bad.type === 'chase' ? 'Chasing losses?' : 'Big bet, weak shoe'}</b> ${esc(bad.text)}`, 'betflag'), 300);
}

/* ---------- round flow ---------- */
async function deal() {
  if (S.busy || S.phase !== 'bet') return;
  Snd.init();
  if (!S.bet && !rebet()) { toast('Place a bet to deal', 1); return; }
  if (S.bet < MIN_BET) { toast(`Minimum bet is ${money(MIN_BET)}`, 1); return; }
  S.busy = true; S.round++; S.lastBet = S.bet; store.set('lastBet', S.bet);
  logBet(S.bet);
  const h = S.hands[0]; h.bet = h.base = S.bet; S.bet = 0; S.chips = []; S.ins = 0; S.insNet = 0; S.note = '';
  S.phase = 'deal'; renderAll();
  await dealTo(h); await dealTo('dealer'); await dealTo(h); await dealTo('dealer', {down: true});
  if (S.dealer[0].r === 0) { S.phase = 'insurance'; S.busy = false; renderAll(); return; }
  await peekAndContinue();
}
async function insurance(take) {
  if (S.phase !== 'insurance' || S.busy) return;
  const amt = S.hands[0].bet / 2;
  if (take && S.bank < amt) return;
  S.busy = true; logDecision(take ? 'take' : 'decline');
  if (take) { S.bank -= amt; S.ins = amt; chipFlight(chipsFor(amt).slice(0, 2), $('#bank').getBoundingClientRect(), $('.markings').getBoundingClientRect()); }
  renderAll(); await sleep(300); await peekAndContinue();
}
async function peekAndContinue() {
  const up = S.dealer[0], hole = S.dealer[1], h = S.hands[0];
  const dBJ = isBJ([up, hole]);
  if (up.r === 0 || cVal(up.r) === 10) {
    S.phase = 'peek'; renderAll(); toast('Dealer checks for Blackjack…');
    hole.el.classList.add('peek'); await sleep(850); hole.el.classList.remove('peek'); await sleep(250);
  }
  if (S.ins) {
    if (dBJ) { S.bank += S.ins * 3; S.insNet = S.ins * 2; } else { S.insNet = -S.ins; toast('No Blackjack. Insurance lost'); }
    S.ins = 0; renderTop();
  }
  if (dBJ) { await flipHole(); toast('Dealer has Blackjack'); return settle(); }
  if (isBJ(h.cards)) { await flipHole(); return settle(); }
  S.phase = 'play'; S.active = 0; S.busy = false; renderAll(); requestAnalysis();
}
async function act(a) {
  if (S.phase !== 'play' || S.busy) return;
  const h = S.hands[S.active], av = available(h); if (!av[a]) return;
  S.busy = true; logDecision(a); S.analysis = null; S.reqId++; renderControls(); renderHUD();
  if (a === 'hit') {
    await dealTo(h); const v = info(h.cards).total;
    if (v > 21) { h.done = h.bust = true; showTag(h, 'Bust', 'lose'); Snd.lose(); await sleep(300); } else if (v === 21) h.done = true;
  } else if (a === 'stand') { h.done = true; }
  else if (a === 'double') {
    S.bank -= h.bet; chipFlight(chipsFor(h.bet), $('#bank').getBoundingClientRect(), h.el.querySelector('.spot').getBoundingClientRect(), 50);
    h.bet *= 2; h.doubled = true; renderMeta(); await sleep(350);
    await dealTo(h, {dbl: true}); h.done = true;
    if (info(h.cards).total > 21) { h.bust = true; showTag(h, 'Bust', 'lose'); Snd.lose(); await sleep(300); }
  } else if (a === 'split') {
    S.bank -= h.bet;
    const c2 = h.cards.pop(), nh = newHand(h.bet, true); h.fromSplit = true;
    nh.splitAces = h.splitAces = c2.r === 0;
    S.hands.splice(S.active + 1, 0, nh);
    flipLayout(() => { h.el.after(nh.el); nh.el.querySelector('.cards').appendChild(c2.el); nh.cards.push(c2); renderMeta(); });
    chipFlight(chipsFor(h.bet), $('#bank').getBoundingClientRect(), nh.el.querySelector('.spot').getBoundingClientRect(), 50);
    await sleep(500);
    await dealTo(h);
    if (h.splitAces) { await dealTo(nh); h.done = nh.done = true; }
    else if (info(h.cards).total === 21) h.done = true;
  }
  await advance();
}
async function advance() {
  while (S.active < S.hands.length && S.hands[S.active].done) {
    S.active++;
    if (S.active < S.hands.length) {
      const h = S.hands[S.active]; renderMeta();
      if (h.cards.length < 2) { await sleep(200); await dealTo(h); if (info(h.cards).total === 21) h.done = true; }
    }
  }
  if (S.active >= S.hands.length) return dealerTurn();
  S.busy = false; renderAll(); requestAnalysis();
}
async function dealerTurn() {
  S.phase = 'dealer'; S.busy = true; renderAll(); await sleep(250);
  await flipHole();
  if (S.hands.some(h => !h.bust)) {
    while (info(S.dealer).total < 17) { await sleep(260); await dealTo('dealer'); }
  }
  await settle();
}
async function settle() {
  S.phase = 'settle'; S.busy = true; S.reqId++; renderControls(); renderHUD();
  const d = info(S.dealer), dBJ = isBJ(S.dealer), dBust = d.total > 21;
  const dRect = dealerCardsEl.getBoundingClientRect(), bRect = $('#bank').getBoundingClientRect();
  let ret = 0, staked = 0, best = 'lose'; const rank = {lose: 0, push: 1, win: 2, bj: 3};
  for (const h of S.hands) {
    const v = info(h.cards).total, pBJ = isBJ(h.cards) && !h.fromSplit;
    let out, pay;
    if (h.bust) { out = 'lose'; pay = 0; }
    else if (pBJ && !dBJ) { out = 'bj'; pay = h.bet * 2.5; }
    else if (dBJ && !pBJ) { out = 'lose'; pay = 0; }
    else if (pBJ && dBJ) { out = 'push'; pay = h.bet; }
    else if (dBust || v > d.total) { out = 'win'; pay = h.bet * 2; }
    else if (v === d.total) { out = 'push'; pay = h.bet; }
    else { out = 'lose'; pay = 0; }
    h.out = out; h.pay = pay; ret += pay; staked += h.bet;
    if (rank[out] > rank[best]) best = out;
  }
  const flights = [];
  for (const h of S.hands) {
    const sp = h.el.querySelector('.spot').getBoundingClientRect(), net = h.pay - h.bet;
    showTag(h, h.out === 'bj' ? `Blackjack +${money(net)}` : h.out === 'win' ? `Win +${money(net)}` : h.out === 'push' ? 'Push' : (h.bust ? 'Bust' : 'Lose') + ` ${money(-h.bet)}`, h.out);
    if (h.out === 'win' || h.out === 'bj') flights.push(chipFlight(chipsFor(net), dRect, sp).then(() => sleep(250)).then(() => chipFlight(chipsFor(h.pay), sp, bRect, 40)));
    else if (h.out === 'push') flights.push(chipFlight(chipsFor(h.bet), sp, bRect, 40));
    else flights.push(chipFlight(chipsFor(h.bet), sp, dRect, 40));
  }
  ({bj: Snd.bj, win: Snd.win, push: Snd.push, lose: Snd.lose})[best]();
  const net = ret - staked + S.insNet;
  toast(dBust ? `Dealer busts with ${d.total}. ${net >= 0 ? 'You ' + (net > 0 ? 'win +' + money(net) : 'push') : 'Net ' + money(net)}` :
    net > 0 ? `You win +${money(net)}` : net < 0 ? `Dealer ${dBJ ? 'Blackjack' : d.total}: ${money(net)}` : 'Push');
  await Promise.all(flights);
  S.hands.forEach(h => h.bet = 0);
  S.bank += ret;
  const st = S.stats; st.rounds++; st.net += net; st.wagered += staked;
  for (const h of S.hands) { if (h.out === 'win' || h.out === 'bj') st.w++; else if (h.out === 'push') st.p++; else st.l++; if (h.out === 'bj') st.bj++; }
  S.lastNet = net; S.lastStake = S.lastBet; store.set('lastNet', net); store.set('lastStake', S.lastBet);
  S.history.unshift({round: S.round, dealer: S.dealer.map(code), dRed: S.dealer.map(c => c.s === 1 || c.s === 2), dt: dBJ ? 'BJ' : d.total, net, ins: S.insNet,
    hands: S.hands.map(h => ({cards: h.cards.map(code), red: h.cards.map(c => c.s === 1 || c.s === 2), t: isBJ(h.cards) && !h.fromSplit ? 'BJ' : info(h.cards).total, out: h.out, stake: h.pay ? h.pay : 0, dbl: h.doubled}))});
  if (S.history.length > 80) S.history.length = 80;
  store.set('history', S.history);
  renderTop();
  if ($('#drawer').classList.contains('open')) renderDrawer();
  await sleep(1300);
  await collect();
  if (S.needShuffle) await shuffle();
  S.phase = 'bet'; S.dealer = []; S.hands = [newHand(0)]; S.active = 0; S.note = ''; mountHands();
  S.busy = false; renderAll(); save();
  if (applyUpdate()) return;
  if (S.bank < MIN_BET) toast('Out of chips. Reset your bankroll to keep playing', 1);
}
async function collect() {
  const tr = trayEl.getBoundingClientRect();
  const cards = [...S.hands.flatMap(h => h.cards), ...S.dealer];
  $$('.tag').forEach(t => t.remove());
  cards.forEach((c, i) => {
    reveal(c);
    const el = c.el, r = el.getBoundingClientRect();
    const dx = tr.left + tr.width / 2 - (r.left + r.width / 2), dy = tr.top + tr.height / 2 - (r.top + r.height / 2);
    setTimeout(() => { el.style.transition = `transform ${.5 * T}s ease-in,opacity ${.5 * T}s ease-in`; el.style.transform = `translate(${dx}px,${dy}px) rotate(${80 + Math.random() * 25}deg) scale(.55)`; el.style.opacity = '.0'; el.classList.add('down'); if (i % 3 === 0) Snd.card(); }, i * 45 * T);
  });
  await sleep(560 + cards.length * 45);
  S.discards += cards.length;
  dealerCardsEl.innerHTML = ''; renderTop();
}
async function shuffle() {
  S.phase = 'shuffle'; renderHUD(); toast('Shuffling a fresh six-deck shoe…');
  shoeEl.classList.add('shuffling'); Snd.shuffle();
  await sleep(1500); buildShoe(); shoeEl.classList.remove('shuffling'); renderTop();
}

/* ---------- coach report ---------- */
function explain(d) {
  const A = d.evs[d.action], B = d.evs[d.best];
  const gap = ` Over the long run that choice gives up ${(d.evLost * 100).toFixed(1)}% of your bet each time.`;
  if (d.cat === 'insurance') {
    return d.action === 'take'
      ? `Insurance pays 2 to 1, so it only breaks even when at least one in three unseen cards is a ten. This shoe was ${pct(d.p10)} tens, below that line, so the side bet was expected to lose.` + gap
      : `This shoe was unusually ten-rich (${pct(d.p10)} tens, above the 33.3% break-even), which made insurance a rare profitable side bet.` + gap;
  }
  const up = d.up, desc = d.desc;
  if (d.action === 'stand' && d.best === 'hit') {
    if (!d.soft && d.total < 17) return `Standing on ${desc} only wins when the dealer busts, which happens ${pct(d.bust)} of the time with a ${up} showing. Hitting does bust ${pct(d.hitBust)} of the time, but it lifts your win chance from ${pct(A.w)} to ${pct(B.w)}, with ${pct(B.p)} pushes on top. Standing feels safer but loses more money.` + gap;
    return `Your ${desc} is weaker than it looks against a dealer ${up}: standing wins ${pct(A.w)}. ${d.soft ? 'A soft hand cannot bust on the next card, so hitting is a free shot at improving' : 'Hitting improves you more often than it hurts'}, raising wins to ${pct(B.w)} (+${pct(B.p)} pushes).` + gap;
  }
  if (d.action === 'hit' && d.best === 'stand') return `A dealer ${up} busts ${pct(d.bust)} of the time, so let the dealer take the risk. Hitting ${desc} ${d.hitBust > 0 ? `busts you immediately ${pct(d.hitBust)} of the time` : 'rarely improves it enough'}, and your overall win chance drops from ${pct(B.w)} to ${pct(A.w)}.` + gap;
  if (d.best === 'double') return `You are the favourite here, winning ${pct(B.w)} with just one more card. Doubling puts twice the money on a spot where you have the edge: ${evp(B.ev)} per original $1, versus ${evp(A.ev)} for ${NAMES[d.action].toLowerCase()}.` + gap;
  if (d.action === 'double') return `Doubling locks you into exactly one card. Here the freedom to ${d.best === 'hit' ? 'keep drawing' : d.best} is worth more than the extra stake: ${NAMES[d.best]} returns ${evp(B.ev)} versus ${evp(A.ev)} for doubling.` + gap;
  if (d.best === 'split') return `Splitting turns one poor ${desc} into two hands that each start from a better card. Together they return ${evp(B.ev)} of your original bet, versus ${evp(A.ev)} for ${NAMES[d.action].toLowerCase()}.` + gap;
  if (d.action === 'split') return `Breaking up ${desc} against a ${up} throws away a strong starting total; two fresh hands are worth ${evp(A.ev)} combined, while ${NAMES[d.best].toLowerCase()} is worth ${evp(B.ev)}.` + gap;
  return `${NAMES[d.best]} returned ${evp(B.ev)} versus ${evp(A.ev)} for ${NAMES[d.action].toLowerCase()}.` + gap;
}
const CAT_TIPS = {
  hard: 'Stand on hard 12–16 only against a dealer 2–6 (hard 12: only against 4–6). Against 7 through Ace, hit them: the dealer will usually make 17 or better.',
  soft: 'Never stand on soft 17 or less. Soft 18 stands against 2, 7 and 8 but should be hit against 9, 10 and Ace. A soft hand can’t bust on one card, so improving it is cheap.',
  pair: 'Always split Aces and 8s; never split 10s or 5s. Split 2s, 3s, 6s and 7s against weak upcards (2–7), 9s against everything except 7, 10 and Ace, and 4s only against 5–6.',
  double: 'Double 11 against every upcard, 10 against 2–9, 9 against 3–6, and soft 13–18 when the dealer shows a weak card (5–6, wider for soft 17–18).',
  insurance: 'Decline insurance unless the shoe is ten-rich, around a Hi-Lo true count of +3 or higher, when tens make up more than a third of the unseen cards.'
};
function coachTips(log, bets) {
  const tips = [], mist = log.filter(d => d.evLost > 0);
  if (log.length < 5) return ['Play a few more hands: personalised tips unlock after five logged decisions.'];
  const groups = {};
  for (const d of mist) { const k = `${d.action}|${d.best}|${d.desc}|${d.up}`; (groups[k] = groups[k] || {n: 0, cost: 0, d}).n++; groups[k].cost += d.evLost * d.bet; }
  const rep = Object.values(groups).filter(g => g.n >= 2).sort((a, b) => b.cost - a.cost).slice(0, 2);
  for (const g of rep) {
    const d = g.d;
    let why = '';
    if (d.action === 'stand' && d.best === 'hit' && !d.soft && d.total >= 12 && d.total <= 16) why = ' Even though hitting feels risky, standing on a stiff total only wins when the dealer busts, so it loses more money long-term.';
    else if (d.action === 'take') why = ' Insurance is a separate bet on the dealer’s hole card, and in a normal shoe it loses about 7% of what you put on it.';
    else if (d.best === 'double') why = ' Doubling feels greedy, but it’s how you collect on the hands where you have the edge.';
    else if (d.action === 'hit' && d.best === 'stand') why = ' Against a weak upcard the dealer is the one most likely to bust: let them.';
    tips.push(`You chose to ${NAMES[d.action].toLowerCase()} on ${d.desc} against a dealer ${d.up} ${g.n} times when ${NAMES[d.best].toLowerCase()} was correct, costing ${money(g.cost)} in expected value.${why}`);
  }
  const byCat = {};
  for (const d of log) { const c = byCat[d.cat] = byCat[d.cat] || {n: 0, ok: 0}; c.n++; if (!d.evLost) c.ok++; }
  const weak = Object.entries(byCat).filter(([, c]) => c.n >= 3 && c.ok / c.n < .9).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n)[0];
  if (weak) tips.push(`Your weakest area is ${CATS[weak[0]].toLowerCase()} (${Math.round(weak[1].ok / weak[1].n * 100)}% correct). ${CAT_TIPS[weak[0]]}`);
  const chase = bets.filter(b => b.flags.some(f => f.type === 'chase')).length;
  if (chase) tips.push(`You raised your bet right after a loss ${chase} time${chase > 1 ? 's' : ''} without a favourable shoe. A bigger bet doesn’t make the next hand more likely to win; only the shoe’s composition changes your edge.`);
  const neg = bets.filter(b => b.tc <= -1), pos = bets.filter(b => b.tc >= 1), avg = a => a.reduce((s, b) => s + b.bet, 0) / a.length;
  if (neg.length >= 2 && pos.length >= 2 && avg(neg) > avg(pos) * 1.15) tips.push(`You tend to bet more when the remaining shoe is rich in low cards: ${money(avg(neg))} on average at TC ≤ −1 versus ${money(avg(pos))} at TC ≥ +1. Low-card-rich shoes favour the dealer, so that is backwards.`);
  else if (neg.length >= 2 && pos.length >= 2 && avg(pos) > avg(neg) * 1.3) tips.push(`Nice bet sizing: you put more money out when the shoe was ten-rich (${money(avg(pos))} vs ${money(avg(neg))}). That’s exactly how advantage players spread.`);
  const acc = 1 - mist.length / log.length;
  if (acc >= .95 && log.length >= 10) tips.push(`Your decisions are ${Math.round(acc * 100)}% optimal. Remaining losses are variance, not mistakes. Use the Shoe Read panel to practise bet sizing next.`);
  if (!tips.length) tips.push('No recurring leaks yet. Keep watching the highlighted optimal play on close decisions, such as hard 12 vs 2/3 and soft 18 vs 9/10/A.');
  return tips;
}
function corr(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sx += (xs[i] - mx) ** 2; sy += (ys[i] - my) ** 2; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : 0;
}
function renderCoach() {
  const log = S.log, bets = S.betLog, n = log.length, mist = log.filter(d => d.evLost > 0);
  const acc = n ? (n - mist.length) / n : 0, lostU = mist.reduce((a, d) => a + d.evLost, 0), lostD = mist.reduce((a, d) => a + d.evLost * d.bet, 0);
  const C = 2 * Math.PI * 44, col = acc >= .9 ? 'var(--win)' : acc >= .75 ? 'var(--gold)' : 'var(--loss)';
  let html = `<div class="csec"><h3>OVERALL ACCURACY</h3><div class="score"><div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="9"/><circle cx="50" cy="50" r="44" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C * acc} ${C}"/></svg><b>${n ? Math.round(acc * 100) + '%' : '–'}</b></div>
    <div class="kv"><div><span>Decisions logged</span><b>${n}</b></div><div><span>Mistakes</span><b>${mist.length}</b></div><div><span>EV lost (bet units)</span><b class="neg">−${lostU.toFixed(2)}</b></div><div><span>EV lost (dollars)</span><b class="neg">${money(-lostD)}</b></div></div></div></div>`;
  html += `<div class="csec"><h3>WEAKNESS BREAKDOWN</h3>` + Object.keys(CATS).map(c => {
    const ds = log.filter(d => d.cat === c), ok = ds.filter(d => !d.evLost).length, a = ds.length ? ok / ds.length : 0, lost = ds.reduce((s, d) => s + d.evLost * d.bet, 0);
    const cc = !ds.length ? 'transparent' : a >= .9 ? 'var(--win)' : a >= .75 ? 'var(--gold)' : 'var(--loss)';
    return `<div class="wrow"><span>${CATS[c]}</span><div class="trk"><i style="width:${a * 100}%;background:${cc}"></i></div><small>${ds.length ? `${Math.round(a * 100)}% · ${ok}/${ds.length}` : 'no data'}${lost > 0 ? `<br>${money(-lost)}` : ''}</small></div>`;
  }).join('') + `</div>`;
  const r = corr(bets.map(b => b.tc), bets.map(b => b.bet));
  const buckets = [['TC ≤ −1', b => b.tc <= -1], ['TC −1 to +1', b => b.tc > -1 && b.tc < 1], ['TC ≥ +1', b => b.tc >= 1]].map(([l, f]) => { const xs = bets.filter(f); return [l, xs.length, xs.length ? xs.reduce((a, b) => a + b.bet, 0) / xs.length : 0]; });
  const maxB = Math.max(1, ...buckets.map(b => b[2]));
  const flags = bets.flatMap(b => b.flags.map(f => ({...f, round: b.round}))).slice(-6).reverse();
  html += `<div class="csec"><h3>BET SIZING TELEMETRY</h3>
    <div class="kv" style="margin-bottom:10px"><div><span>Bet–count correlation</span><b>${r == null ? '–' : r.toFixed(2)}</b></div><div><span>Rounds bet</span><b>${bets.length}</b></div></div>
    ${buckets.map(([l, c, a]) => `<div class="tcb"><span>${l}</span><div class="trk"><i style="width:${a / maxB * 100}%"></i></div><small>${c ? money(a) + ' avg' : '–'}</small></div>`).join('')}
    <p class="sub" style="margin:8px 0 10px">A positive correlation means you bet more when the shoe favours you. Each +1 of true count adds roughly 0.5% to the player’s edge.</p>
    ${flags.length ? flags.map(f => `<div class="flag${f.type === 'underpos' ? ' good' : ''}"><b>#${f.round} ${f.type === 'chase' ? 'Chasing losses' : f.type === 'overneg' ? 'Over-bet in a weak shoe' : 'Missed opportunity'}:</b> ${esc(f.text)}</div>`).join('') : '<p class="empty">No emotional-betting patterns flagged.</p>'}</div>`;
  const top = mist.slice().sort((a, b) => b.evLost * b.bet - a.evLost * a.bet).slice(0, 8);
  html += `<div class="csec"><h3>TOP COSTLY MISTAKES</h3>${top.length ? top.map(d => `<div class="mist"><div class="mh"><span>${VERB[d.action]} on ${esc(d.desc)} vs ${d.up}</span><span class="neg">${money(-d.evLost * d.bet)} · −${d.evLost.toFixed(3)} EV</span></div>
    <p>${esc(explain(d))}</p><div class="meta">Round #${d.round} · ${d.cards.join(' ')} · bet ${money(d.bet)} · TC ${sgnTC(d.tc)} · Best: ${NAMES[d.best]} (${evp(d.evs[d.best].ev)}) vs your ${evp(d.evs[d.action].ev)}</div></div>`).join('') : '<p class="empty">No mistakes logged yet.</p>'}</div>`;
  html += `<div class="csec"><h3>COACHING TIPS</h3><ul class="tips">${coachTips(log, bets).map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
  $('#coachPane').innerHTML = html;
}
function renderHistory() {
  const s = S.stats, hands = s.w + s.l + s.p;
  $('#sgrid').innerHTML = [['Rounds', s.rounds], ['Hands W–P–L', `${s.w}–${s.p}–${s.l}`], ['Win rate', hands ? pct(s.w / hands) : '–'], ['Blackjacks', s.bj], ['Net result', `<span class="${s.net >= 0 ? 'pos' : 'neg'}">${s.net >= 0 ? '+' : ''}${money(s.net)}</span>`], ['Wagered', money(s.wagered)]]
    .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  const cc = (cs, rd) => cs.map((c, i) => `<span class="${rd[i] ? 'rd' : ''}">${esc(c)}</span>`).join(' ');
  $('#hist').innerHTML = S.history.length ? S.history.map(h => `<li><div class="r1"><span>#${h.round} · Dealer <span class="cc">${cc(h.dealer, h.dRed)}</span> (${h.dt})</span><b class="${h.net >= 0 ? 'pos' : 'neg'}">${h.net >= 0 ? '+' : ''}${money(h.net)}</b></div>
    ${h.hands.map(x => `<div class="r2">You <span class="cc">${cc(x.cards, x.red)}</span> (${x.t})${x.dbl ? ' doubled' : ''} → ${x.out === 'bj' ? 'Blackjack' : x.out}</div>`).join('')}${h.ins ? `<div class="r2">Insurance ${h.ins > 0 ? '+' : ''}${money(h.ins)}</div>` : ''}</li>`).join('') : '<li class="empty">No hands played yet.</li>';
}
function renderDrawer() { renderCoach(); renderHistory(); }
function openDrawer(tab) {
  $$('.tab').forEach(t => t.setAttribute('aria-selected', t.dataset.tab === tab));
  $('#coachPane').hidden = tab !== 'coach'; $('#histPane').hidden = tab !== 'hist';
  renderDrawer(); $('#drawer').classList.add('open');
}

/* ---------- events ---------- */
document.addEventListener('pointerdown', () => Snd.init(), {once: true});
$('#rack').addEventListener('click', e => { const b = e.target.closest('[data-chip]'); if (b) addChip(+b.dataset.chip); });
$('#bUndo').onclick = undoChip; $('#bClear').onclick = clearBet; $('#bDeal').onclick = deal;
$('#playCtl').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });
hudEl.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act; if (a === 'take') insurance(true); else if (a === 'decline') insurance(false); else act(a); });
$('#bInsY').onclick = () => insurance(true); $('#bInsN').onclick = () => insurance(false);
const soundIcon = () => { $('#btnSound').innerHTML = S.muted ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>Muted' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 8.5a5 5 0 010 7M19.5 6a8.5 8.5 0 010 12"/></svg>Sound'; $('#btnSound').setAttribute('aria-pressed', !S.muted); };
const toggleSound = () => { S.muted = !S.muted; store.set('muted', S.muted); soundIcon(); Snd.chip(); };
const toggleHud = () => { S.hud = !S.hud; store.set('hud', S.hud); $('#btnHud').setAttribute('aria-pressed', S.hud); renderHUD(); renderControls(); };
const toggleFb = () => { S.fb = !S.fb; store.set('fb', S.fb); $('#btnFb').setAttribute('aria-pressed', S.fb); toast(S.fb ? 'Instant feedback on' : 'Instant feedback off'); };
$('#btnSound').onclick = toggleSound; $('#btnHud').onclick = toggleHud; $('#btnFb').onclick = toggleFb;
$('#btnCoach').onclick = () => openDrawer('coach'); $('#bClose').onclick = () => $('#drawer').classList.remove('open');
$$('.tab').forEach(t => t.onclick = () => openDrawer(t.dataset.tab));
function resetAll(full) {
  if (S.phase !== 'bet' || S.busy) { toast('Finish the round first', 1); return; }
  S.bank = START; S.bet = 0; S.chips = []; S.lastBet = 0; S.lastNet = null; S.lastStake = 0;
  if (full) { S.stats = freshStats(); S.history = []; S.log = []; S.betLog = []; S.round = 0; ['history', 'log', 'betLog'].forEach(k => store.set(k, [])); }
  store.set('lastBet', 0); renderAll(); if ($('#drawer').classList.contains('open')) renderDrawer(); toast('Bankroll reset to ' + money(START));
}
$('#bReset').onclick = () => resetAll(false);
let armed = 0;
$('#bReset2').onclick = () => { const b = $('#bReset2'); if (Date.now() - armed < 3000) { resetAll(true); b.textContent = 'Reset bankroll, log & stats'; armed = 0; } else { armed = Date.now(); b.textContent = 'Tap again to confirm reset'; setTimeout(() => b.textContent = 'Reset bankroll, log & stats', 3000); } };
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input,textarea')) return;
  const k = e.key.toLowerCase();
  if (S.phase === 'bet') {
    if (k === ' ' || k === 'enter') { if (e.target.closest('button') && k === 'enter') return; e.preventDefault(); deal(); }
    else if ('1234'.includes(k) && k) addChip([5, 25, 100, 500][+k - 1]);
    else if (k === 'backspace') { e.preventDefault(); undoChip(); }
  } else if (S.phase === 'insurance') { if (k === 'y' || k === 'i') insurance(true); else if (k === 'n') insurance(false); }
  else if (S.phase === 'play') { const m = {h: 'hit', s: 'stand', d: 'double', p: 'split'}[k]; if (m) act(m); }
  if (k === 'm') toggleSound(); else if (k === 'o') toggleHud(); else if (k === 'f') toggleFb(); else if (k === 'c') openDrawer('coach'); else if (k === 'escape') $('#drawer').classList.remove('open');
});
addEventListener('resize', () => renderHUD());


/* ---------- live updates (GitHub Pages) ---------- */
const BUILD = '__BUILD__';
const live = !BUILD.startsWith('__') && /^https?:$/.test(location.protocol);
let pendingBuild = null;
function applyUpdate() {
  if (!pendingBuild || S.phase !== 'bet' || S.busy) return false;
  try { if (sessionStorage.getItem('em21_tried') === pendingBuild) return false; sessionStorage.setItem('em21_tried', pendingBuild); } catch (e) {}
  save(); toast('Updating to the latest version…');
  setTimeout(() => location.replace(location.pathname + '?v=' + encodeURIComponent(pendingBuild)), 1100);
  return true;
}
async function checkUpdate() {
  if (!live || pendingBuild) return;
  try {
    const r = await fetch('version.json?t=' + Date.now(), {cache: 'no-store'});
    if (!r.ok) return;
    const j = await r.json();
    if (j && typeof j.build === 'string' && j.build !== BUILD) { pendingBuild = j.build; if (!applyUpdate()) toast('New version ready: it loads after this round'); }
  } catch (e) {}
}
if (live) { $('.foot').append(` · Build ${BUILD}`); setInterval(checkUpdate, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); }); setTimeout(checkUpdate, 4000); }

/* ---------- start ---------- */
buildShoe();
S.hands = [newHand(0)]; mountHands();
$('#btnHud').setAttribute('aria-pressed', S.hud); $('#btnFb').setAttribute('aria-pressed', S.fb); soundIcon();
renderAll();
window.__bj = {S, act, deal, addChip, insurance};
}
