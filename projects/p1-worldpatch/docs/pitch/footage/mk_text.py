import sys
from PIL import Image, ImageDraw, ImageFont
F = "/System/Library/Fonts/Supplemental/Futura.ttc"
BG, CREAM, LAV = (0x14, 0x12, 0x35), (0xF7, 0xEB, 0xD8), (0xC9, 0xB3, 0xEA)
def font(sz, idx=0): return ImageFont.truetype(F, sz, index=idx)
def card(out, big, small):
    im = Image.new("RGB", (1920, 1080), BG); d = ImageDraw.Draw(im)
    for r in range(380, 0, -4):  # soft violet glow
        a = int(40 * (1 - r / 380) ** 2); d.ellipse([960 - r * 1.6, 520 - r, 960 + r * 1.6, 520 + r], fill=(0x14 + a, 0x12 + a // 2, 0x35 + a * 2))
    f1, f2 = font(140), font(52)
    w = d.textlength(big, font=f1); d.text(((1920 - w) / 2, 400), big, font=f1, fill=CREAM)
    w = d.textlength(small, font=f2); d.text(((1920 - w) / 2, 600), small, font=f2, fill=LAV)
    im.save(out)
def label(out, text):
    im = Image.new("RGBA", (1920, 1080), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    f = font(64); d.text((130, 500), text, font=f, fill=CREAM + (255,))
    fs = font(24); t = "Lens Studio Preview capture"; w = d.textlength(t, font=fs); d.text((1920 - w - 40, 1035), t, font=fs, fill=LAV + (150,))
    im.save(out)
kind = sys.argv[1]
card(*sys.argv[2:5]) if kind == "card" else label(*sys.argv[2:4])
