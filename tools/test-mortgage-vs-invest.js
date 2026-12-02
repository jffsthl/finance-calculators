// node tools/test-mortgage-vs-invest.js
// Extracts the engine from calculators/mortgage-vs-invest.html and checks it (1) 0% return / 0% tax identity, (2) equal-return Roth tie,
// (3) hand + independent-Python checks of itemize-vs-standard and liquidation tax (tools/mvi-crosscheck.py -> mvi-crosscheck.json), (4) the break-even solver.
const fs = require('fs'), path = require('path');
const H = fs.readFileSync(path.join(__dirname, '../calculators/mortgage-vs-invest.html'), 'utf8');
const MVI = new Function(H.slice(H.indexOf('// MVI ENGINE START'), H.indexOf('// MVI ENGINE END')) + ';return MVI;')();
const PY = JSON.parse(fs.readFileSync(path.join(__dirname, 'mvi-crosscheck.json'), 'utf8'));
let n = 0, bad = 0;
const ok = (cond, msg) => { n++; if (!cond) { bad++; console.log('FAIL', msg); } };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (diff ${a - b})`);
const DEF = { loan0: 400000, bal: 320000, rate: .065, termYrs: 30, paidYrs: 6, gross: 250000, filing: 'mfj', senior: false, stateRate: 0, propTax: 9000, other: 5000, extra: 1000, lump: 0,
  ret: .07, divYield: .015, acct: 'taxable', tdDeduct: true, homeVal: 500000, homeGrowth: .035, horizon: 24, useDeduction: true };
const mk = o => MVI.prep({ ...DEF, ...o });
const toPy = (p) => ({ ...p });
// ---------- Test 1: 0% return and 0% tax -> prepay wins by exactly the interest saved ----------
const C0 = JSON.parse(JSON.stringify(MVI.CONFIG));
for (const k of ['mfj', 'single']) C0.brackets[k] = C0.brackets[k].map(([lo]) => [lo, 0]);
C0.ltcg.rates = [0, 0, 0]; C0.niit.rate = 0;
for (const acct of ['taxable', 'deferred', 'roth']) for (const o of [{}, { lump: 25000 }, { extra: 400, horizon: 30 }, { bal: 150000, extra: 3000 }]) {
  const p = mk({ ...o, acct, ret: 0, divYield: 0, homeGrowth: 0 });
  const A = MVI.simulate(p, 'A', 0, C0), B = MVI.simulate(p, 'B', 0, C0);
  const sA = MVI.schedule(p, p.extra, p.lump), sB = MVI.schedule(p, 0, 0);
  near(A.final.nw - B.final.nw, sB.interest - sA.interest, 1e-6, `T1 gap vs interest saved (${acct} ${JSON.stringify(o)})`);
  near(A.interest, sA.interest, 1e-6, 'T1 sim interest A = schedule'); near(B.interest, sB.interest, 1e-6, 'T1 sim interest B = schedule');
  ok(A.final.nw - B.final.nw > 0, 'T1 prepay wins');
}
// no extra, no lump: both paths identical
{ const p = mk({ extra: 0, lump: 0 }); near(MVI.gapAt(p, .07), 0, 1e-6, 'extra=0 -> paths identical'); }
// ---------- Test 2: investment return = mortgage rate, Roth, no deduction -> tie ----------
// The mortgage accrues rate/12 per month, so its effective annual rate is (1+rate/12)^12-1. The page treats the investment return as an annual effective rate
// and converts it to (1+R)^(1/12)-1 a month, so the tie return is the mortgage's effective annual rate (6.5% APR = 6.7014%).
for (const o of [{}, { lump: 40000 }, { horizon: 10 }, { horizon: 35, extra: 2500 }, { rate: .0325, loan0: 300000, bal: 250000 }]) {
  const p = mk({ ...o, acct: 'roth', useDeduction: false, divYield: 0 });
  const R = Math.pow(1 + p.rate / 12, 12) - 1;
  near(MVI.gapAt(p, R), 0, 0.01, `T2 tie ${JSON.stringify(o)}`);
}
{ const p = mk({ acct: 'roth', useDeduction: false, divYield: 0 }); ok(MVI.gapAt(p, .065) > 1000, 'T2 note: plugging 6.5% (below the 6.70% effective rate) makes prepay win'); }
// ---------- Test 3: hand checks ----------
// 3a hand arithmetic (default case, path B, year 1, standard-vs-itemize).
{ const p = mk({}), i = p.rate / 12; let bal = p.bal, int1 = 0; for (let m = 0; m < 12; m++) { const it = bal * i; int1 += it; bal += it - p.pi; }
  near(p.pi, 2528.27, 0.005, 'scheduled payment on $400k / 6.5% / 360 months (hand: 2,528.27)');
  near(int1, 20510.62, 0.01, 'year-1 interest, path B');
  const f = MVI.fed(p, 0, 0, int1);
  near(f.itemized, int1 + 9000 + 5000, 1e-9, 'itemized = interest + SALT + other'); near(f.std, 32200, 0, 'MFJ standard deduction');
  ok(f.itemize, 'itemizing beats standard by $2,310.62'); near(f.excess, 2310.62, 0.01, 'deduction in excess of standard');
  const f0 = MVI.fed(p, 0, 0, 0); ok(!f0.itemize, 'without the interest the household takes the standard deduction');
  near(f0.tax - f.tax, 2310.62 * 0.24, 0.01, 'tax saved = excess x 24% (taxable income ~$215k is in the 24% bracket), NOT interest x 24% ($4,922)');
  near(MVI.ordTax(100000, MVI.CONFIG.brackets.mfj), 2480 + 0.12 * (100000 - 24800), 1e-9, 'MFJ tax on $100,000 taxable (Rev. Proc. table: 2,480 + 12% of excess = 11,504)');
}
// 3b/3c independent Python
for (const r of PY.returns) { const p = { filing: r.p.filing, gross: r.p.gross, senior: r.p.senior, stateRate: r.p.state, propTax: r.p.prop, other: r.p.other };
  const f = MVI.fed(p, r.qd, r.contrib, r.int_ded);
  near(f.tax, r.tax, 0.005, 'PY return tax: ' + r.name); near(f.itemized, r.itemized, 0.005, 'PY itemized: ' + r.name); near(f.std, r.std, 0, 'PY std: ' + r.name);
  ok(f.itemize === r.itemize, 'PY itemize flag: ' + r.name); near(f.ti, r.ti, 0.005, 'PY taxable income: ' + r.name); near(f.stateTax, r.state, 0.005, 'PY state tax: ' + r.name); }
for (const l of PY.liq) { // liquidation tax on a taxable account, rebuilt from the engine's fed()
  const p = { filing: l.p.filing, gross: l.p.gross, senior: l.p.senior, stateRate: l.p.state, propTax: l.p.prop, other: l.p.other }, gain = Math.max(0, l.inv - l.basis);
  const t = MVI.fed(p, l.qd + gain, 0, l.int_ded).tax - MVI.fed(p, l.qd, 0, l.int_ded).tax + p.stateRate * gain;
  near(t, l.liq, 0.005, 'PY liquidation tax: ' + l.name); }
for (const s of PY.sims) { const p = MVI.prep({ loan0: s.p.loan0, bal: s.p.bal, rate: s.p.rate, termYrs: s.p.term, paidYrs: s.p.paid, gross: s.p.gross, filing: s.p.filing, senior: s.p.senior, stateRate: s.p.state,
    propTax: s.p.prop, other: s.p.other, extra: s.p.extra, lump: s.p.lump, ret: s.p.ret, divYield: s.p.div, acct: s.p.acct, tdDeduct: s.p.tddeduct, homeVal: s.p.home, homeGrowth: s.p.hg, horizon: s.p.horizon, useDeduction: s.p.usededuction });
  const A = MVI.simulate(p, 'A', p.ret), B = MVI.simulate(p, 'B', p.ret);
  near(A.final.nw - B.final.nw, s.gap, 0.01, 'PY sim gap: ' + s.name); near(A.final.nw, s.nwA, 0.01, 'PY nwA: ' + s.name); near(B.final.nw, s.nwB, 0.01, 'PY nwB: ' + s.name);
  ok(A.payoffM === s.payoffA && B.payoffM === s.payoffB, `PY payoff months ${s.name}: ${A.payoffM}/${B.payoffM} vs ${s.payoffA}/${s.payoffB}`);
  near(A.saved, s.savedA, 0.01, 'PY tax saved A: ' + s.name); near(B.saved, s.savedB, 0.01, 'PY tax saved B: ' + s.name);
  near(A.interest, s.interestA, 0.01, 'PY interest A'); near(B.interest, s.interestB, 0.01, 'PY interest B'); near(A.final.liq, s.liqA, 0.01, 'PY liq A'); near(B.final.liq, s.liqB, 0.01, 'PY liq B');
  // ---------- Test 4: break-even ----------
  const be = MVI.breakeven(p); near(be.r, s.breakeven, 1e-7, 'PY break-even: ' + s.name);
  if (!be.bound) { near(MVI.gapAt(p, be.r), 0, 0.01, 'gap at break-even is ~0: ' + s.name); ok(MVI.gapAt(p, be.r - 1e-5) > 0 && MVI.gapAt(p, be.r + 1e-5) < 0, 'sign change straddles break-even: ' + s.name); } }
// manual run: scan the gap on a 0.05% grid and linearly interpolate the sign change; compare with the solver for the default case
{ const p = mk({}); let prev = null, found = null;
  for (let R = 0; R <= .15 + 1e-12; R += .0005) { const g = MVI.gapAt(p, R); if (prev && prev.g > 0 && g <= 0) { found = prev.R + (0 - prev.g) / (g - prev.g) * .0005; break; } prev = { R, g }; }
  near(MVI.breakeven(p).r, found, 2e-5, 'break-even solver vs manual grid scan (default, taxable)'); console.log('default taxable break-even', (MVI.breakeven(p).r * 100).toFixed(4) + '%', 'manual scan', (found * 100).toFixed(4) + '%'); }
// ---------- extra sanity ----------
{ const p = mk({}); const r = MVI.run(p); ok(r.A.payoffM < r.B.payoffM, 'prepay pays off sooner'); ok(r.A.interest < r.B.interest, 'prepay pays less interest');
  for (const a of ['taxable', 'deferred', 'roth']) { const q = mk({ acct: a }); ok(MVI.gapAt(q, 0) > 0, 'prepay wins at 0% return (' + a + ')'); ok(MVI.gapAt(q, .2) < 0, 'invest wins at 20% (' + a + ')'); } }
console.log(`checks ${n}, failures ${bad}`); process.exit(bad ? 1 : 0);
