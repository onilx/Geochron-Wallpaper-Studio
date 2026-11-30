import { generateArchive, imageCount } from './archive.js';
import { drawWallpaper } from './wallpaper.js';

const form = document.querySelector('#settings');
const controls = document.querySelector('#controls');
const startInput = document.querySelector('#start');
const hoursInput = document.querySelector('#hours');
const resolution = document.querySelector('#resolution');
const preview = document.querySelector('#preview');
const summary = document.querySelector('#summary');
const status = document.querySelector('#status');
const progress = document.querySelector('#progress');
const cancel = document.querySelector('#cancel');
let controller;

const now = new Date();
now.setSeconds(0, 0);
now.setMinutes(now.getMinutes() + 1);
const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
startInput.value = localDate.toISOString().slice(0, 16);

function settings() {
  const start = new Date(startInput.value);
  const hours = Number(hoursInput.value);
  imageCount(start, hours);
  return { start, hours };
}

function updatePreview() {
  try {
    const { start, hours } = settings();
    const [width, height] = resolution.value.split('x').map(Number);
    preview.width = width;
    preview.height = height;
    drawWallpaper(preview, start);
    summary.textContent = `${hours * 60} JPEG wallpapers · one per minute · ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
    status.textContent = '';
  } catch (error) {
    summary.textContent = error.message;
  }
}

form.addEventListener('input', updatePreview);
cancel.addEventListener('click', () => {
  controller?.abort();
  cancel.disabled = true;
  status.textContent = 'Cancelling…';
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (controller || !form.reportValidity()) return;
  const { start, hours } = settings();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = resolution.value.split('x').map(Number);
  controller = new AbortController();
  controls.disabled = true;
  cancel.hidden = false;
  cancel.disabled = false;
  progress.hidden = false;
  progress.value = 0;
  status.textContent = 'Generating wallpapers…';
  try {
    const blob = await generateArchive({
      start,
      hours,
      signal: controller.signal,
      render: async (date) => {
        drawWallpaper(canvas, date);
        const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
        if (!image) throw new Error('Could not create a wallpaper image.');
        return image.arrayBuffer();
      },
      onProgress: (update) => {
        if (controller.signal.aborted) return;
        if (update.phase === 'render') {
          progress.value = update.completed / update.total * 90;
          status.textContent = `Generated ${update.completed} of ${update.total} wallpapers…`;
        } else {
          progress.value = 90 + update.percent / 10;
          status.textContent = `Packing ZIP… ${Math.floor(update.percent)}%`;
        }
      },
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `geochron-${start.toISOString().replace(/[:.]/g, '-')}-${hours}h.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    progress.value = 100;
    status.textContent = `Ready! ${hours * 60} wallpapers downloaded. Extract the ZIP and set your slideshow to one minute.`;
  } catch (error) {
    status.textContent = controller.signal.aborted ? 'Generation cancelled. No ZIP downloaded.' : `Generation failed: ${error.message}`;
  } finally {
    controller = undefined;
    controls.disabled = false;
    cancel.hidden = true;
    canvas.width = canvas.height = 0;
  }
});

updatePreview();
