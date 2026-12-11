import numpy as np, pickle, base64, json
m=pickle.load(open('mlp.pkl','rb'))
va=np.load('val.npz'); Xv,Yv=va['X']*17.9,va['Y']
CH='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
G=np.arange(63)
for g in ['Il1','O0o','Cc','Ss','Vv','Ww','Xx','Zz','Uu','Kk','Pp']:
    ids=[CH.index(c) for c in g]; G[ids]=ids[0]
layers=[]
for W,b in zip(m.coefs_,m.intercepts_):
    # W: in x out. quantise per output column
    sc=np.abs(W).max(0)/127.0; sc[sc==0]=1
    q=np.clip(np.rint(W/sc),-127,127).astype(np.int8)
    layers.append((q,sc.astype(np.float32),b.astype(np.float32)))
def fwd(x):
    h=x
    for i,(q,sc,b) in enumerate(layers):
        h=h@(q.astype(np.float32)*sc)+b
        if i<len(layers)-1: h=np.maximum(h,0)
    h=h-h.max(1,keepdims=True); e=np.exp(h); return e/e.sum(1,keepdims=True)
P=fwd(Xv)
print('quantised val grouped',(G[P.argmax(1)]==G[Yv]).mean())
# pack: for each layer: in,out, int8 weights (out-major for JS dot products), f32 scales, f32 bias
blob=bytearray(); meta=[]
for q,sc,b in layers:
    meta.append([q.shape[0],q.shape[1]])
    blob+=np.ascontiguousarray(q.T).tobytes()
    blob+=sc.tobytes()+b.tobytes()
s=base64.b64encode(bytes(blob)).decode()
json.dump({'meta':meta,'b64':s,'scale':17.9},open('model.json','w'))
print('bytes',len(blob),'b64',len(s))
# parity vectors
np.save('parity_x.npy',va['X'][:5]); np.save('parity_p.npy',P[:5])
