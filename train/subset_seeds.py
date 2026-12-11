import json, base64, io
from fontTools.ttLib import TTFont
from fontTools import subset
fonts=json.load(open('fonts.json'))
GLYPHS='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'+".,:;!?'\"-()&"+' '
GLYPHS+='ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿŒœ'+'¡¿«»‹›—–…‘’‚“”„•·@#$%*+/=<>[]{}|\\_~^`€£¥¢©®™°§¶†‡±×÷'
SRC=[('Geometric','Poppins-Regular','Poppins','SIL Open Font License 1.1'),
     ('Grotesque','Inter-Regular.otf','Inter','SIL Open Font License 1.1'),
     ('Humanist','Carlito-Regular','Carlito','SIL Open Font License 1.1'),
     ('Sturdy serif','Caladea-Regular','Caladea','SIL Open Font License 1.1'),
     ('Schoolbook','texgyreschola-regular','TeX Gyre Schola','GUST Font License (LPPL 1.3c)'),
     ('Bookman','texgyrebonum-regular','TeX Gyre Bonum','GUST Font License (LPPL 1.3c)'),
     ('Typewriter','texgyrecursor-regular','TeX Gyre Cursor','GUST Font License (LPPL 1.3c)'),
     ('Chancery','texgyrechorus','TeX Gyre Chorus','GUST Font License (LPPL 1.3c)'),
     ('Pixel','unifont.otf','Unifont','SIL Open Font License 1.1 / GNU GPL 2+ with font exception')]
out={}
for label,key,src,lic in SRC:
    path=[f for f in fonts if key in f and 'jp' not in f][0]
    f=TTFont(path)
    opts=subset.Options(); opts.hinting=False; opts.layout_features=[]; opts.name_IDs=[0,13,14]; opts.notdef_outline=True; opts.drop_tables+=['DSIG','GPOS','GSUB','GDEF','kern','BASE','JSTF','MATH']
    s=subset.Subsetter(opts); s.populate(text=GLYPHS); s.subset(f)
    nm=f['name']; fam='ATL Seed '+label
    for nid,val in [(1,fam),(2,'Regular'),(4,fam),(6,'ATLSeed-'+label.replace(' ','')),(3,'ATLSeed-'+label.replace(' ','')+'-subset')]:
        nm.setName(val,nid,3,1,0x409)
    nm.setName('Subset of '+src+' renamed for Automata Type Lab skeletons. Original: '+(nm.getDebugName(0) or ''),0,3,1,0x409)
    b=io.BytesIO(); f.save(b); data=b.getvalue()
    out[label]={'b64':base64.b64encode(data).decode(),'source':src,'licence':lic,'path':path.split('/')[-1]}
    print(label,src,len(data))
json.dump(out,open('seed_fonts.json','w'))
print('total b64',sum(len(v['b64']) for v in out.values()))
