# exofabrik-web

The EXOFABRIK landing page: the live wordmark over a dithered planet, with the fleet rising into the mark.

It is a single static file, `index.html`, with no build step. The only external request is the Archivo font from Google Fonts.

## Run locally

Open `index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8000
```

## Deploy

Cloudflare Pages: connect this repository, leave the build command empty, and set the build output directory to `/`.

## Notes

- The page honours `prefers-reduced-motion`: it draws one still frame and shows a play button that starts the animation.
- All animation runs on a single `requestAnimationFrame` clock, capped near 60 fps and paused while the tab is hidden.
