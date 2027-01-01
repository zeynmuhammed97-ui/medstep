import unittest
from PIL import Image, ImageDraw
from exercise_regions import badges


class BadgeTest(unittest.TestCase):
    def test_green_alone_is_insufficient(self):
        page = Image.new('RGB', (1190, 1622), 'white')
        draw = ImageDraw.Draw(page)
        for y in (200, 500, 600):
            draw.rectangle((1000, y, 1036, y+36), fill=(155, 200, 75))
        for y in (500, 600):
            draw.ellipse((1004, y+3, 1032, y+33), outline=(54, 45, 130), width=3)
        self.assertEqual(list(badges(page)), [500, 600])

    def test_blank(self):
        self.assertEqual(list(badges(Image.new('RGB', (800, 1200), 'white'))), [])

    def test_yellow_only_in_review(self):
        page = Image.new('RGB', (1190, 1622), 'white')
        draw = ImageDraw.Draw(page)
        for y in (300, 600):
            draw.rectangle((970, y, 1010, y+40), fill=(255, 246, 150))
        draw.ellipse((973, 303, 1007, 337), outline=(70, 50, 120), width=3)
        self.assertEqual(list(badges(page)), [])
        self.assertEqual(list(badges(page, review=True)), [300])
