// node tools/test-ira-withdrawal-vs-loan.js
// Extracts the engine from calculators/ira-withdrawal-vs-loan.html and checks: (1) hand / closed-form values, (2) the equal-rate tie (A = B = C),
// (3) B's advantage over A grows with the IRA return and with the penalty, (4) breakeven, decomposition, penalty-by-age, fees, deduction,
// (5) the five report cases against an independent Python implementation (tools/iwl-crosscheck.py -> iwl-crosscheck.json).
const fs = require('fs'), path = require('path');
const H = fs.readFileSync(path.join(__dirname, '../calculators/ira-withdrawal-vs-loan.html'), 'utf8');
const IWL = new Function(H.slice(H.indexOf('// IWL ENGINE START'), H.indexOf('// IWL ENGINE END')) + ';return IWL;')();
let n = 0, bad = 0;
const ok = (cond, msg) => { n++; if (!cond) { bad++; console.log('FAIL', msg); } };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (diff ${a - b})`);
const DEF = { cost: 30000, ira: 150000, age: 50, noPen: false, fedRate: .24, stateRate: 0, hiBracket: false, lumpRate: .24, retRate: .22,
  loanRate: .085, loanYrs: 5, fees: 0, deduct: false, iraRet: .07, taxRet: .07, drag: .01, horizon: 20 };
const run = o => IWL.run({ ...DEF, ...o });
const gapBA = o => { const r = run(o); return r.B.final.nw - r.A.final.nw; };

// ---------- 1. hand / closed-form checks (defaults) ----------
{ const r = run({}), i = .085 / 12, P = 30000 * i / (1 - Math.pow(1 + i, -60));
  near(r.payment, P, 1e-9, 'P = 30,000 at 8.5%/12 over 60 months'); near(r.payment, 615.50, 0.005, 'P hand value 615.50');
  near(r.totalInterest, 60 * P - 30000, 1e-6, 'total interest = 60P - cost');
  near(r.A.gross0, 30000 / (1 - .24 - .10), 1e-9, 'A gross = cost / (1 - 24% - 10%) = 45,454.55');
  near(r.C.dist, 60 * P / (1 - .24 - .10), 1e-6, 'C total distributions at age 50 (all 5 years penalized)');
  near(r.C.penPaid, 0.10 * r.C.dist, 1e-6, 'C penalty = 10% of draws');
  const g = Math.pow(1.07, 20), gT = Math.pow(1.06, 1 / 12);
  near(r.B.final.ira, 150000 * g, 1e-6, 'B IRA = 150,000 x 1.07^20'); near(r.B.final.tax, 0, 1e-6, 'B taxable = 0'); near(r.B.final.loan, 0, 1e-6, 'B loan paid off');
  let fv = 0; for (let m = 1; m <= 60; m++) fv = fv * gT + P; fv *= Math.pow(1.06, 15);
  near(r.A.final.tax, fv, 1e-6, 'A taxable = FV of P at 6% for 60 months, then 15 years');
  near(r.A.final.ira, (150000 - r.A.gross0) * g, 1e-6, 'A IRA = (150k - G) x 1.07^20');
  near(r.A.final.nw, r.A.final.ira * .78 + fv, 1e-6, 'A NW = IRA x 0.78 + taxable');
  near(r.C.final.tax, fv, 1e-6, 'C taxable = same P stream as A');
  let ci = 150000; const gI = Math.pow(1.07, 1 / 12); for (let m = 1; m <= 240; m++) { ci *= gI; if (m <= 60) ci -= P / .66; }
  near(r.C.final.ira, ci, 1e-6, 'C IRA closed form');
  ok(r.A.rows.length === 21 && r.A.rows[0].year === 0, '21 yearly rows (0..20)');
  near(r.B.rows[0].nw, 150000 * .78 - 30000, 1e-9, 'B year-0 NW = IRA after tax - loan');
}
// same out-of-pocket: every path receives exactly P per month for n months from income (A, C: into taxable; B: into the loan)
{ const o = IWL.prep({ ...DEF, taxRet: 0, drag: 0, iraRet: 0, loanRate: 0 }); const A = IWL.simulate(o, 'A'), C = IWL.simulate(o, 'C');
  near(A.final.tax, 30000, 1e-6, '0% everything: A taxable = 60 x P = cost'); near(C.final.tax, 30000, 1e-6, '0% everything: C taxable = cost'); }

// ---------- 2. sanity (a): equal rates, no drag, no penalty, lump = marginal = retirement -> A = B = C ----------
for (const [lr, t, H, yrs, fees] of [[.07, .22, 20, 5, 0], [.085, .24, 20, 5, 0], [.05, .32, 30, 10, 0], [.07, .22, 10, 10, 0], [.12, 0, 15, 3, 0], [0, .22, 20, 5, 0]]) {
  const R = Math.pow(1 + lr / 12, 12) - 1;   // the return that exactly matches the loan's effective rate
  const r = run({ loanRate: lr, iraRet: R, taxRet: R, drag: 0, noPen: true, fedRate: t, stateRate: 0, hiBracket: false, retRate: t, horizon: H, loanYrs: yrs, fees });
  near(r.A.final.nw, r.B.final.nw, 1e-4, `tie A = B (APR ${lr}, t ${t}, H ${H}, ${yrs}y, fees ${fees})`);
  near(r.C.final.nw, r.B.final.nw, 1e-4, `tie C = B (APR ${lr}, t ${t}, H ${H})`);
  if (lr > 0) near(r.be.r, lr, 1e-6, `breakeven = loan rate under the tie (${lr})`);
}
{ const lr = .12, R = Math.pow(1 + lr / 12, 12) - 1, r = run({ loanRate: lr, iraRet: R, taxRet: R, drag: 0, noPen: true, fedRate: .22, retRate: .22, horizon: 15, loanYrs: 3, fees: 2000 });
  near(r.A.final.nw - r.B.final.nw, 2000 * Math.pow(1 + R, 15), 1e-4, 'tie with financed fees: A - B = fees compounded to the horizon (fees are a pure loan cost)'); }
{ const r = run({ loanRate: .07, iraRet: .07, taxRet: .07, drag: 0, noPen: true, retRate: .24 });   // nominal 7% APR vs 7% effective: within 0.3% of NW
  ok(Math.abs(r.A.final.nw - r.B.final.nw) / r.B.final.nw < 0.003, `A ~ B with 7% APR vs 7% return (gap ${(r.A.final.nw - r.B.final.nw).toFixed(2)})`); }
// with a free loan and equal rates the IRA tax rates also matter: lump = retirement but marginal differs only affects C
{ const r = run({ noPen: true, hiBracket: true, lumpRate: .22, retRate: .22, fedRate: .24, loanRate: .07, iraRet: .0722900808, taxRet: .0722900808, drag: 0 });
  near(r.A.final.nw, r.B.final.nw, 1e-4, 'A = B when lump = retirement rate even if marginal differs'); ok(r.C.final.nw < r.B.final.nw, 'C behind B when marginal (24%) > retirement (22%)'); }

// ---------- 3. sanity (b) and (c) ----------
{ let prev = -Infinity; for (let R = 0; R <= .12 + 1e-9; R += .01) { const g = gapBA({ iraRet: R }); ok(g > prev, `(b) B - A rises with IRA return (taxable fixed) at ${R.toFixed(2)}: ${g.toFixed(0)}`); prev = g; } }
{ let prev = -Infinity; for (let R = 0; R <= .12 + 1e-9; R += .01) { const g = gapBA({ iraRet: R, taxRet: R }); ok(g > prev, `(b') B - A rises with IRA and taxable return together at ${R.toFixed(2)}`); prev = g; } }
{ let prev = -Infinity; for (const pr of [0, .05, .10, .15, .20, .25]) { const g = gapBA({ penaltyRate: pr }); ok(g > prev, `(c) B - A rises with the penalty at ${pr}: ${g.toFixed(0)}`); prev = g; } }
ok(gapBA({}) > gapBA({ noPen: true }), '(c) penalty on > override'); ok(gapBA({ age: 50 }) > gapBA({ age: 60 }), '(c) age 50 > age 60');
{ let prev = -Infinity; for (const lr of [.32, .28, .24]) { const g = gapBA({ hiBracket: true, lumpRate: lr }); ok(g < prev || prev === -Infinity, 'B - A falls as lump rate falls'); prev = g; } }

// ---------- 4. breakeven, decomposition, penalty by age, fees, deduction ----------
for (const o of [{}, { age: 62 }, { hiBracket: true, lumpRate: .32 }, { deduct: true }, { fees: 1500, loanYrs: 10 }, { iraRet: .04, taxRet: .04 }]) {
  const r = run(o);
  if (!r.be.bound) { near(IWL.gapAt({ ...DEF, ...o }, r.be.r), 0, 0.05, `breakeven solves A = B ${JSON.stringify(o)}`);
    ok(IWL.gapAt({ ...DEF, ...o }, r.be.r - .001) < 0 && IWL.gapAt({ ...DEF, ...o }, r.be.r + .001) > 0, 'A - B increasing through the breakeven'); }
  const d = r.decomp; near(d.penalty + d.taxRate + d.rest, r.B.final.nw - r.A.final.nw, 1e-6, 'decomposition adds up ' + JSON.stringify(o));
  const sorted = ['A', 'B', 'C'].map(k => r[k].final.nw).sort((a, b) => b - a); near(r.diff, sorted[0] - sorted[1], 1e-9, 'diff = winner - runner-up');
}
{ const r = run({ age: 62 }); near(r.A.gross0, 30000 / .76, 1e-9, 'age 62: no penalty on A'); near(r.C.penPaid, 0, 1e-9, 'age 62: no penalty on C'); near(r.decomp.penalty, 0, 1e-9, 'age 62: penalty piece = 0'); }
{ const r = run({ age: 57 }), P = r.payment;   // loan years at ages 57, 58, 59 penalized; 60, 61 not
  near(r.C.dist, 36 * P / .66 + 24 * P / .76, 1e-6, 'age 57: penalty stops after 59.5 (3 of 5 years)'); near(r.C.penPaid, 36 * P / .66 * .1, 1e-6, 'age 57 penalty amount');
  near(r.C.distByYear[2], 12 * P / .66, 1e-6, 'age 57 year 3 penalized'); near(r.C.distByYear[3], 12 * P / .76, 1e-6, 'age 57 year 4 not penalized'); }
{ const r = run({ age: 59.5 }); near(r.A.gross0, 30000 / .76, 1e-9, 'age exactly 59.5: no penalty'); }
{ const r = run({ age: 59 }); near(r.A.gross0, 30000 / .66, 1e-9, 'age 59: penalty'); }
{ const r = run({ fees: 1500 }), i = .085 / 12; near(r.payment, 31500 * i / (1 - Math.pow(1 + i, -60)), 1e-9, 'fees financed into P');
  near(r.A.gross0, 30000 / .66, 1e-9, 'fees do not change A gross'); ok(r.A.final.nw > run({}).A.final.nw, 'fees raise P, so A invests more'); }
{ const r = run({ deduct: true }), r0 = run({}); near(r.B.saved, r0.B.interest * .24, 1e-6, 'deduction saving = interest x 24%');
  near(r.A.final.nw, r0.A.final.nw, 1e-9, 'deduction does not affect A'); ok(r.B.final.nw > r0.B.final.nw && r.C.final.nw > r0.C.final.nw, 'deduction helps B and C');
  ok(r.be.r > r0.be.r, 'deduction raises the breakeven'); }
{ const r = run({ deduct: true, stateRate: .05 }), r0 = run({ stateRate: .05 }); near(r.B.saved, r0.B.interest * .29, 1e-6, 'deduction at federal + state'); }
{ const r = run({ horizon: 5 }); ok(r.B.rows.length === 6 && Math.abs(r.B.final.loan) < 1e-6, 'horizon = loan term works'); }
{ const r = run({ hiBracket: false, lumpRate: .40 }); near(r.A.gross0, 30000 / .66, 1e-9, 'lump rate ignored when the box is off'); }

// ---------- 5. report cases vs independent Python ----------
const CASES = { 1: {}, 2: { age: 62 }, 3: { loanRate: .12 }, 4: { hiBracket: true, lumpRate: .32 }, 5: { deduct: true }, 6: { fees: 1500, age: 57, stateRate: .05, horizon: 10, loanYrs: 7, deduct: true } };
const pyFile = path.join(__dirname, 'iwl-crosscheck.json');
if (fs.existsSync(pyFile)) {
  const PY = JSON.parse(fs.readFileSync(pyFile, 'utf8'));   // written by tools/iwl-crosscheck.py (independent implementation from the written spec)
  for (const c of PY) { const id = parseInt(c.name, 10), r = run(CASES[id]);
    for (const k of ['A', 'B', 'C']) { near(r[k].final.nw, c.finalNW[k], 0.01, `PY case ${id} NW ${k}`); near(r[k].final.ira, c.finalIRA[k], 0.01, `PY case ${id} IRA ${k}`); near(r[k].final.tax, c.finalTaxable[k], 0.01, `PY case ${id} taxable ${k}`); }
    near(r.A.gross0, c.G, 0.005, `PY case ${id} G`); near(r.payment, c.P, 0.005, `PY case ${id} P`); near(r.totalInterest, c.totalLoanInterestB, 0.01, `PY case ${id} interest`);
    near(r.C.dist, c.totalGrossDistributionsC, 0.01, `PY case ${id} C dist`); near(r.C.penPaid, c.totalPenaltyC, 0.01, `PY case ${id} C penalty`); near(r.be.r, c.breakevenRate, 1e-6, `PY case ${id} breakeven`);
    ok(r.winner === c.winner, `PY case ${id} winner`); near(r.diff, c.diffWinnerMinusRunnerUp, 0.01, `PY case ${id} diff`);
    if (c.yearEndNW) for (const k of ['A', 'B', 'C']) r[k].rows.forEach((x, y) => near(x.nw, c.yearEndNW[k][y], 0.01, `PY series case ${id} ${k} yr ${y}`)); }
} else { ok(false, 'tools/iwl-crosscheck.json missing'); }

// ---------- print the report table ----------
console.log('case | A NW | B NW | C NW | winner | diff | A gross | B pmt | B interest | C dist | breakeven');
for (const [id, o] of Object.entries(CASES)) { const r = run(o);
  console.log([id, ...['A', 'B', 'C'].map(k => r[k].final.nw.toFixed(0)), r.winner, r.diff.toFixed(0), r.A.gross0.toFixed(2), r.payment.toFixed(2), r.totalInterest.toFixed(2), r.C.dist.toFixed(2), r.be.bound ? r.be.bound : (r.be.r * 100).toFixed(3) + '%'].join(' | ')); }
console.log(`${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
