import numpy as np, json, math
pts=np.load('pts2.npy'); meta=json.load(open('meta2.json'))
names=meta['names']; S=meta['seg']
n=len(pts); raw=n*2.0; sc=5807/raw
x=pts[:,0]*sc; z=pts[:,1]*sc; k=pts[:,2]/sc
s=np.arange(n)*2.0*sc
# rename
newn={5:'S字',6:'S字',7:'S字',8:'逆バンク',10:'ダンロップ',16:'',19:'',}
segname=[ (newn.get(i,S[i][-1])) for i in range(len(S))]
st={}
for j,i in enumerate(names): st.setdefault(i,j)
# elevation control points (raw distance)
def sd(i,f=0.0):
    a=st[i]; b=st.get(i+1,n); return (a+(b-a)*f)*2.0
cp=[(0,40),(sd(1),34),(sd(3),31),(sd(4,.5),30.5),(sd(9),40),(sd(11),50),(sd(12),56),(sd(14),57),(sd(15,.5),48),(sd(18),46),(sd(20),48),(sd(21,.6),52),(sd(22),58),(sd(24),60),(sd(25),59),(sd(25,.4),57.5),(sd(26,.2),57.5),(sd(27),56.5),(sd(28),47),(sd(31),43),(sd(32),41),(n*2.0,40)]
cs=np.array([c[0] for c in cp])*sc; ch=np.array([c[1] for c in cp])
def circsmooth(a,sig_m):
    sig=sig_m/(2*sc); r=int(sig*3); w=np.exp(-0.5*(np.arange(-r,r+1)/sig)**2); w/=w.sum()
    ap=np.concatenate([a[-r:],a,a[:r]]); return np.convolve(ap,w,'valid')
y=circsmooth(np.interp(s,cs,ch),60)
# bank deg per seg
bank={1:5,3:3,5:2,6:2,7:2,8:-3,10:3,12:2,14:2,16:1,18:3,20:2,22:3,24:3,26:3,28:1,29:1,31:3}
y=y+0
# bridge clearance tweak placeholder
roll=np.array([ (bank.get(i,0)*np.sign(S[i][1]) if S[i][0]=='C' else 0.0) for i in names])
roll=circsmooth(roll,25)
# crossing
P=np.c_[x,z]; best=(1e9,0,0)
for i in range(st[15],st[17]):
    d=np.hypot(*(P-P[i]).T); d[:st[25]]=1e9; j=np.argmin(d)
    if d[j]<best[0]: best=(d[j],i,j)
gi=np.arange(n)
def bump(c,a,sg):
    d=np.minimum(abs(gi-c),n-abs(gi-c))*2*sc; return a*np.exp(-0.5*(d/sg)**2)
y=y-bump(best[1],1.8,70)+bump(best[2],0.6,70)
print('crossing',best, 'under y',y[best[1]],'over y',y[best[2]])
corners=[]
for i,sg in enumerate(S):
    if sg[0]=='C' and segname[i]:
        a=st[i]; b=st.get(i+1,n)
        if corners and corners[-1]['n']==segname[i] and corners[-1]['b']>=a-20: corners[-1]['b']=b
        else: corners.append({'n':segname[i],'a':a,'b':b})
print(corners)
out={'ds':round(2*sc,5),'x':[round(v,1) for v in x],'z':[round(v,1) for v in z],'y':[round(v,2) for v in y],
 'r':[round(v,2) for v in roll],'k':[round(v,5) for v in k],'c':corners,'under':int(best[1]),'over':int(best[2])}
open('track.json','w').write(json.dumps(out,ensure_ascii=False,separators=(',',':')))
print(len(open('track.json').read()))
