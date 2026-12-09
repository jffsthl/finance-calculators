# python3 tools/iwl-crosscheck.py -> tools/iwl-crosscheck.json
# Independent implementation of the IRA Withdrawal vs. Loan model, written by Claude Code from a plain-text spec (not from the page code).
# tools/test-ira-withdrawal-vs-loan.js checks the page engine against its output.
import json
D=dict(X=30000,I=150000,age=50,noPen=False,fedRate=.24,stateRate=0,hiBracket=False,lumpRate=.24,retRate=.22,loanRate=.085,years=5,fees=0,deduct=False,iraRet=.07,taxRet=.07,drag=.01,H=20)

def sim(p,sc):
    n=p['years']*12; L=p['X']+p['fees']; i=p['loanRate']/12
    P=L/n if i==0 else L*i/(1-(1+i)**-n)
    marg=p['fedRate']+p['stateRate']; lump=p['lumpRate'] if p['hiBracket'] else marg
    pen=lambda y:0.10 if (p['age']+y)<59.5 and not p['noPen'] else 0.0
    gi=(1+p['iraRet'])**(1/12); gt=(1+p['taxRet']-p['drag'])**(1/12)
    ira=p['I'];tax=0.0;bal=0.0;G=None
    if sc=='A':
        G=p['X']/(1-lump-pen(0)); ira-=G
    else:
        bal=L
    nw=lambda:ira*(1-p['retRate'])+tax-bal
    series=[nw()];yi=0.0;tint=0.0;gross=0.0;pent=0.0
    for m in range(1,p['H']*12+1):
        ira*=gi;tax*=gt
        if m<=n:
            y=(m-1)//12
            if sc=='A':
                tax+=P
            else:
                it=bal*i;bal+=it-P;yi+=it;tint+=it
                if sc=='C':
                    g=P/(1-marg-pen(y));ira-=g;gross+=g;pent+=g*pen(y);tax+=P
            if m%12==0:
                if sc!='A' and p['deduct']: tax+=yi*marg
                yi=0.0
        if m%12==0: series.append(nw())
    return dict(nw=nw(),ira=ira,tax=tax,G=G,P=P,tint=tint,gross=gross,pen=pent,series=series)

def be(p):
    def f(r):
        q=dict(p,loanRate=r)
        return sim(q,'A')['nw']-sim(q,'B')['nw']
    lo,hi=0.0,0.5;flo,fhi=f(lo),f(hi)
    if flo*fhi>0: return None
    for _ in range(200):
        mid=(lo+hi)/2;fm=f(mid)
        if flo*fm<=0: hi=mid
        else: lo=mid;flo=fm
    return (lo+hi)/2

cases=[("1 defaults",{}),("2 age=62",dict(age=62)),("3 loanRate=.12",dict(loanRate=.12)),
("4 hiBracket",dict(hiBracket=True,lumpRate=.32)),("5 deduct",dict(deduct=True)),
("6 combo",dict(fees=1500,age=57,stateRate=.05,H=10,years=7,deduct=True))]
out=[]
for name,ov in cases:
    p=dict(D,**ov);r={s:sim(p,s) for s in 'ABC'}
    rank=sorted('ABC',key=lambda s:-r[s]['nw'])
    d=dict(name=name,finalNW={s:r[s]['nw'] for s in 'ABC'},finalIRA={s:r[s]['ira'] for s in 'ABC'},
      finalTaxable={s:r[s]['tax'] for s in 'ABC'},G=r['A']['G'],P=r['B']['P'],totalLoanInterestB=r['B']['tint'],
      totalGrossDistributionsC=r['C']['gross'],totalPenaltyC=r['C']['pen'],breakevenRate=be(p),
      winner=rank[0],diffWinnerMinusRunnerUp=r[rank[0]]['nw']-r[rank[1]]['nw'])
    if name.startswith("1"): d['yearEndNW']={s:r[s]['series'] for s in 'ABC'}
    out.append(d)
import os
json.dump(out,open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'iwl-crosscheck.json'),'w'),indent=2)
for d in out:
    f=d['finalNW'];b=d['breakevenRate']
    bs='n/a' if b is None else '%.4f'%b
    print("%-16s A=%9.0f B=%9.0f C=%9.0f BE=%s win=%s diff=%.0f"%(d['name'],f['A'],f['B'],f['C'],bs,d['winner'],d['diffWinnerMinusRunnerUp']))
