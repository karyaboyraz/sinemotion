// sinemotion engine (runs in Chrome). Turns a DOM subtree into video frames:
//   DOM (React) → HTML-in-Canvas (texElementSubImage2D, Chrome 157+) → WebGL texture → canvas → WebCodecs H.264 (hardware) → POST to the CLI.
// Custom harnesses (your own WebGL/three.js renderer) can skip `surface` and only use `decoder` + `install`.
import {Input, UrlSource, ALL_FORMATS, VideoSampleSink} from 'mediabunny';

/** Rejects with the stage name if `p` takes longer than `ms`, so a stuck frame fails loudly instead of hanging the render. */
export const within = <T,>(stage: string, p: Promise<T>, ms = 30000): Promise<T> => {
	let t: ReturnType<typeof setTimeout>;
	return Promise.race([p.finally(() => clearTimeout(t)), new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`stuck for ${ms / 1000} s at: ${stage}`)), ms); })]);
};

const yuv = (w: number, h: number, k: number) => { const b = new Uint8Array(w * h * 1.5); for (let i = 0; i < b.length; i++) b[i] = (i * 7 + k * 13 + ((i / w) | 0) * 3) & 255; return b; };
/** Per-stage time totals (ms). `?prof=1` prints them per range; `?noenc=1` skips encoding, `?nocap=1` re-encodes 30 captured frames (ceilings). */
export const prof: Record<string, number> = {};
export const lap = (k: string, t0: number) => { const t = performance.now(); prof[k] = (prof[k] ?? 0) + t - t0; return t; };
const Q = new URLSearchParams(location.search);

// ---------- surface: drawable DOM element → canvas ----------
export type Surface = {canvas: HTMLCanvasElement; root: HTMLDivElement; capture: () => Promise<void>; gl: WebGL2RenderingContext};

/** W×H output canvas; `root` is a lw×lh (logical size) element scaled to fill it. capture() paints the current DOM into the canvas. */
export function makeSurface(W: number, H: number, lw = W, lh = H): Surface {
	const canvas = document.createElement('canvas');
	canvas.width = W; canvas.height = H;
	canvas.setAttribute('content', 'drawable');   // HTML-in-Canvas: children may be drawn into this canvas
	canvas.style.cssText = 'position:fixed;left:0;top:0';   // must be on screen, or Chrome never paints the children
	document.body.appendChild(canvas);
	const el = document.createElement('div');
	el.setAttribute('drawable', '');
	el.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:hidden`;
	canvas.appendChild(el);
	const root = document.createElement('div');
	// render at output resolution: CSS zoom breaks HTML-in-Canvas, transform does not
	root.style.cssText = `position:absolute;left:0;top:0;width:${lw}px;height:${lh}px;overflow:hidden;transform:scale(${W / lw},${H / lh});transform-origin:0 0`;
	el.appendChild(root);

	const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, preserveDrawingBuffer: true})!;
	if (!gl) throw new Error('WebGL2 is not available');
	if (!(gl as any).texElementSubImage2D) throw new Error('This Chrome has no HTML-in-Canvas (texElementSubImage2D). sinemotion needs Chrome 157 or newer.');
	const tex = gl.createTexture()!;
	gl.bindTexture(gl.TEXTURE_2D, tex);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
	const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
	const prog = gl.createProgram()!;
	gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\nout vec2 uv; void main(){ vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1); uv = vec2(p.x, 1. - p.y); gl_Position = vec4(p * 2. - 1., 0., 1.); }'));   // texture row 0 = top of the element
	gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; in vec2 uv; uniform sampler2D t; out vec4 o; void main(){ o = vec4(texture(t, uv).rgb, 1.); }'));
	gl.linkProgram(prog);
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('shader: ' + gl.getProgramInfoLog(prog));

	// skip the upload when nothing changed since the last frame (static title cards cost ~0 ms)
	let dirty = true;
	const mo = new MutationObserver(() => { dirty = true; });
	mo.observe(root, {subtree: true, childList: true, attributes: true, characterData: true});
	const videos = decoder();
	let first = true;

	const capture = async () => {
		if (mo.takeRecords().length) dirty = true;   // records are delivered async; read them now
		const vids = root.querySelectorAll<HTMLCanvasElement>('canvas[data-nm-video]');
		// a <canvas> (three.js, 2D, our videos) changes its pixels without any DOM mutation: never skip a frame that has one
		if (!dirty && !first && !root.querySelector('canvas')) return;
		dirty = false; first = false;
		// everything the frame needs must be ready before Chrome paints it
		let t = performance.now();
		await within('images', Promise.all([...root.querySelectorAll('img')].filter((i) => i.src).map((i) => i.decode().catch(() => { throw new Error('image failed to load: ' + i.src); }))));
		t = lap('images', t);
		let vi = 0;
		for (const v of vids) {
			const vf = await within('video ' + v.dataset.nmVideo, videos.frame(`${v.dataset.nmVideo}#${vi++}`, v.dataset.nmVideo!, +v.dataset.nmT!, v.dataset.nmLoop === '1'));
			if (!vf) continue;
			if (v.width !== vf.displayWidth || v.height !== vf.displayHeight) { v.width = vf.displayWidth; v.height = vf.displayHeight; }
			v.getContext('2d')!.drawImage(vf, 0, 0);
			vf.close();   // decoders have a small frame pool: an unclosed frame stalls them
		}
		t = lap('video', t);
		if (document.fonts.status === 'loading') await within('fonts', document.fonts.ready);
		await within('paint', new Promise<void>((res) => { (canvas as any).onpaint = () => res(); (canvas as any).requestPaint(); }));
		t = lap('paint', t);
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		(gl as any).texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, el);
		gl.viewport(0, 0, W, H);
		gl.useProgram(prog);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		mo.takeRecords(); dirty = false;   // our own canvas writes above are not content changes
		lap('upload', t);
	};
	return {canvas, root, capture, gl};
}

