import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { generateArchive, imageCount, imageName } from './archive.js';

test('validates the start time and bounded whole-hour duration', () => {
  const start = new Date('2026-11-30T23:30:00Z');
  assert.equal(imageCount(start, 1), 60);
  assert.equal(imageCount(start, 24), 1440);
  for (const hours of [0, -1, 1.5, 25, NaN, Infinity]) {
    assert.throws(() => imageCount(start, hours));
  }
  assert.throws(() => imageCount(new Date('invalid'), 1));
});

test('exports exactly one image per minute in filename order across midnight', async () => {
  const start = new Date('2026-11-30T23:30:00Z');
  const dates = [];
  const updates = [];
  const blob = await generateArchive({
    start,
    hours: 1,
    render: async (date) => {
      dates.push(date.getTime());
      return new TextEncoder().encode(date.toISOString());
    },
    onProgress: (update) => updates.push(update),
  });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const names = Object.keys(zip.files).sort();
  assert.equal(names.length, 60);
  assert.equal(names[0], '0001-20261130T2330Z.jpg');
  assert.equal(names[59], '0060-20261201T0029Z.jpg');
  assert.equal(await zip.file(names[59]).async('string'), '2026-12-01T00:29:00.000Z');
  dates.forEach((date, index) => assert.equal(date, start.getTime() + index * 60_000));
  assert.equal(start.toISOString(), '2026-11-30T23:30:00.000Z');
  assert.equal(updates.filter(({ phase }) => phase === 'render').length, 60);
  assert.equal(updates.at(-1).phase, 'zip');
  assert.equal(updates.at(-1).percent, 100);
});

test('sequence prefixes sort correctly beyond 999 images', () => {
  const date = new Date('2026-11-30T12:00:00Z');
  assert.ok(imageName(998, date) < imageName(999, date));
  assert.match(imageName(1439, date), /^1440-/);
});

test('cancellation stops rendering without returning an archive', async () => {
  const controller = new AbortController();
  let rendered = 0;
  await assert.rejects(generateArchive({
    start: new Date(),
    hours: 1,
    signal: controller.signal,
    render: async () => {
      rendered++;
      controller.abort();
      return new Uint8Array();
    },
  }), { name: 'AbortError' });
  assert.equal(rendered, 1);
});

test('render failures propagate rather than producing a partial download', async () => {
  await assert.rejects(generateArchive({
    start: new Date(),
    hours: 1,
    render: async () => { throw new Error('Image encoding failed'); },
  }), /Image encoding failed/);
});
