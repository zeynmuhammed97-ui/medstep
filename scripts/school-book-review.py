"""Build a private review queue after prepare-school-book.py.
Usage: python scripts/school-book-review.py draft review [--reviewed previous/bundle.json] [--ocr]
Requires Tesseract ara+eng for --ocr. No network or automatic approval.
"""
from pathlib import Path
from html import escape
import argparse, hashlib, json, re, shutil, subprocess, os
from concurrent.futures import ThreadPoolExecutor

def candidates(raw):
    lines=[re.sub(r'[\u064b-\u065f\u0640\u200e\u200f]', '', line).strip() for line in raw.splitlines()]
    lines=[s for s in lines if s]
    flags={
        'exercise':r'تدرب|تحقق من فهمك|أجب|احسب|أوجد|اختر|[؟?]',
        'table':r'جدول|(?:\d+\s+){3}\d+',
        'math':r'[=÷×±]|\d\s*[<>]\s*\d|\d\s*[-+/−]\s*\d',
        'figure':r'الشكل|الرسم|البياني|المخطط|الشبكة',
    }
    return dict(titleHint=next((s for s in lines[:3] if 4<=len(s)<=65 and re.search('[ء-ي]{3}',s)), ''),
                hints={k:[i+1 for i,s in enumerate(lines) if re.search(pattern,s)] for k,pattern in flags.items()},
                needsAttention=len(raw.strip())<70 or bool(re.search('[a-zA-Z]{4,}',raw)))

def build(src,out,prior=None,ocr=False,jobs=3):
    data=json.loads((src/'bundle.json').read_text())
    if out.exists(): raise ValueError('Choose a fresh output directory')
    old={}
    if prior:
        prev=json.loads(prior.read_text())
        for key in ('sha256','id','grade','subject','edition','volume','pdfPageCount'):
            if prev['source'][key]!=data['source'][key]: raise ValueError('Different source or edition')
        for p in prev['pages']:
            if p['review']!='reviewed': continue
            if p['pdfPage'] in old: raise ValueError('Duplicate review')
            old[p['pdfPage']]=p
    pages=data['pages']
    if len({p['printedPage'] for p in pages})!=len(pages) or len({p['pdfPage'] for p in pages})!=len(pages): raise ValueError('Duplicate page')
    for p in pages:
        n=p['pdfPage']
        if p['review']!='draft' or p['image']!=f'pages/{n:04d}.png': raise ValueError('Expected fresh preparation')
        digest=hashlib.sha256((src/p['image']).read_bytes()).hexdigest()
        if digest!=p['imageSha256']: raise ValueError('Image changed')
        if n in old:
            r=old.pop(n)
            if r['printedPage']!=p['printedPage'] or digest!=r['imageSha256'] or digest!=r['reviewedImageSha256']: raise ValueError('Review mapping changed')
            p.update({k:r[k] for k in ('lessonId','lessonTitle','aliases','unit','coverage','sections','exercises','review','reviewNote','reviewedImageSha256')})
    if old: raise ValueError('Missing reviewed pages')
    def scan(p):
        if ocr and p['extractionMethod']=='needs-ocr-or-transcription':
            p['candidateText']=subprocess.run(['tesseract',str(src/p['image']),'stdout','-l','ara+eng','--psm','3'],env={**os.environ,'OMP_THREAD_LIMIT':'1'},capture_output=True,text=True,check=True).stdout.strip()
            p['extractionMethod']='local-ocr'
        p['reviewHints']=candidates(p['candidateText'])
    with ThreadPoolExecutor(max_workers=jobs) as pool: list(pool.map(scan,pages))
    out.mkdir(parents=True)
    (out/'pages').mkdir()
    html=['<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>مراجعة الكتاب</title><style>body{font:18px/1.7 Arial;color:#15344b;margin:3%}details{border-bottom:1px solid #ccd;padding:8px}summary{cursor:pointer}div{display:grid;grid-template-columns:1fr 1fr;gap:1rem}img{width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}@media(max-width:700px){div{display:block}}</style><h1>مراجعة صفحات الكتاب</h1><p>العناوين والتصنيفات مقترحات آلية. قارن النص بالصورة قبل اعتماد أي معلومة. افتح الصورة للتكبير.</p>']
    for p in pages:
        path=p['image']
        shutil.copyfile(src/path,out/path)
        h=p['reviewHints']
        tags=' · '.join(label for key,label in [('exercise','تمرين'),('math','عملية'),('figure','رسم'),('table','جدول')] if h['hints'][key])
        state='مراجعة '+('جزئية' if p['coverage']=='partial' else 'كاملة') if p['review']=='reviewed' else ('مسودة تحتاج انتباهاً' if h['needsAttention'] else 'مسودة')
        title=escape(p.get('lessonTitle',h['titleHint']))
        html.append(f'<details><summary>ص {int(p["printedPage"])} · PDF {int(p["pdfPage"])} · {state} · {title} · {tags}</summary><div><a href="{path}"><img loading="lazy" src="{path}" alt="الأصل"></a><pre>{escape(p["candidateText"])}</pre></div></details>')
    (out/'index.html').write_text('\n'.join(html)+'</html>')
    (out/'bundle.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
    print(len(pages),'pages;',sum(p['review']=='draft' for p in pages),'drafts')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('src',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--reviewed',type=Path)
    parser.add_argument('--ocr',action='store_true')
    parser.add_argument('--jobs',type=int,choices=range(1,9),default=3)
    a=parser.parse_args()
    build(a.src,a.out,a.reviewed,a.ocr,a.jobs)