// ---------- video decoding (WebCodecs via mediabunny) ----------
type Clip = {input: Input | null; it: AsyncGenerator<any> | null; cur: any; next: any; last: number; dur: number};
/** Sequential decoder per key: walks forward to the requested time, reopens on seek-back, frees clips unused for 90 frames. */
export function decoder(base = '') {
	const clips = new Map<string, Clip>();
	let tick = 0;
	const open = async (c: Clip, src: string, time: number) => {
		await c.it?.return?.(undefined);
		c.input?.dispose();   // frees the hardware decoder and file cache (otherwise VRAM grows on long videos)
		c.cur?.close(); c.next?.close(); c.cur = c.next = null;
		c.input = new Input({source: new UrlSource(base + src), formats: ALL_FORMATS});
		const track = await c.input.getPrimaryVideoTrack();
		if (!track) throw new Error('no video track: ' + src);
		c.dur = await c.input.computeDuration();
		c.it = new VideoSampleSink(track).samples(Math.max(0, time - 0.05));
	};
	const frame = async (key: string, src: string, time: number, loop = false): Promise<VideoFrame | null> => {
		tick++;
		let c = clips.get(key);
		if (!c) { c = {input: null, it: null, cur: null, next: null, last: tick, dur: 0}; clips.set(key, c); await open(c, src, loop ? 0 : time); }
		if (loop && c.dur > 0) time %= c.dur;
		c.last = tick;
		if (c.cur && time < c.cur.timestamp - 0.001) await open(c, src, time);
		for (;;) {
			if (!c.next) { const r = await c.it!.next(); if (r.done) break; c.next = r.value; }
			if (c.next.timestamp <= time + 1e-4) { c.cur?.close(); c.cur = c.next; c.next = null; } else break;
		}
		if (!c.cur && c.next) { c.cur = c.next; c.next = null; }
		if (tick % 30 === 0) for (const [k, x] of clips) if (tick - x.last > 90) { clips.delete(k); x.cur?.close(); x.next?.close(); await x.it?.return?.(undefined); x.input?.dispose(); }
		return c.cur ? c.cur.toVideoFrame() : null;
	};
	return {frame};
}

// ---------- encoder + CLI contract ----------
export type Film = {fps: number; durationInFrames: number; width: number; height: number; canvas: HTMLCanvasElement; frame: (g: number) => Promise<void>; audio?: () => unknown[]; bitrate?: number};

