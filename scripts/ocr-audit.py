"""Offline draft audit: python ocr-audit.py review toc.json new-output
Two alternate Tesseract passes; use --reuse ARABIC ENGLISH only for matching local outputs.
Never writes the student index. Set TESSDATA_PREFIX if needed.
"""
import argparse, hashlib, json, os, re, subprocess, unicodedata
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from collections import Counter

def clean(s):
    s=''.join(unicodedata.normalize('NFKC',c) if 0xfb50<=ord(c)<=0xfdff or 0xfe70<=ord(c)<=0xfefc else c for c in s)
    return re.sub('[\u200e\u200f\u061c]','',s).translate(str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'))

def numbers(s):
    return set(re.findall(r'(?<![\d.٫])\d{3,}(?![\d.٫]\d)',clean(s)))

def compare(raw,ar,en):
    primary,second,third=map(numbers,(raw,ar,en))
    counts=Counter(n for group in (primary,second,third) for n in group)
    suggestions=[]
    for word in sorted((second&third)-primary):
        near=[n for n in primary if len(n)==len(word) and sum(a!=b for a,b in zip(n,word))==1]
        suggestions.append(dict(candidate=word,possibleOriginals=sorted(near)))
    # Propose an Arabic replacement only between identical unique Arabic anchors.
    def gaps(s):
        words=clean(s).split()
        result={}
        for i in range(1,len(words)-1):
            k=(words[i-1],words[i+1])
            if all(re.fullmatch('[ء-يً-ْ]{2,}',w) for w in k):
                result[k]=words[i] if k not in result else None
        return result
    base,other=gaps(raw),gaps(ar)
    text=clean(raw); edits=[]
    for (left,right),bad in base.items():
        good=other.get((left,right))
        if bad and good and re.fullmatch('[A-Za-z]{3,}',bad) and re.fullmatch('[ء-يً-ْ]{2,}',good):
            before=' '.join([left,bad,right])
            if text.count(before)==1:
                text=text.replace(before,' '.join([left,good,right]))
                edits.append([before,good])
    return dict(status='draft',candidateText=text,wordSuggestions=edits,numberSuggestions=suggestions,
                numberVotes=dict(sorted(counts.items())),singleRead=sorted(n for n in counts if counts[n]==1),
                checkMath=[line for line in text.splitlines() if re.search(r'[×÷=<>±]|\d\s*[-+/−]\s*\d',line)],
                alternatives=[ar,en])

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('source',type=Path);ap.add_argument('toc',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--reuse',nargs=2,type=Path)
    args=ap.parse_args()
    book=json.loads((args.source/'bundle.json').read_text()); toc=json.loads(args.toc.read_text())
    if book['source']['id']!=toc['sourceId']:raise ValueError('Wrong source')
    args.out.mkdir()
    def work(p):
        name=f"{p['pdfPage']:04d}"
        image=args.source/'pages'/(name+'.png')
        if hashlib.sha256(image.read_bytes()).hexdigest()!=p['imageSha256']:raise ValueError('Wrong image')
        if args.reuse:
            readings=[(d/(name+'.txt')).read_text() for d in args.reuse]
        else:
            readings=[subprocess.run(['tesseract',str(image),'stdout','-l',lang,'--psm',mode],capture_output=True,text=True,check=True,env={**os.environ,'OMP_THREAD_LIMIT':'1'}).stdout for lang,mode in [('ara','6'),('eng','11')]]
        result=compare(p['candidateText'],*readings)
        result.update(printedPage=p['printedPage'],pdfPage=p['pdfPage'],imageSha256=p['imageSha256'],original=p['candidateText'])
        (args.out/(name+'.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2))
        return [p['printedPage'],len(result['wordSuggestions']),len(result['numberSuggestions']),len(result['singleRead']),len(result['checkMath'])]
    with ThreadPoolExecutor(5) as ex:
        rows=list(ex.map(work,[p for p in book['pages'] if p['printedPage']>=toc['entries'][0]['start']]))
    rows.sort(key=lambda r:-(r[2]+r[3]+r[4]))
    (args.out/'queue.json').write_text(json.dumps(dict(sourceId=toc['sourceId'],columns=['printed','words','newNumbers','singleRead','mathLines'],rows=rows)))
    print(len(rows),[sum(col) for col in list(zip(*rows))[1:]])
if __name__=='__main__':main()
