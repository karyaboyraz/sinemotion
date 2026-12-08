// Benchmark runner: renders the same composition with sinemotion and with Remotion, then measures wall time, size,
// bitrate and quality (VMAF / SSIM / PSNR against each engine's own lossless PNG frames).
//
//   cd bench && npm install && node run.mjs                  (synthetic composition, everything)
//   node run.mjs --configs nm-hw,rm-c8-angle --runs 1        (subset)
//
// Configs: nm-hw / nm-sw = sinemotion --encoder hardware|software (4 tabs; VBR target w*h*fps*0.26 bit/s, src/engine.ts)
//          rm-c<N>[-angle][-br] = Remotion --concurrency=N [--gl=angle] [--video-bitrate = the first render's measured video bitrate]
// Needs: Node 22.6+, ffmpeg on PATH (or FFMPEG_PATH; with libvmaf unless --quality none), Chrome 157+ for sinemotion, a GPU.
// Before every run it waits until no other Chrome/ffmpeg/render process is running (they skew the numbers).
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NM = path.join(HERE, '..', 'cli.mjs');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const FF = process.env.FFMPEG_PATH || 'ffmpeg', FP = process.env.FFPROBE_PATH || FF.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
const RUNS = +opt('runs', 3);
const CONFIGS = opt('configs', 'nm-hw,nm-sw,rm-c8,rm-c8-angle,rm-c16-angle,rm-c8-angle-br,rm-c8-angle-br7810').split(',');
const QUALITY = opt('quality', 'nm-hw,nm-sw,rm-c8,rm-c8-angle,rm-c8-angle-br,rm-c8-angle-br7810').split(',').filter((x) => x && x !== 'none');   // configs whose first run gets VMAF/SSIM ('none': timing only)
const RM_REF = opt('rm-ref', '--concurrency=8 --gl=angle');   // Remotion flags for its lossless PNG reference
// what to render (defaults: the synthetic composition in this folder)
const S = {
	nmEntry: opt('nm-entry', path.join(HERE, 'src/Bench.tsx')), nmExtra: (opt('nm-extra', '--remotion')).split(' ').filter(Boolean),
	rmRoot: opt('rm-root', HERE), rmEntry: opt('rm-entry', 'src/index.tsx'), comp: opt('comp', 'Bench'),
	props: opt('props', ''), pub: path.resolve(opt('public', path.join(HERE, 'public'))), scale: opt('scale', ''),
	refFrames: opt('ref-frames', '0-1800'),   // frames compared for quality: "a-b[,c-d...]" (all frames by default)
};
const OUT = path.resolve(opt('out', path.join(HERE, 'out')));
fs.mkdirSync(OUT, {recursive: true});
const log = (...a) => { console.log(...a); fs.appendFileSync(path.join(OUT, 'run.log'), a.join(' ') + '\n'); };
const sh = (cmd, args, o = {}) => spawnSync(cmd, args, {encoding: 'utf8', maxBuffer: 1 << 26, ...o});

// ---------- environment ----------
const ffv = sh(FF, ['-hide_banner', '-version']).stdout?.split('\n')[0];
if (!ffv) throw new Error('ffmpeg not found');
if (QUALITY.length && !/libvmaf/.test(sh(FF, ['-hide_banner', '-filters']).stdout)) throw new Error('ffmpeg has no libvmaf filter (use --quality none to measure time and size only)');
const rmCli = path.join(S.rmRoot, 'node_modules/@remotion/cli/remotion-cli.js');
const rmVer = JSON.parse(fs.readFileSync(path.join(S.rmRoot, 'node_modules/remotion/package.json'), 'utf8')).version;
const nmVer = JSON.parse(fs.readFileSync(path.join(HERE, '../package.json'), 'utf8')).version;
const git = sh('git', ['-C', path.join(HERE, '..'), 'describe', '--always', '--dirty']).stdout?.trim() || 'n/a';
const env = {date: new Date().toISOString(), os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0].model, threads: os.availableParallelism(), ramGB: Math.round(os.totalmem() / 2 ** 30),
	gpu: sh('nvidia-smi', ['--query-gpu=name,driver_version', '--format=csv,noheader']).stdout?.trim() || 'n/a', node: process.version, ffmpeg: ffv, remotion: rmVer, sinemotion: `${nmVer} (${git})`};
