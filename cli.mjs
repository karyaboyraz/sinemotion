#!/usr/bin/env node
// sinemotion CLI: bundle a composition, render it in parallel Chrome tabs (GPU + hardware H.264), mix audio with ffmpeg.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HELP = `sinemotion: fast React → MP4 renderer (Chrome GPU + hardware encoding)

  sinemotion render <video.tsx> [-o out.mp4] [options]
  sinemotion still  <video.tsx> --frame <n>[,<n>...] [-o frame.png] [options]   (several frames: frame-<n>.png, or {frame} in -o)
  sinemotion serve  [--port 7311] [--root <dir>] [--idle <sec>]   preview server: GET /still?entry=&comp=&frame=&props=<json|file>&scale= → PNG
                    (Chrome stays open; every request re-bundles, so edits show up immediately)

options
  --comp <id>                 pick one of the entry's \`compositions\` (instead of its default export)
  --props <file.json | json>  props for the composition
  --public <dir>              static files, served at staticFile('...') (default: <video dir>/public)
  --jobs <n>                  parallel tabs (default: 4)
  --scale <x>                 output size multiplier (e.g. 0.5 for a fast preview)
  --frames <a-b>              render only frames [a, b)
  --lufs <n>                  loudness-normalize the mix (e.g. -14)
  --encoder <hardware|software>  H.264 encoder (default hardware). On many-core CPUs software can be ~2x faster
  --qp <0-51>                 constant quality (H.264 quantizer; lower = better and bigger; default 23)
  --audio-only                write only the mixed audio (-o x.wav / x.m4a); no GPU needed
  --remotion                  map \`import ... from 'remotion'\` to sinemotion's compatible API
  --chrome <path>             Chrome 157+ executable (or env CHROME_PATH)
  --allow-software-gl         render without a GPU (SwiftShader; slow, for servers without one)
  --keep                      keep the work directory
env: FFMPEG_PATH (default ffmpeg), CHROME_ARGS (extra Chrome flags)`;

// ---------- args ----------
const argv = process.argv.slice(2);
const cmd = argv[0];
const SERVE = cmd === 'serve';
if (!SERVE && (!['render', 'still'].includes(cmd) || !argv[1])) { console.log(HELP); process.exit(!cmd || ['help', '--help', '-h'].includes(cmd) ? 0 : 2); }
let entry = SERVE ? null : path.resolve(argv[1]);
const opt = (k, d) => { const i = argv.findIndex((a) => a === `--${k}` || (k === 'out' && a === '-o')); return i < 0 ? d : argv[i + 1]; };
const has = (k) => argv.includes(`--${k}`);
if (entry && !fs.existsSync(entry)) fail(`not found: ${entry}`);
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
if (cmd === 'render' && spawnSync(FFMPEG, ['-version']).error) fail(`ffmpeg not found (${FFMPEG}): install it or set FFMPEG_PATH`);
const JOBS = Math.max(1, +opt('jobs', 4));
const AUDIO_ONLY = has('audio-only');
const ENCODER = opt('encoder', 'hardware');   // software is often faster on many-core CPUs (measured: 9800X3D 405 fps vs RTX 3090 NVENC 215 fps at 1440p)
if (!['hardware', 'software'].includes(ENCODER)) fail('--encoder must be hardware or software');
const QP = opt('qp', '23');   // measured (bench/): 23 beats Remotion's default quality at a similar size; the encoders' own VBR undershot to ~4 Mbit/s
if (!(/^\d+$/.test(QP) && +QP <= 51)) fail('--qp takes 0-51, e.g. --qp 23');   // run the composition only to mix its audio (no GPU, no video)
// serve mode changes these per request (the HTTP handler below reads them at request time)
let publicDir = entry ? path.resolve(opt('public', path.join(path.dirname(entry), 'public'))) : null;
const propsArg = opt('props', '{}');
let props = propsArg.trim().startsWith('{') ? JSON.parse(propsArg) : JSON.parse(fs.readFileSync(propsArg, 'utf8'));
let work = fs.mkdtempSync(path.join(os.tmpdir(), 'sinemotion-'));
let REMOTION = has('remotion'), SCALE = opt('scale', 1), COMP = opt('comp', '');
// serve: requests queue on `chain`, which opens once Chrome is up (the port listens earlier)
let idleT = null, ready; let chain = new Promise((r) => (ready = r));
function fail(m) { console.error('sinemotion: ' + m); process.exit(1); }

