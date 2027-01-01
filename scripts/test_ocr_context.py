import hashlib
import tempfile
import unittest
from pathlib import Path
from ocr_context import annotate, validate


class ContextTest(unittest.TestCase):
    def test_partial(self):
        note = dict(kind='partial', text='.25', addends=['1.5', '2.75'], total='4.25')
        validate(note)
        for change in [dict(text='.15'), dict(total='3.25')]:
            with self.assertRaises(ValueError):
                validate({**note, **change})

    def test_mixed(self):
        validate(dict(kind='mixed', text='7 1/5', equivalent='7.2'))
        for raw in ['7 1/0', '71/5', '7 1/2']:
            with self.assertRaises(ValueError):
                validate(dict(kind='mixed', text=raw, equivalent='7.2'))

    def test_bindings(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            image = directory / '0002.png'
            image.write_bytes(b'test')
            digest = hashlib.sha256(b'test').hexdigest()
            row = dict(ar=dict(box=[1, 2, 3, 4]), visualDraft='25')
            page = dict(page=1, pdf=2, status='draft', sha256=digest, conflicts=[row])
            data = dict(source='book', pages=[page])
            item = dict(page=1, sha256=digest, box=[1, 2, 3, 4], note=dict(kind='blank', text='□2.5'))
            notes = dict(source='book', items=[item])
            for change in [dict(source='other'), dict(items=[item, item]), dict(items=[dict(item, page=2)])]:
                with self.assertRaises(ValueError):
                    annotate(data, {**notes, **change}, directory)
            self.assertNotIn('contextDraft', row)
            image.write_bytes(b'changed')
            with self.assertRaises(ValueError):
                annotate(data, notes, directory)
            image.write_bytes(b'test')
            annotate(data, notes, directory)
            self.assertIsNone(row['visualDraft'])
            self.assertEqual(row['previousDraft'], '25')
            self.assertEqual(page['status'], 'draft')
