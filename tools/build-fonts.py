"""画面で使う文字だけを抜き出した書体ファイルを作る。

  python tools/build-fonts.py <@fontsource の展開先>

  展開先には kaisei-decol と zen-kaku-gothic-new(どちらも SIL OFL 1.1)を置いておく。
"""
import re, sys
from pathlib import Path
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

src, root = Path(sys.argv[1]), Path(__file__).resolve().parent.parent
out = root / 'src/fonts'; out.mkdir(exist_ok=True)
read = lambda *g: ''.join(p.read_text('utf8') for k in g for p in sorted(root.glob(k)))
strip = lambda s: re.sub(r'(?m)^\s*//[^\n]*$', '', re.sub(r'(?s)/\*.*?\*/', '', s))  # 注釈の文字は要らない
everything = strip(read('index.html', 'src/main.js', 'src/app/*.js', 'src/render/*.js', 'src/assets.js'))
ascii_ = ''.join(map(chr, range(0x20, 0x7f)))
text = set(everything) | set(ascii_) | set('、。・「」()→←—–−×÷±≈∝≤≥°²³⁴½¼⅒√∞μπρθωαλσΩ…')
explain = (root / 'src/app/explain.js').read_text('utf8')
title = set('ころん、ことん。重力を変えてみる写真を撮るこの作品について' + ascii_) | set(''.join(re.findall(r"name: '([^']+)'", explain)))

def make(pkg, weight, chars, name):
    font = None; want = {ord(c) for c in chars if ord(c) >= 0x20}; parts = []
    for sub in ('japanese', 'latin', 'latin-ext', 'greek', 'cyrillic'):
        f = src / pkg / 'files' / f'{pkg}-{sub}-{weight}-normal.woff2'
        if not f.exists(): continue
        t = TTFont(f); have = set(t.getBestCmap()) & want
        if not have: continue
        want -= have; o = subset.Options(); o.flavor = None; o.layout_features = ['*'] if sub == 'japanese' else ['kern', 'liga']; o.name_IDs = [0, 13, 14]; o.notdef_outline = True; o.hinting = False
        s = subset.Subsetter(o); s.populate(unicodes=have); s.subset(t); p = out / f'~{name}-{sub}.ttf'; t.flavor = None; t.save(p); parts.append(p)
    font = Merger().merge([str(p) for p in parts]) if len(parts) > 1 else TTFont(parts[0])
    font.flavor = 'woff2'; dst = out / f'{name}.woff2'; font.save(dst)
    for p in parts: p.unlink()
    lost = ''.join(sorted(chr(c) for c in want))
    print(f'{dst.name}: {len(font.getBestCmap())} 字 {dst.stat().st_size / 1024:.0f}KB', f'/ 書体に無い字: {lost}' if lost else '')

make('kaisei-decol', 700, title, 'koton-title')
make('zen-kaku-gothic-new', 400, text, 'koton-text')
make('zen-kaku-gothic-new', 700, text, 'koton-text-bold')
for pkg in ('kaisei-decol', 'zen-kaku-gothic-new'): (out / f'OFL-{pkg}.txt').write_text((src / pkg / 'LICENSE').read_text('utf8'), 'utf8')