// ---------- bundle ----------
const t0 = Date.now();
const esbuild = (await import('esbuild')).default;
// one React for both the engine and the composition: prefer the user's project, fall back to ours
const resolveFrom = (id) => { for (const base of [entry, path.join(HERE, 'cli.mjs')]) { try { return createRequire(base).resolve(id); } catch {} } return null; };
const build = async () => { await esbuild.build({
	entryPoints: [path.join(HERE, 'src/page.tsx')], bundle: true, outfile: path.join(work, 'page.js'), format: 'esm', target: 'chrome120',
	jsx: 'automatic', minify: true, logLevel: 'error', logOverride: {'import-is-undefined': 'error'},   // e.g. a Remotion API --remotion does not have: fail, never render undefined
	 define: {'process.env.NODE_ENV': '"production"'},
	loader: {'.png': 'file', '.jpg': 'file', '.jpeg': 'file', '.webp': 'file', '.svg': 'file', '.ttf': 'file', '.otf': 'file', '.woff': 'file', '.woff2': 'file', '.mp4': 'file', '.webm': 'file', '.mp3': 'file', '.wav': 'file'},
	plugins: [{name: 'sinemotion', setup(b) {
		b.onResolve({filter: /^SINEMOTION_ENTRY$/}, () => ({path: entry}));
		b.onResolve({filter: /^(sinemotion|novamotion)$/}, () => ({path: path.join(HERE, 'src/index.tsx')}));   // novamotion: the project's earlier name
		if (REMOTION) b.onResolve({filter: /^(remotion|@remotion\/media)$/}, () => ({path: path.join(HERE, 'src/remotion.tsx')}));
		b.onResolve({filter: /^react(-dom)?(\/.*)?$/}, (a) => { const p = resolveFrom(a.path); return p ? {path: p} : undefined; });
	}}],
});
fs.writeFileSync(path.join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body{margin:0;background:#000;overflow:hidden}</style><script type="module" src="/page.js"></script>');
fs.writeFileSync(path.join(work, 'props.json'), JSON.stringify(props));
};
if (!SERVE) await build();

// ---------- server: bundle, props, public files (with Range for video), encoded chunks ----------
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'};
const sinks = new Map();
const server = http.createServer((req, res) => {
	// only this machine may talk to the server: a web page that rebinds its DNS to 127.0.0.1 still sends its own Host
	if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403); return res.end(); }
	const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
	if (SERVE && url === '/still') return still(req, res);
	if (req.method === 'POST' && url.startsWith('/chunk/')) {
		const sink = sinks.get(url.slice(7));
		if (!sink) { res.writeHead(404); return res.end(); }
		req.on('data', (d) => { if (!sink.stdin.write(d)) { req.pause(); sink.stdin.once('drain', () => req.resume()); } });
		return req.on('end', () => res.end('ok'));
	}
	const file = url === '/' ? path.join(work, 'index.html') : url.startsWith('/public/') ? path.join(publicDir, url.slice(8)) : path.join(work, url);
	const rel = path.relative(url.startsWith('/public/') ? publicDir : work, file);
	if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
	const size = fs.statSync(file).size, type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
	const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
	if (m) {
		const a = m[1] ? +m[1] : size - +m[2], b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
		res.writeHead(206, {'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes'});
		return fs.createReadStream(file, {start: a, end: b}).pipe(res);
	}
	res.writeHead(200, {'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes'});
	fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(SERVE ? +opt('port', 7311) : 0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---------- browser ----------
// startup watchdog: Chrome sometimes hangs at launch / first page with no child processes (seen on Windows); exit so the caller can retry
const watchdog = (ms, what) => { const t = setTimeout(() => { console.error(`sinemotion: ${what} did not finish in ${ms / 1000} s (Chrome hung?), exiting`); process.exit(3); }, ms); return () => clearTimeout(t); };
let startup = watchdog(+(process.env.NM_STARTUP_TIMEOUT || 150) * 1000, 'Chrome start + first page');
const {chromium} = await import('playwright-core');
const chromePath = opt('chrome', process.env.CHROME_PATH) || [
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
].find((p) => fs.existsSync(p));
if (!chromePath) fail('Chrome not found: install Chrome 157+ or pass --chrome <path>');
const browser = await chromium.launch({executablePath: chromePath, args: [
	...(process.platform === 'darwin' ? ['--use-angle=metal'] : process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
	'--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-watchdog', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
	// headless/background windows throttle frame production; HTML-in-Canvas waits for a paint every frame
	'--disable-backgrounding-occluded-windows', '--disable-frame-rate-limit', '--disable-gpu-vsync',
	...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(' ') : []),
]});
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]); fs.rmSync(work, {recursive: true, force: true}); process.exit(1); });
const major = +browser.version().split('.')[0];
if (major < 157) fail(`Chrome ${browser.version()} is too old: HTML-in-Canvas needs 157+`);
const errors = [], warned = new Set();
const warn = (t) => { if (!warned.has(t)) { warned.add(t); console.log('\n' + t); } };
const openPage = async () => {
	const meta = await (async () => {
		const p = await browser.newPage();
		p.on('pageerror', (e) => errors.push(String(e.stack || e)));
		p.on('console', (m) => { const t = m.text(); if (t.startsWith('NM:progress')) progress(t); else if (t.startsWith('NM:prof')) console.log('\n' + t); else if (m.type() === 'warning' && t.startsWith('sinemotion:')) warn(t); else if (m.type() === 'error') errors.push(t + (m.location()?.url ? ` (${m.location().url})` : '')); });
		await p.goto(`${base}/?scale=${SCALE}${COMP ? '&comp=' + encodeURIComponent(COMP) : ''}${AUDIO_ONLY ? '&audio=1' : ''}${ENCODER === 'software' ? '&hw=prefer-software' : ''}&qp=${QP}${process.env.NM_QUERY ? '&' + process.env.NM_QUERY : ''}`);
		// a composition that throws while loading never sets window.sinemotion: stop at the first page error
		for (const t = Date.now(); !errors.length && !(await p.evaluate(() => !!window.sinemotion)); ) {
			if (Date.now() - t > 120000) throw new Error('the page did not load in 120 s');
			await new Promise((r) => setTimeout(r, 50));
		}
		if (errors.length) throw new Error('page error:\n' + errors.slice(0, 4).join('\n'));
		const info = await p.evaluate(() => ({fps: sinemotion.fps, n: sinemotion.durationInFrames, w: sinemotion.width, h: sinemotion.height, gpu: sinemotion.gpu()}));
		await p.setViewportSize({width: info.w, height: info.h});
		return {p, ...info};
	})();
	if (!AUDIO_ONLY && !has('allow-software-gl') && /swiftshader|llvmpipe|basic render|warp/i.test(meta.gpu)) throw new Error(`no hardware GPU in Chrome (${meta.gpu}); pass --allow-software-gl to render on the CPU anyway (slow)`);
	return meta;
};
const done = new Map();
let lastLog = 0;
const progress = (t) => {
	const [, job, n] = t.split(' ');
	done.set(job, +n);
	if (Date.now() - lastLog > 2000) {
		lastLog = Date.now();
		const s = [...done.values()].reduce((a, b) => a + b, 0), line = `  ${s} frames, ${(s / ((Date.now() - tR) / 1000)).toFixed(0)} fps`;
		process.stdout.write(process.stdout.isTTY ? `\r${line}   ` : line + '\n');   // logs and pipes get one line per update
	}
};
let tR = Date.now();

