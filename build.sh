#!/usr/bin/env bash
set -e

echo "[Nova Build] =========================================="
echo "[Nova Build] Starting Nova + Scramjet build for CF Pages"
echo "[Nova Build] =========================================="

# ── 1. Install Scramjet dependencies ─────────────────────────────────────────
echo ""
echo "[Nova Build] Step 1/5 — Installing Scramjet dependencies..."
# Ensure pnpm is available (CF Pages may need this)
if ! command -v pnpm &>/dev/null; then
  echo "[Nova Build] pnpm not found — installing via npm..."
  npm install -g pnpm@9
fi
cd scramjet-main
pnpm install --frozen-lockfile

# ── 2. Create WASM stub ───────────────────────────────────────────────────────
echo ""
echo "[Nova Build] Step 2/5 — Creating WASM stub (JS-only build)..."
mkdir -p rewriter/wasm/out

cat > rewriter/wasm/out/wasm.js << 'WASMSTUB'
// Stub: no Rust toolchain. Scramjet uses JS rewriter fallback.
export class Rewriter {
  constructor(_opts) {}
  rewrite_js(input, base_url, source, module) { return { js: new Uint8Array(), map: null, scramtag: "", errors: [] }; }
  rewrite_js_bytes(input, base_url, source, module) { return { js: new Uint8Array(), map: null, scramtag: "", errors: [] }; }
  rewrite(input, meta) { return null; }
  free() {}
}
export function initSync(_opts) {}
WASMSTUB

cat > rewriter/wasm/out/wasm.d.ts << 'WASMTYPES'
export interface JsRewriterOutput {
  js: Uint8Array;
  map: Uint8Array | null;
  scramtag: string;
  errors: string[];
}
export class Rewriter {
  constructor(opts: any);
  rewrite_js(input: string, base_url: string, source: string, module: boolean): JsRewriterOutput;
  rewrite_js_bytes(input: Uint8Array, base_url: string, source: string, module: boolean): JsRewriterOutput;
  rewrite(input: any, meta: any): any;
  free(): void;
}
export function initSync(opts: { module: WebAssembly.Module }): void;
WASMTYPES

echo "[Nova Build] WASM stub created."

# ── 3. Patch rspack.config.js + build ────────────────────────────────────────
echo ""
echo "[Nova Build] Step 3/5 — Building Scramjet JS bundle..."

# Fix: rspack DefinePlugin injects COMMITHASH as bare `unknown` (no quotes) when
# git is not available, causing a ReferenceError at runtime. Ensure JSON.stringify wrap.
python3 - << 'PYFIX'
import re, sys
with open('rspack.config.js') as f:
    content = f.read()
# Idempotent: only replaces bare `return "unknown";` — leaves JSON.stringify form alone
fixed = re.sub(r'return\s+"unknown";', 'return JSON.stringify("unknown");', content)
count = fixed.count('JSON.stringify("unknown")')
if count == 0:
    print("[Nova Build] ERROR: Could not find COMMITHASH fallback in rspack.config.js")
    sys.exit(1)
with open('rspack.config.js', 'w') as f:
    f.write(fixed)
print(f"[Nova Build] COMMITHASH: {count} JSON.stringify(\"unknown\") instance(s) confirmed in rspack.config.js")
PYFIX

pnpm run build

echo "[Nova Build] Scramjet build complete. dist/ contains:"
ls -la dist/
cd ..

# ── 4. Assemble nova-pages/static ────────────────────────────────────────────
echo ""
echo "[Nova Build] Step 4/5 — Assembling static assets..."

mkdir -p nova-pages/static/scram
cp scramjet-main/dist/scramjet.all.js  nova-pages/static/scram/
cp scramjet-main/dist/scramjet.sync.js nova-pages/static/scram/
if [ -f "scramjet-main/dist/scramjet.wasm.wasm" ]; then
  cp scramjet-main/dist/scramjet.wasm.wasm nova-pages/static/scram/
  echo "[Nova Build] WASM binary included."
else
  echo "[Nova Build] No WASM binary — using JS rewriter fallback (normal for this build)."
fi

mkdir -p nova-pages/static/baremux
BAREMUX_DIST="scramjet-main/node_modules/@mercuryworkshop/bare-mux/dist"
if [ -f "$BAREMUX_DIST/index.js" ]; then
  cp "$BAREMUX_DIST/index.js"  nova-pages/static/baremux/
  cp "$BAREMUX_DIST/worker.js" nova-pages/static/baremux/
  echo "[Nova Build] BareMux copied."
else
  echo "[Nova Build] ERROR: BareMux not found"; exit 1
fi

mkdir -p nova-pages/static/epoxy
EPOXY_DIST="scramjet-main/node_modules/@mercuryworkshop/epoxy-transport/dist"
if [ -d "$EPOXY_DIST" ]; then
  cp -r "$EPOXY_DIST/." nova-pages/static/epoxy/
  echo "[Nova Build] Epoxy transport copied."
else
  echo "[Nova Build] ERROR: Epoxy not found"; exit 1
fi

# ── 5. Verify ─────────────────────────────────────────────────────────────────
echo ""
echo "[Nova Build] Step 5/5 — Verifying output..."

REQUIRED_FILES=(
  "nova-pages/static/index.html"
  "nova-pages/static/config.js"
  "nova-pages/static/store.js"
  "nova-pages/static/sw.js"
  "nova-pages/static/js/nova.js"
  "nova-pages/static/css/nova.css"
  "nova-pages/static/scram/scramjet.all.js"
  "nova-pages/static/scram/scramjet.sync.js"
  "nova-pages/static/baremux/index.js"
  "nova-pages/static/baremux/worker.js"
  "nova-pages/static/epoxy/index.mjs"
)

ALL_OK=true
for f in "${REQUIRED_FILES[@]}"; do
  if [ -f "$f" ]; then echo "  ✓ $f"
  else echo "  ✗ MISSING: $f"; ALL_OK=false; fi
done

if [ "$ALL_OK" = false ]; then
  echo "[Nova Build] ✗ Build failed."; exit 1
fi

echo ""
echo "[Nova Build] =========================================="
echo "[Nova Build] ✅ Build complete! Output: nova-pages/static"
echo "[Nova Build] Wisp: ${NOVA_WISP_URL:-wss://wisp.nova0.lol}"
echo "[Nova Build] =========================================="
