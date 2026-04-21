# Nova — Cloudflare Pages Deployment

Fully integrated Nova stack. Scramjet builds automatically when you connect
this repo to Cloudflare Pages.

---

## Cloudflare Pages Setup

In the CF Pages dashboard when connecting this repo:

| Setting | Value |
|---|---|
| **Build command** | `bash build.sh` |
| **Build output directory** | `nova-pages/static` |
| **Root directory** | *(leave blank)* |
| **Node version** | `18` or higher |

**Environment variable** (Pages → Settings → Environment variables):

| Variable | Value |
|---|---|
| `NOVA_WISP_URL` | `wss://wisp.nova0.lol` |

That's it. Hit Save and Deploy.

---

## What the build does

`build.sh` runs on every deploy:

1. `cd scramjet-main && pnpm install && pnpm run build`
   → produces `scramjet-main/dist/scramjet.all.js` + `scramjet.sync.js`

2. Copies Scramjet engine → `nova-pages/static/scram/`

3. Copies BareMux (from scramjet's node_modules) → `nova-pages/static/baremux/`

4. Copies Epoxy transport (Wisp client) → `nova-pages/static/epoxy/`

5. CF Pages serves `nova-pages/static/` at `nova-2mk.pages.dev`

---

## Project structure

```
nova-deploy/
├── build.sh                    ← CF Pages build command
├── package.json                ← Tells CF to use pnpm
├── scramjet-main/              ← Scramjet source (built by CF)
└── nova-pages/
    ├── wrangler.toml
    ├── functions/
    │   └── nova-config.js      ← Injects wisp URL at request time
    └── static/
        ├── index.html          ← Nova shell (proxy scripts + full UI)
        ├── config.js           ← Wisp URL: wss://wisp.nova0.lol
        ├── store.js            ← Scramjet + BareMux bootstrap
        ├── sw.js               ← Service worker
        ├── _headers            ← COOP/COEP + WASM MIME types
        ├── _redirects          ← SPA + proxy route fallbacks
        ├── css/nova.css
        ├── js/nova.js
        ├── games.json
        ├── apps.json
        ├── assets/             ← Icons, backgrounds, themes
        │
        ├── scram/              ← Built by build.sh (not in repo)
        ├── baremux/            ← Built by build.sh (not in repo)
        └── epoxy/              ← Built by build.sh (not in repo)
```

---

## Changing the wisp server

Update `NOVA_WISP_URL` in the CF Pages dashboard → Environment variables.
No code change or redeploy needed — the Pages Function reads it at request time.
The `config.js` file also has it hardcoded as a fallback.

---

## Verify after deploy

Open DevTools → Console on `nova-2mk.pages.dev`. You should see:

```
[Nova] Wisp transport → wss://wisp.nova0.lol
```
# nova-0
