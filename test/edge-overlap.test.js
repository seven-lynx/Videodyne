// The live edge across a run boundary, with an encoder that starts as slowly as the owner's does.
//
// Measured on the owner's server, read-only (2027-01-01): at the end of a run the newest segment stayed put
// for about 9 s while the next ffmpeg started - 2.0 s to start, 5.2 s to the first segment - against a 4 s
// target duration. The harness before this one read 4.2 s between runs because its ffmpeg booted fast on a
// short clip, so it never reproduced the live gap. The encoder here is the fake one (test/fake-encoder.mjs)
// given the measured start, and the channel is the real loop (test/edge-scenario.mjs): an ad break, then two
// programmes, so one ad-to-content and one title-to-title boundary are crossed.
//
// `overlap = false` is the loop as it was: one run, then the next. Everything else is the overlap.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fakeEncoders } from './fake-encoder.mjs';
import { runScenario, cleanup } from './edge-scenario.mjs';
import { checkPlaylist } from '../src/hlscheck.js';

const SEG = 4;        // SEG_SECONDS in src/broadcaster.js
const TOLERANCE = 1;  // the viewer polls once a second
const slow = () => fakeEncoders({ bootMs: 2000, firstMs: 5200, closeLagMs: 1000 });

const runOf = (uri) => uri.slice(0, uri.indexOf('_'));
const boundaries = (r) => r.gaps.filter((g) => runOf(g.from) !== runOf(g.to));
const show = (r) => boundaries(r).map((g) => `${g.from}->${g.to}=${g.gap}s`).join(' ');

test('before: with the measured slow start the edge stands still across each run boundary', async () => {
  const r = await runScenario({ enc: slow(), setup: (b) => { b.overlap = false; } });
  try {
    console.log(`before: ${show(r)}; max gap ${r.maxGap}s, peak encoders ${r.enc.peak}`);
    assert.ok(boundaries(r).length >= 2, `the scenario crossed ${boundaries(r).length} boundaries, not the two it is meant to`);
    assert.ok(r.maxGap > SEG + TOLERANCE + 2, `the edge stood still for ${r.maxGap}s at most: the slow start is not reproduced`);
    assert.equal(r.enc.peak, 1, 'one encoder at a time is what the loop did');
  } finally { cleanup(r); }
});

test('after: the edge advances across an ad-to-content and a title-to-title boundary within one target duration', async () => {
  const r = await runScenario({ enc: slow() });
  try {
    console.log(`after:  ${show(r)}; max gap ${r.maxGap}s, peak encoders ${r.enc.peak}`);
    assert.ok(boundaries(r).length >= 2, `the scenario crossed ${boundaries(r).length} boundaries`);
    assert.ok(r.maxGap <= SEG + TOLERANCE, `the edge stood still for ${r.maxGap}s: more than a target duration plus the poll`);
    assert.equal(r.enc.peak, 2, 'the overlap never had two encoders alive, or had more than two');
    assert.equal(r.enc.live.size, 0, 'an encoder outlived the channel');
  } finally { cleanup(r); }
});

test('the media sequence never goes back, and each new run carries exactly one discontinuity on its first segment', async () => {
  const r = await runScenario({ enc: slow() });
  try {
    let seq = -1, dseq = -1;
    for (const { t, pl } of r.lists) {
      assert.ok(pl.mediaSequence >= seq, `media sequence went back at t=${t}: ${seq} -> ${pl.mediaSequence}`);
      seq = pl.mediaSequence;
      assert.ok(pl.discontinuitySequence >= dseq, `discontinuity sequence went back at t=${t}`);
      dseq = pl.discontinuitySequence;
      assert.deepEqual(checkPlaylist(pl), [], `the playlist at t=${t} breaks a rule`);
    }
    const last = r.lists[r.lists.length - 1].pl;
    const marked = last.segs.filter((s) => s.disc).map((s) => s.uri);
    assert.ok(marked.length >= 1 && marked.every((u) => /_00000\.ts$/.test(u)), `a discontinuity sits on ${marked.join(', ')}, not only on a run's first segment`);
    // one tag per run boundary the window holds: the runs that start inside it
    const starts = last.segs.filter((s, i) => i > 0 && /_00000\.ts$/.test(s.uri)).length;
    assert.equal(marked.filter((u) => last.segs.findIndex((s) => s.uri === u) > 0).length, starts, 'a run start carries no discontinuity, or a segment inside a run carries one');
    // durations are the encoder's own: 4 s, but for the last segment of a piece
    for (const { pl } of r.lists) for (const s of pl.segs) assert.ok(s.dur > 0 && s.dur <= SEG + 0.001, `EXTINF ${s.dur} for ${s.uri}`);
  } finally { cleanup(r); }
});

test('a stop while both encoders are alive kills both and leaves no handle', async () => {
  let stoppedAt = -1, live = 0;
  const r = await runScenario({ enc: slow(), seconds: 60, each: (b, enc, t) => {
    if (stoppedAt < 0 && enc.live.size === 2) { stoppedAt = t; live = b.procs.size; b.stop(); }
  } });
  try {
    assert.ok(stoppedAt > 0, 'the scenario never had two encoders alive to stop');
    assert.equal(live, 2, 'the channel held one handle for two encoders');
    assert.equal(r.enc.live.size, 0, 'an encoder was left alive after the stop');
    assert.equal(r.b.procs.size, 0, 'a handle is still held');
    assert.ok(r.enc.killed >= 2, `only ${r.enc.killed} encoders were killed`);
    assert.equal(fs.existsSync(r.b.dir), false, 'the channel folder was not removed once both had closed');
  } finally { cleanup(r); }
});

