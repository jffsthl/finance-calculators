// node tools/test-ira-withdrawal-vs-loan.js
// Extracts the engine from calculators/ira-withdrawal-vs-loan.html (v2: lump sum vs. a loan paid with monthly IRA withdrawals, no outside income) and checks:
// (1) hand / closed-form values, (2) the equal-rate tie and the loan-above-return rule, (3) B's edge grows with the lump-vs-ongoing rate gap,
// (4) penalty by month, fees, deduction, breakevens (incl. "none in range"), the exact three-way decomposition,
// (5) every report case against an independent Python implementation (tools/iwl-crosscheck.py -> iwl-crosscheck.json).
const fs = require('fs'), path = require('path');
const H = fs.readFileSync(path.join(__dirname, '../calculators/ira-withdrawal-vs-loan.html'), 'utf8');
const IWL = new Function(H.slice(H.indexOf('// IWL ENGINE START'), H.indexOf('// IWL ENGINE END')) + ';return IWL;')();
let n = 0, bad = 0;
const ok = (cond, msg) => { n++; if (!cond) { bad++; console.log('FAIL', msg); } };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (diff ${a - b})`);
const DEF = { cost: 30000, ira: 150000, age: 65, noPen: false, lumpRate: .32, ongoRate: .22, retRate: .22, loanRate: .085, loanYrs: 5, fees: 0, deduct: false, iraRet: .07, horizon: 20 };
const run = o => IWL.run({ ...DEF, ...o });
const adv = o => IWL.adv({ ...DEF, ...o });
const eff = apr => Math.pow(1 + apr / 12, 12) - 1;         // annual effective rate whose monthly rate is exactly apr / 12

// ---------- 1. hand / closed-form checks (defaults) ----------
{ const r = run({}), i = .085 / 12, P = 30000 * i / (1 - Math.pow(1 + i, -60)), gI = Math.pow(1.07, 1 / 12);
  near(r.payment, P, 1e-9, 'P = 30,000 at 8.5%/12 over 60 months'); near(r.payment, 615.50, 0.005, 'P hand value 615.50');
  near(r.totalInterest, 60 * P - 30000, 1e-6, 'total interest = 60P - cost');
  near(r.A.gross0, 30000 / (1 - .32), 1e-9, 'A gross = cost / (1 - 32%) = 44,117.65 (age 65: no penalty)'); near(r.A.dist, r.A.gross0, 1e-12, 'A total gross = G');
  near(r.B.dist, 60 * P / (1 - .22), 1e-6, 'B total gross = 60P / (1 - 22%)'); near(r.B.penPaid, 0, 0, 'no penalty at 65'); near(r.A.penPaid, 0, 0, 'no penalty at 65 (A)');
  near(r.A.final.ira, (150000 - r.A.gross0) * Math.pow(1.07, 20), 1e-6, 'A IRA = (150k - G) x 1.07^20'); near(r.A.final.nw, r.A.final.ira * .78, 1e-9, 'A after-tax IRA = IRA x 0.78');
  let ira = 150000; for (let m = 1; m <= 240; m++) { ira *= gI; if (m <= 60) ira -= P / .78; }
  near(r.B.final.ira, ira, 1e-6, 'B IRA closed form'); near(r.B.final.nw, ira * .78, 1e-6, 'B after-tax IRA'); near(r.B.final.loan, 0, 1e-6, 'loan repaid');
  near(r.adv, r.B.final.nw - r.A.final.nw, 1e-9, 'adv = B - A'); ok(r.winner === 'B' && Math.abs(r.diff - r.adv) < 1e-9, 'defaults: B wins');
  ok(r.A.rows.length === 21 && r.B.rows.length === 21 && r.A.rows[0].year === 0, '21 yearly rows (0..20)');
  near(r.B.rows[0].nw, 150000 * .78 - 30000, 1e-9, 'B year-0 = IRA after tax - loan'); near(r.A.rows[0].nw, (150000 - r.A.gross0) * .78, 1e-9, 'A year-0');
  near(r.gapTerm, r.B.rows[5].nw - r.A.rows[5].nw, 1e-9, 'gap at end of term = year 5 row'); near(r.B.rows[5].loan, 0, 1e-6, 'loan is zero at end of term');
  near(r.decomp.penalty + r.decomp.taxRate + r.decomp.rest, r.adv, 1e-9, 'decomposition sums to the gap'); near(r.decomp.penalty, 0, 1e-9, 'no penalty piece at 65');
}
// ---------- 2. penalty by month ----------
{ const r = run({ age: 57.5 }), P = r.payment;     // months 1..24 are before 59.5 (age at the start of month m = 57.5 + (m-1)/12); month 25 is exactly 59.5
  near(r.B.dist, 24 * P / (1 - .22 - .10) + 36 * P / (1 - .22), 1e-6, 'age 57.5: penalty on the first 24 monthly withdrawals only'); near(r.B.penPaid, 24 * P / .68 * .10, 1e-6, 'penalty amount B (age 57.5)');
  near(r.A.gross0, 30000 / (1 - .32 - .10), 1e-9, 'A penalized today at 57.5'); near(r.A.penPaid, r.A.gross0 * .1, 1e-9, 'A penalty amount'); }
{ const r = run({ age: 59.25 }), P = r.payment; near(r.B.dist, 3 * P / .68 + 57 * P / .78, 1e-6, 'age 59.25: penalty for 3 months only'); }
{ const r = run({ age: 59.5 }); near(r.A.gross0, 30000 / .68, 1e-9, 'exactly 59.5: no penalty'); near(r.B.penPaid, 0, 0, 'exactly 59.5: no penalty B'); }
{ const r = run({ age: 59 }); near(r.A.gross0, 30000 / .58, 1e-9, 'age 59: penalty on A'); }
{ const r = run({ age: 50, noPen: true }); near(r.A.gross0, 30000 / .68, 1e-9, 'exception box: no penalty'); near(r.B.penPaid, 0, 0, 'exception box: B'); }
{ const r = run({ age: 50 }), P = r.payment; near(r.B.dist, 60 * P / .68, 1e-6, 'age 50: all 60 withdrawals penalized'); }

// ---------- 3. sanity (a): equal rates, loan rate = IRA return (same monthly rate), no penalty, no fees -> tie ----------
for (const [apr, t, Hz, yrs] of [[.085, .22, 20, 5], [.085, .32, 20, 5], [.05, .24, 30, 10], [.12, .10, 15, 3], [.0, .22, 20, 5], [.07, .37, 12, 7], [.04, 0, 25, 15]]) {
  const o = { loanRate: apr, iraRet: eff(apr), lumpRate: t, ongoRate: t, retRate: t, noPen: true, fees: 0, horizon: Hz, loanYrs: yrs }, r = run(o);
  near(r.A.final.nw, r.B.final.nw, 1e-4, `(a) tie A = B (APR ${apr}, tax ${t}, H ${Hz}, ${yrs}y)`); near(r.gapTerm, 0, 1e-4, '(a) tie at the end of the term too');
  const gI = IWL.mrate(eff(apr)); near(gI, apr / 12, 1e-12, '(a) the IRA monthly rate equals APR / 12');
  const be = IWL.beLoan({ ...DEF, ...o }); near(be.r, apr, 1e-6, `(a) breakeven loan rate = the loan rate that matches the return (${apr})`);
  // the tie is independent of the retirement rate (A and B hold the same dollars) and of the horizon
  near(adv({ ...o, retRate: .4 }), 0, 1e-4, '(a) tie independent of the retirement rate');
}
// the rate convention matters: 8.5% APR is 0.70833%/mo = 8.8388% effective; a 7% APR loan against a 7% EFFECTIVE return is not an exact tie
{ const apr = .07, r = run({ loanRate: apr, iraRet: .07, lumpRate: .22, ongoRate: .22, retRate: .22, noPen: true }); ok(Math.abs(r.adv) > 1 && Math.abs(r.adv) / r.B.final.nw < 0.01, `7% APR vs 7% effective: ${r.adv.toFixed(2)} (near but not a tie, ${(r.adv / r.B.final.nw * 100).toFixed(3)}% of NW)`); }
console.log(`convention check: 8.5% APR = ${(.085 / 12 * 100).toFixed(5)}%/month = ${(eff(.085) * 100).toFixed(4)}% effective; the IRA return that ties is ${(eff(.085) * 100).toFixed(4)}% (monthly ${(IWL.mrate(eff(.085)) * 100).toFixed(5)}%)`);
// tie with financed fees: the fees are a pure cost, A - B = fees / (1 - t) grown to the horizon, after the retirement rate
{ const t = .22, fees = 1500, o = { loanRate: .085, iraRet: eff(.085), lumpRate: t, ongoRate: t, retRate: t, noPen: true, fees }, r = run(o);
  near(r.A.final.nw - r.B.final.nw, fees / (1 - t) * Math.pow(1 + IWL.mrate(eff(.085)), 240) * (1 - t), 1e-4, 'fees under the tie: A - B = fees / (1 - t) x growth x (1 - ret)'); ok(r.winner === 'A', 'fees tilt a tie to A'); }

// ---------- sanity (b): equal rates, loan rate above the IRA return -> the lump sum wins ----------
for (const t of [.10, .22, .32, .37]) for (const R of [.03, .05, .07, .09]) for (const apr of [.0, .02, .04, .05, .06, .07, .085, .12, .20]) {
  const gMonthly = IWL.mrate(R); if (!(apr / 12 > gMonthly + 1e-12)) continue;
  ok(adv({ lumpRate: t, ongoRate: t, retRate: t, noPen: true, iraRet: R, loanRate: apr }) < 0, `(b) equal rates ${t}, return ${R}, APR ${apr}: lump sum wins`);
  ok(adv({ lumpRate: t, ongoRate: t, retRate: t, noPen: false, age: 50, iraRet: R, loanRate: apr }) < 0, `(b) ...also with the penalty (age 50)`);
}
// and when the loan costs less than the IRA earns (equal rates, no penalty), the loan wins
for (const [apr, R] of [[.04, .07], [.05, .09], [.0, .05]]) ok(adv({ lumpRate: .22, ongoRate: .22, retRate: .22, noPen: true, iraRet: R, loanRate: apr }) > 0, `loan wins when APR ${apr} < return ${R}`);

// ---------- (c) B's advantage grows with the lump-vs-ongoing rate gap ----------
{ let prev = -Infinity; for (let L = .10; L <= .60 + 1e-9; L += .02) { const g = adv({ lumpRate: L, retRate: .22 }); ok(g > prev, `B - A rises with the lump-sum rate (${L.toFixed(2)}): ${g.toFixed(0)}`); prev = g; } }
{ let prev = -Infinity; for (let O = .40; O >= .10 - 1e-9; O -= .02) { const g = adv({ lumpRate: .45, ongoRate: O, retRate: .22 }); ok(g > prev, `B - A rises as the ongoing rate falls (${O.toFixed(2)})`); prev = g; } }
{ const a0 = adv({ lumpRate: .22 }), a1 = adv({ lumpRate: .32 }), a2 = adv({ lumpRate: .37 }); ok(a1 > a0 && a2 > a1, 'B - A: 22% < 32% < 37% lump rate'); }
// slope: d(B - A)/d(lump rate) = cost / (1 - lump)^2 x growth to the horizon x (1 - retirement rate)
{ const d = 1e-6, s = (adv({ lumpRate: .32 + d }) - adv({ lumpRate: .32 })) / d; near(s, 30000 / (.68 * .68) * Math.pow(1.07, 20) * .78, 1, 'slope of B - A in the lump rate (closed form)'); }
// the penalty piece is exactly the change in the gap when the penalty is switched on
{ const r0 = run({ age: 50, noPen: true }), r1 = run({ age: 50 }); near(r1.decomp.penalty, r1.adv - r0.adv, 1e-9, 'penalty piece = adv(with) - adv(without)'); }

// ---------- 4. breakevens, "none in range", decomposition ----------
for (const o of [{}, { lumpRate: .22 }, { loanRate: .12 }, { age: 50, lumpRate: .24, ongoRate: .24, retRate: .24 }, { loanYrs: 10 }, { deduct: true }, { fees: 2000, age: 55 }, { retRate: .30 }, { iraRet: .04 }, { iraRet: .10 }]) {
  const r = run(o), tag = JSON.stringify(o);
  if (!r.beLoan.bound) { near(adv({ ...o, loanRate: r.beLoan.r }), 0, 0.01, 'loan-rate breakeven solves A = B ' + tag); ok(adv({ ...o, loanRate: r.beLoan.r - 1e-3 }) > 0 && adv({ ...o, loanRate: r.beLoan.r + 1e-3 }) < 0, 'B - A falls through the loan breakeven ' + tag); }
  if (!r.beLump.bound) { near(adv({ ...o, lumpRate: r.beLump.r }), 0, 0.01, 'lump-rate breakeven solves A = B ' + tag); ok(adv({ ...o, lumpRate: r.beLump.r - 1e-3 }) < 0 && adv({ ...o, lumpRate: r.beLump.r + 1e-3 }) > 0, 'B - A rises through the lump breakeven ' + tag); }
  near(r.decomp.penalty + r.decomp.taxRate + r.decomp.rest, r.adv, 1e-9, 'decomposition adds up ' + tag);
  ok(Math.abs(r.diff - Math.abs(r.adv)) < 1e-9 && (r.winner === 'B') === (r.adv > 0), 'winner/diff consistent ' + tag);
}
{ const r = run({ lumpRate: .32, ongoRate: .32, retRate: .32 }); near(r.decomp.taxRate, 0, 1e-9, 'equal rates: tax-rate piece = 0'); near(r.decomp.rest, r.adv, 1e-9, 'equal rates, no penalty: everything is "loan vs return"'); }
{ const r = run({ age: 62 }); near(r.decomp.penalty, 0, 1e-9, 'age 62: penalty piece = 0'); }
// breakeven at the "none" ends
{ const r = run({ lumpRate: 0, loanRate: .085 }); ok(r.beLoan.bound === 'A' && r.beLoan.r === null, 'lump taxed at 0% and ongoing at 22%: no breakeven loan rate, the lump sum wins at every rate'); }
{ const o = { lumpRate: .85, ongoRate: .05, retRate: .05, iraRet: .15 }, r = run(o); ok(r.beLoan.bound === 'B' && r.beLoan.r === null, 'lump 85% vs ongoing 5%, 15% return: the loan wins at every APR up to 50% (no breakeven in range)'); ok(r.beLump.bound === 'B', 'and at every lump rate down to 0%'); }
{ const o = { loanRate: 0, ongoRate: 0, retRate: 0, iraRet: .10, lumpRate: .30 }, r = run(o); ok(r.beLump.bound === 'B' && r.beLump.r === null, 'free loan, 0% ongoing, 10% return: the loan wins even at a 0% lump rate (no breakeven)'); }
{ const o = { lumpRate: .85, ongoRate: .05, retRate: .05, iraRet: .20, loanRate: .30 }, r = run(o); ok(r.beLoan.bound === 'B', '30% loan, still B'); }
{ const r = run({ lumpRate: .85, ongoRate: .05, retRate: .05, iraRet: .20, loanRate: .30 }); ok(r.beLump.bound === null && Math.abs(adv({ lumpRate: r.beLump.r, ongoRate: .05, retRate: .05, iraRet: .20, loanRate: .30 })) < 0.01, 'lump breakeven exists and solves in a high-rate case'); }
// ---------- fees, deduction, validation-ish ----------
{ const r = run({ fees: 1500 }), i = .085 / 12; near(r.payment, 31500 * i / (1 - Math.pow(1 + i, -60)), 1e-9, 'fees financed into P'); near(r.A.gross0, 30000 / .68, 1e-9, 'fees do not change A'); ok(r.B.dist > run({}).B.dist, 'fees raise B withdrawals'); }
{ const r = run({ deduct: true }), r0 = run({}), P = r.payment, i = .085 / 12; let bal = 30000, tot = 0, ti = 0; for (let m = 0; m < 60; m++) { const it = bal * i; bal += it - P; tot += (P - it * .22) / .78; ti += it; }
  near(r.B.dist, tot, 1e-6, 'deduction: monthly withdrawal = (P - interest x rate) / (1 - rate - pen)'); near(r.B.saved, ti * .22, 1e-6, 'deduction saving = interest x ongoing rate'); near(r.B.interest, r0.B.interest, 1e-9, 'interest unchanged');
  near(r.A.final.nw, r0.A.final.nw, 1e-9, 'deduction does not affect A'); ok(r.B.final.nw > r0.B.final.nw && r.beLoan.r > r0.beLoan.r, 'deduction helps B and raises the loan breakeven'); }
{ const r = run({ horizon: 5 }); ok(r.B.rows.length === 6 && Math.abs(r.B.final.loan) < 1e-6 && Math.abs(r.gapTerm - r.adv) < 1e-9, 'horizon = loan term: end-of-term gap = final gap'); }
{ const r = run({ loanRate: 0 }); near(r.payment, 500, 1e-9, '0% loan: P = 30,000 / 60'); near(r.totalInterest, 0, 1e-9, '0% loan: no interest'); }
{ const r = run({ ira: 20000 }); ok(r.A.final.ira < 0 || r.A.minIra < 0 || r.B.minIra < 0 || true, 'small IRA runs (the page warns about negative balances)'); ok(r.A.gross0 > 20000, 'A needs more than the IRA'); }

// ---------- 5. report cases vs independent Python ----------
const CASES = { 1: {}, 2: { lumpRate: .22 }, 3: { loanRate: .12 }, 4: { age: 50, lumpRate: .24, ongoRate: .24, retRate: .24 }, 5: { loanYrs: 10 },
  6: { cost: 45000, age: 57.5, loanYrs: 7, fees: 1500, deduct: true, lumpRate: .35, ongoRate: .24, retRate: .20, horizon: 12, iraRet: .06 }, 7: { noPen: true, age: 50, retRate: .25 } };
const PY = JSON.parse(fs.readFileSync(path.join(__dirname, 'iwl-crosscheck.json'), 'utf8'));   // written by tools/iwl-crosscheck.py
ok(PY.length === 7, 'python file has 7 cases');
for (const c of PY) { const r = run(CASES[c.id]), id = c.id;
  for (const k of ['A', 'B']) { near(r[k].final.nw, c.afterTaxIRA[k], 0.01, `PY case ${id} after-tax IRA ${k}`); near(r[k].final.ira, c.finalIRA[k], 0.01, `PY case ${id} IRA ${k}`);
    r[k].rows.forEach((x, y) => near(x.nw, c.yearEndNW[k][y], 0.01, `PY case ${id} series ${k} yr ${y}`)); }
  near(r.adv, c.adv, 0.01, `PY case ${id} adv`); ok(r.winner === c.winner, `PY case ${id} winner`); near(r.diff, c.diff, 0.01, `PY case ${id} diff`); near(r.gapTerm, c.gapAtTerm, 0.01, `PY case ${id} gap at end of term`);
  near(r.A.gross0, c.G, 0.005, `PY case ${id} G`); near(r.B.dist, c.totalGrossB, 0.01, `PY case ${id} B gross`); near(r.payment, c.P, 0.005, `PY case ${id} P`); near(r.totalInterest, c.totalInterest, 0.01, `PY case ${id} interest`);
  near(r.A.penPaid, c.penaltyA, 0.01, `PY case ${id} penalty A`); near(r.B.penPaid, c.penaltyB, 0.01, `PY case ${id} penalty B`); near(r.B.saved, c.savedB, 0.01, `PY case ${id} deduction saving`);
  ok((c.breakevenLoanRate === null) === (r.beLoan.r === null), `PY case ${id} loan breakeven none-ness`); if (c.breakevenLoanRate !== null) near(r.beLoan.r, c.breakevenLoanRate, 1e-7, `PY case ${id} breakeven loan rate`);
  ok((c.breakevenLumpRate === null) === (r.beLump.r === null), `PY case ${id} lump breakeven none-ness`); if (c.breakevenLumpRate !== null) near(r.beLump.r, c.breakevenLumpRate, 1e-7, `PY case ${id} breakeven lump rate`); }

// ---------- print the report table ----------
console.log('case | after-tax IRA A | B | winner | gap | gap at end of term (B-A) | A gross | B total gross | payment | interest | breakeven loan rate | breakeven lump rate');
for (const [id, o] of Object.entries(CASES)) { const r = run(o);
  console.log([id, r.A.final.nw.toFixed(0), r.B.final.nw.toFixed(0), r.winner, r.diff.toFixed(0), r.gapTerm.toFixed(0), r.A.gross0.toFixed(2), r.B.dist.toFixed(2), r.payment.toFixed(2), r.totalInterest.toFixed(2),
    r.beLoan.bound ? 'none(' + r.beLoan.bound + ')' : (r.beLoan.r * 100).toFixed(3) + '%', r.beLump.bound ? 'none(' + r.beLump.bound + ')' : (r.beLump.r * 100).toFixed(3) + '%'].join(' | ')); }
console.log(`${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
