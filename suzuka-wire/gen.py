import math, json
import numpy as np
# segments: ('S', length) or ('C', angle_deg(+right), radius, name)
SEG=[('S',450,'メインストレート'),
('C',60,220,'1コーナー'),('S',40,''),('C',80,75,'2コーナー'),('S',180,''),
('C',-45,135,'S字'),('C',55,130,'S字'),('C',-60,125,'S字'),('C',75,135,'S字'),('S',100,''),
('C',-100,170,'逆バンク/ダンロップ'),('S',260,''),
('C',45,150,'デグナー1'),('S',90,''),('C',90,75,'デグナー2'),('S',260,'立体交差下'),
('C',30,250,''),('S',120,''),('C',-170,22,'ヘアピン'),('S',150,''),
('C',75,200,'200R'),('S',400,''),
('C',-70,100,'スプーン'),('S',30,''),('C',-110,120,'スプーン'),('S',650,'バックストレート'),
('C',-70,180,'130R'),('S',230,''),('C',70,30,'シケイン'),('C',-80,30,'シケイン'),('S',100,''),
('C',55,200,'最終コーナー'),('S',350,'メインストレート')]
def build(p):
    # p: per-seg scale factors
    x=y=0.0; h=0.0; pts=[]; names=[]
    ds=2.0
    for i,s in enumerate(SEG):
        k=p[i]
        if s[0]=='S':
            L=s[1]*k; n=max(1,int(L/ds))
            for j in range(n):
                x+=math.cos(h)*L/n; y+=math.sin(h)*L/n; pts.append((x,y,0.0)); names.append(i)
        else:
            a=math.radians(s[1])*k; r=s[2]; L=abs(a)*r; n=max(2,int(L/ds))
            for j in range(n):
                h+=a/n/2; x+=math.cos(h)*L/n; y+=math.sin(h)*L/n; h+=a/n/2; pts.append((x,y,a/L)); names.append(i)
    return np.array(pts),h,names
def resid(p):
    pts,h,_=build(p)
    L=len(pts)*2.0
    return np.array([pts[-1,0],pts[-1,1],math.atan2(math.sin(h),math.cos(h))*300])
p=np.ones(len(SEG))
lam=300.0
for it in range(60):
    r=resid(p); J=np.zeros((3,len(p)))
    for i in range(len(p)):
        q=p.copy(); q[i]+=1e-4; J[:,i]=(resid(q)-r)/1e-4
    # regularized GN: minimize |r+J d|^2 + lam|p+d-1|^2
    A=J.T@J+lam*np.eye(len(p)); b=-(J.T@r)-lam*(p-1)
    p=p+np.linalg.solve(A,b)
print('resid',resid(p)); print(np.round(p,3))
pts,h,names=build(p)
print('len',len(pts)*2)
np.save('pts.npy',pts); json.dump({'p':p.tolist(),'names':names},open('meta.json','w'))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.figure(figsize=(8,8)); plt.plot(pts[:,0],pts[:,1]); plt.axis('equal')
for i in range(0,len(pts),100): plt.text(pts[i,0],pts[i,1],str(i*2),fontsize=6)
plt.plot(pts[0,0],pts[0,1],'ro'); plt.savefig('plan.png',dpi=80)
