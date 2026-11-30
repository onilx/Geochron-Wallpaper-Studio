# Geochron-Wallpaper-Studio

A pseudo-live desktop background, generated entirely in your browser. Preview a
world-clock wallpaper with an approximate solar daylight chart, choose a start
time and 1–24 hours, and download a ZIP containing one JPEG for every minute.
Full HD, QHD, and 4K sizes are available. Images are numbered in chronological
order; city clocks use their own time zones, including daylight saving time.

## Run locally

Requires Node.js 20 (20.19+) or 22.12+.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. `npm run build` creates a static site in
`dist/`; `npm run preview` serves that build. `npm test` checks the minute
timeline, ZIP contents, input validation, and cancellation.

## Use as your desktop background

1. Choose the local time you intend to start the slideshow and the number of
   hours to generate. Allow time for generation before the selected start time.
2. Download and extract the ZIP to a dedicated folder.
3. In your operating system's background settings, select a slideshow using
   that folder, set the interval to **one minute**, and **disable shuffle**.
   Keep the images sorted by filename and start with the first image.
4. If you start late, right-click the desktop and select **Next desktop
   background**, or the equivalent action, once for each elapsed minute.

For example, one hour produces 60 images from the start time through 59 minutes
later. The slideshow is not automatically synchronized with your clock; it
repeats after the last image. Generate a new set for subsequent hours.
Sleep, pauses, and system-specific slideshow behavior can cause drift.
On Windows, use **Settings → Personalization → Background → Slideshow**.
Other desktops may need a slideshow utility if their built-in settings do not
support one-minute intervals or ordered playback.

No images are uploaded. Longer runs and higher resolutions take more time and
memory; start with one hour at Full HD. Cancellation discards the generated
images without downloading a partial ZIP. If packing is already underway,
cancellation takes effect when packing finishes.