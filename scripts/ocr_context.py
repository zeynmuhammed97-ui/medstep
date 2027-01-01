"""Apply private, image-bound annotations to a draft OCR report.
python ocr_context.py regions/regions.json notes.json > annotated.json
"""
import hashlib
import json
import re
import sys
from decimal import Decimal
from fractions import Fraction
from pathlib import Path


def validate(note):
    kind, raw = note['kind'], note['text']
    if kind == 'mixed':
        match = re.fullmatch(r'([0-9]+) ([0-9]+)/([0-9]+)', raw)
        if not match:
            raise ValueError('invalid mixed number')
        whole, a, b = map(int, match.groups())
        if 0 < a < b and whole + Fraction(a, b) == Fraction(Decimal(note['equivalent'])):
            return
    elif kind == 'partial' and re.fullmatch(r'\.[0-9]+', raw):
        x, y = note['addends']
        result = Fraction(Decimal(x)) + Fraction(Decimal(y))
        if result == Fraction(Decimal(note['total'])) and result % 1 == Fraction(Decimal(raw)):
            return
    elif kind == 'list' and re.fullmatch(r'[0-9]+(?:،[0-9]+)+', raw):
        return
    elif kind == 'blank' and '□' in raw and re.fullmatch(r'[0-9□]+(?:\.[0-9□]+)?', raw):
        return
    elif kind == 'decimal' and re.fullmatch(r'[0-9]+\.[0-9]+', raw):
        return
    elif kind == 'integer' and re.fullmatch(r'[0-9]+(?: [0-9]+)*', raw):
        return
    raise ValueError('invalid contextual reading')


def annotate(data, notes, directory):
    if not data['source'] or data['source'] != notes['source']:
        raise ValueError('book mismatch')
    index = {}
    for page in data['pages']:
        for row in page['conflicts']:
            key = page['page'], tuple(row['ar']['box'])
            if key in index:
                raise ValueError('ambiguous region')
            index[key] = page, row
    pending = []
    for item in notes['items']:
        key = item['page'], tuple(item['box'])
        if key not in index:
            raise ValueError('unknown or repeated region')
        page, row = index.pop(key)
        image = directory / f"{page['pdf']:04d}.png"
        if not (item['sha256'] == page['sha256'] == hashlib.sha256(image.read_bytes()).hexdigest()):
            raise ValueError('image mismatch')
        if page['status'] != 'draft' or 'contextDraft' in row:
            raise ValueError('expected unannotated draft')
        note = item['note']
        validate(note)
        pending.append((row, note))
    for row, note in pending:
        row['previousDraft'] = row.get('visualDraft')
        row['visualDraft'] = note['text'].replace(' ', '') if note['kind'] == 'integer' else None
        row['contextDraft'] = note
    return data


if __name__ == '__main__':
    source, notes = map(Path, sys.argv[1:])
    json.dump(annotate(json.loads(source.read_text()), json.loads(notes.read_text()), source.parent),
              sys.stdout, ensure_ascii=False)
