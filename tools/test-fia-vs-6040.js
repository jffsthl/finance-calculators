// Runs the engine embedded in calculators/fia-vs-6040.html on calculators/data/fia-vs-6040.json and checks it against
// every number in the tables of sections 12-14 of /workspace/fia-bt/results.md (plus the section 8 withdrawal table and
// the key numbers quoted in the text), compared as printed strings at the printed precision.
const fs = require("fs"), path = require("path");
const H = fs.readFileSync(path.join(__dirname, "../calculators/fia-vs-6040.html"), "utf8");
const FX = new Function(H.slice(H.indexOf("// ENGINE START"), H.indexOf("// ENGINE END")) + ";return FX;")();
const D = JSON.parse(fs.readFileSync(path.join(__dirname, "../calculators/data/fia-vs-6040.json")));
const MD = fs.readFileSync(process.env.FIA_RESULTS || "/workspace/fia-bt/results.md", "utf8");
let n = 0, bad = 0; const fails = [];
const norm = s => String(s).replace(/\*\*/g, "").replace(/−/g, "-").replace(/–/g, "-").trim();
function chk(got, exp, tag) { n++; if (norm(got) !== norm(exp)) { bad++; fails.push(`${tag}: page ${norm(got)} vs results.md ${norm(exp)}`); } }
// ---------- markdown helpers
function section(no) { const a = MD.indexOf(`\n## ${no}.`); const b = MD.indexOf("\n## ", a + 5); return MD.slice(a, b < 0 ? undefined : b); }
function sub(sec, h) { const a = sec.indexOf(h); if (a < 0) throw new Error("missing " + h); const b = sec.indexOf("\n### ", a + 5); return sec.slice(a, b < 0 ? undefined : b); }
function tables(txt) {
  const out = []; let cur = null;
  for (const l of txt.split("\n")) {
    if (l.startsWith("|")) { const cells = l.slice(1, -1).split("|").map(c => c.trim()); if (!cur) cur = { head: cells, rows: [] }; else if (!/^-+$/.test(cells[0].replace(/:/g, ""))) cur.rows.push(cells); }
    else if (cur) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur); return out;
}
// ---------- formatting identical to the Python writers
const f2 = x => (x * 100).toFixed(2), f1 = x => (x * 100).toFixed(1), r2 = x => x.toFixed(2);
const sp2 = x => (x >= 0 ? "+" : "") + (x * 100).toFixed(2);
const capS = x => x === Infinity ? "uncapped" : f1(x) + "%";
const kS = x => { const v = (x / 1000).toFixed(0); return (+v < 0 || Object.is(+v, -0) && x < 0 ? "-" : "") + Math.abs(+v).toLocaleString("en-US") + "k"; };
// Section 12's tables were written from CSVs saved at fixed decimals (followup.py: %.5f for the compact and rolling tables,
// %.4f for the cap tables), so those values are rounded the same way before printing.
const q = (x, dp) => x === Infinity || x == null ? x : Number(x.toFixed(dp));
const qm = (m, dp) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === "number" && !/Yr$/.test(k) ? q(v, dp) : v]));
const qr = (r, dp) => ({ ...r, median: q(r.median, dp), min: q(r.min, dp), max: q(r.max, dp) });
// ---------- engine set-up
const MI = ym => FX.mIdx(D, ym), END = D.n_months - 1;
const S86 = MI("1985-12"), S95 = MI("1994-12"), S72 = MI("1971-12");
const flat = c => FX.caps(D, { mode: "flat", cap: c });
const corp = (sp, off) => FX.caps(D, { mode: "corp", spread: sp, offset: off });
const cal = FX.impliedSpread(D.calib.y, D.calib.r, D.calib.vxn, D.q, 0.09), SP = cal.spread;
const C9 = flat(0.09), C150 = corp(0.015), C100 = corp(0.010), CCAL = corp(SP), C1Y = D.cap_in.cap_1y_ref.slice();
const PF = { A: [.6, 0, 0, .4], B: [.5, .1, .4, 0], N: [.5, .1, 0, .4], M2: [.5, .1, .2, .2], M6: [.6, 0, .2, .2] };
const sim = (w, s, caps, idx = "ndx") => FX.simulate(D, w, s, END, idx, caps);
const met = r => FX.metrics(D, r);
const mixW = (s, target, key = "Vol") => FX.solveMix(D, s, END, target, key);
const mix = (ws, s) => sim([ws, 0, 0, 1 - ws], s, null);
const roll = (x, y, k) => FX.rolling(D, x, y, k);
function compact(tag, row, m, withSortino = true, with2008 = false) {
  // row: [label, CAGR, Vol, MaxDD, Sharpe, (Sortino), Worst, 2022, 2000-02, (2008)]
  let i = 1; chk(f2(m.CAGR), row[i++], tag + " CAGR"); chk(f2(m.Vol), row[i++], tag + " Vol"); chk(f2(m.MaxDD), row[i++], tag + " MaxDD"); chk(r2(m.Sharpe), row[i++], tag + " Sharpe");
  if (withSortino) chk(r2(m.Sortino), row[i++], tag + " Sortino");
  chk(`${f2(m.WorstCY)} (${m.WorstCYYr})`, row[i++], tag + " WorstCY"); chk(f2(m.CY2022), row[i++], tag + " 2022"); chk(f2(m.Cum2000_02), row[i++], tag + " 2000-02");
  if (with2008) chk(f2(m.CY2008), row[i++], tag + " 2008");
}
function rollRow(tag, row, r, off = 3) { chk(String(r.n), row[off], tag + " n"); chk((r.win * 100).toFixed(1), row[off + 1], tag + " win"); chk(f2(r.median), row[off + 2], tag + " med"); chk(f2(r.min), row[off + 3], tag + " min"); chk(f2(r.max), row[off + 4], tag + " max"); }
const yrs = (a, b) => { const o = []; for (let y = a; y <= b; y++) o.push(y); return o; };
const ci = y => y - D.cap_years_from;
const avg = a => a.reduce((t, x) => t + x, 0) / a.length;
const finAvg = a => avg(a.filter(x => x !== Infinity));
const corpY = y => FX.corpYield(D, ci(y), D.offset);
const srcS = y => D.cap_in.ice[ci(y)] != null ? "ICE BofA A EY" : `Baa-${D.offset.toFixed(2)}`;

