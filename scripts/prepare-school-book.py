#!/usr/bin/env python3
"""Prepare an offline review bundle from a locally authorised textbook PDF.
Requires PyMuPDF; optional Tesseract with ara+eng installed. No cloud calls.
Outputs must stay private until publication rights and page review are established.
"""
import argparse, hashlib, json, pathlib, subprocess, shutil
import fitz

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('pdf',type=pathlib.Path);p.add_argument('output',type=pathlib.Path)
    p.add_argument('--grade',type=int,required=True);p.add_argument('--subject',required=True)
    p.add_argument('--edition',required=True);p.add_argument('--volume',default='1')
    p.add_argument('--title',required=True);p.add_argument('--first',type=int,default=1);p.add_argument('--last',type=int)
    p.add_argument('--printed-first',type=int,required=True,help='Printed page corresponding to --first. Inspect all mappings before approval.')
    p.add_argument('--ocr',action='store_true',help='Optional local Arabic+English OCR (draft only)')
    a=p.parse_args(); doc=fitz.open(a.pdf); last=a.last or len(doc)
    if not 1<=a.grade<=12 or not 1<=a.first<=last<=len(doc) or a.printed_first<1: p.error('invalid grade or page range')
    if a.output.exists(): p.error('output directory already exists; preserve previous review')
    if a.ocr:
        if not shutil.which('tesseract'):p.error('Tesseract missing')
        langs=subprocess.run(['tesseract','--list-langs'],capture_output=True,text=True,check=True).stdout.splitlines()
        if not {'ara','eng'}.issubset(langs):p.error('Install local ara and eng language data before using --ocr')
    a.output.mkdir(parents=True); images=a.output/'pages';images.mkdir()
    source_hash=sha(a.pdf)
    source={'id':'sha256:'+source_hash,'sha256':source_hash,'grade':a.grade,'subject':a.subject,'edition':a.edition,'volume':a.volume,'title':a.title,'pdfPageCount':len(doc),'publication':'private-review-only'}
    pages=[]
    for n in range(a.first,last+1):
        page=doc[n-1]; path=images/f'{n:04d}.png';page.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False).save(path)
        raw=page.get_text('text').strip(); method='pdf-text' if len(raw)>=50 else 'needs-ocr-or-transcription'
        if a.ocr and method!='pdf-text':
            raw=subprocess.run(['tesseract',str(path),'stdout','-l','ara+eng','--psm','3'],capture_output=True,text=True,check=True).stdout.strip();method='local-ocr'
        pages.append({'pdfPage':n,'printedPage':a.printed_first+n-a.first,'image':str(path.relative_to(a.output)),'imageSha256':sha(path),'review':'draft','extractionMethod':method,'candidateText':raw,'sections':[],'exercises':[]})
    bundle={'schemaVersion':1,'source':source,'pages':pages}
    (a.output/'bundle.json').write_text(json.dumps(bundle,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(f'Prepared {len(pages)} draft pages; no page is automatically approved.')
if __name__=='__main__':main()
