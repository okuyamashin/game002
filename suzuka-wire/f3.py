import numpy as np, json, math
from tune import *
S=list(SEG0); S[25]=('S',950,'バックストレート'); S[15]=('S',260,'立体交差下'); S[16]=('C',1,250,'')
p,pts,names=solve(S)
L=len(pts)*2.0; print('raw len',L)
cr=crossings(pts[:,:2]); print(cr)
# segment start distances
st={}
for k,i in enumerate(names):
    st.setdefault(i,k*2)
for i,s in enumerate(S): print(i,s,st[i])
np.save('pts2.npy',pts); json.dump({'names':names,'seg':S},open('meta2.json','w'),ensure_ascii=False)
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.figure(figsize=(9,9)); plt.plot(pts[:,0],-pts[:,1]); plt.axis('equal')
for i in range(0,len(pts),100): plt.text(pts[i,0],-pts[i,1],str(i*2),fontsize=7)
plt.savefig('plan2.png',dpi=80)
