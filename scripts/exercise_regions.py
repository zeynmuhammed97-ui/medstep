"""Offline draft index for sequential green exercise badges. Requires Pillow and NumPy.
Usage: python exercise_regions.py batch review 5 new.sqlite
"""
import hashlib
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def badges(image):
    width, height = image.size
    strip = image.convert('RGB').crop((round(width*.79), 0, round(width*.93), height))
    r, g, b = np.asarray(strip, dtype=int).transpose(2, 0, 1)
    green = (g > 145) & (r > 90) & (b < 140) & (g-r > 14) & (g-b > 60)
    rows = np.where(green.sum(1) > .011*width)[0]
    for span in np.split(rows, np.where(np.diff(rows) > .0035*height)[0]+1):
        if not len(span):
            continue
        top, bottom = int(span[0]), int(span[-1])+1
        if .010*height < bottom-top < .027*height:
            purple = (b > r+25) & (b > g+20) & (g < 135)
            if purple[top:bottom].sum() > width*height*.000007:
                yield top


def build(batch, review, unit, db):
    manifest = json.loads((batch/'manifest.json').read_text())
    source = manifest['sourceId']
    groups = [g for g in manifest['groups'] if g['unit'] == unit]
    if not groups:
        raise ValueError('unknown unit')
    db.execute('CREATE TABLE draft(source, unit, lesson, printed INTEGER, pdf INTEGER UNIQUE, digest, PRIMARY KEY(source,printed))')
    db.execute('CREATE TABLE badge(printed INTEGER, number INTEGER, y INTEGER, PRIMARY KEY(printed,number))')
    for group in groups:
        data = json.loads((batch/(str(group['start'])+'.json')).read_text())
        expected = list(range(group['start'], group['end']+1))
        if data['sourceId'] != source or data['unit'] != unit or [p['printed'] for p in data['pages']] != expected:
            raise ValueError('source or page mismatch')
        number = 0
        for p in data['pages']:
            path = review/'pages'/('%04d.png' % p['pdf'])
            if hashlib.sha256(path.read_bytes()).hexdigest() != p['imageSha256']:
                raise ValueError('page changed')
            db.execute('INSERT INTO draft VALUES(?,?,?,?,?,?)',
                       (source, unit, group['title'], p['printed'], p['pdf'], p['imageSha256']))
            with Image.open(path) as image:
                for y in badges(image):
                    number += 1
                    db.execute('INSERT INTO badge VALUES(?,?,?)', (p['printed'], number, y))


def lookup(db, source, page, number):
    if not all(str(x).isdecimal() and len(str(x)) <= 8 for x in (page, number)):
        return None
    return db.execute('''SELECT lesson,pdf,digest,y FROM draft JOIN badge USING(printed)
                         WHERE source=? AND printed=? AND number=?''',
                      (source, int(page), int(number))).fetchone()


if __name__ == '__main__':
    batch, review, unit, output = sys.argv[1:]
    Path(output).touch(exist_ok=False)
    with sqlite3.connect(output) as db:
        build(Path(batch), Path(review), int(unit), db)