// ---------- serve: one request at a time, re-bundle, render the frame in the warm browser, exit after --idle seconds ----------
function armIdle() { clearTimeout(idleT); idleT = setTimeout(async () => { await browser.close().catch(() => {}); process.exit(0); }, 1000 * +opt('idle', 1800)); }
async function still(req, res) {
	const q = new URL(req.url, 'http://x').searchParams;
	const job = chain.then(async () => {
		clearTimeout(idleT);
		const root = path.resolve(opt('root', '.'));
		const under = (p) => { const f = path.resolve(root, p); const r = path.relative(root, f); if (r.startsWith('..') || path.isAbsolute(r)) throw new Error('outside --root: ' + p); return f; };
		entry = under(q.get('entry') || '');
		if (!fs.existsSync(entry)) throw new Error('not found: ' + entry);
		publicDir = under(q.get('public') || path.join(path.dirname(entry), 'public'));
		const pa = q.get('props') || '{}'; props = JSON.parse(pa.trim().startsWith('{') ? pa : fs.readFileSync(under(pa), 'utf8'));   // JSON or a file under --root
		REMOTION = q.get('remotion') === '1'; SCALE = q.get('scale') || 1; COMP = q.get('comp') || '';
		fs.rmSync(work, {recursive: true, force: true}); work = fs.mkdtempSync(path.join(os.tmpdir(), 'sinemotion-'));
		await build();
		errors.length = 0;
		const pg = await openPage();
		try {
			const url = await pg.p.evaluate((g) => sinemotion.still(g), +(q.get('frame') || 0));
			if (errors.length) throw new Error('page error:\n' + errors.slice(0, 4).join('\n'));
			return Buffer.from(url.split(',')[1], 'base64');
		} finally { await pg.p.close().catch(() => {}); }
	});
	chain = job.catch(() => {}).finally(armIdle);
	try { const png = await job; res.writeHead(200, {'Content-Type': 'image/png', 'Content-Length': png.length}); res.end(png); }
	catch (e) { res.writeHead(500, {'Content-Type': 'text/plain; charset=utf-8'}); res.end(String(e?.message || e)); }
}
if (SERVE) {
	startup(); ready(); armIdle();
	console.log(`sinemotion serve: ${base}/still (Chrome ${browser.version()}, idle exit ${opt('idle', 1800)} s)`);
	await new Promise(() => {});   // runs until the idle timer exits
}

