#!/usr/bin/env python3
"""Builds every Cruise Control package from src/ (one source of truth).

  python3 build.py

dist/chrome/                 Brave / Chrome / Edge, unpacked (Manifest V3)
dist/firefox/                Firefox 128+ desktop (page-world reader needs 128)
dist/cruise-control.user.js  Safari / iPhone via the Userscripts app
dist/*.zip                   the same folders zipped

Icons: after editing brand/svg or icons/favorite, run
  python3 scripts/embed_favorites.py src brand/svg
"""
import json, shutil, zipfile
from pathlib import Path
root = Path(__file__).resolve().parent
src, dist = root/'src', root/'dist'
GECKO_ID = '{88243e08-6f4a-45e5-be14-da771cfb2703}'
manifest = json.loads((src/'manifest.json').read_text())
version = manifest['version']
shutil.rmtree(dist, ignore_errors=True); dist.mkdir()
files = ['filter.js','bridge.js','popup.html','popup.css','manifest.json','CHANGES.md']

def copy(target):
    target.mkdir(parents=True)
    for f in files: shutil.copy(src/f, target/f)
    shutil.copytree(src/'icons', target/'icons', ignore=shutil.ignore_patterns('*-master.png'))

def zipdir(folder, name):
    with zipfile.ZipFile(dist/name, 'w', zipfile.ZIP_DEFLATED) as z:
        for p in sorted(folder.rglob('*')):
            if p.is_file(): z.write(p, p.relative_to(folder))

copy(dist/'chrome'); zipdir(dist/'chrome', f'cruise-control-{version}-chrome.zip')

copy(dist/'firefox')
ff = dict(manifest); ff.pop('minimum_chrome_version', None)
ff['browser_specific_settings'] = {'gecko': {'id': GECKO_ID, 'strict_min_version': '128.0',
                                             'data_collection_permissions': {'required': ['none']}}}
(dist/'firefox'/'manifest.json').write_text(json.dumps(ff, indent=2, ensure_ascii=False) + '\n')
zipdir(dist/'firefox', f'cruise-control-{version}-firefox.zip')

# Userscript: the page-world reader first (it must wrap fetch before Sniffies
# starts), then the panel. Both run in the page; settings use localStorage.
header = f"""// ==UserScript==
// @name         Cruise Control
// @namespace    cruise-control.local
// @version      {version}
// @description  Private map filters, favorites and match highlights. Works with Sniffies. Not affiliated with Sniffies.
// @match        https://sniffies.com/*
// @match        https://www.sniffies.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// ==/UserScript==
"""
(dist/'cruise-control.user.js').write_text(header + '\n' + (src/'bridge.js').read_text() + '\n' + (src/'filter.js').read_text())
print('built', version, '->', ', '.join(sorted(p.name for p in dist.iterdir())))
