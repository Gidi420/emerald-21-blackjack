"""Rebuild ../index.html from the sources: python3 src/build.py"""
from pathlib import Path
d = Path(__file__).parent
html = (d / 'template.html').read_text().replace('/*ENGINE*/', (d / 'engine.js').read_text()).replace('/*MAIN*/', (d / 'main.js').read_text())
(d.parent / 'index.html').write_text(html)
print('index.html rebuilt')
