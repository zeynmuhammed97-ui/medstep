"""Private draft report. Run python ocr-regions.py review audit output.
Optional --cache points to matching TSV files from this same source and run.
"""
from pathlib import Path
import argparse,csv,json,hashlib,subprocess,os,re,shutil
from concurrent.futures import ThreadPoolExecutor

def tokens(tsv):
    for r in csv.DictReader(tsv.splitlines(),delimiter='\t',quoting=csv.QUOTE_NONE):
        if r['level']!='5':continue
        s=(r['text'] or '').strip(' ‏‎()،:؛')
        if not re.fullmatch(r'\d{3,}',s):continue
        yield dict(value=''.join(str(int(c)) for c in s),box=[int(r[k]) for k in ['left','top','width','height']])

def overlap(a,b):
    x,y,w,h=a;u,v,l,m=b
    area=max(0,min(x+w,u+l)-max(x,u))*max(0,min(y+h,v+m)-max(y,v))
    return area/max(1,w*h+l*m-area)

def match(ar,en):
    pairs=[]
    for a in ar:
        hits=[b for b in en if overlap(a['box'],b['box'])>=.65]
        if len(hits)!=1:continue
        b=hits[0]
        if sum(overlap(t['box'],b['box'])>=.65 for t in ar)!=1:continue
        pairs.append(dict(ar=a,en=b,conflict=a['value']!=b['value']))
    return pairs

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    for k in ['review','audit','out','--cache']:ap.add_argument(k,type=Path)
    a=ap.parse_args()
    book=json.loads((a.review/'bundle.json').read_text())
    queue=json.loads((a.audit/'queue.json').read_text())
    if book['source']['id']!=queue['sourceId']:raise ValueError('source mismatch')
    a.out.mkdir()
    pages={p['printedPage']:p for p in book['pages']}
    def process(row):
        p=pages[row[0]];name=f"{p['pdfPage']:04d}"
        img=a.review/'pages'/(name+'.png')
        d=json.loads((a.audit/(name+'.json')).read_text())
        if d['printedPage']!=row[0] or d['pdfPage']!=p['pdfPage'] or not hashlib.sha256(img.read_bytes()).hexdigest()==p['imageSha256']==d['imageSha256']:raise ValueError('page mismatch')
        def locate(lang,mode):
            if a.cache:raw=(a.cache/f'{name}-{lang}.tsv').read_text()
            else:raw=subprocess.run(['tesseract',str(img),'stdout','-l',lang,'--psm',mode,'-c','tessedit_create_tsv=1'],capture_output=True,text=True,check=True,env={**os.environ,'OMP_THREAD_LIMIT':'1'}).stdout
            if not raw.startswith('level\t'):raise ValueError('missing TSV')
            return list(tokens(raw))
        ar,en=locate('ara','6'),locate('eng','11')
        pairs=match(ar,en)
        conflicts=[t for t in pairs if t['conflict']]
        if conflicts:shutil.copyfile(img,a.out/(name+'.png'))
        return dict(size=[int.from_bytes(img.read_bytes()[i:i+4],'big') for i in (16,20)],page=row[0],pdf=p['pdfPage'],sha256=p['imageSha256'],status='draft',arabic=ar,english=en,pairs=pairs,conflicts=conflicts)
    with ThreadPoolExecutor(5) as pool:results=list(pool.map(process,queue['rows']))
    results.sort(key=lambda p:p['page'])
    (a.out/'regions.json').write_text(json.dumps(dict(source=book['source']['id'],pages=results)))
    with (a.out/'index.html').open('w') as f:
        f.write('<!doctype html><html lang="ar" dir="rtl"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>تدقيق الأرقام</title><style>body{font:18px/1.8 Arial;color:#173550;max-width:750px;margin:auto;padding:16px}article{border-top:1px solid #ccc;padding:15px 0}svg{display:block;width:100%;max-width:610px}a{color:#146496}</style><h1>اختلافات القراءة في الموضع نفسه</h1><p>القراءات مقترحات للمراجعة. اضغط على المقطع لعرض الصفحة كاملة. الاتفاق لا يضمن صحة الرقم.</p>')
        for p in results:
            for t in p['conflicts']:
                x,y,w,h=t['ar']['box'];src=f"{p['pdf']:04d}.png"
                f.write(f'<article>ص {p["page"]} · القراءة العربية <b>{t["ar"]["value"]}</b> · الإنجليزية <b>{t["en"]["value"]}</b><a href="{src}"><svg viewBox="{x-96} {y-35} {w+192} {h+70}"><image href="{src}" x="0" y="0" width="{p["size"][0]}" height="{p["size"][1]}"/><rect x="{x-3}" y="{y-3}" width="{w+6}" height="{h+6}" stroke="#be4721" fill="none"/></svg>الصفحة الأصلية</a></article>')
        f.write('</html>')
    print(len(results),sum(len(p['pairs']) for p in results),sum(len(p['conflicts']) for p in results),sum(bool(p['conflicts']) for p in results))
if __name__=='__main__':main()