try {
	const first = await openPage();
	startup();
	const {fps, w, h} = first;
	if (cmd === 'still') {
		// --frame 0,45,90: one tab, several frames; -o x.png → x-<frame>.png ({frame} in -o, e.g. dir/{frame}.png, is replaced instead)
		const frames = String(opt('frame', 0)).split(','), o = path.resolve(opt('out', 'frame.png'));
		for (const g of frames) {
			const url = await first.p.evaluate((g) => sinemotion.still(g), +g);
			const out = o.includes('{frame}') ? o.replace('{frame}', g) : frames.length > 1 ? o.replace(/(\.\w+)?$/, `-${g}$1`) : o;
			fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
			console.log(`sinemotion: ${out}`);
		}
	} else {
		const [A, B] = (opt('frames') || `0-${first.n}`).split('-').map(Number);
		const out = path.resolve(opt('out', path.basename(entry).replace(/\.\w+$/, '') + '.mp4'));
		console.log(`sinemotion: ${w}x${h} @${fps}fps, frames ${A}-${B}, ${JOBS} jobs, ${first.gpu}  (bundle ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
		// ranges start on keyframes (GOP 60) so parts join with -c copy
		const step = Math.ceil(Math.ceil((B - A) / JOBS) / 60) * 60;
		const ranges = [];
		for (let a = A; a < B; a += step) ranges.push([a, Math.min(B, a + step)]);
		const pages = [first, ...(await Promise.all(ranges.slice(1).map(() => openPage())))];
		tR = Date.now();
		const parts = await Promise.all(ranges.map(async ([a, b], i) => {
			const job = String(i), file = `part${i}.mp4`;
			const sink = AUDIO_ONLY ? null : spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'h264', '-r', String(fps), '-i', '-', '-c:v', 'copy', path.join(work, file)], {stdio: ['pipe', 'inherit', 'inherit']});
			if (sink) sinks.set(job, sink);
			const r = await pages[i].p.evaluate(([a, b, job]) => sinemotion.renderRange(a, b, job), [a, b, job]);
			if (sink) {
				sink.stdin.end();
				if ((await new Promise((r) => sink.on('close', r))) !== 0) throw new Error('ffmpeg failed on part ' + i);
			}
			if (!r.hw && i === 0) console.log('\n  note: no hardware encoder, using software');
			return {file, color: r.color, audio: await pages[i].p.evaluate(() => sinemotion.audio())};
		}));
		if (errors.length) throw new Error('page error:\n' + [...new Set(errors)].slice(0, 4).join('\n'));
		const sec = (Date.now() - tR) / 1000;
		console.log(`\r  rendered ${B - A} frames in ${sec.toFixed(1)} s (${((B - A) / sec).toFixed(0)} fps)            `);
		// concat resolves relative names against the list file's folder: keep both in `work`
		const T0 = Date.now(), dbg = (m) => process.env.NM_DEBUG && console.log(`  ${m} ${((Date.now() - T0) / 1000).toFixed(1)} s`);
		if (!AUDIO_ONLY) fs.writeFileSync(path.join(work, 'parts.txt'), parts.map((p) => `file '${p.file}'\n`).join(''));
		dbg('concat');
		const recs = parts.flatMap((p) => p.audio);
		dbg(`audio records (${recs.length})`);
		// parts are joined in the same ffmpeg pass that adds the audio: long videos are GBs, every extra copy costs minutes
		const video = AUDIO_ONLY ? null : {in: ['-f', 'concat', '-safe', '0', '-i', path.join(work, 'parts.txt')], tags: colorTags(parts[0].color)};
		mix(recs, fps, A, B, video, out, dbg);
		dbg('mix + mux');
		console.log(`sinemotion: ${out} (${((Date.now() - t0) / 1000).toFixed(1)} s total)`);
	}
} catch (e) {
	console.error('\nsinemotion: ' + String(e?.message || e).slice(0, 2000));
	process.exitCode = 1;
}
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
server.closeAllConnections?.(); server.close();
if (!has('keep')) fs.rmSync(work, {recursive: true, force: true}); else console.log('work dir: ' + work);
process.exit(process.exitCode ?? 0);

function run(args) {
	const r = spawnSync(FFMPEG, args, {encoding: 'utf8'});
	if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ').slice(0, 200)}\n${r.stderr}`);
	return r.stderr;
}

/** Writes the encoder's real color space into the H.264 VUI (no re-encode). Chrome's Windows hardware encoder emits
 *  full-range YUV without saying so; untagged, players read it as limited range: crushed blacks, too much contrast. */
function colorTags(c) {
	if (!c) return [];
	const M = {rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9}, P = {bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9}, T = {bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18};
	const o = [];
	if (c.fullRange != null) o.push(`video_full_range_flag=${c.fullRange ? 1 : 0}`);
	if (c.matrix in M) o.push(`matrix_coefficients=${M[c.matrix]}`);
	if (c.primaries in P) o.push(`colour_primaries=${P[c.primaries]}`);
	if (c.transfer in T) o.push(`transfer_characteristics=${T[c.transfer]}`);
	if (process.env.NM_DEBUG) console.log('  color', JSON.stringify(c), o.join(':'));
	return o.length ? ['-bsf:v', 'h264_metadata=' + o.join(':')] : [];
}

/** Decodes to interleaved stereo float. Mono is copied to both sides at full level: ffmpeg's own mono→stereo
 *  rematrix lowers it by 3 dB, which would push voice-overs (usually mono) under stereo music. */
function decode(file, skip, SR) {
	const go = (ac) => spawnSync(FFMPEG, ['-v', 'info', '-ss', String(skip), '-i', file, '-vn', '-f', 'f32le', ...ac, '-ar', String(SR), '-'], {maxBuffer: 2 ** 32, encoding: 'buffer'});
	let r = go([]);
	if (r.status !== 0 || !r.stdout.length) return null;
	const layout = /Output #0[\s\S]*?Audio: pcm_f32le[^,]*, \d+ Hz, ([^,\n]+)/.exec(r.stderr.toString())?.[1]?.trim();
	if (layout !== 'mono' && layout !== 'stereo') r = go(['-ac', '2']);   // 5.1 etc.: let ffmpeg downmix
	const f = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length));
	if (layout !== 'mono') return f;
	const st = new Float32Array(f.length * 2);
	for (let i = 0; i < f.length; i++) st[2 * i] = st[2 * i + 1] = f[i];
	return st;
}

