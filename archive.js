import JSZip from 'jszip';

export function imageCount(start, hours) {
  if (!(start instanceof Date) || !Number.isFinite(start.getTime())) {
    throw new Error('Choose a valid start time.');
  }
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) {
    throw new Error('Choose a whole number of hours between 1 and 24.');
  }
  return hours * 60;
}

export function imageName(index, date) {
  const timestamp = date.toISOString().replace(/[-:]/g, '').slice(0, 13);
  return `${String(index + 1).padStart(4, '0')}-${timestamp}Z.jpg`;
}

export async function generateArchive({ start, hours, render, onProgress = () => {}, signal }) {
  const count = imageCount(start, hours);
  const zip = new JSZip();
  for (let index = 0; index < count; index++) {
    signal?.throwIfAborted();
    const date = new Date(start.getTime() + index * 60_000);
    const image = await render(date);
    signal?.throwIfAborted();
    zip.file(imageName(index, date), image);
    onProgress({ phase: 'render', completed: index + 1, total: count });
  }
  signal?.throwIfAborted();
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', streamFiles: true }, ({ percent }) => {
    onProgress({ phase: 'zip', percent });
  });
  signal?.throwIfAborted();
  return blob;
}
