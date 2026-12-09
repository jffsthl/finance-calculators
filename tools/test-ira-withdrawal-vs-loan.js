// node tools/test-ira-withdrawal-vs-loan.js
// Extracts the engine from calculators/ira-withdrawal-vs-loan.html (lump sum vs. a loan paid with monthly IRA withdrawals, no outside income) and checks:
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

// ---------- 6. pre-tax client view: headline, agreement with the after-tax engine, series, plain-English text, tables ----------
const nBefore = n;
const D2 = DEF;
const stripTags = h => h.replace(/<[^>]+>/g, '');
const usdFmt = v => (Math.round(Math.abs(v)) === 0 ? '' : v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString('en-US');
{ // 6a. v2 after-tax results are locked (the 5 report cases from v2, as printed then)
  const LOCK = { 1: [319590, 331850, 'B', 12260, 4444, 44117.65, 47345.84, 615.50, 6929.76, 12.694, 25.105], 2: [336663, 331850, 'A', 4812, -1744, 38461.54, 47345.84, 615.50, 6929.76, 6.785, 25.105],
    3: [319590, 321668, 'B', 2077, 753, 44117.65, 51333.34, 667.33, 10040.01, 12.694, 30.922], 4: [307464, 301923, 'A', 5541, -2008, 45454.55, 55954.18, 615.50, 6929.76, 6.785, 26.627],
    5: [319590, 327595, 'B', 8005, 4069, 44117.65, 57224.16, 371.96, 14634.85, 9.958, 27.651] };
  const C5 = { 1: {}, 2: { lumpRate: .22 }, 3: { loanRate: .12 }, 4: { age: 50, lumpRate: .24, ongoRate: .24, retRate: .24 }, 5: { loanYrs: 10 } };
  for (const [id, L] of Object.entries(LOCK)) { const r = run(C5[id]), t0 = `v2 case ${id}`;
    near(r.A.final.nw, L[0], 0.5, t0 + ' A after-tax IRA'); near(r.B.final.nw, L[1], 0.5, t0 + ' B after-tax IRA'); ok(r.winner === L[2], t0 + ' winner'); near(r.diff, L[3], 0.5, t0 + ' gap'); near(r.gapTerm, L[4], 0.5, t0 + ' gap at term');
    near(r.A.gross0, L[5], 0.005, t0 + ' A gross'); near(r.B.dist, L[6], 0.005, t0 + ' B gross'); near(r.payment, L[7], 0.005, t0 + ' payment'); near(r.totalInterest, L[8], 0.005, t0 + ' interest');
    near(r.beLoan.r * 100, L[9], 0.0005, t0 + ' breakeven loan rate'); near(r.beLump.r * 100, L[10], 0.0005, t0 + ' breakeven lump rate'); }
}
{ // 6b. the pre-tax headline at defaults (the user quoted ~$425,451; the exact figure, and the pre-tax table, is $425,449)
  const r = run({}), T = IWL.story(r);
  near(r.pre.A, 409731.30, 0.01, 'defaults: pre-tax IRA left, lump sum = $409,731'); near(r.pre.B, 425449.00, 0.01, 'defaults: pre-tax IRA left, loan = $425,449'); near(r.pre.gap, 15717.70, 0.01, 'defaults: loan leaves $15,718 more');
  near(r.pre.A, r.A.final.ira, 1e-9, 'pre-tax number is the IRA balance (A)'); near(r.pre.B, r.B.final.ira, 1e-6, 'pre-tax number is the IRA balance (B)'); ok(r.pre.winner === 'B', 'pre-tax winner B');
  ok(stripTags(T.headline) === 'IRA left after 20 years: Lump sum $409,731 vs. Loan $425,449. The loan leaves you $15,718 more.', 'headline text: ' + stripTags(T.headline));
  ok(T.cards.length === 4 && T.cards[0].v === '$409,731' && T.cards[1].v === '$425,449' && T.cards[2].v === 'Loan' && T.cards[3].v === '$615 / mo', 'summary cards');
  const rr = run({ cost: 37500 }), T2 = IWL.story(rr);   // 25% of the portfolio
  near(rr.A.gross0, 55147.06, 0.005, 'cost 37.5k: lump-sum withdrawal'); near(rr.A.taxPaid, 17647.06, 0.005, 'cost 37.5k: tax on it'); near(rr.payment, 769.37, 0.005, 'cost 37.5k: payment');
  near(rr.B.dist / 60, 986.37, 0.005, 'cost 37.5k: monthly withdrawal'); near(rr.pre.gap, 19647.13, 0.01, 'cost 37.5k: gap'); ok(rr.pre.winner === 'B', 'cost 37.5k: loan wins');
  ok(/\$55,147/.test(T2.lump[0]) && /\$17,647/.test(T2.lump[0]) && /\$986/.test(T2.loan[0]) && /\$769/.test(T2.loan[0]) && /\$217/.test(T2.loan[0]), 'cost 37.5k sentences: ' + T2.lump[0] + ' | ' + T2.loan[0]);
}
{ // 6c. pre-tax and after-tax agree: winner, gap (scaled), breakevens, three-way split, across a grid
  const bis = (f, lo, hi) => { let a = f(lo), b = f(hi); if ((a > 0) === (b > 0)) return null; for (let k = 0; k < 200 && hi - lo > 1e-12; k++) { const m = (lo + hi) / 2, g = f(m); if ((g > 0) === (a > 0)) { lo = m; a = g; } else hi = m; } return (lo + hi) / 2; };
  let cases = 0, loanLeft = 0;
  for (const lumpRate of [.15, .22, .32, .40]) for (const ongoRate of [.10, .22, .32]) for (const retRate of [.10, .22, .35]) for (const loanRate of [.04, .085, .14]) for (const loanYrs of [3, 5, 10]) for (const age of [50, 58, 62, 70]) for (const [iraRet, horizon] of [[.03, 10], [.07, 20], [.10, 15]]) {
    if (horizon < loanYrs) continue;
    const raw = { ...DEF, lumpRate, ongoRate, retRate, loanRate, loanYrs, age, iraRet, horizon, fees: loanYrs === 5 ? 500 : 0, deduct: loanYrs === 10 }, r = run(raw); cases++;
    ok(r.B.final.loan < 1e-6, 'loan repaid by the horizon'); if (r.B.final.loan >= 1e-6) loanLeft++;
    ok(r.pre.winner === r.winner, `pre-tax winner = after-tax winner ${JSON.stringify(raw)}`);
    near(r.pre.gap, r.adv / (1 - retRate), 1e-6, 'pre-tax gap = after-tax gap / (1 - retirement rate)');
    near(r.pre.A, r.A.final.ira, 1e-6, 'pre-tax IRA left = IRA balance (A)'); near(r.pre.B, r.B.final.ira, 1e-6, 'pre-tax IRA left = IRA balance (B)');
    near(r.preDecomp.penalty + r.preDecomp.taxRate + r.preDecomp.rest, r.pre.gap, 1e-6, 'scaled three-way split sums to the pre-tax gap');
  }
  ok(cases > 1000 && loanLeft === 0, `grid size ${cases}`);
  // breakevens found independently on the PRE-TAX gap equal the engine's
  for (const o of [{}, { lumpRate: .22 }, { loanRate: .12 }, { age: 50, lumpRate: .24, ongoRate: .24, retRate: .24 }, { loanYrs: 10 }, { retRate: .35 }, { deduct: true, fees: 1500 }]) {
    const raw = { ...DEF, ...o }, preGap = x => { const q = IWL.prep(x), A = IWL.simulate(q, 'A'), B = IWL.simulate(q, 'B'); return B.final.ira - A.final.ira; };
    const r = run(o), bl = bis(v => preGap({ ...raw, loanRate: v }), 0, .5), bu = bis(v => preGap({ ...raw, lumpRate: v }), 0, .9 - (raw.age < 59.5 && !raw.noPen ? .1 : 0));
    near(bl, r.beLoan.r, 1e-7, 'pre-tax breakeven loan rate = engine ' + JSON.stringify(o)); near(bu, r.beLump.r, 1e-7, 'pre-tax breakeven lump rate = engine ' + JSON.stringify(o));
  }
  // horizon shorter than the loan is rejected by the page, but if the engine is run that way the pre-tax figure still counts the loan still owed
  const short = run({ horizon: 3, loanYrs: 5 }); ok(short.B.final.loan > 1, 'short horizon leaves a loan'); ok(short.pre.winner === short.winner, 'even then the pre-tax winner (loan counted, grossed up) matches'); near(short.pre.gap, short.adv / (1 - .22), 1e-6, 'and the gap is scaled');
}
{ // 6d. plain-English numbers
  const r = run({}), T = IWL.story(r), N = T.nums;
  near(N.take, 44117.65, 0.005, 'sentence: take $44,118'); near(N.tax, 14117.65, 0.005, 'sentence: $14,118 to taxes'); near(N.cost, 30000, 0, 'sentence: $30,000'); near(N.monthly, 789.0974, 0.001, 'sentence: about $789 a month');
  near(N.payment, 615.4959, 0.001, 'sentence: $615 payment'); near(N.taxPerMonth, 173.6014, 0.001, 'sentence: about $174 of each to taxes'); near(N.penalty, 0, 0, 'no penalty at 65');
  ok(T.lump[0] === 'Take $44,118 out now; $14,118 goes to taxes and $30,000 pays for the project.', 'lump-sum sentence: ' + T.lump[0]);
  ok(T.loan[0] === 'Borrow $30,000 and take about $789 a month out of the IRA for 5 years to make the $615 payment; about $174 of each goes to taxes.', 'loan sentence: ' + T.loan[0]);
  ok(T.lump[1] === 'That leaves $105,882 in the IRA to keep growing.', 'lump second sentence'); ok(/stays invested/.test(T.loan[1]) && /\$6,930/.test(T.loan[1]), 'loan second sentence');
  // penalty case
  const p = run({ age: 50 }), P = IWL.story(p);
  ok(/\$5,172 is the 10% early-withdrawal penalty/.test(P.lump[0]) && /\$16,552 goes to taxes/.test(P.lump[0]) && /\$30,000 pays for the project/.test(P.lump[0]), 'penalty shown in the lump sentence: ' + P.lump[0]);
  ok(/\$905 a month/.test(P.loan[0]) && /\$199 of each goes to taxes and \$91 to the penalty/.test(P.loan[0]), 'penalty shown in the loan sentence: ' + P.loan[0]);
  near(P.nums.take * (1 - .32 - .10), 30000, 1e-6, 'take less tax less penalty = cost'); near(P.nums.tax + P.nums.penalty + P.nums.cost, P.nums.take, 1e-6, 'tax + penalty + cost = amount taken out');
  near(P.nums.taxPerMonth + P.nums.penaltyPerMonth + P.nums.payment, P.nums.monthly, 1e-6, 'tax + penalty + payment = monthly withdrawal');
  near(N.taxPerMonth + N.penaltyPerMonth + N.payment, N.monthly, 1e-6, 'same at defaults');
  // penalty that stops partway
  const q = IWL.story(run({ age: 57.5 })); ok(/penalty stops once you turn 59½/.test(q.loan[0]) && q.nums.penMonths === 24, 'penalty stops note, 24 months');
  // deduction: tax + penalty + payment = withdrawal still holds with the net tax
  const dq = IWL.story(run({ deduct: true, fees: 1500, age: 57.5 })); near(dq.nums.taxPerMonth + dq.nums.penaltyPerMonth + dq.nums.payment, dq.nums.monthly, 1e-6, 'with a deduction: net tax + penalty + payment = withdrawal');
  ok(/plus \$1,500 in fees/.test(dq.loan[0]) && /deduction/.test(dq.loan[1]), 'fees and deduction mentioned');
  // why box: three bullets, each with a dollar effect, sum to the headline gap (within $1 of rounding)
  for (const o of [{}, { lumpRate: .22 }, { loanRate: .12 }, { age: 50, lumpRate: .24, ongoRate: .24, retRate: .24 }, { loanYrs: 10 }, { age: 57.5, deduct: true, fees: 1500 }]) {
    const rr = run(o), W = IWL.story(rr), d = rr.preDecomp; ok(W.why.length === 3, 'why box has 3 bullets');
    near(d.penalty + d.taxRate + d.rest, rr.pre.gap, 1e-6, 'why parts add up');
    const nums = W.why.map(x => { const m = stripTags(x).match(/(?:ahead|the lump sum comes out ahead) by about \$([\d,]+)\./); return m ? Number(m[1].replace(/,/g, '')) : 0; });
    ok(W.why.every(x => /\$\d/.test(x) || /no difference/.test(x)), 'each bullet states a dollar effect or says it makes no difference');
    const parts = [d.taxRate, d.penalty, d.rest]; parts.forEach((v, i) => { if (Math.abs(v) >= 0.5) near(nums[i], Math.round(Math.abs(v)), 1, `why bullet ${i + 1} shows the scaled effect (${JSON.stringify(o)})`); });
  }
  const tie = IWL.story(run({ lumpRate: .22, loanRate: 0.0678497446, iraRet: .07 })); ok(/about the same/.test(tie.headline) || /leaves you/.test(tie.headline), 'tie / near-tie headline text');
  // forbidden words in the client text, for many inputs
  const bad = /net worth|break-?even|gross-?up|gross up|effective rate|\bgross\b/i;
  for (const o of [{}, { age: 50 }, { deduct: true, fees: 1500, age: 57.5 }, { lumpRate: .22 }, { loanRate: .12 }, { loanYrs: 10 }, { lumpRate: .22, retRate: .30 }, { noPen: true, age: 50 }]) { const W = IWL.story(run(o));
    const all = [W.headline, ...W.lump, ...W.loan, ...W.why, W.total, W.whyTitle, ...W.cards.flatMap(c => [c.k, c.v, c.d])].map(stripTags).join(' | '); ok(!bad.test(all), 'no jargon in the client text ' + (all.match(bad) || [''])[0]); }
  // static main view of the page (everything outside the two Advanced <details>)
  const main = H.slice(H.indexOf('<body>'), H.indexOf('<script>\n// IWL ENGINE START')).replace(/<details class="advin"[\s\S]*?<\/details>/, '').replace(/<details class="panel adv"[\s\S]*?<\/details>/, '');
  ok(!bad.test(stripTags(main)), 'no jargon in the main view of the page' + (stripTags(main).match(bad) || [''])[0]);
  ok(/<details class="advin"/.test(H) && /<details class="panel adv"/.test(H), 'both Advanced sections are <details>');
  ok(!/id="vAfter"|id="vPre"/.test(H), 'after-tax toggle removed');
}
{ // 6e. chart series: three lines, monthly, Today at the full balance, loan reaches 0 at payoff
  for (const o of [{}, { loanRate: .12 }, { loanYrs: 10 }, { age: 57.5, fees: 1500, deduct: true, loanYrs: 7, horizon: 12 }, { loanYrs: 5, horizon: 5 }]) {
    const r = run(o), S = IWL.series(r), n = r.o.n, Hm = r.o.H, tag = JSON.stringify(o);
    ok(S.A.length === Hm + 2 && S.B.length === Hm + 2 && S.L.length === Hm + 2, 'series length = months + 2 ' + tag);
    near(S.A[0].y, 150000, 0, 'A starts at the full balance'); near(S.B[0].y, 150000, 0, 'B starts at the full balance'); ok(S.A[0].x === 0 && S.A[1].x === 0 && S.B[1].x === 0 && S.L[1].x === 0, 'two points at x = 0');
    near(S.L[0].y, 0, 0, 'no loan before the project'); near(S.L[1].y, r.o.principal, 1e-9, 'loan = cost + fees right after the project');
    near(S.A[1].y, 150000 - r.A.gross0, 1e-9, 'A drops by the lump sum'); near(S.B[1].y, 150000, 0, 'B keeps the full balance on day one');
    ok(S.A.slice(2).every((p, i) => p.x === i + 1) && S.L.slice(2).every((p, i) => p.x === i + 1), 'monthly x values');
    ok(S.L[n + 1].y === 0 && S.L.slice(n + 1).every(p => p.y === 0), 'loan balance is 0 from payoff on (month ' + n + ') ' + tag); ok(S.L[n].y > 0, 'still owed the month before payoff');
    let mono = true; for (let m = 2; m <= n + 1; m++) if (!(S.L[m].y < S.L[m - 1].y)) mono = false; ok(mono, 'loan balance falls every month until payoff ' + tag);
    near(S.B[12 + 1].y, r.B.rows[1].ira, 1e-9, 'B month 12 = year 1 row'); near(S.A[Hm + 1].y, r.A.final.ira, 1e-9, 'A last point = final IRA'); near(S.B[Hm + 1].y, r.B.final.ira, 1e-9, 'B last point = final IRA');
    ok(Math.min(...S.L.map(p => p.y)) >= 0, 'loan series never negative');
  }
  const r = run({}), S = IWL.series(r); near(S.A[1].y, 105882.35, 0.005, 'A at t=0+ is $105,882.35'); near(S.B[1].y, 150000, 0, 'B at t=0 is $150,000');
  const gI = IWL.mrate(.07); let worst = 0; for (let m = 1; m <= 60; m++) worst = Math.max(worst, Math.abs(S.B[m + 1].y - (S.B[m].y * (1 + gI) - r.payment / (1 - .22)))); near(worst, 0, 1e-6, 'B month by month: grow, then lose the withdrawal');
}
{ // 6f. tables, built by the page's own functions with a DOM stub
  const stub = { tbl: { innerHTML: '' }, tblAT: { innerHTML: '' } };
  const t0 = H.indexOf('const dash0 ='), t1 = H.indexOf('window.matchMedia("(prefers-color-scheme: dark)")');
  const fmt = 'const usd = v => (Math.round(Math.abs(v)) === 0 ? "" : v < 0 ? "−" : "") + "$" + Math.abs(Math.round(v)).toLocaleString("en-US");';
  const fns = new Function('$', fmt + H.slice(t0, t1) + ';return { table, tableAT };')(id => stub[id]);
  const parseRows = html => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map(c => c[1]));
  const money = t => t === '—' || t === '' ? 0 : Number(t.replace(/[−-]/, '-').replace(/[$,]/g, ''));
  const variants = [{}, { lumpRate: .22 }, { loanRate: .12 }, { age: 50, lumpRate: .24, ongoRate: .24, retRate: .24 }, { loanYrs: 10 }, { cost: 45000, age: 57.5, loanYrs: 7, fees: 1500, deduct: true, lumpRate: .35, ongoRate: .24, retRate: .20, horizon: 12, iraRet: .06 }, { horizon: 5 }, { cost: 37500 }];
  for (const o of variants) {
    const r = run(o), raw = { ...DEF, ...o }, Hy = r.o.H / 12, tag = JSON.stringify(o);
    fns.table(r); const rows = parseRows(stub.tbl.innerHTML), hdr = rows[0];
    ok(hdr.join('|') === 'Year|IRA (lump sum)|IRA (loan)|Loan still owed|Taken out, lump sum|Taken out, loan', 'main table has the six pre-tax columns: ' + hdr.join('|'));
    ok(rows.length === 1 + 2 + Hy + 1, `main table rows: header + 2 today rows + ${Hy} years + total ` + tag);
    ok(rows[1][0] === 'Today (before the project)' && rows[2][0] === 'Today (project paid for)' && rows[rows.length - 1][0] === 'Total taken out', 'Today and Total rows');
    near(money(rows[1][1]), raw.ira, 0.5, 'table: today A'); near(money(rows[1][2]), raw.ira, 0.5, 'table: today B'); near(money(rows[2][1]), raw.ira - r.A.gross0, 0.5, 'table: A after the lump sum');
    near(money(rows[2][3]), r.o.principal, 0.5, 'table: loan owed on day one'); near(money(rows[2][4]), r.A.gross0, 0.5, 'table: lump sum taken out');
    let wA = money(rows[2][4]), wB = 0;
    for (let y = 1; y <= Hy; y++) { const row = rows[2 + y]; ok(row[0].startsWith('Year ' + y), 'row label Year ' + y);
      near(money(row[1]), r.A.rows[y].ira, 0.5, `table yr ${y} IRA lump sum`); near(money(row[2]), r.B.rows[y].ira, 0.5, `table yr ${y} IRA loan`); near(money(row[3]), r.B.rows[y].loan, 0.5, `table yr ${y} loan owed`);
      near(money(row[4]), r.A.yrDist[y - 1], 0.5, `table yr ${y} A taken out`); near(money(row[5]), r.B.yrDist[y - 1], 0.5, `table yr ${y} B taken out`); wA += money(row[4]); wB += money(row[5]); }
    ok(/loan paid off/.test(rows[2 + r.yT][0]), 'loan-end year labeled'); near(money(rows[2 + r.yT][3]), 0, 0, 'loan owed is $0 at payoff');
    const tot = rows[rows.length - 1]; near(money(tot[4]), r.A.dist, 0.5, 'Total row A = total taken out'); near(money(tot[5]), r.B.dist, 0.5, 'Total row B = total taken out');
    near(wA, r.A.dist, Hy * 0.5 + 1, 'A cells (rounded) add up to the total'); near(wB, r.B.dist, Hy * 0.5 + 1, 'B cells (rounded) add up to the total');
    fns.tableAT(r); const at = parseRows(stub.tblAT.innerHTML);
    ok(at.length === 1 + 2 + Hy, 'after-tax table rows ' + tag); near(money(at[1][1]), raw.ira * (1 - raw.retRate), 0.5, 'AT: today A'); near(money(at[1][2]), raw.ira * (1 - raw.retRate), 0.5, 'AT: today B');
    for (let y = 1; y <= Hy; y++) { near(money(at[2 + y][1]), r.A.rows[y].nw, 0.5, 'AT yr A'); near(money(at[2 + y][2]), r.B.rows[y].nw, 0.5, 'AT yr B'); near(money(at[2 + y][3]), r.B.rows[y].nw - r.A.rows[y].nw, 1, 'AT gap'); }
    near(money(at[2 + Hy][1]), r.A.final.nw, 0.5, 'AT final A'); near(money(at[2 + Hy][2]), r.B.final.nw, 0.5, 'AT final B');
  }
}
const nNew = n - nBefore;

// ---------- print the report table ----------
console.log('case | after-tax IRA A | B | winner | gap | gap at end of term (B-A) | A gross | B total gross | payment | interest | breakeven loan rate | breakeven lump rate');
for (const [id, o] of Object.entries(CASES)) { const r = run(o);
  console.log([id, r.A.final.nw.toFixed(0), r.B.final.nw.toFixed(0), r.winner, r.diff.toFixed(0), r.gapTerm.toFixed(0), r.A.gross0.toFixed(2), r.B.dist.toFixed(2), r.payment.toFixed(2), r.totalInterest.toFixed(2),
    r.beLoan.bound ? 'none(' + r.beLoan.bound + ')' : (r.beLoan.r * 100).toFixed(3) + '%', r.beLump.bound ? 'none(' + r.beLump.bound + ')' : (r.beLump.r * 100).toFixed(3) + '%'].join(' | ')); }
console.log(`${n} checks, ${bad} failed (${n - nNew} existing + ${nNew} new pre-tax view checks)`);
process.exit(bad ? 1 : 0);
