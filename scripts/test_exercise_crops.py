import unittest
from PIL import Image, ImageDraw
from exercise_crops import cuts


class CropTest(unittest.TestCase):
    def test_avoids_ink(self):
        image = Image.new('L',(300,1000),255)
        ImageDraw.Draw(image).rectangle((0,490,299,495), fill=0)
        edges = cuts(image,[100,500])
        self.assertEqual(edges[1], (496, False))
        self.assertEqual(edges[-1], (1000, False))

    def test_uncertain(self):
        self.assertTrue(cuts(Image.new('L',(300,1000),0),[200])[0][1])

    def test_bad_order(self):
        for anchors in ([100,100],[100,50],[0],[1000]):
            with self.assertRaises(ValueError):
                cuts(Image.new('L',(300,1000)),anchors)
