import numpy as np, time, pickle
from sklearn.neural_network import MLPClassifier
tr=np.load('train.npz'); va=np.load('val.npz')
X,Y=tr['X']*17.9,tr['Y']; Xv,Yv=va['X']*17.9,va['Y']
t=time.time()
m=MLPClassifier(hidden_layer_sizes=(256,128),activation='relu',alpha=3e-4,batch_size=256,learning_rate_init=1e-3,max_iter=35,early_stopping=False,random_state=0,verbose=False)
m.fit(X,Y)
print('fit s',round(time.time()-t))
CH='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
GROUPS=['Il1','O0o','Cc','Ss','Vv','Ww','Xx','Zz','Uu','Kk','Pp']
grp=list(range(63))
for g in GROUPS:
    ids=[CH.index(c) for c in g]
    for i in ids: grp[i]=ids[0]
P=m.predict_proba(Xv); pred=P.argmax(1)
G=np.array(grp)
print('val acc raw',(pred==Yv).mean(),'grouped',(G[pred]==G[Yv]).mean())
print('train acc grouped',(G[m.predict(X[:20000])]==G[Y[:20000]]).mean())
pickle.dump(m,open('mlp.pkl','wb'))
