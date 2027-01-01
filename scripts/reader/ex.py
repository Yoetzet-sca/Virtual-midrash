"""Reads lines of text out of a PDF page as printed: Hebrew put back in reading order with its vowel marks, bold and italic kept."""
import sys, re, unicodedata, html
PUA={'\ue801':'וֺ','\ue802':'ךְ','\ue803':'ךָ'}
def isheb(s): return any('\u0590'<=c<='\u05FF' or '\uFB1D'<=c<='\uFB4F' or c in PUA for c in s)
def ismark(s): return len(s)==1 and unicodedata.combining(s)!=0
GAP=0.2
MIRROR={'(':')',')':'(','[':']',']':'['}
def style(font):
    f=font.lower()
    b='bold' in f or 'demi' in f; i='italic' in f or 'oblique' in f
    return ('b' if b else '')+('i' if i else '')
def lines(page, box, ytol=3):
    c=page.crop(box)
    rows=[]
    for n,ch in enumerate(c.chars):
        if not ch['text']: continue
        mid=(ch['top']+ch['bottom'])/2
        if ismark(ch['text']) and rows and rows[-1] is last: last['chars'].append(ch); continue
        big=ch['size']>28
        for r in rows:
            if r['big']==big and abs(r['mid']-mid)<=ytol: r['chars'].append(ch); last=r; break
        else: last={'mid':mid,'chars':[ch],'big':big}; rows.append(last)
    rows.sort(key=lambda r:r['mid'])
    out=[]
    for r in rows:
        # clusters: marks attach to the NEXT base char when the base is Hebrew (stream is visual order), else previous
        cl=[];pend=[]
        for ch in r['chars']:
            t=ch['text']
            if ismark(t): pend.append(t); continue
            if t==' ' or t=='\xa0':
                cl.append({'t':' ','marks':[],'x0':ch['x0'],'x1':ch['x0'],'size':0,'font':'','top':1e9,'bottom':-1e9}); continue
            cl.append({'t':t,'marks':pend,'x0':ch['x0'],'x1':ch['x1'],'size':ch['size'],'font':ch['fontname'],'top':ch['top'],'bottom':ch['bottom']}); pend=[]
        cl.sort(key=lambda k:k['x0'])
        while cl and cl[0]['t']==' ': cl.pop(0)
        while cl and cl[-1]['t']==' ': cl.pop()
        if not cl: continue
        real=[k for k in cl if k['t']!=' ']
        size=sorted(k['size'] for k in real)[len(real)//2]
        items=[]  # (text, heb, style) or ' '
        a=None
        for k in cl:
            if k['t']==' ':
                if items and items[-1][0]!=' ': items.append((' ',False,''))
                continue
            if a is not None and k['x0']-a['x1']>GAP*size and items[-1][0]!=' ': items.append((' ',False,''))
            a=k
            t=PUA.get(k['t'],k['t'])+''.join(sorted(k['marks']))
            items.append((t,isheb(k['t']),style(k['font'])))
        cl=real
        out.append({'top':min(k['top'] for k in cl),'bottom':max(k['bottom'] for k in cl),'x0':cl[0]['x0'],'x1':cl[-1]['x1'],'size':size,'font':cl[len(cl)//2]['font'],'items':logical(items)})
    return out
NEUT=set(" ־׳״'\"-–:,.;")
def logical(items):
    if not any(re.search('[A-Za-z]',t) for t,h,s in items) and any(h for t,h,s in items):
        # an all-Hebrew line: read right to left
        res=[(MIRROR.get(t,t),h,s) for t,h,s in reversed(items)]
        return fixnum(res)
    res=[];i=0;n=len(items)
    while i<n:
        if items[i][1]:
            j=i;end=i
            while j<n and (items[j][1] or items[j][0] in NEUT):
                if items[j][1]: end=j
                j+=1
            span=list(reversed(items[i:end+1]))
            # punctuation printed at the left edge of a Hebrew phrase belongs after it
            lead=[]
            while res and res[-1][0] in '.,;:' and (len(res)<2 or res[-2][0]==' '): lead.append(res.pop())
            res+=span+lead; i=end+1
        else: res.append(items[i]); i+=1
    return res
def fixnum(res):
    # digits inside a right-to-left line still read left to right
    out=[];i=0
    while i<len(res):
        if re.match(r'[0-9]',res[i][0]):
            j=i
            while j<len(res) and re.match(r'[0-9:.\-–]',res[j][0]): j+=1
            while not re.match(r'[0-9]',res[j-1][0]): j-=1
            out+=list(reversed(res[i:j])); i=j
        else: out.append(res[i]); i+=1
    return out
def norm(s): return unicodedata.normalize('NFC',unicodedata.normalize('NFKC',s) if isheb(s) else s)
def text(l): return ''.join(norm(t) for t,h,s in l['items'])
def marked(l):
    out='';cur=''
    for t,h,s in l['items']:
        if t==' ': s=cur
        if s!=cur:
            out+=''.join(f'</{x}>' for x in reversed(cur))+''.join(f'<{x}>' for x in s); cur=s
        out+=html.escape(norm(t),quote=False)
    return out+''.join(f'</{x}>' for x in reversed(cur))
if __name__=='__main__':
    f,p,x0,t,x1,b=sys.argv[1],int(sys.argv[2]),*map(float,sys.argv[3:7])
    with pdfplumber.open(f) as pdf:
        prev=None
        for l in lines(pdf.pages[p-1],(x0,t,x1,b)):
            gap='' if prev is None else f"{l['top']-prev:5.1f}"
            print(f"{l['top']:6.1f} {gap:>5} x{l['x0']:5.0f}-{l['x1']:5.0f} s{l['size']:4.1f} | {marked(l)}")
            prev=l['top']
