# python3 tools/iwl-crosscheck.py -> tools/iwl-crosscheck.json   (v2: lump sum vs. loan paid from the IRA; no outside income)
# Independent implementation of the model, written by Claude Code from a plain-text spec (not from the page code).
# tools/test-ira-withdrawal-vs-loan.js checks the page engine against its output.
import json

DEF = dict(X=30000, I=150000, age=65, noPen=False, lump=0.32, ongo=0.22, ret=0.22,
           loanRate=0.085, years=5, fees=0, deduct=False, iraRet=0.07, H=20)
PEN = 0.10


def pen_at(p, a):
    return PEN if (not p["noPen"] and a < 59.5) else 0.0


def sim(p):
    X, I, H = p["X"], p["I"], p["H"]
    g = (1 + p["iraRet"]) ** (1 / 12)
    n = p["years"] * 12
    # Scenario A
    pa = pen_at(p, p["age"])
    G = X / (1 - p["lump"] - pa)
    ira = I - G
    nwA = [ira * (1 - p["ret"])]
    for m in range(1, H * 12 + 1):
        ira *= g
        if m % 12 == 0:
            nwA.append(ira * (1 - p["ret"]))
    finA = ira
    # Scenario B
    L = X + p["fees"]
    i = p["loanRate"] / 12
    P = L / n if i == 0 else L * i / (1 - (1 + i) ** -n)
    bal = L
    ira = I
    nwB = [ira * (1 - p["ret"]) - bal]
    tg = tp = ti = ts = 0.0
    for m in range(1, H * 12 + 1):
        ira *= g
        it = pay = 0.0
        if m <= n:
            it = bal * i
            pay = min(P, bal + it)
            bal = bal + it - pay
        sv = it * p["ongo"] if p["deduct"] else 0.0
        pn = pen_at(p, p["age"] + (m - 1) / 12)
        d = max(0.0, (pay - sv) / (1 - p["ongo"] - pn))
        ira -= d
        tg += d
        tp += d * pn
        ti += it
        ts += sv
        if m % 12 == 0:
            nwB.append(ira * (1 - p["ret"]) - bal)
    adv = nwB[-1] - nwA[-1]
    return dict(nwA=nwA, nwB=nwB, finA=finA, finB=ira, adv=adv, G=G, tg=tg, P=P,
                ti=ti, penA=G * pa, penB=tp, sv=ts,
                gap=nwB[p["years"]] - nwA[p["years"]])


def bisect(f, lo, hi):
    flo, fhi = f(lo), f(hi)
    if (flo > 0) == (fhi > 0):
        return None
    for _ in range(200):
        if hi - lo < 1e-12:
            break
        mid = (lo + hi) / 2
        fm = f(mid)
        if (fm > 0) == (flo > 0):
            lo, flo = mid, fm
        else:
            hi = mid
    return (lo + hi) / 2


CASES = [
    ("defaults", {}),
    ("lump=0.22", dict(lump=0.22)),
    ("loanRate=0.12", dict(loanRate=0.12)),
    ("age50 24% rates", dict(age=50, lump=0.24, ongo=0.24, ret=0.24)),
    ("years=10", dict(years=10)),
    ("X=45000 age57.5 deduct", dict(X=45000, age=57.5, years=7, fees=1500, deduct=True,
                                    lump=0.35, ongo=0.24, ret=0.20, H=12, iraRet=0.06)),
    ("noPen age50 ret=0.25", dict(noPen=True, age=50, ret=0.25)),
]

out = []
for k, (name, ov) in enumerate(CASES, 1):
    p = dict(DEF)
    p.update(ov)
    r = sim(p)
    adv = r["adv"]
    bl = bisect(lambda x: sim(dict(p, loanRate=x))["adv"], 0.0, 0.5)
    bu = bisect(lambda x: sim(dict(p, lump=x))["adv"], 0.0, 0.90 - pen_at(p, p["age"]))
    out.append(dict(
        id=k, name=name,
        afterTaxIRA=dict(A=r["nwA"][-1], B=r["nwB"][-1]),
        finalIRA=dict(A=r["finA"], B=r["finB"]),
        adv=adv, winner="B" if adv > 0 else "A", diff=abs(adv), gapAtTerm=r["gap"],
        G=r["G"], totalGrossB=r["tg"], P=r["P"], totalInterest=r["ti"],
        penaltyA=r["penA"], penaltyB=r["penB"], savedB=r["sv"],
        breakevenLoanRate=bl, breakevenLumpRate=bu,
        yearEndNW=dict(A=r["nwA"], B=r["nwB"])))

import os
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "iwl-crosscheck.json"), "w") as f:
    json.dump(out, f, indent=2)

print("wrote", len(out), "cases")
print("%2s %3s %10s %10s %9s %8s %8s" % ("id", "win", "NW_A", "NW_B", "diff", "beLoan", "beLump"))
fmt = lambda v: "null" if v is None else "%.4f" % v
for o in out:
    print("%2d %3s %10.0f %10.0f %9.0f %8s %8s" % (
        o["id"], o["winner"], o["afterTaxIRA"]["A"], o["afterTaxIRA"]["B"], o["diff"],
        fmt(o["breakevenLoanRate"]), fmt(o["breakevenLumpRate"])))
