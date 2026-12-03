#!/usr/bin/env python3
"""
Stamps a fresh cache-busting build version into index.html + version.json and pushes
changed files atomically to GitHub Pages (pachecokun/co-driver main branch).
Usage: uv run --with requests python scripts/deploy_gh_pages.py "Commit message"
"""
import base64
import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import requests

OWNER = "pachecokun"
REPO = "co-driver"
BRANCH = "main"
ROOT = Path(__file__).resolve().parent.parent

msg = sys.argv[1] if len(sys.argv) > 1 else "Deploy updated CO-DRIVER build"
ver = str(int(time.time()))

# 1. Stamp fresh ?v=<timestamp> into index.html (styles.css, main.js, AND every ./src/*.js in importmap!)
#    so mobile Safari & Chrome NEVER serve stale sub-modules like ./audio.js from HTTP disk cache!
index_path = ROOT / "index.html"
html = index_path.read_text(encoding="utf-8")
html = re.sub(r'(\./styles\.css)(\?v=[^"\']*)?', rf'\1?v={ver}', html)
html = re.sub(r'(\./src/main\.js)(\?v=[^"\']*)?', rf'\1?v={ver}', html)

imports_map = {
    "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/",
    "cannon-es": "https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js",
}
for js_file in sorted((ROOT / "src").glob("*.js")):
    rel_mod = f"./src/{js_file.name}"
    imports_map[rel_mod] = f"{rel_mod}?v={ver}"

importmap_block = (
    '  <script type="importmap">\n'
    + "\n".join("    " + line for line in json.dumps({"imports": imports_map}, indent=2).splitlines())
    + "\n  </script>"
)
html = re.sub(r'\s*<script type="importmap">.*?</script>', "\n" + importmap_block, html, flags=re.S)
index_path.write_text(html, encoding="utf-8")
(ROOT / "version.json").write_text(json.dumps({"version": ver}, indent=2) + "\n", encoding="utf-8")
print(f"Stamped build version v={ver} across CSS + all {len(list((ROOT / 'src').glob('*.js')))} JS modules")

token = subprocess.check_output(["gh", "auth", "token"], text=True).strip()
headers = {
    "Authorization": f"Bearer {token}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}
api = f"https://api.github.com/repos/{OWNER}/{REPO}"

r_ref = requests.get(f"{api}/git/ref/heads/{BRANCH}", headers=headers)
r_ref.raise_for_status()
parent_sha = r_ref.json()["object"]["sha"]
base_tree = requests.get(f"{api}/git/commits/{parent_sha}", headers=headers).json()["tree"]["sha"]

# Fetch current remote tree SHAs so we only upload changed/new files!
cur_tree = requests.get(f"{api}/git/trees/{base_tree}?recursive=1", headers=headers).json().get("tree", [])
remote_paths = {item["path"]: item["sha"] for item in cur_tree if item.get("type") == "blob"}

import hashlib
def git_blob_sha(data: bytes) -> str:
    hdr = f"blob {len(data)}\0".encode("utf-8")
    return hashlib.sha1(hdr + data).hexdigest()

SKIP_NAMES = {".DS_Store", ".git", "__pycache__", ".venv"}
to_upload = []
for p in sorted(ROOT.rglob("*")):
    if not p.is_file():
        continue
    rel = p.relative_to(ROOT)
    if any(part in SKIP_NAMES for part in rel.parts) or rel.suffix == ".log":
        continue
    rel_s = rel.as_posix()
    raw = p.read_bytes()
    if remote_paths.get(rel_s) != git_blob_sha(raw):
        to_upload.append((rel_s, raw))

if not to_upload:
    print("Nothing changed to deploy.")
    sys.exit(0)

print(f"Uploading {len(to_upload)} changed files: {[p for p, _ in to_upload]}")

def upload_blob(item):
    rel_s, raw = item
    b64 = base64.b64encode(raw).decode("ascii")
    rb = requests.post(f"{api}/git/blobs", headers=headers, json={"content": b64, "encoding": "base64"})
    rb.raise_for_status()
    return {"path": rel_s, "mode": "100644", "type": "blob", "sha": rb.json()["sha"]}

with ThreadPoolExecutor(max_workers=8) as pool:
    entries = list(pool.map(upload_blob, to_upload))

rt = requests.post(f"{api}/git/trees", headers=headers, json={"base_tree": base_tree, "tree": entries})
rt.raise_for_status()
rc = requests.post(
    f"{api}/git/commits",
    headers=headers,
    json={"message": f"{msg} (v={ver})", "tree": rt.json()["sha"], "parents": [parent_sha]},
)
rc.raise_for_status()
requests.patch(f"{api}/git/refs/heads/{BRANCH}", headers=headers, json={"sha": rc.json()["sha"]}).raise_for_status()
print(f"Deployed v={ver} to https://{OWNER}.github.io/{REPO}/ @ {rc.json()['sha'][:8]}!")
