/* ===== Exact composition-dependent Blackjack engine =====
   Ranks: 0=A,1=2 ... 8=9, 9=Ten-value. Rules: S17, dealer peeks (A/T), DAS, split aces one card.
   The "unseen" pool = cards left in the shoe + dealer's face-down hole card. */
const Engine = (() => {
  const VAL = [1,2,3,4,5,6,7,8,9,10];
  const P32 = []; for (let i = 0; i < 10; i++) P32.push(Math.pow(32, i));
  const BUST = new Float64Array([0,0,0,0,0,1]);
  const FIX = [0,1,2,3,4].map(i => { const a = new Float64Array(6); a[i] = 1; return a; });
  let C, N, code, dMemo, pMemo, upHard, upAce, excl;

  const take = r => { C[r]--; N--; code += P32[r]; };
  const put  = r => { C[r]++; N++; code -= P32[r]; };
  const hv = (h, a) => (a && h + 10 <= 21 ? h + 10 : h);

  function D(hard, ace, ex) {
    if (hard > 21) return BUST;
    const v = hv(hard, ace);
    if (v >= 17) return FIX[v - 17];
    const key = (hard * 2 + (ace ? 1 : 0)) * 3 + ex;
    const mm = dMemo[key] || (dMemo[key] = new Map());
    let res = mm.get(code); if (res) return res;
    res = new Float64Array(6);
    let tot = N; if (ex === 1) tot -= C[9]; else if (ex === 2) tot -= C[0];
    if (tot <= 0) { res[5] = 1; mm.set(code, res); return res; }
    for (let r = 0; r < 10; r++) {
      const c = C[r]; if (!c) continue;
      if ((ex === 1 && r === 9) || (ex === 2 && r === 0)) continue;
      const p = c / tot; take(r);
      const sub = D(hard + VAL[r], ace || r === 0, 0); put(r);
      for (let i = 0; i < 6; i++) res[i] += p * sub[i];
    }
    mm.set(code, res); return res;
  }
  function dealerDist() { return D(upHard, upAce, excl); }

  function standOut(pv) {
    const d = dealerDist();
    let w = d[5], p = 0, l = 0;
    for (let t = 17; t <= 21; t++) { const q = d[t - 17]; if (pv > t) w += q; else if (pv === t) p += q; else l += q; }
    return { w, p, l, ev: w - l };
  }
  function hitOut(hard, ace) {
    let w = 0, p = 0, l = 0, ev = 0;
    for (let r = 0; r < 10; r++) {
      const c = C[r]; if (!c) continue;
      const q = c / N, nh = hard + VAL[r], na = ace || r === 0;
      if (nh > 21) { l += q; ev -= q; continue; }
      take(r); const o = best(nh, na); put(r);
      w += q * o.w; p += q * o.p; l += q * o.l; ev += q * o.ev;
    }
    return { w, p, l, ev };
  }
  function best(hard, ace) {
    const key = hard * 2 + (ace ? 1 : 0);
    const mm = pMemo[key] || (pMemo[key] = new Map());
    let res = mm.get(code); if (res) return res;
    const v = hv(hard, ace);
    const s = standOut(v);
    if (v >= 21) res = s;
    else { const h = hitOut(hard, ace); res = h.ev > s.ev ? h : s; }
    mm.set(code, res); return res;
  }
  function dblOut(hard, ace) {
    let w = 0, p = 0, l = 0;
    for (let r = 0; r < 10; r++) {
      const c = C[r]; if (!c) continue;
      const q = c / N, nh = hard + VAL[r];
      if (nh > 21) { l += q; continue; }
      take(r); const o = standOut(hv(nh, ace || r === 0)); put(r);
      w += q * o.w; p += q * o.p; l += q * o.l;
    }
    return { w, p, l, ev: 2 * (w - l) };
  }
  function splitOut(r0) {
    let w = 0, p = 0, l = 0, ev = 0;
    for (let r = 0; r < 10; r++) {
      const c = C[r]; if (!c) continue;
      const q = c / N; take(r);
      const h = VAL[r0] + VAL[r], a = r0 === 0 || r === 0;
      let o;
      if (r0 === 0) o = standOut(hv(h, a));
      else { const s = best(h, a), d = dblOut(h, a); o = d.ev > s.ev ? d : s; }
      put(r);
      w += q * o.w; p += q * o.p; l += q * o.l; ev += q * o.ev;
    }
    return { w, p, l, ev: 2 * ev };
  }

  /* opts: {pool:[10 counts], hand:[ranks], up:rank, canHit, canDouble, canSplit} */
  function analyze(o) {
    const t0 = performance.now();
    C = Int32Array.from(o.pool); N = C.reduce((a, b) => a + b, 0); code = 0;
    dMemo = []; pMemo = [];
    upHard = VAL[o.up]; upAce = o.up === 0; excl = o.up === 0 ? 1 : o.up === 9 ? 2 : 0;
    let hard = 0, ace = false; for (const r of o.hand) { hard += VAL[r]; if (r === 0) ace = true; }
    const v = hv(hard, ace), out = {};
    out.stand = standOut(v);
    if (o.canHit && v < 21) out.hit = hitOut(hard, ace);
    if (o.canDouble) out.double = dblOut(hard, ace);
    if (o.canSplit) out.split = splitOut(o.hand[0]);
    const dd = dealerDist(); out.dealer = Array.from(dd);
    let bestK = null; for (const k of ['stand','hit','double','split']) if (out[k] && (!bestK || out[k].ev > out[bestK].ev + 1e-12)) bestK = k;
    out.best = bestK; out.ms = performance.now() - t0;
    return out;
  }
  function insurance(pool) {
    const n = pool.reduce((a, b) => a + b, 0), p10 = pool[9] / n;
    return { pBJ: p10, ev: (3 * p10 - 1) / 2 }; // in units of the main bet (insurance = bet/2)
  }
  return { analyze, insurance };
})();
if (typeof module !== 'undefined') module.exports = Engine;
