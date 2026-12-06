"""建置網站：把 src/ 內嵌成單一 index.html，連同 public/ 的 PWA 檔案一起放到 docs/（GitHub Pages 從這裡發布）。

用法：python3 tools/pwa.py
"""
import hashlib, pathlib, shutil, subprocess, sys

root = pathlib.Path(__file__).resolve().parent.parent
docs = root / 'docs'
if docs.exists():
    shutil.rmtree(docs)
docs.mkdir()
subprocess.run([sys.executable, str(root / 'tools' / 'build.py'), str(root / 'src'), str(docs / 'index.html')], check=True)
shutil.copytree(root / 'public', docs, dirs_exist_ok=True)

# 每次內容不同，service worker 的快取版本就跟著換，使用者重開就會拿到新版
h = hashlib.sha256()
for f in sorted(p for p in docs.rglob('*') if p.is_file() and p.name != 'sw.js'):
    h.update(f.read_bytes())
sw = docs / 'sw.js'
sw.write_text(sw.read_text(encoding='utf-8').replace('__VER__', h.hexdigest()[:10]), encoding='utf-8')
(docs / '.nojekyll').write_text('')
print('docs/ ready, cache', h.hexdigest()[:10])
