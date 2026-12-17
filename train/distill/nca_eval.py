import numpy as np,torch
from PIL import Image
from nca import NCA
from train_student import Student
from common import density32_batch,GROUP
h=np.load('harvest.npz');X=np.unpackbits(h['X64'],axis=-1,count=64);y=h['y64'];st=h['stage64'];md=h['model64'];val=h['val64']
sel=np.where((md=='lenia')&(st==4)&val)[0]
m=NCA();m.load_state_dict(torch.load('nca.pt'));m.eval()
S=torch.from_numpy(X[sel-4].astype(np.float32))[:,None]
with torch.no_grad():out=np.concatenate([(m.grow(S[i:i+64],28)[:,0]>0.5).numpy().astype(np.uint8) for i in range(0,len(sel),64)])
stu=Student();stu.load_state_dict(torch.load('student.pt'));stu.eval()
rd=lambda A:GROUP[stu(torch.from_numpy(density32_batch(A)[:,None]))[0].argmax(1).numpy()]==GROUP[y[sel]]
with torch.no_grad():print('held-out Lenia seeds %d: custom reader reads  neural CA %.1f%%  Lenia %.1f%%  seed %.1f%%'%(len(sel),100*rd(out).mean(),100*rd(X[sel]).mean(),100*rd(X[sel-4]).mean()))
grow=(out.sum((1,2))/np.maximum(1,X[sel-4].sum((1,2)))).mean();tg=(X[sel].sum((1,2))/np.maximum(1,X[sel-4].sum((1,2)))).mean()
print('ink relative to seed: neural CA %.2fx, Lenia %.2fx'%(grow,tg))
k=sel[::30][:16];o=out[::30][:16]
rows=[np.concatenate([X[k[i]-4],np.ones((80,2)),X[k[i]],np.ones((80,2)),o[i],np.ones((80,6))],1) for i in range(16)]
img=np.concatenate([np.concatenate(rows[i:i+8],1) for i in (0,8)],0)
Image.fromarray(((1-img)*255).astype(np.uint8)).resize((img.shape[1]*2,img.shape[0]*2),Image.NEAREST).save('/home/claude/nca_cmp.png')
