#!/usr/bin/env python3
"""Independent re-implementation of the #mortgage-vs-invest tax and simulation logic (no code shared with the page).
Tax uses the Rev. Proc. 2025-32 'base amount + rate x excess' table form (the page uses marginal slices), so a transcription slip in either shows up.
Writes mvi-crosscheck.json, which tools/test-mortgage-vs-invest.js compares against the page engine."""
import json, math, sys, os

# Rev. Proc. 2025-32 sec. 4.01 Tables 1 and 3: (over, base tax, rate)
TABLE = {
 'mfj':    [(0,0,.10),(24800,2480,.12),(100800,11600,.22),(211400,35932,.24),(403550,82048,.32),(512450,116896,.35),(768700,206583.50,.37)],
 'single': [(0,0,.10),(12400,1240,.12),(50400,5800,.22),(105700,17966,.24),(201775,41024,.32),(256225,58448,.35),(640600,192979.25,.37)],
}
STD = {'mfj':32200,'single':16100}; AGE = {'mfj':1650,'single':2050}
CG = {'mfj':(98900,613700),'single':(49450,545500)}
NIIT_T = {'mfj':250000,'single':200000}; SEN_T = {'mfj':150000,'single':75000}

def ord_tax(ti, fs):
    row = [r for r in TABLE[fs] if ti > r[0]][-1] if ti > 0 else TABLE[fs][0]
    return row[1] + row[2]*(ti-row[0]) if ti > 0 else 0.0

def marginal(ti, fs):
    return [r for r in TABLE[fs] if ti > r[0]][-1][2] if ti > 0 else .10

def federal(p, qd, contrib, int_ded):
    fs = p['filing']; agi = p['gross'] - contrib + qd
    state = p['state']*agi
    cap = 40400 - 0.30*max(0, agi-505000); cap = 10000 if cap < 10000 else cap
    salt = min(state + p['prop'], cap)
    item = int_ded + salt + p['other']
    n = (2 if fs=='mfj' else 1) if p['senior'] else 0
    std = STD[fs] + n*AGE[fs]
    ded = item if item > std else std
    bonus = max(0, n*6000 - 0.06*max(0, agi-SEN_T[fs])) if n else 0
    ti = max(0, agi-ded-bonus)
    q = min(qd, ti); o = ti - q
    z, f = CG[fs]
    top = o + q
    # stacked: portion of [o, o+q] falling in each zone
    amt0 = max(0, min(top, z) - o) if o < z else 0
    amt15 = max(0, min(top, f) - max(o, z))
    amt20 = max(0, top - max(o, f))
    tax = ord_tax(o, fs) + 0.15*amt15 + 0.20*amt20 + 0.038*min(qd, max(0, agi-NIIT_T[fs]))
    return dict(tax=tax, state=state, itemized=item, std=std, itemize=item>std, ti=ti, ord=o)

def pmt(P, i, n): return P/n if i == 0 else P*i/(1-(1+i)**-n)

def sim(p, path, R):
    i = p['rate']/12; g = (1+R)**(1/12)-1; dy = max(0, min(p['div'], R))
    pi = pmt(p['loan0'], i, p['term']*12); T = pi + p['extra']
    base = federal(p, 0, 0, 0); bm = marginal(base['ti'], p['filing']) + p['state']
    bal = p['bal']; inv = basis = 0.0; yc = 0.0
    lump_loan = min(bal, p['lump']) if path == 'A' else 0
    bal -= lump_loan; inv += p['lump']-lump_loan; basis += p['lump']-lump_loan; yc += p['lump']-lump_loan
    yint = yded = ydiv = 0.0; payoff = None; saved = 0.0; intr_tot = 0.0; first = None
    if bal < 1e-9: bal = 0; payoff = 0
    for m in range(1, p['horizon']*12+1):
        it = bal*i; yint += it; yded += it*(min(1, 750000/bal) if bal > 0 else 0)
        d = inv*dy/12; ydiv += d; basis += d; inv *= 1+g
        pay = min(bal+it, T if path == 'A' else pi); bal += it - pay
        if bal < 1e-9:
            bal = 0
            if payoff is None: payoff = m
        dep = T - pay; inv += dep; basis += dep; yc += dep
        if m % 12 == 0:
            qd = ydiv if p['acct'] == 'taxable' else 0
            C = yc if (p['acct'] == 'deferred' and p['tddeduct']) else 0
            idd = yded if p['usededuction'] else 0
            full = federal(p, qd, C, idd); noi = federal(p, qd, C, 0)
            sv = noi['tax'] - full['tax']; net = (base['tax']-full['tax']) - (full['state']-base['state'])
            inv += net; basis += net; saved += sv; intr_tot += yint
            if first is None: first = dict(interest=yint, save=sv, itemize=full['itemize'], itemized=full['itemized'], std=full['std'])
            lastq, lastidd = qd, idd
            yint = yded = ydiv = yc = 0.0
    # liquidation at horizon
    if p['acct'] == 'roth': liq = 0
    elif p['acct'] == 'deferred': liq = inv*bm
    else:
        gain = max(0, inv-basis)
        liq = federal(p, lastq+gain, 0, lastidd)['tax'] - federal(p, lastq, 0, lastidd)['tax'] + p['state']*gain
    hv = p['home']*(1+p['hg'])**p['horizon']
    return dict(nw=hv-bal+inv-liq, inv=inv, basis=basis, liq=liq, bal=bal, payoff=payoff, saved=saved, interest=intr_tot, first=first)