/** Mixes the recorded <Audio>/<Video> clips sample by sample: each clip sounds only on the frames it was on screen,
 *  with that frame's volume (linearly ramped within the frame), looping if asked. Then muxes with the video. */
function mix(records, fps, A, B, video, out, dbg = () => {}) {
	const SR = 48000, total = Math.round(((B - A) / fps) * SR), buf = new Float32Array(total * 2);
	const clips = new Map();   // parallel jobs each saw part of a clip: merge their per-frame volumes
	for (const r of records) {
		const k = `${r.src}@${r.at}@${r.startFrom}`;
		if (!clips.has(k)) clips.set(k, {...r, vol: {}});
		Object.assign(clips.get(k).vol, r.vol);
	}
	let used = 0;
	for (const c of clips.values()) {
		// staticFile() → --public; `import x from './a.mp3'` → the bundle dir; http(s) URLs → ffmpeg reads them
		const file = /^https?:/.test(c.src) ? c.src : c.src.startsWith('/public/') ? path.join(publicDir, c.src.slice(8)) : path.join(work, c.src);
		if (!/^https?:/.test(file) && !fs.existsSync(file)) { console.log(`  audio skipped (file not found): ${c.src}`); continue; }
		const pcm = decode(file, c.startFrom / fps, SR);
		if (!pcm) continue;   // no audio stream
		const n = pcm.length / 2;
		used++;
		for (const [gs, v] of Object.entries(c.vol)) {
			const g = +gs;
			if (g < A || g >= B) continue;
			const vn = c.vol[g + 1] ?? v, i0 = Math.round(((g - A) / fps) * SR), i1 = Math.min(total, Math.round(((g + 1 - A) / fps) * SR));
			const s0 = Math.round(((g - c.at) / fps) * SR);
			for (let i = i0; i < i1; i++) {
				let s = s0 + (i - i0);
				if (c.loop) s %= n; else if (s >= n) break;
				const k = v + ((vn - v) * (i - i0)) / (i1 - i0);
				buf[2 * i] += pcm[2 * s] * k; buf[2 * i + 1] += pcm[2 * s + 1] * k;
			}
		}
	}
	dbg(`decoded + summed ${used} clips`);
	const T = ((B - A) / fps).toFixed(6);
	if (!used) { if (!video) throw new Error('--audio-only: the composition has no audible <Audio>/<Video>'); run(['-v', 'error', '-y', ...video.in, '-c', 'copy', ...video.tags, out]); return; }
	const wav = path.join(work, 'mix.wav');
	const head = Buffer.alloc(44);   // 32-bit float WAV
	head.write('RIFF', 0); head.writeUInt32LE(36 + buf.byteLength, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(3, 20); head.writeUInt16LE(2, 22);
	head.writeUInt32LE(SR, 24); head.writeUInt32LE(SR * 8, 28); head.writeUInt16LE(8, 32); head.writeUInt16LE(32, 34); head.write('data', 36); head.writeUInt32LE(buf.byteLength, 40);
	fs.writeFileSync(wav, Buffer.concat([head, Buffer.from(buf.buffer)]));
	// latency=1: alimiter looks 5 ms ahead and otherwise delays its output by that much, so -t cut the last 5 ms (and audio lagged video)
	let af = 'alimiter=limit=0.98:level=false:latency=1';   // only touches samples that would clip
	const lufs = opt('lufs');
	if (lufs) {
		const m = JSON.parse(/\{[^{}]*"input_i"[^{}]*\}/s.exec(run(['-hide_banner', '-i', wav, '-af', `loudnorm=I=${lufs}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-']))[0]);
		// constant gain to the target (what loudnorm's linear mode does), then a peak limiter at -1.5 dBFS. Not the loudnorm filter itself:
		// it resamples to 192 kHz and its flush is cut by -t, so the last ~65 ms of audio went missing (audible gap when a Short loops).
		const gain = (+lufs - +m.input_i).toFixed(2);
		af = `volume=${gain}dB,alimiter=limit=${(10 ** (-1.5 / 20)).toFixed(4)}:level=false:latency=1`;
	}
	// .mkv/.wav keep lossless PCM (for pipelines that master the audio afterwards); .mp4/.m4a get AAC
	const ac = /\.(mkv|wav)$/i.test(out) ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'];
	const vin = video ? video.in : [], vmap = video ? ['-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...video.tags] : [];
	run(['-v', 'error', '-y', ...vin, '-i', wav, ...vmap, '-af', af, ...ac, '-ar', String(SR), '-t', T, out]);
}
