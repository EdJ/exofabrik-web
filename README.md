# exofabrik-web

The EXOFABRIK landing page: the live wordmark over a dithered planet, with the fleet rising into the mark.

Static files, no build step. Everything is served from this site; there are no third-party requests.

| File | What it is |
|---|---|
| `index.html` | The page: markup, styles, meta and link-preview tags |
| `main.js` | All animation: sky, wordmark, mark, launch streams, play button, live favicon |
| `fonts/` | Archivo (SIL OFL 1.1, licence in `fonts/OFL.txt`), instanced at its widest and subset to the letters the page sets |
| `favicon.ico`, `favicon.png`, `apple-touch-icon.png` | Static icons; the page animates the favicon while its tab is selected |
| `og.png` | 1200 × 630 link preview |
| `wordmark.png` | Still of the wordmark, shown only when JavaScript is off |
| `_headers` | Cloudflare Pages headers: content security policy, security headers, caching |

## Run locally

Serve the folder (the page uses root-relative paths, so opening the file directly won't load the fonts or script):

```sh
python3 -m http.server 8000
```

## Deploy

Cloudflare Pages: connect this repository, production branch `master`, no framework preset, empty build command, output directory `/`.

Analytics: in the Pages project, turn on Web Analytics (Metrics tab). Cloudflare injects its beacon, which is cookie-free; the content security policy already allows it.

## Behaviour

- `prefers-reduced-motion`: the page draws one still frame and shows a play button that starts the animation.
- All animation runs on one `requestAnimationFrame` clock, capped near 60 fps and paused while the tab is hidden.