def breakeven(p):
    f = lambda R: sim(p,'A',R)['nw'] - sim(p,'B',R)['nw']
    lo, hi = 0.0, 0.40
    if f(lo) <= 0: return lo
    if f(hi) > 0: return hi
    while hi-lo > 1e-11:
        mid = (lo+hi)/2
        if f(mid) > 0: lo = mid
        else: hi = mid
    return (lo+hi)/2

DEF = dict(loan0=400000,bal=320000,rate=.065,term=30,paid=6,gross=250000,filing='mfj',senior=False,state=0.0,prop=9000,other=5000,
           extra=1000,lump=0,ret=.07,div=.015,acct='taxable',tddeduct=True,home=500000,hg=.035,horizon=24,usededuction=True)
out = {'returns': [], 'liq': [], 'sims': []}
# (3a) itemize-vs-standard: a spread of one-year returns
for name, kw, qd, C, idd in [
    ('default B yr1 interest 20,510.62', {}, 84.07485116108782, 0, 20510.615091618813),
    ('default A yr1 interest 20,146.58', {}, 0, 0, 20146.580875764575),
    ('standard wins: small interest', dict(prop=3000, other=0), 0, 0, 8000),
    ('single, 65+, income 90k', dict(filing='single', senior=True, gross=90000, prop=6000, other=4000), 0, 0, 12000),
    ('MFJ both 65+, 250k: senior bonus phase-out', dict(senior=True), 0, 0, 20000),
    ('state 5%, income 600k: SALT phase-down + NIIT + LTCG 20%', dict(gross=600000, state=.05), 30000, 0, 20000),
    ('single 300k with qualified dividends 15k (0/15/20 stack + NIIT)', dict(filing='single', gross=300000, prop=9000, other=5000), 15000, 0, 18000),
    ('tax-deferred deduction 40k', dict(), 0, 40000, 15000)]:
    p = dict(DEF, **kw); r = federal(p, qd, C, idd)
    out['returns'].append(dict(name=name, p=p, qd=qd, contrib=C, int_ded=idd, **r))
# (3b) liquidation tax of a taxable account
for name, kw, inv, basis, qd, idd in [
    ('default: 400k balance, 250k basis', {}, 400000, 250000, 6000, 0),
    ('single 300k: 900k balance, 300k basis, 5% state', dict(filing='single', gross=300000, state=.05), 900000, 300000, 12000, 18000),
    ('low income 0% LTCG zone', dict(gross=60000, prop=3000, other=0), 80000, 40000, 0, 0)]:
    p = dict(DEF, **kw); gain = max(0, inv-basis)
    liq = federal(p, qd+gain, 0, idd)['tax'] - federal(p, qd, 0, idd)['tax'] + p['state']*gain
    out['liq'].append(dict(name=name, p=p, inv=inv, basis=basis, qd=qd, int_ded=idd, liq=liq))
# (4) full simulations
for name, kw in [('default taxable', {}), ('default deferred', dict(acct='deferred')), ('default roth', dict(acct='roth')),
                 ('single 65+ state 5% lump 50k roth', dict(filing='single', senior=True, state=.05, lump=50000, acct='roth', gross=180000)),
                 ('high income taxable horizon 15', dict(gross=500000, horizon=15, ret=.08)),
                 ('lump exceeds balance', dict(lump=400000)),
                 ('no deduction taxable', dict(usededuction=False))]:
    p = dict(DEF, **kw); a = sim(p,'A',p['ret']); b = sim(p,'B',p['ret'])
    out['sims'].append(dict(name=name, p=p, gap=a['nw']-b['nw'], nwA=a['nw'], nwB=b['nw'], payoffA=a['payoff'], payoffB=b['payoff'], savedA=a['saved'], savedB=b['saved'],
                            interestA=a['interest'], interestB=b['interest'], liqA=a['liq'], liqB=b['liq'], breakeven=breakeven(p)))
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mvi-crosscheck.json'), 'w'), indent=1)
print('wrote', len(out['returns']), 'returns,', len(out['liq']), 'liquidations,', len(out['sims']), 'sims')
