# Embeds the favorite-star icons into filter.js as data URIs (local, no web requests).
# Uses icons/favorite/favorite-active.png when it exists; until the original
# filled crystalline star is supplied, the active state falls back to the
# previously shipped Lens star (LENS_ICONS.star), and filter.js says so.
import sys, base64, re
from pathlib import Path
ext = Path(sys.argv[1])
js = ext/'filter.js'
src = js.read_text()
uri = lambda p: 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode()
inactive = uri(ext/'icons/favorite/favorite-inactive.png')
active_file = ext/'icons/favorite/favorite-active.png'
active = f'"{uri(active_file)}"' if active_file.exists() else 'LENS_ICONS.star'
interim = 'false' if active_file.exists() else 'true'
line = f'const LENS_FAVORITE_ICONS={{inactive:"{inactive}",active:{active},activeInterim:{interim}}};'
if 'const LENS_FAVORITE_ICONS=' in src:
    src = re.sub(r'^const LENS_FAVORITE_ICONS=.*$', lambda m: line, src, count=1, flags=re.M)
else:
    src = re.sub(r'^(const LENS_ICONS=.*)$', lambda m: m.group(1) + '\n' + line, src, count=1, flags=re.M)
js.write_text(src)
print('active asset:', 'supplied' if active_file.exists() else 'INTERIM (old Lens star)')
