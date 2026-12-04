"""Build calculators/data/fia-vs-6040.json for the #fia-vs-6040 page.

Reads the research backtest in /workspace/fia-bt (series.pkl from data.py, caps_by_year.csv from caps.py,
FRED BAA and ICE BofA A effective yield from raw/, the Nov-2026 calibration inputs from section13.py)
and exports, at full precision:
  * monthly returns Jan 1972 - Nov 2026 for S&P 500 TR, Bloomberg US Agg (spliced proxy) and 3m T-bills,
    and CPI (linearly interpolated over the missing Oct 2025 print), all month-end;
  * December closes of the Nasdaq-100 (from 1985) and Nasdaq Composite (from 1971) price indices;
  * per crediting year 1972-2026 the option-budget inputs set at the prior Dec 31: 1y Treasury, vol
    (VXN from 2002, trailing 1y realized NDX 1987-2001, realized Composite before), Moody's Baa (Dec avg)
    and the ICE BofA A effective yield (last Dec obs, where FRED has it), plus the 1y-Treasury-budget caps
    from caps_by_year.csv (used only by the test to reproduce sections 8 and 12);
  * the Baa - ICE A offset calibrated on the overlap, and the Nov-30-2026 calibration inputs.
The page reruns the research engine on these numbers in the browser. Nothing is fetched live.
"""
import json, os, hashlib
import numpy as np, pandas as pd
BT = '/workspace/fia-bt/'
OUT = os.path.join(os.path.dirname(__file__), '..', 'calculators', 'data', 'fia-vs-6040.json')
S = pd.read_pickle(BT + 'series.pkl')
C = pd.read_csv(BT + 'caps_by_year.csv', index_col=0)
P = lambda s: pd.Period(s, 'M')
def fred(s):
    d = pd.read_csv(BT + 'raw/' + s + '.csv'); d.columns = ['date', 'v']
    d['v'] = pd.to_numeric(d['v'], errors='coerce'); d.index = pd.to_datetime(d['date']); return d['v'].dropna()
ice = fred('BAMLC0A3CAEY'); baa = fred('BAA')
M = lambda s: s.groupby(s.index.to_period('M')).mean()
ov = pd.concat([M(ice), M(baa)], axis=1, keys=['ice', 'baa']).dropna()
offset = float((ov.baa - ov.ice).mean())
months = pd.period_range(P('1971-12'), P('2026-11'), freq='M')
cpi = S['cpi'].interpolate()
f = lambda x: None if pd.isna(x) else float(x)
ret = {k: [f(S.at[m, k]) for m in months[1:]] for k in ['sp500tr', 'bond', 'tbill']}
for k, v in ret.items(): assert all(x is not None for x in v), k
dec = {k: [f(S.at[P(f'{y}-12'), k]) for y in range(1971, 2026)] for k in ['ndx', 'ixic']}
years = list(range(1972, 2027)); ice_m = M(ice)
cap_in = dict(y1=[], vol=[], vol_src=[], baa=[], ice=[], cap_1y_ref=[])
for yr in years:
    m = P(f'{yr-1}-12')
    cap_in['y1'].append(float(C.loc[yr, 'y1'])); cap_in['vol'].append(float(C.loc[yr, 'vol'])); cap_in['vol_src'].append(C.loc[yr, 'vol_src'])
    cap_in['baa'].append(float(M(baa)[m]))
    if m in ice_m.index:
        x = ice[(ice.index <= pd.Timestamp(f'{yr-1}-12-31')) & (ice.index.to_period('M') == m)]
        cap_in['ice'].append(float(x.iloc[-1]))
    else: cap_in['ice'].append(None)
    cap_in['cap_1y_ref'].append(float(C.loc[yr, 'cap_options']))
cal = json.load(open(BT + 'section13_calibration.json'))
D = dict(
    note='Monthly returns (decimal) from Jan 1972 to Nov 2026, month i = months[i] with months[0] = Dec 1971. Source: /workspace/fia-bt research backtest (Dec 2026).',
    m0='1971-12', n_months=len(months), ret=ret,
    cpi=[float(cpi[m]) for m in months],
    dec_from=1971, dec=dec,
    cap_years_from=1972, cap_in=cap_in,
    q=0.007, fee=0.0005 / 12, offset=offset,
    offset_stats=dict(n=int(len(ov)), mean=offset, median=float((ov.baa - ov.ice).median()),
                      lo=float((ov.baa - ov.ice).min()), hi=float((ov.baa - ov.ice).max()), first=str(ov.index[0]), last=str(ov.index[-1])),
    calib=dict(date=cal['cal_date'], y=cal['y_corp'], r=cal['r'], vxn=cal['vxn'], target_cap=0.09,
               snap=dict(date='2026-12-03', y=float(ice[ice.index <= '2026-12-03'].iloc[-1]) / 100,
                         r=float(fred('DGS1')[lambda s: s.index <= '2026-12-03'].iloc[-1]) / 100,
                         vxn=0.2645999908447266)),
)
s = json.dumps(D, separators=(',', ':'))
open(OUT, 'w').write(s)
print('wrote', OUT, len(s), 'bytes sha256', hashlib.sha256(s.encode()).hexdigest()[:12], 'offset', offset)