/** Exposes window.sinemotion for the CLI: renderRange encodes [a, b) and streams Annex-B H.264 to /chunk/<job>. */
export function install(f: Film) {
	const GOP = 60;
	const bitrate = f.bitrate ?? Math.round(f.width * f.height * f.fps * 0.26);   // ≈16 Mbit/s at 1080p30 (Chrome's encoders largely ignore it in VBR; --qp sets quality)
	const gl = (f.canvas.getContext('webgl2') ?? f.canvas.getContext('webgl')) as WebGLRenderingContext | null;
	const post = async (job: string, q: Uint8Array[]) => { const b = q.splice(0); if (b.length) await fetch('/chunk/' + job, {method: 'POST', body: new Blob(b as BlobPart[])}); };
	(window as any).sinemotion = {
		fps: f.fps, durationInFrames: f.durationInFrames, width: f.width, height: f.height,
		gpu: () => { const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e && gl ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : '?'; },
		audio: () => f.audio?.() ?? [],
		still: async (g: number) => { await f.frame(g); return f.canvas.toDataURL('image/png'); },
		renderRange: async (a: number, b: number, job: string) => {
			if (Q.has('audio')) {   // --audio-only: only run the frames so <Audio>/<Video> record themselves
				for (let g = a, k = 0; g < b; g++, k++) { await f.frame(g); if (k % 300 === 299) console.log(`NM:progress ${job} ${k + 1}`); }
				return {hw: true, ms: 0};
			}
			const q: Uint8Array[] = [];
			let err: unknown = null;
			let color: VideoColorSpaceInit | null = null;   // what the encoder really wrote (range/matrix): the CLI tags the stream with it
			const enc = new VideoEncoder({output: (c, m) => { if (m?.decoderConfig?.colorSpace) color = m.decoderConfig.colorSpace; const x = new Uint8Array(c.byteLength); c.copyTo(x); q.push(x); }, error: (e) => { err = e; }});
			const hevc = Q.get('codec') === 'hevc';
			const cfg: VideoEncoderConfig = {codec: hevc ? 'hvc1.1.6.L153.B0' : 'avc1.640033', width: f.width, height: f.height, bitrate, bitrateMode: (Q.has('qp') ? 'quantizer' : 'variable') as VideoEncoderBitrateMode, framerate: f.fps, hardwareAcceleration: (Q.get('hw') as HardwareAcceleration) ?? 'prefer-hardware', ...(hevc ? {hevc: {format: 'annexb'}} : {avc: {format: 'annexb'}}), ...(Q.get('lat') ? {latencyMode: Q.get('lat')} : {}), ...(Q.get('bm') ? {bitrateMode: Q.get('bm')} : {})} as any;
			let hw = true;
			if (!(await VideoEncoder.isConfigSupported(cfg)).supported) { cfg.hardwareAcceleration = 'no-preference'; hw = false; }
			// constant quality (--qp) where the encoder has it; otherwise its own rate control (VBR, often far below the target bitrate)
			let qp = Q.has('qp') ? +Q.get('qp')! : null;
			if (qp != null && !(await VideoEncoder.isConfigSupported(cfg)).supported) { cfg.bitrateMode = 'variable'; qp = null; console.warn('sinemotion: this encoder has no constant-quality mode; --qp is ignored'); }
			enc.configure(cfg);
			const t0 = performance.now(), noenc = Q.has('noenc'), nocap = Q.has('nocap'), cache: VideoFrame[] = [];
			for (const k in prof) delete prof[k];
			for (let g = a, k = 0; g < b; g++, k++) {
				let t = performance.now();
				if (!nocap || k < 30) try { await f.frame(g); } catch (e) { throw new Error(`frame ${g}: ${(e as Error)?.message ?? e}`); }
				t = lap('frame', t);
				const ts = {timestamp: Math.round((k * 1e6) / f.fps), duration: Math.round(1e6 / f.fps)};
				// nocap=yuv: frames built from I420 buffers (no canvas → YUV conversion): the encoder's own speed
				const mk = () => Q.get('nocap') === 'yuv' ? new VideoFrame(yuv(f.width, f.height, k), {format: 'I420', codedWidth: f.width, codedHeight: f.height, ...ts}) : new VideoFrame(f.canvas, ts);
				const vf = nocap ? (k < 30 ? (cache[k] = mk()).clone() : new VideoFrame(cache[k % 30], ts)) : new VideoFrame(f.canvas, ts);
				if (!noenc) enc.encode(vf, {keyFrame: k % GOP === 0, ...(qp != null ? (hevc ? {hevc: {quantizer: qp}} : {avc: {quantizer: qp}}) : {})} as VideoEncoderEncodeOptions);
				vf.close();
				t = lap('encode', t);
				// backpressure: every queued frame holds GPU memory
				while (enc.encodeQueueSize > 4) await new Promise((r) => enc.addEventListener('dequeue', r, {once: true}));
				t = lap('encwait', t);
				if (err) throw err;
				if (q.length > 16) await post(job, q);
				lap('post', t);
				if (k % 30 === 29) console.log(`NM:progress ${job} ${k + 1}`);
			}
			await enc.flush(); enc.close();
			cache.forEach((c) => c.close());
			if (err) throw err;
			await post(job, q);
			if (Q.has('prof')) console.log(`NM:prof ${job} ${b - a} ` + Object.entries(prof).map(([k, v]) => `${k}=${(v / (b - a)).toFixed(2)}`).join(' ') + ` total=${((performance.now() - t0) / (b - a)).toFixed(2)}ms/frame`);
			return {hw, ms: performance.now() - t0, color};
		},
	};
}
