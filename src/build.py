"""Rebuild ../index.html from the sources: python3 src/build.py"""
from pathlib import Path
d = Path(__file__).parent
read = lambda p: (d / p).read_text(encoding='utf-8')
html = read('template.html').replace('/*ENGINE*/', read('engine.js')).replace('/*MAIN*/', read('main.js'))
(d.parent / 'index.html').write_text(html, encoding='utf-8')
print('index.html rebuilt')
