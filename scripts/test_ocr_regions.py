import runpy,unittest
from pathlib import Path
api=runpy.run_path(str(Path(__file__).with_name('ocr-regions.py')))
match=api['match']
def box(n,x=0,y=0):return dict(value=n,box=[x,y,60,20])
class Regions(unittest.TestCase):
 def test_conflict(self):
  self.assertTrue(match([box('385020',3)],[box('385920')])[0]['conflict'])
 def test_agreement(self):
  self.assertFalse(match([box('123')],[box('123')])[0]['conflict'])
 def test_separate(self):
  self.assertEqual(match([box('123')],[box('123',0,25)]),[])
 def test_ambiguous(self):
  self.assertEqual(match([box('123'),box('456',2)],[box('456')]),[])
 def test_digits(self):
  data='level\tleft\ttop\twidth\theight\ttext\n5\t1\t1\t9\t5\t١٢٣\n5\t1\t1\t9\t5\t1.234'
  self.assertEqual([t['value'] for t in api['tokens'](data)],['123'])
if __name__=='__main__':unittest.main()