test('an early run that cannot make its first segment does not stall the edge or raise the ceiling', async () => {
  const enc = fakeEncoders({ bootMs: 2000, firstMs: 5200, closeLagMs: 1000, failFirst: (rec) => rec.no === 2 });
  const r = await runScenario({ enc, seconds: 90 });
  try {
    console.log(`failed early run: ${show(r)}; max gap ${r.maxGap}s, peak encoders ${r.enc.peak}`);
    assert.ok(r.enc.peak <= 2, `${r.enc.peak} encoders alive at once`);
    assert.ok(r.seen.some((s) => runOf(s.uri) !== 'r1' && runOf(s.uri) !== 'r2'), 'the channel never went on after the failed run');
    assert.ok(r.maxGap <= SEG + 3, `the edge stood still for ${r.maxGap}s after the early run failed`);
    let seq = -1;
    for (const { pl } of r.lists) { assert.ok(pl.mediaSequence >= seq); seq = pl.mediaSequence; }
    // the failed run listed nothing
    assert.equal(r.seen.some((s) => runOf(s.uri) === 'r2'), false, 'a run that made no segment is on the playlist');
  } finally { cleanup(r); }
});

test('the run on air ending early, after the next piece started, leaves the next piece on the edge', async () => {
  // run 1 dies after its fifth segment: 20 s of the 28 s spot
  const enc = fakeEncoders({ bootMs: 2000, firstMs: 5200, closeLagMs: 1000, dieAfterSegs: (rec) => (rec.no === 1 ? 5 : null) });
  const r = await runScenario({ enc, seconds: 90 });
  try {
    assert.ok(r.enc.peak <= 2);
    assert.ok(r.seen.some((s) => runOf(s.uri) === 'r2'), 'the next piece never reached the edge');
    let seq = -1;
    for (const { pl } of r.lists) { assert.ok(pl.mediaSequence >= seq); seq = pl.mediaSequence; }
    assert.equal(r.enc.live.size, 0);
  } finally { cleanup(r); }
});

test('Skip ads while the next piece is being built kills both encoders, lists none of the early run, and carries on from the cut', async () => {
  let cutAt = -1, liveAtCut = 0;
  // a two-spot break, so the encoder started early is still inside the break the press cuts
  const r = await runScenario({ enc: slow(), seconds: 90, ads: [30, 30], each: (b, enc, t) => {
    if (cutAt < 0 && enc.live.size === 2) {
      cutAt = t; liveAtCut = enc.live.size;
      b.skipBreak(Date.now() / 1000);
    }
  } });
  try {
    assert.ok(cutAt > 0, 'the scenario never had two encoders alive to cut');
    assert.equal(liveAtCut, 2);
    assert.ok(r.enc.peak <= 2, `${r.enc.peak} encoders alive at once`);
    assert.ok(r.enc.killed >= 2, 'the cut left an encoder alive');
    // the run that was started early for the break's successor never airs: its segments are not on any playlist
    const early = r.enc.spawned[1].no;
    assert.equal(r.seen.some((s) => runOf(s.uri) === `r${early}`), false, 'the early run aired after the skip');
    let seq = -1;
    for (const { pl } of r.lists) { assert.ok(pl.mediaSequence >= seq, 'media sequence went back after the skip'); seq = pl.mediaSequence; }
    assert.ok(r.seen.some((s) => runOf(s.uri) === `r${r.enc.spawned[2]?.no}`), 'the channel did not carry on after the skip');
    assert.equal(r.enc.live.size, 0);
  } finally { cleanup(r); }
});

test('the channel does not run away from its schedule across many boundaries', async () => {
  // twelve 30 s programmes after the spot: an early start that only ever moved the schedule forward would add
  // about two seconds to the lead at every one of them, and the guide would be a minute wrong within the hour
  const leads = [];
  let last = null;
  const r = await runScenario({ enc: slow(), seconds: 340, programmes: Array(12).fill(30), each: (b, enc, t) => {
    if (b.loopCursor !== last) { last = b.loopCursor; leads.push(b.loopCursor - Date.now() / 1000); }
  } });
  try {
    console.log(`lead at each piece start: ${leads.map((x) => x.toFixed(0)).join(' ')}; max gap ${r.maxGap}s`);
    assert.ok(leads.length >= 9, `${leads.length} pieces started`);
    assert.ok(Math.max(...leads) <= 24, `the channel ran ${Math.max(...leads).toFixed(0)}s ahead of its schedule`);
    const tail = leads.slice(-4);
    assert.ok(Math.max(...tail) - Math.min(...tail) <= 2, `the lead is still moving at the end: ${tail.join(' ')}`);
    assert.ok(r.maxGap <= SEG + TOLERANCE, `the slower read stretched the edge to ${r.maxGap}s between segments`);
    assert.ok(r.enc.peak <= 2);
  } finally { cleanup(r); }
});
