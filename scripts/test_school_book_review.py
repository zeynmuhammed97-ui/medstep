import hashlib, json, runpy, unittest
from pathlib import Path
from tempfile import TemporaryDirectory
build=runpy.run_path(str(Path(__file__).with_name('school-book-review.py')))['build']

class ReviewTest(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        (self.root/'pages').mkdir()
        (self.root/'pages/0002.png').write_bytes(b'image')
        self.digest=hashlib.sha256(b'image').hexdigest()
        self.data=dict(source=dict(sha256='a'*64,id='sha256:'+'a'*64,grade=5,subject='math',edition='test',volume='1',pdfPageCount=2),
                       pages=[dict(pdfPage=2,printedPage=1,image='pages/0002.png',imageSha256=self.digest,review='draft',
                                   candidateText='تدرب\nجدول 1 2 3 4\n2+3=5\n<script>alert(1)</script>')])
        (self.root/'bundle.json').write_text(json.dumps(self.data))
        self.out=self.root/'result'
    def test_drafts(self):
        build(self.root,self.out)
        p=json.loads((self.out/'bundle.json').read_text())['pages'][0]
        self.assertEqual(p['review'],'draft')
        self.assertEqual(p['reviewHints']['hints']['math'],[3])
        self.assertNotIn('<script>',(self.out/'index.html').read_text())
    def test_changed_image(self):
        (self.root/'pages/0002.png').write_bytes(b'different')
        with self.assertRaisesRegex(ValueError,'Image changed'): build(self.root,self.out)
    def test_changed_mapping(self):
        self.data['pages'][0].update(review='reviewed',printedPage=3,reviewedImageSha256=self.digest)
        prior=self.root/'prior.json'
        prior.write_text(json.dumps(self.data))
        with self.assertRaisesRegex(ValueError,'mapping changed'): build(self.root,self.out,prior)
    def test_wrong_grade(self):
        self.data['source']['grade']=6
        prior=self.root/'prior.json'
        prior.write_text(json.dumps(self.data))
        with self.assertRaisesRegex(ValueError,'Different source'): build(self.root,self.out,prior)
if __name__=='__main__': unittest.main()
