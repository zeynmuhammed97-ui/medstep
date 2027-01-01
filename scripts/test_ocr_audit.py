import unittest, runpy
from pathlib import Path
api=runpy.run_path(str(Path(__file__).with_name('ocr-audit.py')))
compare=api['compare']
class Audit(unittest.TestCase):
 def test_disagreement(self):
  r=compare('385020','385020','385920')
  self.assertEqual(r['status'],'draft')
  self.assertEqual(r['singleRead'],['385920'])
  self.assertEqual(r['candidateText'],'385020')
 def test_votes(self):
  r=compare('123','١٢٤ ١٢٤','124')
  self.assertEqual(r['numberVotes']['124'],2)
  self.assertEqual(r['numberSuggestions'][0]['possibleOriginals'],['123'])
  self.assertEqual(r['candidateText'],'123')
 def test_anchors(self):
  self.assertEqual(compare('حدد abc الآن','حدد العدد الآن','')['candidateText'],'حدد العدد الآن')
  self.assertFalse(compare('حدد abc الآن','حدد العدد الآن حدد الرقم الآن','')['wordSuggestions'])
 def test_symbols(self):
  self.assertEqual(compare('٣² + ۴ = ١٣','','')['checkMath'],['3² + 4 = 13'])
 def test_decimal(self):
  self.assertFalse(api['numbers']('123.456 ١٢٣٫٤٥٦'))
if __name__=='__main__':unittest.main()
