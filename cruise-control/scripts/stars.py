import sys, base64, io
from PIL import Image
rgb, mask, outdir = sys.argv[1:4]
im = Image.open(rgb).convert('RGB'); a = Image.open(mask).convert('L')
master = im.copy(); master.putalpha(a)
master.save(f'{outdir}/favorite-inactive-master.png', optimize=True)
# Trim to the opaque star (ignore faint speckle), keep square, small padding.
bbox = a.point(lambda v: 255 if v > 128 else 0).getbbox()
x0,y0,x1,y1 = bbox; side = max(x1-x0, y1-y0); pad = int(side*0.04)
cx, cy = (x0+x1)//2, (y0+y1)//2; half = side//2 + pad
crop = master.crop((cx-half, cy-half, cx+half, cy+half))
small = crop.resize((96,96), Image.LANCZOS)
small.save(f'{outdir}/favorite-inactive.png', optimize=True)
print(master.size, bbox, crop.size)
