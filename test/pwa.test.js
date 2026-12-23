import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { pngSize } from '../brand/export.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('the web app manifest installs the UI in standalone mode', () => {
  const m = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(m.name, 'Videodyne');
  assert.equal(m.short_name, 'Videodyne');
  assert.equal(m.start_url, '/');
  assert.equal(m.display, 'standalone');
  assert.match(m.background_color, /^#[0-9a-f]{6}$/i);
  assert.match(m.theme_color, /^#[0-9a-f]{6}$/i);
  const sizes = m.icons.map((i) => i.sizes).sort();
  assert.ok(sizes.includes('192x192'), 'the manifest carries a 192 px icon');
  assert.ok(sizes.includes('512x512'), 'the manifest carries a 512 px icon');
  for (const i of m.icons) {
    assert.equal(i.type, 'image/png');
    const file = path.join(root, 'public', i.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(file), `${i.src} exists`);
    const { width, height } = pngSize(fs.readFileSync(file));
    assert.equal(`${width}x${height}`, i.sizes);
  }
});

test('index.html links the manifest, theme color and touch icon', () => {
  const html = read('public/index.html');
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<meta name="theme-color" content="#0a1030">/);
  assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="\/img\/icon-180\.png">/);
  const { width, height } = pngSize(fs.readFileSync(path.join(root, 'public/img/icon-180.png')));
  assert.equal(`${width}x${height}`, '180x180');
});

test('the server serves the manifest as application/manifest+json', async () => {
  const app = Fastify();
  app.register(fastifyStatic, { root: path.join(root, 'public'), prefix: '/' });
  const r = await app.inject({ method: 'GET', url: '/manifest.webmanifest' });
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /^application\/manifest\+json/);
  await app.close();
});