// ================= SECTION 12 =================
{
  const sec = section(12), T = tables(sub(sec, "### 12.1")), B9 = sim(PF.B, S86, C9), mB9 = met(B9);
  const wv = mixW(S86, mB9.Vol), wd = mixW(S86, mB9.MaxDD, "MaxDD");
  const runs = { "A 60/40": sim(PF.A, S86, C9), "B 9% cap": B9, [`Vol-matched mix (${(wv * 100).toFixed(1)}/${(100 - wv * 100).toFixed(1)})`]: mix(wv, S86),
    [`DD-matched mix (${(wd * 100).toFixed(1)}/${(100 - wd * 100).toFixed(1)})`]: mix(wd, S86), "50/40/10": sim(PF.N, S86, C9),
    "B options cap (1y budget)": sim(PF.B, S86, C1Y), "B corporate-yield options cap (1.5% spread)": sim(PF.B, S86, C150), "B corporate-yield options cap (1.0% spread)": sim(PF.B, S86, C100) };
  const t = T[0]; chk(t.rows.length, 8, "12.1 rows");
  for (const row of t.rows) { if (!runs[row[0]]) { bad++; n++; fails.push("12.1 unknown row " + row[0]); continue; } compact("12.1 " + row[0], row, qm(met(runs[row[0]]), 5)); }
  // prose: solved weights and targets
  const p = sub(sec, "### 12.1");
  chk((mB9.Vol * 100).toFixed(3), p.match(/monthly volatility ([\d.]+)%/)[1], "12.1 vol target");
  chk(f2(wv), p.match(/→ \*\*([\d.]+)% S&P \/ ([\d.]+)% Agg\*\*. \*\*DD/)[1], "12.1 vm stock"); chk(f2(1 - wv), p.match(/→ \*\*([\d.]+)% S&P \/ ([\d.]+)% Agg\*\*. \*\*DD/)[2], "12.1 vm agg");
  chk(f2(mB9.MaxDD), p.match(/max drawdown ([−\-\d.]+)%/)[1], "12.1 dd target");
  const dm = p.match(/max drawdown [−\-\d.]+% → \*\*([\d.]+)% S&P \/ ([\d.]+)% Agg/); chk(f2(wd), dm[1], "12.1 dd stock"); chk(f2(1 - wd), dm[2], "12.1 dd agg");
  for (const k in runs) { const a = met(runs[k]).MaxDDAt; chk(`${a[0]}-${a[1]}`, "2009-2", "12.1 trough " + k); }
  // 12.2 offset, eras, per-year caps
  const s2 = sub(sec, "### 12.2");
  const om = s2.match(/mean Baa − ICE A = \*\*([\d.]+) pp\*\* \(median ([\d.]+), range ([\d.]+)–([\d.]+)/), os = D.offset_stats;
  chk(os.mean.toFixed(2), om[1], "offset mean"); chk(os.median.toFixed(2), om[2], "offset median"); chk(os.lo.toFixed(2), om[3], "offset lo"); chk(os.hi.toFixed(2), om[4], "offset hi");
  chk(String(os.n), s2.match(/Overlap Dec 2023 – Nov 2026 \((\d+) months\)/)[1], "overlap n");
  const T2 = tables(s2); const era = T2[0], yr = T2[1];
  for (const row of era.rows) {
    const [a, b] = row[0].split("-").map(Number), Y = yrs(a, b), tag = "12.2 era " + row[0];
    chk(f2(avg(Y.map(corpY))), row[1], tag + " yield"); chk(f2(avg(Y.map(y => D.cap_in.y1[ci(y)]))), row[2], tag + " y1");
    chk(f2(finAvg(Y.map(y => C150[ci(y)]))), row[3], tag + " c150"); chk(f2(finAvg(Y.map(y => C100[ci(y)]))), row[4], tag + " c100"); chk(f2(avg(Y.map(y => C1Y[ci(y)]))), row[5], tag + " c1y");
    chk(Y.map(y => [C150, C100, C1Y].map(C => C[ci(y)] === 0)).reduce((t, z) => t.map((v, i) => v + z[i]), [0, 0, 0]).join(" / "), row[6], tag + " zeros");
  }
  for (const row of yr.rows) {
    const y = +row[0], tag = "12.2 yr " + y; chk(f2(corpY(y)), row[1], tag + " yield"); chk(srcS(y), row[2], tag + " src"); chk(f2(D.cap_in.y1[ci(y)]), row[3], tag + " y1");
    chk(capS(q(C150[ci(y)], 4)), row[4], tag + " c150"); chk(capS(q(C100[ci(y)], 4)), row[5], tag + " c100"); chk(capS(C1Y[ci(y)]), row[6], tag + " c1y");
  }
  const z1y = yrs(1986, 2026).filter(y => C1Y[ci(y)] === 0); chk(String(z1y.length), s2.match(/The 1y budget gave (\d+) zero-cap years/)[1], "12.2 1y zero count");
  const cr = c => FX.credits(D, "ndx", c, 1986, 2025), avgCr = c => avg(cr(c).map(x => x.credit));
  chk(f1(FX.credits(D, "ndx", C150, 1986, 1986)[0].credit) .replace(/(\.\d)$/, "$1"), "6.9", "1986 credit 1dp");
  chk(f2(FX.credits(D, "ndx", C150, 1986, 1986)[0].credit), s2.match(/the 1986 credit is the NDX price return, ([\d.]+)%/)[1], "1986 credit");
  const ch = s2.match(/Average FIA credit 1986–2025: ([\d.]+)% \(flat 9%\), ([\d.]+)% \(1y budget\), ([\d.]+)% \(corp 1.5%\), ([\d.]+)% \(corp 1.0%\)/);
  [C9, C1Y, C150, C100].forEach((c, i) => chk(f2(avgCr(c)), ch[i + 1], "12.2 avg credit " + i));
  const offRun = met(sim(PF.B, S86, corp(0.015, 1.00)));
  const om2 = s2.match(/gives B CAGR ([\d.]+)% \(vs ([\d.]+)%\), Sharpe (\d\.\d\d)/); chk(f2(offRun.CAGR), om2[1], "offset 1.00 CAGR"); chk(r2(offRun.Sharpe), om2[3], "offset 1.00 Sharpe");
  // 12.3 rolling
  const VM = mix(wv, S86), REF = { "Vol-matched mix": VM, "A: 60/40": runs["A 60/40"], "50/40/10": runs["50/40/10"] };
  const BV = { "B: 9% cap": B9, "B: corp-yield options cap": runs["B corporate-yield options cap (1.5% spread)"], "B: 1y options cap": runs["B options cap (1y budget)"] };
  for (const row of tables(sub(sec, "### 12.3"))[0].rows) rollRow("12.3 " + row.slice(0, 3).join(" "), row, qr(roll(BV[row[0]], REF[row[1]], parseInt(row[2])), 5));
}
// ================= SECTION 13 =================
{
  const sec = section(13), s1 = sub(sec, "### 13.1"), inp = tables(s1)[0].rows, g = k => inp.find(r => r[0].includes(k))[1];
  chk(f2(D.calib.y), g("A-corp yield").match(/\*\*([\d.]+)%/)[1], "13.1 y"); chk(r2(D.calib.vxn * 100), g("VXN").match(/\*\*([\d.]+)/)[1], "13.1 vxn");
  chk(f2(D.calib.r), g("Risk-free").match(/\*\*([\d.]+)%/)[1], "13.1 r"); chk(f2(D.q), g("Dividend").match(/([\d.]+)%/)[1], "13.1 q");
  const cm = g("call-spread cost").match(/([\d.]+)% of notional \(ATM call ([\d.]+)%/); chk(f2(cal.cost), cm[1], "13.1 cost"); chk(f2(cal.atm), cm[2], "13.1 atm");
  chk(f2(SP), g("Implied insurer spread").match(/\*\*([\d.]+)%/)[1], "13.1 spread");
  chk(f2(FX.solveCap(D.calib.y - SP, D.calib.r, D.q, D.calib.vxn)), "9.00", "13.1 cap at calibration");
  const sn = D.calib.snap, sv = FX.impliedSpread(sn.y, sn.r, sn.vxn, D.q, 0.09); chk(f2(sv.spread), s1.match(/implies a similar ([\d.]+)% spread/)[1], "13.1 Dec 3 spread");
  // 13.2
  const s2 = sub(sec, "### 13.2"), T = tables(s2);
  const A = sim(PF.A, S86, C9), B9 = sim(PF.B, S86, C9), wv = mixW(S86, met(B9).Vol), VM = mix(wv, S86), N = sim(PF.N, S86, C9), BC = sim(PF.B, S86, CCAL);
  const R1 = { "A 60/40": A, "B 9% cap": B9, [`Vol-matched mix (${f2(wv)}/${f2(1 - wv)})`]: VM, "50/40/10": N, "B calibrated corporate-yield cap": BC };
  for (const row of T[0].rows) { if (!R1[row[0]]) { n++; bad++; fails.push("13.2 unknown row " + row[0]); continue; } compact("13.2 " + row[0], row, met(R1[row[0]])); }
  const REF = { "Vol-matched mix": VM, "A: 60/40": A, "50/40/10": N }, BV = { "B: calibrated cap": BC, "B: 9% cap": B9 };
  for (const row of T[1].rows) rollRow("13.2 " + row.slice(0, 3).join(" "), row, roll(BV[row[0]], REF[row[1]], parseInt(row[2])));
  const eraChk = (tag, row) => { const [a, b] = row[0].split("-").map(Number), Y = yrs(a, b), c = Y.map(y => CCAL[ci(y)]);
    chk(f2(avg(Y.map(corpY))), row[1], tag + " yield"); chk(f2(avg(Y.map(y => D.cap_in.y1[ci(y)]))), row[2], tag + " y1"); chk(f2(finAvg(c)), row[3], tag + " cap");
    chk(String(c.filter(x => x === Infinity).length), row[4], tag + " uncapped"); chk(String(c.filter(x => x === 0).length), row[5], tag + " zero"); chk(String(Y.length), row[6], tag + " n"); };
  for (const row of T[2].rows) eraChk("13.2 era " + row[0], row);
  for (const row of T[3].rows) { const y = +row[0], i = ci(y), tag = "13.2 yr " + y;
    chk(f2(corpY(y)), row[1], tag + " yield"); chk(srcS(y), row[2], tag + " src"); chk(f2(D.cap_in.y1[i]), row[3], tag + " y1"); chk(f1(D.cap_in.vol[i]), row[4], tag + " vol");
    chk(f2(Math.max(0, corpY(y) - SP)), row[5], tag + " budget"); chk(capS(CCAL[i]), row[6], tag + " cal"); chk(capS(C150[i]), row[7], tag + " c150"); chk(capS(C1Y[i]), row[8], tag + " c1y"); }
  const crs = FX.credits(D, "ndx", CCAL, 1986, 2025);
  const cs = s2.match(/Average FIA credit 1986–2025: \*\*([\d.]+)%\*\* \(hit the cap in ([\d.]+)% of years; credited 0 in ([\d.]+)%\)/);
  chk(f2(avg(crs.map(x => x.credit))), cs[1], "13.2 avg credit"); chk(f1(crs.filter(x => x.idx >= x.cap).length / crs.length), cs[2], "13.2 hit"); chk(f1(crs.filter(x => x.credit <= 1e-12).length / crs.length), cs[3], "13.2 zero");
  chk(f2(CCAL[ci(2021)]), s2.match(/2021 \(cap ([\d.]+)%\)/)[1], "13.2 2021 cap"); chk(f2(CCAL[ci(2022)]), s2.match(/2022 \(([\d.]+)%\)/)[1], "13.2 2022 cap");
  chk(f2(Math.max(0, corpY(1986) - SP)), s2.match(/budget ([\d.]+)% > the ATM call/)[1], "13.2 1986 budget");
  // 13.3 (1995)
  const s3 = sub(sec, "### 13.3"), T3 = tables(s3);
  const A5 = sim(PF.A, S95, C9), B95 = sim(PF.B, S95, C9), BC5 = sim(PF.B, S95, CCAL), N5 = sim(PF.N, S95, C9);
  const wc = mixW(S95, met(BC5).Vol), w9 = mixW(S95, met(B95).Vol), VMc = mix(wc, S95), VM9 = mix(w9, S95);
  chk((met(BC5).Vol * 100).toFixed(3), s3.match(/calibrated cap \(([\d.]+)%\)/)[1], "13.3 vol target"); chk(f2(wc), s3.match(/→ \*\*([\d.]+)% S&P/)[1], "13.3 wc");
  chk((met(B95).Vol * 100).toFixed(3), s3.match(/flat 9% cap \(vol ([\d.]+)%\)/)[1], "13.3 vol9"); chk(`${f2(w9)} / ${f2(1 - w9)}`, s3.match(/same mix, ([\d.]+ \/ [\d.]+)\./)[1], "13.3 w9");
  const R3 = { "A 60/40": A5, "B 9% cap": B95, [`Vol-matched mix (${f2(wc)}/${f2(1 - wc)})`]: VMc, "50/40/10": N5, "B calibrated corporate-yield cap": BC5 };
  for (const row of T3[0].rows) { if (!R3[row[0]]) { n++; bad++; fails.push("13.3 unknown row " + row[0]); continue; } compact("13.3 " + row[0], row, met(R3[row[0]])); }
  const REF3 = { "Vol-matched mix (vs B cal)": VMc, "Vol-matched mix (vs B 9%)": VM9, "A: 60/40": A5, "50/40/10": N5, "B: 9% cap": B95 }, BV3 = { "B: calibrated cap": BC5, "B: 9% cap": B95 };
  for (const row of T3[1].rows) rollRow("13.3 " + row.slice(0, 3).join(" "), row, roll(BV3[row[0]], REF3[row[1]], parseInt(row[2])));
  for (const row of T3[2].rows) eraChk("13.3 era " + row[0], row);
  const c5 = crs.filter(x => x.year >= 1995), cs5 = s3.match(/Average FIA credit 1995–2025: \*\*([\d.]+)%\*\* \(hit the cap in ([\d.]+)% of years; credited 0 in ([\d.]+)%\)\. Average calibrated cap 1995–2025 is ([\d.]+)%/);
  chk(f2(avg(c5.map(x => x.credit))), cs5[1], "13.3 avg credit"); chk(f1(c5.filter(x => x.idx >= x.cap).length / c5.length), cs5[2], "13.3 hit"); chk(f1(c5.filter(x => x.credit <= 1e-12).length / c5.length), cs5[3], "13.3 zero");
  chk(f2(finAvg(yrs(1995, 2025).map(y => CCAL[ci(y)]))), cs5[4], "13.3 avg cap");
}
// ================= SECTION 14 =================
const NAME = { "A 60/40": "A", "50/10/40 no-FIA": "N", "B 50/10/40 FIA": "B", "50/10/20/20": "M2", "60/20/20": "M6" };
const capOf = c => c === "9% cap" ? C9 : c === "calibrated cap" ? CCAL : C9;
{
  const sec = section(14);
  for (const [h, S] of [["### 14.1", S86], ["### 14.2", S95]]) {
    const T = tables(sub(sec, h)), A = sim(PF.A, S, C9);
    for (const row of T[0].rows) { const r = sim(PF[NAME[row[0]]], S, capOf(row[1])); const m = met(r);
      const rr = [row[0], ...row.slice(2)]; compact(`${h} ${row[0]} ${row[1]}`, rr, m, false, true); }
    for (const row of T[1].rows) {
      const tag = `${h} roll ${row[0]} ${row[1]}`, r = sim(PF[NAME[row[0]]], S, capOf(row[1])), wv = mixW(S, met(r).Vol), V = mix(wv, S);
      chk(`${f2(wv)}/${f2(1 - wv)}`, row[2], tag + " vm");
      const xs = [roll(r, A, 10), roll(r, A, 20), roll(r, V, 10), roll(r, V, 20)];
      xs.forEach((x, i) => { chk((x.win * 100).toFixed(1), row[3 + 2 * i], tag + " win" + i); chk(sp2(x.median), row[4 + 2 * i], tag + " med" + i); });
    }
  }
  const s3 = sub(sec, "### 14.3"), T = tables(s3);
  for (const row of T[0].rows) { const y = +row[0], i = ci(y), tag = "14.3 pre86 " + y;
    chk(f2(corpY(y)), row[1], tag + " yield"); chk(f2(D.cap_in.y1[i]), row[2], tag + " y1"); chk(f1(D.cap_in.vol[i]), row[3], tag + " vol"); chk(f2(Math.max(0, corpY(y) - SP)), row[4], tag + " budget"); chk(capS(CCAL[i]), row[5], tag + " cap"); }
  const unc = yrs(1972, 2026).filter(y => CCAL[ci(y)] === Infinity); chk(unc.join(","), "1977,1982,1983,1984,1985,1986", "14.3 uncapped years");
  chk(String(yrs(1972, 2026).filter(y => CCAL[ci(y)] === 0).length), "0", "14.3 zero-cap years");
  for (const row of T[1].rows) { const tag = `14.3 wd ${row[0]} ${row[1]}`, x = FX.withdraw(D, PF[NAME[row[0]]], "ixic", capOf(row[1]), 1972, 1996);
    chk(`${x.failures}`, row[2], tag + " fail"); chk(x.failedStarts.join(",") || "—", row[3], tag + " starts"); chk(`${kS(x.worstEnd)} (${x.worstEndStart})`, row[4], tag + " worst end");
    chk(`${kS(x.worstLow)} (${x.worstLowStart})`, row[5], tag + " worst low"); chk(kS(x.medianEnd), row[6], tag + " median"); chk(String(x.n), "25", tag + " n"); }
}
// ================= SECTION 8 (withdrawal paths) =================
{
  const T = tables(section(8))[0];
  for (const row of T.rows) {
    const long = row[0].startsWith("Long"), idx = long ? "ixic" : "ndx", from = long ? 1972 : 1986, bh = row[1] !== "annual";
    const caps = row[2] === "options" ? C1Y : flat(+row[2].slice(4) / 100), tag = "8 " + row.slice(0, 3).join(" ");
    const a = FX.withdraw(D, PF.A, idx, caps, from, 1996), b = FX.withdraw(D, PF.B, idx, caps, from, 1996, 1e6, 0.04, bh);
    // section 8 summarised a CSV rounded to whole dollars
    const rd = v => Math.round(v), med = v => FX.median(v.map(rd));
    chk(`${a.n} (${from}–1996)`, row[3], tag + " windows");
    const vals = [med(a.windows.map(w => w.end)), med(b.windows.map(w => w.end)), Math.min(...a.windows.map(w => rd(w.end))), Math.min(...b.windows.map(w => rd(w.end))),
      Math.min(...a.windows.map(w => rd(w.low))), Math.min(...b.windows.map(w => rd(w.low)))];
    vals.forEach((v, i) => chk(kS(v), row[4 + i], tag + " col" + i));
    chk(String(b.failures), row[10], tag + " depl");
    chk((b.windows.filter((w, i) => rd(w.end) > rd(a.windows[i].end)).length / b.n * 100).toFixed(0) + "%", row[11], tag + " B>A");
  }
}
// ================= page defaults (headline view) =================
{
  const r = sim(PF.B, S86, C9), m = met(r);
  chk(f2(m.CAGR), "8.85", "default CAGR");
}
if (fails.length) console.log(fails.slice(0, 40).join("\n"));
console.log(`checks ${n} mismatches ${bad}`);
process.exit(bad ? 1 : 0);