log('\n=== bench', JSON.stringify(env));

// ---------- an idle machine ----------
// Every process with its parent, so our own render's Chrome/ffmpeg children are not counted as foreign load.
async function procs() {
	const out = await new Promise((res) => {
		const p = process.platform === 'win32'
			? spawn('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | % { \"$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name) $($_.CommandLine)\" }"])
			: spawn('ps', ['-A', '-o', 'pid=,ppid=,command=']);
		let o = ''; p.stdout.on('data', (d) => (o += d)); p.on('close', () => res(o)); p.on('error', () => res(''));
	});
	return out.split('\n').map((l) => process.platform === 'win32' ? l.trim().split('\t') : (/^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l) || []).slice(1)).filter((x) => x.length === 3).map(([pid, ppid, c]) => ({pid: +pid, ppid: +ppid, c}));
}
// judged by the executable's name (Steam, Electron apps etc. also carry Chrome flags): Chrome/headless shell, ffmpeg, Blender, and node running a renderer
const RENDERISH = (c) => { const exe = path.basename(c.split(/\s/)[0].replace(/"/g, '')).toLowerCase(); return /^(chrome-headless-shell|ffmpeg|blender)(\.exe)?$/.test(exe) || (/^chrome(\.exe)?$/.test(exe) && /--headless|remote-debugging|playwright/.test(c)) || (/^node(\.exe)?$/.test(exe) && /cli\.mjs|remotion|run\.mjs/.test(c)); };
async function others() {
	const ps = await procs(), mine = new Set([process.pid, process.ppid]);
	for (let grew = true; grew; ) { grew = false; for (const x of ps) if (mine.has(x.ppid) && !mine.has(x.pid)) { mine.add(x.pid); grew = true; } }   // our descendants
	return ps.filter((x) => !mine.has(x.pid) && RENDERISH(x.c)).map((x) => `${x.pid} ${x.c.slice(0, 140)}`);
}
// machine load: foreign render processes, GPU utilization (nvidia-smi), CPU load (Windows: LoadPercentage, else 1-min loadavg per thread)
async function load() {
	const gpu = +(sh('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits']).stdout?.trim().split('\n')[0] ?? NaN);
	const cpu = process.platform === 'win32' ? +sh('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average']).stdout.trim()
		: Math.round(100 * os.loadavg()[0] / os.availableParallelism());
	return {gpu, cpu, others: await others()};
}
// an idle preview server (`cli.mjs serve`, its Chrome) costs nothing until it gets a request: logged, but it does not block or drop a run
const SERVE = (o) => / serve |chrome.*playwright_chromiumdev_profile/.test(o) && !/remotion/.test(o);
const busy = (l) => l.others.some((o) => !SERVE(o)) || l.gpu > 15 || l.cpu > 20;
async function idle() {
	for (let i = 0; ; i++) {
		const l = await load();
		if (!busy(l)) return l;
		if (i === 0) log(`  waiting for an idle machine (GPU ${l.gpu}%, CPU ${l.cpu}%):\n   ` + l.others.join('\n   '));
		if (i > 360) throw new Error('machine not idle after 60 min');
		await new Promise((r) => setTimeout(r, 10000));
	}
}

// ---------- commands ----------
function cmdFor(cfg, out) {
	if (cfg.startsWith('nm-')) {
		// nm-hw | nm-sw [-qp<n>]: e.g. nm-hw-qp23 = hardware encoder, constant quality 23
		const m = /^nm-(hw|sw)(?:-qp(\d+))?$/.exec(cfg);
		if (!m) throw new Error('unknown config ' + cfg);
		const enc = {hw: 'hardware', sw: 'software'}[m[1]], rate = m[2] ? ['--qp', m[2]] : [];
		return {cmd: process.execPath, cwd: HERE, args: [NM, 'render', S.nmEntry, ...S.nmExtra, '--public', S.pub, ...rate,
			...(S.props ? ['--props', S.props] : []), ...(S.scale ? ['--scale', S.scale] : []), '--encoder', enc, '-o', out]};
	}
	const m = /^rm-c(\d+)(-angle)?(-br(\d+)?)?$/.exec(cfg);
	if (!m) throw new Error('unknown config ' + cfg);
	return {cmd: process.execPath, cwd: S.rmRoot, args: [rmCli, 'render', S.rmEntry, S.comp, out, `--concurrency=${m[1]}`, `--public-dir=${S.pub}`,
		...(m[2] ? ['--gl=angle'] : []), ...(m[3] ? [`--video-bitrate=${m[4] || Math.round(bitrate() / 1000)}k`] : []),
		...(S.props ? [`--props=${S.props}`] : []), ...(S.scale ? [`--scale=${S.scale}`] : []), '--overwrite', '--log=info']};
}
let size = null;   // the first finished render (run the nm-* configs first)
// -br: Remotion at the video bitrate the first render (sinemotion) actually produced; -br<kbit/s> sets it explicitly
const bitrate = () => Math.round(size.videoMbps * 1e6);
function timed({cmd, args, cwd}, logFile) {
	return new Promise((res, rej) => {
		const t = process.hrtime.bigint();
		const p = spawn(cmd, args, {cwd, stdio: ['ignore', 'pipe', 'pipe']});
		const f = fs.createWriteStream(logFile);
		p.stdout.pipe(f, {end: false}); p.stderr.pipe(f, {end: false});
		const seen = new Set(), tick = setInterval(async () => { for (const o of await others()) seen.add(o); }, 10000);
		p.on('error', rej);
		p.on('close', (code) => { clearInterval(tick); timed.seen = [...seen]; f.end(); const s = Number(process.hrtime.bigint() - t) / 1e9; code === 0 ? res(s) : rej(new Error(`exit ${code}, see ${logFile}`)); });
	});
}
function probe(file) {
	const j = JSON.parse(sh(FP, ['-v', 'error', '-count_packets', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_packets,pix_fmt,color_range,color_space,profile:format=duration,size,bit_rate', '-of', 'json', file]).stdout);
	const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
	const vbr = sh(FP, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=size', '-of', 'csv=p=0', file]).stdout.split('\n').reduce((s, x) => s + (+x || 0), 0) * 8 / +j.format.duration;
	const lufs = +(/Summary:[\s\S]*?I:\s+(-?[\d.]+) LUFS/.exec(sh(FF, ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-']).stderr)?.[1] ?? NaN);
	const [n, d] = v.r_frame_rate.split('/');
	return {w: v.width, h: v.height, fps: n / d, frames: +v.nb_read_packets, codec: `${v.codec_name} ${v.profile} ${v.pix_fmt} ${v.color_range || '-'}/${v.color_space || '-'}`,
		audio: a ? `${a.codec_name}` : 'none', lufs, duration: +j.format.duration, bytes: +j.format.size, mbps: +j.format.bit_rate / 1e6, videoMbps: vbr / 1e6, color_range: v.color_range, color_space: v.color_space};
}

// ---------- lossless references ----------
const ranges = S.refFrames.split(',').map((r) => r.split('-').map(Number));
const refList = ranges.flatMap(([a, b]) => Array.from({length: b - a}, (_, i) => a + i));
async function refNm(dir) {
	if (fs.existsSync(path.join(dir, 'done'))) return;
	fs.mkdirSync(dir, {recursive: true});
	for (let i = 0; i < refList.length; i += 300) {   // sinemotion still --frame a,b,... in one tab; written as <frame>.png
		const chunk = refList.slice(i, i + 300);
		await timed({cmd: process.execPath, cwd: HERE, args: [NM, 'still', S.nmEntry, ...S.nmExtra, '--public', S.pub, ...(S.props ? ['--props', S.props] : []), ...(S.scale ? ['--scale', S.scale] : []),
			'--frame', chunk.join(','), '-o', path.join(dir, 'f{frame}.png')]}, path.join(OUT, 'ref-nm.log'));
	}
	refList.forEach((g, i) => fs.renameSync(path.join(dir, `f${g}.png`), path.join(dir, `${i}.png`)));
	fs.writeFileSync(path.join(dir, 'done'), '');
}
async function refRm(dir) {
	if (fs.existsSync(path.join(dir, 'done'))) return;
	fs.mkdirSync(dir, {recursive: true});
	let k = 0;
	for (const [a, b] of ranges) {
		const tmp = path.join(dir, 'tmp'); fs.rmSync(tmp, {recursive: true, force: true});
		await timed({cmd: process.execPath, cwd: S.rmRoot, args: [rmCli, 'render', S.rmEntry, S.comp, tmp, '--sequence', '--image-format=png', `--frames=${a}-${b - 1}`, `--public-dir=${S.pub}`,
			...RM_REF.split(' '), ...(S.props ? [`--props=${S.props}`] : []), ...(S.scale ? [`--scale=${S.scale}`] : [])]}, path.join(OUT, 'ref-rm.log'));
		const files = fs.readdirSync(tmp).filter((f) => f.endsWith('.png')).sort((x, y) => +/(\d+)\.png$/.exec(x)[1] - +/(\d+)\.png$/.exec(y)[1]);
		if (files.length !== b - a) throw new Error(`Remotion reference: ${files.length} frames for ${a}-${b}`);
		for (const f of files) fs.renameSync(path.join(tmp, f), path.join(dir, `${k++}.png`));
		fs.rmSync(tmp, {recursive: true, force: true});
	}
	fs.writeFileSync(path.join(dir, 'done'), '');
}

// VMAF (vmaf_v0.6.1), PSNR-Y and SSIM of `dist` (only the reference frames) against a PNG sequence 0.png, 1.png, ...
// Both sides go to 8-bit BT.709 limited-range 4:2:0 the way a player would read them (the video's own range/matrix tags).
function quality(dist, refDir, p) {
	const isDir = fs.statSync(dist).isDirectory();   // a PNG sequence holds only the reference frames already
	const sel = isDir ? 'null' : `select='${ranges.map(([a, b]) => `between(n,${a},${b - 1})`).join('+')}'`;
	const inR = p ? `in_range=${p.color_range === 'pc' ? 'full' : 'tv'}:in_color_matrix=${p.color_space === 'bt470bg' || p.color_space === 'smpte170m' ? 'bt601' : 'bt709'}:` : '';
	const conv = `scale=${inR}out_color_matrix=bt709:out_range=tv,format=yuv420p`;
	const logf = `vmaf-${path.basename(dist)}-${path.basename(refDir)}.json`;
	// settb+setpts=N renumbers both sides exactly; setpts=N/30/TB on a 1/90000 time base rounded some frames onto their neighbour and paired them wrong
	const g = `[0:v]${sel},settb=1/30,setpts=N,${conv}[d];[1:v]settb=1/30,setpts=N,${conv}[r];[d][r]libvmaf=n_threads=${os.availableParallelism()}:feature=name=psnr|name=float_ssim:log_fmt=json:log_path=${logf}`;
	const inputs = isDir ? ['-framerate', '30', '-i', path.join(dist, '%d.png')] : ['-i', dist];
	const r = sh(FF, ['-hide_banner', '-nostats', ...inputs, '-framerate', '30', '-i', path.join(refDir, '%d.png'), '-lavfi', g, '-f', 'null', '-'], {cwd: OUT});
	if (r.status !== 0) throw new Error('vmaf failed: ' + r.stderr.slice(-1500));
	const j = JSON.parse(fs.readFileSync(path.join(OUT, logf), 'utf8'));
	const pm = j.pooled_metrics, frames = j.frames.length;
	if (frames !== refList.length) throw new Error(`vmaf compared ${frames} frames, expected ${refList.length}`);
	return {vmaf: pm.vmaf.mean, vmafMin: pm.vmaf.min, psnrY: pm.psnr_y.mean, ssim: pm.float_ssim.mean, frames};
}

// ---------- run ----------
const resFile = path.join(OUT, 'results.json');
const results = fs.existsSync(resFile) ? JSON.parse(fs.readFileSync(resFile, 'utf8')) : {env, runs: [], quality: []};
results.env = env;
const save = () => fs.writeFileSync(resFile, JSON.stringify(results, null, 1));
// round-robin (run 1 of every config, then run 2, ...) so slow drift on the machine spreads over all configs
for (let r = 1; r <= RUNS; r++) {
	for (const cfg of CONFIGS) {
		const before = await idle();
		const out = path.join(OUT, `${cfg}-${r}.mp4`);
		fs.rmSync(out, {force: true});
		const c = cmdFor(cfg, out);
		log(`> ${cfg} run ${r}: ${path.basename(c.args[0])} ${c.args.slice(1).join(' ')}`);
		let sec;
		try { sec = await timed(c, out.replace(/\.mp4$/, '.log')); }
		catch (e) { log(`  FAILED: ${e.message}`); results.runs.push({cfg, run: r, error: e.message}); save(); continue; }
		const during = timed.seen, after = await load();
		const p = probe(out);
		size ??= p;
		const loaded = during.some((o) => !SERVE(o));   // something else rendered while we measured: excluded from the summary ('after' is logged only: a render's own Chrome can outlive it)
		const row = {cfg, run: r, sec: +sec.toFixed(1), ...p, fps: +(p.frames / sec).toFixed(1), loaded, load: {before, during, after}, cmd: `${path.basename(c.args[0])} ${c.args.slice(1).join(' ')}`};
		log(`  ${row.sec} s, ${row.fps} fps, ${p.frames} frames, ${(p.bytes / 1e6).toFixed(1)} MB, video ${p.videoMbps.toFixed(2)} Mbit/s, ${p.codec}, audio ${p.audio} ${p.lufs} LUFS` +
			` | before GPU ${before.gpu}% CPU ${before.cpu}%, after GPU ${after.gpu}% CPU ${after.cpu}%` + (loaded ? `  LOADED: ${during.join(' ; ')}` : '') + (after.others.length ? `  (after: ${after.others.join(' ; ')})` : ''));
		results.runs.push(row); save();
		if (r > 1 || !QUALITY.includes(cfg)) fs.rmSync(out, {force: true});   // keep only first runs that get scored
	}
}
// summary: median / min / max wall time over the runs without foreign load
const med = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
for (const cfg of CONFIGS) {
	const all = results.runs.filter((x) => x.cfg === cfg && !x.error), ok = all.filter((x) => !x.loaded).map((x) => x.sec);
	if (ok.length) log(`= ${cfg}: median ${med(ok).toFixed(1)} s (min ${Math.min(...ok)}, max ${Math.max(...ok)}, n=${ok.length}, ${all.length - ok.length} dropped for load), ${(all[0].frames / med(ok)).toFixed(0)} fps, video ${all[0].videoMbps.toFixed(2)} Mbit/s`);
}

if (QUALITY.length) {
	await idle();
	results.quality = [];
	log('> lossless references: sinemotion still (PNG), Remotion --sequence --image-format=png');
	const tn = Date.now(); await refNm(path.join(OUT, 'ref-nm')); log(`  ref-nm ${((Date.now() - tn) / 1000).toFixed(0)} s`);
	const tr = Date.now(); await refRm(path.join(OUT, 'ref-rm')); log(`  ref-rm ${((Date.now() - tr) / 1000).toFixed(0)} s`);
	const q = (name, dist, ref, p) => { const x = {name, ref, ...quality(dist, path.join(OUT, ref), p)}; log(`  ${name} vs ${ref}: VMAF ${x.vmaf.toFixed(2)} (min ${x.vmafMin.toFixed(1)}), PSNR-Y ${x.psnrY.toFixed(2)} dB, SSIM ${x.ssim.toFixed(4)}`); results.quality.push(x); save(); };
	q('ref-nm (lossless)', path.join(OUT, 'ref-nm'), 'ref-rm');   // do the two engines draw the same pixels?
	for (const cfg of QUALITY) {
		const f = path.join(OUT, `${cfg}-1.mp4`);
		if (!fs.existsSync(f)) { log(`  (no ${cfg}-1.mp4, skipped)`); continue; }
		const p = probe(f);
		q(cfg, f, cfg.startsWith('nm-') ? 'ref-nm' : 'ref-rm', p);   // encoder fidelity: against the same engine's own frames
		q(cfg, f, cfg.startsWith('nm-') ? 'ref-rm' : 'ref-nm', p);   // cross-check against the other engine's frames
	}
}
log('done: ' + resFile);
