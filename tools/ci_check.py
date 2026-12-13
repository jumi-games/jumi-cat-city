#!/usr/bin/env python3
"""CI gate for jumi-cat-city. Run: python3 tools/ci_check.py [--strict]

Checks:
  1. Trademark words must not appear anywhere in the repo
     (the forbidden brand terms are listed below; nothing else is grepped).
  2. Size budgets: index.html < 8 KiB (fail), any src/ file >= 40 KiB
     (warning), any functions/ file >= 40 KiB (warning).
  3. JS syntax: node --check on every .js/.mjs under functions/, src/,
     shared/, tests/ (via a temp .mjs copy so ESM parses regardless of
     package.json "type").
  4. Slice directories exist. Backend slices (functions/api, tests,
     tools) always fail the gate when missing; teammate slices
     (src, shared, docs, index.html) warn by default because they are
     built in parallel, and fail under --strict (use in real CI).
  5. wrangler.toml exists and does not fake a KV binding (an uncommented
     kv_namespaces block must carry a plausible real id, not a placeholder).

Exit code 0 = pass (warnings allowed), 1 = at least one failure.
"""
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STRICT = "--strict" in sys.argv

# Trademark terms that must never ship. This is the complete grep list.
TRADEMARK_RE = re.compile(r"模擬市民|Sims|Plumbob", re.IGNORECASE)

SKIP_DIRS = {".git", "node_modules", ".wrangler", "__pycache__"}
TEXT_SUFFIXES = {
    ".html", ".js", ".mjs", ".css", ".json", ".md", ".txt", ".toml",
    ".py", ".yml", ".yaml", ".svg", ".xml",
}

failures = []
warnings = []


def fail(msg):
    failures.append(msg)
    print(f"FAIL  {msg}")


def warn(msg):
    warnings.append(msg)
    print(f"WARN  {msg}")


def ok(msg):
    print(f"ok    {msg}")


def iter_files(base):
    if not base.exists():
        return
    for path in sorted(base.rglob("*")):
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        if path.is_file():
            yield path


# 1. Trademark grep -------------------------------------------------------
hits = []
for path in iter_files(ROOT):
    if path.suffix.lower() not in TEXT_SUFFIXES:
        continue
    # This file legitimately contains the search terms themselves.
    if path.resolve() == Path(__file__).resolve():
        continue
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        continue
    for i, line in enumerate(text.splitlines(), 1):
        if TRADEMARK_RE.search(line):
            hits.append(f"{path.relative_to(ROOT)}:{i}")
if hits:
    fail(f"trademark term found in: {', '.join(hits)}")
else:
    ok("trademark grep clean")

# 2. Size budgets ---------------------------------------------------------
index_html = ROOT / "index.html"
if index_html.exists():
    size = index_html.stat().st_size
    if size >= 8 * 1024:
        fail(f"index.html is {size} bytes (budget < 8192)")
    else:
        ok(f"index.html {size} bytes (< 8192)")
else:
    (fail if STRICT else warn)("index.html missing (frontend slice)")

for slice_name in ("src", "functions"):
    oversized = [
        f"{p.relative_to(ROOT)} ({p.stat().st_size} bytes)"
        for p in iter_files(ROOT / slice_name)
        if p.stat().st_size >= 40 * 1024
    ]
    if oversized:
        warn(f"{slice_name}/ files >= 40 KiB: {', '.join(oversized)}")
    elif (ROOT / slice_name).exists():
        ok(f"{slice_name}/ all files < 40 KiB")

# 3. JS syntax ------------------------------------------------------------
node = shutil.which("node")
js_files = [
    p
    for slice_name in ("functions", "src", "shared", "tests")
    for p in iter_files(ROOT / slice_name)
    if p.suffix in (".js", ".mjs")
]
if not node:
    fail("node not found on PATH; cannot syntax-check JS")
elif not js_files:
    warn("no JS files found to syntax-check")
else:
    bad = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, path in enumerate(js_files):
            probe = Path(tmp) / f"probe{i}.mjs"
            shutil.copyfile(path, probe)
            result = subprocess.run(
                [node, "--check", str(probe)],
                capture_output=True, text=True, timeout=30,
            )
            if result.returncode != 0:
                first = (result.stderr or result.stdout).strip().splitlines()
                bad.append(f"{path.relative_to(ROOT)}: {first[0] if first else 'syntax error'}")
    if bad:
        for line in bad:
            fail(f"JS syntax: {line}")
    else:
        ok(f"JS syntax clean ({len(js_files)} files)")

# 4. Slice directories ------------------------------------------------------
for rel in ("functions/api", "tests", "tools"):
    if (ROOT / rel).is_dir():
        ok(f"slice dir {rel}/ exists")
    else:
        fail(f"slice dir {rel}/ missing")
for rel in ("src", "shared", "docs"):
    if (ROOT / rel).is_dir():
        ok(f"slice dir {rel}/ exists")
    else:
        (fail if STRICT else warn)(f"slice dir {rel}/ missing (teammate slice)")

# 5. wrangler.toml / honest KV ---------------------------------------------
wrangler = ROOT / "wrangler.toml"
if not wrangler.exists():
    fail("wrangler.toml missing")
else:
    ok("wrangler.toml exists")
    uncommented = [
        line.strip()
        for line in wrangler.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    joined = "\n".join(uncommented)
    if "kv_namespaces" in joined:
        id_match = re.search(r'id\s*=\s*"([^"]*)"', joined)
        kv_id = id_match.group(1) if id_match else ""
        if not re.fullmatch(r"[0-9a-f]{32}", kv_id):
            fail(f"KV binding present but id {kv_id!r} is not a real namespace id (do not fake-bind)")
        else:
            ok("KV binding carries a plausible namespace id")
    else:
        ok("no KV binding claimed (fallback mode until KV is really created)")

# Summary -------------------------------------------------------------------
print(f"\n{len(failures)} failure(s), {len(warnings)} warning(s)"
      f"{' [strict]' if STRICT else ''}")
sys.exit(1 if failures else 0)
