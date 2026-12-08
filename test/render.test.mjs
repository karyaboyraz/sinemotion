// End-to-end: renders test/fixture with the CLI and checks the output with ffmpeg. Needs Chrome 157+ with a GPU and ffmpeg.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// a hung step fails the run instead of blocking it (the CLI has its own per-stage limits; this is the backstop)
setTimeout(() => { console.error('render test: timed out after 10 min'); process.exit(1); }, 600000).unref();
const T = 300000;   // per CLI call
const FF = process.env.FFMPEG_PATH || 'ffmpeg';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-test-'));
const pub = path.join(tmp, 'public'); fs.mkdirSync(pub);
const ff = (...a) => { const r = spawnSync(FF, ['-hide_banner', ...a], {encoding: 'utf8'}); assert.equal(r.status, 0, r.stderr); return r.stderr; };
ff('-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x0000ff:s=320x180:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(pub, 'clip.mp4'));
ff('-v', 'error', '-f', 'lavfi', '-i', 'sine=f=440:d=2', path.join(pub, 'tone.wav'));
const out = path.join(tmp, 'out.mp4');
const r = spawnSync(process.execPath, [path.join(HERE, '../cli.mjs'), 'render', path.join(HERE, 'fixture/video.tsx'), '-o', out, '--public', pub, '--jobs', '2'], {encoding: 'utf8', stdio: ['ignore', 'inherit', 'inherit'], timeout: T});
assert.equal(r.status, 0, 'render failed');

const info = ff('-i', out, '-map', '0:v', '-f', 'null', '-');
assert.match(info, /640x360/);
assert.equal(+/frame=\s*(\d+)/.exec(info.split('\n').reverse().find((l) => /frame=/.test(l)))[1], 90);
const px = (t) => { const b = spawnSync(FF, ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'crop=8:8:300:100', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {maxBuffer: 1e6}).stdout; return [b[0], b[1], b[2]]; };
const is = (c, want, name) => assert.ok(c.every((v, i) => Math.abs(v - want[i]) < 40), `${name}: got ${c}`);
is(px(10 / 30), [255, 0, 0], 'frame 10 red');
// grays decoded the way players do (honouring the stream's range/matrix tags) must come back within a few levels
const patch = (x) => [...spawnSync(FF, ['-v', 'error', '-ss', '0.2', '-i', out, '-frames:v', '1', '-vf', `crop=40:40:${x}:40`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {maxBuffer: 1e6}).stdout.subarray(0, 3)];
for (const [x, v] of [[40, 0x20], [140, 0x80], [240, 0xe0]]) assert.ok(patch(x).every((c) => Math.abs(c - v) <= 6), `gray ${v}: got ${patch(x)}`);
is(px(45 / 30), [0, 0, 255], 'frame 45 video (blue)');
is(px(75 / 30), [0, 255, 0], 'frame 75 green');
const vol = (a, b) => +/mean_volume: (-?[\d.]+)/.exec(ff('-ss', String(a), '-t', String(b - a), '-i', out, '-map', '0:a', '-af', 'volumedetect', '-f', 'null', '-'))[1];
assert.ok(vol(0, 1.8) < -60, 'silence before the audio starts');
assert.ok(vol(2.1, 2.45) > -30, 'tone during frames 60-74');
assert.ok(vol(2.55, 2.95) < -60, 'silence after its sequence ends');
// audio stops on its frame, not 5 ms late (alimiter's look-ahead delayed it and -t then cut the last 5 ms)
const ab = spawnSync(FF, ['-v', 'error', '-i', out, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], {maxBuffer: 1e8}).stdout;
const mono = new Float32Array(ab.buffer.slice(ab.byteOffset, ab.byteOffset + ab.length));
const end = (mono.findLastIndex((v) => Math.abs(v) > 0.01) + 1) / 48000;
assert.ok(Math.abs(end - 2.5) < 0.002, `tone ends at ${end} s, want 2.5 s (frame 75)`);

// --lufs keeps the full audio length (the audio of a looping Short must end where the video ends, not ~50 ms early) and reaches the target
const lout = path.join(tmp, 'lufs.mp4');
assert.equal(spawnSync(process.execPath, [path.join(HERE, '../cli.mjs'), 'render', path.join(HERE, 'fixture/video.tsx'), '-o', lout, '--public', pub, '--jobs', '2', '--lufs', '-14'], {stdio: 'inherit', timeout: T}).status, 0);
const pcm = spawnSync(FF, ['-v', 'error', '-i', lout, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], {maxBuffer: 1e8}).stdout;
assert.ok(Math.abs(pcm.length / 4 / 48000 - 3) < 0.025, `--lufs audio length ${pcm.length / 4 / 48000} s, want 3 s`);

// --audio-only: same mix without drawing or encoding
const wav = path.join(tmp, 'audio.wav');
assert.equal(spawnSync(process.execPath, [path.join(HERE, '../cli.mjs'), 'render', path.join(HERE, 'fixture/video.tsx'), '--audio-only', '-o', wav, '--public', pub], {stdio: 'inherit', timeout: T}).status, 0);
assert.match(ff('-i', wav, '-f', 'null', '-'), /Duration: 00:00:03\.00/);
const avol = (a, b) => +/mean_volume: (-?[\d.]+)/.exec(ff('-ss', String(a), '-t', String(b - a), '-i', wav, '-af', 'volumedetect', '-f', 'null', '-'))[1];
assert.ok(avol(0, 1.8) < -60 && avol(2.1, 2.45) > -30 && avol(2.55, 2.95) < -60, 'audio-only mix matches the video mix');

// <Audio trimAfter> stops at that source frame; muted clips are not mixed
fs.writeFileSync(path.join(tmp, 'trim.tsx'), `import React from 'react';\nimport {Audio, staticFile} from 'sinemotion';\nexport const config = {width: 64, height: 64, fps: 30, durationInFrames: 60};\nexport default () => <><Audio src={staticFile('tone.wav')} trimAfter={15} /><Audio src={staticFile('tone.wav')} muted /></>;\n`);
const twav = path.join(tmp, 'trim.wav');
assert.equal(spawnSync(process.execPath, [path.join(HERE, '../cli.mjs'), 'render', path.join(tmp, 'trim.tsx'), '--audio-only', '-o', twav, '--public', pub], {stdio: 'inherit', timeout: T}).status, 0);
const tvol = (a, b) => +/mean_volume: (-?[\d.]+)/.exec(ff('-ss', String(a), '-t', String(b - a), '-i', twav, '-af', 'volumedetect', '-f', 'null', '-'))[1];
assert.ok(tvol(0.1, 0.4) > -30 && tvol(0.6, 1.9) < -60, 'trimAfter ends the clip; muted adds nothing');

// a <canvas> drawn per frame (three.js, 2D) changes no DOM: every frame must still be captured, not repeated
fs.writeFileSync(path.join(tmp, 'canvas.tsx'), `import React, {useLayoutEffect, useRef} from 'react';\nimport {useCurrentFrame} from 'sinemotion';\nexport const config = {width: 64, height: 64, fps: 30, durationInFrames: 30};\nexport default () => { const f = useCurrentFrame(), r = useRef<HTMLCanvasElement>(null); useLayoutEffect(() => { const g = r.current!.getContext('2d')!; g.fillStyle = f < 15 ? '#ff0000' : '#0000ff'; g.fillRect(0, 0, 64, 64); }, [f]); return <canvas ref={r} width={64} height={64} />; };\n`);
const cmp4 = path.join(tmp, 'canvas.mp4');
assert.equal(spawnSync(process.execPath, [path.join(HERE, '../cli.mjs'), 'render', path.join(tmp, 'canvas.tsx'), '-o', cmp4, '--jobs', '1'], {stdio: 'inherit', timeout: T}).status, 0);
const cpx = (t) => { const b = spawnSync(FF, ['-v', 'error', '-ss', String(t), '-i', cmp4, '-frames:v', '1', '-vf', 'crop=8:8:28:28', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {maxBuffer: 1e6}).stdout; return [b[0], b[1], b[2]]; };
is(cpx(5 / 30), [255, 0, 0], 'canvas frame 5 red'); is(cpx(25 / 30), [0, 0, 255], 'canvas frame 25 blue (not a repeated frame)');

const still = path.join(tmp, 'still.png');
assert.equal(spawnSync(process.execPath, [path.join(HERE, '../cli.mjs'), 'still', path.join(HERE, 'fixture/video.tsx'), '--frame', '75', '-o', still, '--public', pub], {stdio: 'inherit', timeout: T}).status, 0);
assert.ok(fs.statSync(still).size > 1000);
assert.equal(spawnSync(process.execPath, [path.join(HERE, '../cli.mjs'), 'still', path.join(HERE, 'fixture/video.tsx'), '--frame', '10,75', '-o', path.join(tmp, 's-{frame}.png'), '--public', pub], {stdio: 'inherit', timeout: T}).status, 0);
assert.ok(fs.existsSync(path.join(tmp, 's-10.png')) && fs.existsSync(path.join(tmp, 's-75.png')), 'still: several frames');
// serve: warm preview server; an edited composition must show up on the next request (agents edit and look again)
const {spawn} = await import('node:child_process');
const net = await import('node:net');
const PORT = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const U = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, [path.join(HERE, '../cli.mjs'), 'serve', '--port', String(PORT), '--root', tmp, '--idle', '60'], {stdio: ['ignore', 'pipe', 'inherit']});
// ask as soon as the port is open (before Chrome is up), like bin/nm-still does: the request must wait, not crash the server
for (let i = 0; ; i++) { try { await fetch(`${U}/`); break; } catch { if (i > 300) throw new Error('serve did not start'); await new Promise((r) => setTimeout(r, 50)); } }
const comp = (c) => fs.writeFileSync(path.join(tmp, 'live.tsx'), `import React from 'react';\nexport const config = {width: 320, height: 180, fps: 30, durationInFrames: 10};\nexport default () => <div style={{position: 'absolute', inset: 0, background: '${c}'}} />;\n`);
const shot = async () => { const r = await fetch(`${U}/still?entry=live.tsx&frame=3`); assert.equal(r.status, 200, await r.clone().text()); const f = path.join(tmp, 'live.png'); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); return [...spawnSync(FF, ['-v', 'error', '-i', f, '-vf', 'crop=4:4:100:80', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {maxBuffer: 1e6}).stdout.subarray(0, 3)]; };
comp('#0000ff'); is(await shot(), [0, 0, 255], 'serve: first frame');
comp('#ffff00'); is(await shot(), [255, 255, 0], 'serve: edit is picked up');
// compositions + comp: pick by id, defaultProps merged under props, calculateMetadata({props}) sizes it; getLength uses the browser's SVG
fs.writeFileSync(path.join(tmp, 'multi.tsx'), `import React from 'react';\nimport {getLength} from 'sinemotion';\nconst C = ({c}: any) => <div style={{position: 'absolute', inset: 0, background: getLength('M0 0 L30 40') === 50 ? c : '#ff0000'}} />;\nexport const compositions = {a: {component: () => null, width: 10, height: 10}, b: {component: C, width: 64, height: 64, fps: 30, defaultProps: {c: '#00ff00', w: 320}, calculateMetadata: ({props}: any) => ({width: props.w, height: 180, durationInFrames: 10})}};\n`);
{ const r = await fetch(`${U}/still?entry=multi.tsx&comp=b&frame=3`); assert.equal(r.status, 200, await r.clone().text()); const f = path.join(tmp, 'multi.png'); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  is([...spawnSync(FF, ['-v', 'error', '-i', f, '-vf', 'crop=4:4:100:80', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {maxBuffer: 1e6}).stdout.subarray(0, 3)], [0, 255, 0], 'serve: compositions[comp] + defaultProps + getLength');
  assert.match(spawnSync(FF, ['-i', f], {encoding: 'utf8'}).stderr, /320x180/, 'calculateMetadata sets the size'); }
{ const t = Date.now(); assert.equal((await fetch(`${U}/still?entry=multi.tsx&comp=zzz`)).status, 500, 'unknown comp is an error');
  assert.ok(Date.now() - t < 20000, `a page error must fail fast, took ${Date.now() - t} ms`); }
// a missing image fails the frame instead of rendering it blank
fs.writeFileSync(path.join(tmp, 'broken.tsx'), `import React from 'react';\nexport const config = {width: 64, height: 64, fps: 30, durationInFrames: 1};\nexport default () => <img src="/public/nope.png" />;\n`);
{ const r = await fetch(`${U}/still?entry=broken.tsx`); assert.equal(r.status, 500); assert.match(await r.text(), /image failed to load/); }
// serve stays inside --root, and only answers requests addressed to this machine
assert.match(await (await fetch(`${U}/still?entry=../x.tsx`)).text(), /outside --root/);
{ const http = await import('node:http'); const code = await new Promise((r) => http.get({host: '127.0.0.1', port: PORT, path: '/', headers: {host: 'evil.example'}}, (res) => { res.resume(); r(res.statusCode); }));
  assert.equal(code, 403, 'foreign Host header is refused'); }
const bad = await fetch(`${U}/still?entry=missing.tsx`); assert.equal(bad.status, 500, 'serve: missing entry is an error, not a hang');
srv.kill();
await new Promise((r, j) => { srv.on('exit', r); setTimeout(() => j(new Error('serve did not exit on SIGTERM')), 8000); });

fs.rmSync(tmp, {recursive: true, force: true});
console.log('render ok');
