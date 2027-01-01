"""Offline drafts: python exercise_crops.py review lang output index1.sqlite [index2.sqlite ...]"""
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image


def cuts(image, anchors):
    """Prefer a blank scan line just above each badge. Flag uncertain joins."""
    height = image.height
    ink = (np.asarray(image.convert('L')) < 205).sum(axis=1)
    if anchors != sorted(set(anchors)) or any(not 0 < y < height for y in anchors):
        raise ValueError('invalid badge positions')
    result = []
    for y in anchors:
        lo, hi = max(0, y-round(height*.014)), max(1, y-round(height*.002))
        target = y-round(height*.006)
        pos = min(range(lo, hi), key=lambda i: (ink[i], abs(i-target)))
        result.append((pos, bool(ink[pos])))
    result.append((height, False))
    if any(a[0] >= b[0] for a,b in zip(result, result[1:])):
        raise ValueError('overlapping badges')
    return result


def extract(review, out, db):
    rows = db.execute('SELECT source,unit,lesson,printed,pdf,digest FROM draft ORDER BY printed')
    for source, unit, lesson, printed, pdf, digest in rows:
        labels = db.execute('SELECT number,y FROM badge WHERE printed=? ORDER BY number',(printed,)).fetchall()
        if not labels:
            continue
        path = review/'pages'/f'{pdf:04d}.png'
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('page changed')
        with Image.open(path) as image:
            edges = cuts(image, [y for _,y in labels])
            for i,(number,y) in enumerate(labels):
                top, upper = edges[i]
                bottom, lower = edges[i+1]
                box = (0, top, image.width, bottom)
                name = f'p{printed:04d}-q{number:03d}.png'
                with (out/name).open('xb') as stream:
                    image.crop(box).save(stream,format='PNG')
                yield dict(source=source, unit=unit, lesson=lesson, printed=printed, pdf=pdf,
                           digest=digest, number=number, box=box, image=name, status='draft',
                           checkBoundary=upper or lower, pageEnd=bottom==image.height)


def run(review, lang, output, *indexes):
    output.mkdir()
    items = []
    for index in indexes:
        with sqlite3.connect(index.resolve().as_uri()+'?mode=ro', uri=True) as db:
            items.extend(extract(review, output, db))
    if len({x['source'] for x in items}) != 1:
        raise ValueError('expected one book')
    def recognize(item):
        cmd = ['tesseract', str(output/item['image']), 'stdout', '--tessdata-dir',
               str(lang), '-l', 'ara+eng', '--psm', '6']
        item['candidateText'] = subprocess.check_output(cmd, env=dict(os.environ, OMP_THREAD_LIMIT='1'),
                                                       timeout=90, text=True).strip()
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(recognize, items))
    (output/'drafts.json').write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding='utf8')


if __name__ == '__main__':
    run(*map(Path, sys.argv[1:]))
