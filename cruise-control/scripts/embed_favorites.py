# Embeds the Cruise Control control icons (brand/svg) and the favorite stars
# (extension/icons/favorite) into filter.js as data URIs: local, no web requests.
# Usage: python3 embed_favorites.py <extension folder> <brand svg folder>
import sys, base64, re, json
from pathlib import Path
ext, svg = Path(sys.argv[1]), Path(sys.argv[2])
js = ext/'filter.js'; src = js.read_text()
png = lambda p: 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode()
svgu = lambda p: 'data:image/svg+xml;base64,' + base64.b64encode(p.read_bytes()).decode()
icons = {'filter': svgu(svg/'mark-small.svg')}
for name in ['settings','help','close','pause','play','check','refresh','add','remove']: icons[name] = svgu(svg/f'{name}.svg')
fav = {'inactive': png(ext/'icons/favorite/favorite-inactive.png'), 'active': png(ext/'icons/favorite/favorite-active.png'),
       'activeSource': 'Cruise Control design; replace icons/favorite/favorite-active.png if the original crystalline star turns up'}
line1 = 'const CC_ICONS=' + json.dumps(icons, separators=(',',':')) + ';'
line2 = 'const CC_FAVORITE_ICONS=' + json.dumps(fav, separators=(',',':')) + ';'
src = re.sub(r'^const (?:LENS|CC)_ICONS=.*$', lambda m: line1, src, count=1, flags=re.M)
src = re.sub(r'^const (?:LENS|CC)_FAVORITE_ICONS=.*$', lambda m: line2, src, count=1, flags=re.M)
js.write_text(src); print('embedded', len(icons), 'icons + 2 stars')
