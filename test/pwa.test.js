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

test('index.html carries the standalone iOS metas and a covered viewport', () => {
  const html = read('public/index.html');
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="Videodyne">/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">/);
});

test('the phone layout pads safe areas with 100dvh and has no hover-only controls', () => {
  const css = read('public/style.css');
  assert.match(css, /height:\s*100vh;\s*height:\s*100dvh;/, '100dvh wins over the 100vh fallback');
  assert.match(css, /\.top\s*\{[^}]*env\(safe-area-inset-top/, 'the header clears the notch');
  assert.match(css, /\.keys\s*\{[^}]*env\(safe-area-inset-bottom/, 'the bottom bar clears the home bar');
  assert.match(css, /\.toolbar\s*\{[^}]*env\(safe-area-inset-left/, 'the toolbar keeps its side insets');
  const phone = css.slice(css.indexOf('@media (max-width: 480px)'));
  assert.ok(phone.startsWith('@media (max-width: 480px)'), 'a phone rule covers 375 and 390 pt widths');
  assert.match(phone, /\.player\s*\{\s*width:\s*100%/);
  assert.match(phone, /\.keys span\s*\{\s*display:\s*none/);
  for (const rule of css.matchAll(/([^{}]*:hover[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(rule[2], /display\s*:|visibility\s*:/, `hover must not toggle a control: ${rule[1].trim()}`);
  }
});

test('the Safari path prefers native HLS, falls back to webkit fullscreen and allows AirPlay', () => {
  const web = read('public/app.js');
  const html = read('public/index.html');
  assert.match(html, /<video id="video" playsinline x-webkit-airplay="allow"><\/video>/);
  assert.match(web, /video\.canPlayType\('application\/vnd\.apple\.mpegurl'\)/);
  assert.match(web, /if \(!nativeHls\(\) && window\.Hls\?\.isSupported\(\)\)/, 'hls.js is not built when the element plays HLS');
  assert.match(web, /video\.webkitEnterFullscreen/, 'iPhone Safari has no element fullscreen');
  assert.match(web, /video\.webkitDisplayingFullscreen/);
  assert.match(web, /'remote' in video/, 'the Remote Playback API is checked for AirPlay');
});

test('the Safari checks name what passed here and what is owed on a phone', () => {
  const doc = read('docs/CLIENTS.md');
  assert.match(doc, /## Safari on a phone/);
  assert.match(doc, /Verified here:/);
  assert.match(doc, /Not verified on\s+hardware/);
  assert.match(doc, /pairing PIN is for the native clients/);
});

test('the server serves the manifest as application/manifest+json', async () => {
  const app = Fastify();
  app.register(fastifyStatic, { root: path.join(root, 'public'), prefix: '/' });
  const r = await app.inject({ method: 'GET', url: '/manifest.webmanifest' });
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /^application\/manifest\+json/);
  await app.close();
});
