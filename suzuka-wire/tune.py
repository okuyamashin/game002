import numpy as np, math, itertools, importlib.util, sys
src=open('gen.py').read().split("print('resid'")[0]
ns={}; exec(src.replace("for it in range(60)","for it in range(0)"),ns)
SEG0=list(ns['SEG'])
def solve(SEG):
    ns['SEG'][:]=SEG
    p=np.ones(len(SEG))
    for it in range(40):
        r=ns['resid'](p); J=np.zeros((3,len(p)))
        for i in range(len(p)):
            q=p.copy(); q[i]+=1e-4; J[:,i]=(ns['resid'](q)-r)/1e-4
        A=J.T@J+300*np.eye(len(p)); b=-(J.T@r)-300*(p-1); p=p+np.linalg.solve(A,b)
    pts,h,names=ns['build'](p); return p,pts,names
def crossings(P):
    n=len(P); out=[]
    for i in range(0,n-1):
        a,b=P[i],P[i+1]
        for j in range(i+20,n-1):
            if i==0 and j>n-20: continue
            c,d=P[j],P[j+1]
            def cr(o,p,q): return (p[0]-o[0])*(q[1]-o[1])-(p[1]-o[1])*(q[0]-o[0])
            if cr(a,b,c)*cr(a,b,d)<0 and cr(c,d,a)*cr(c,d,b)<0:
                t1=b-a;t2=d-c; ang=math.degrees(math.acos(abs(t1@t2)/np.linalg.norm(t1)/np.linalg.norm(t2)))
                out.append((i*2,j*2,round(ang)))
    return out
if __name__=='__main__':
    for bs,ds,deg in itertools.product([650,800,950],[260,200],[30,0,-20]):
        S=list(SEG0); S[25]=('S',bs,'バックストレート'); S[15]=('S',ds,'立体交差下'); S[16]=('C',deg if deg else 1,250,'')
        p,pts,names=solve(S); P=pts[:,:2][::2]
        print(bs,ds,deg,crossings(P), np.round(ns['resid'](p),2))
