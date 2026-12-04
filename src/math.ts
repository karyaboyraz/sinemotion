// Animation math, written from scratch for sinemotion (no third-party code).

type Extrapolate = 'extend' | 'clamp' | 'identity';
export type InterpolateOptions = {easing?: (t: number) => number; extrapolateLeft?: Extrapolate; extrapolateRight?: Extrapolate};

/** Maps `x` from inputRange to outputRange piecewise-linearly (ranges must be the same length, input strictly increasing). */
export function interpolate(x: number, input: readonly number[], output: readonly number[], opt: InterpolateOptions = {}): number {
	if (input.length !== output.length || input.length < 2) throw new Error('interpolate: inputRange and outputRange need the same length (>= 2)');
	for (let i = 1; i < input.length; i++) if (!(input[i] > input[i - 1])) throw new Error('interpolate: inputRange must be strictly increasing');
	const {easing = (t: number) => t, extrapolateLeft = 'extend', extrapolateRight = 'extend'} = opt;
	let i = 1;
	while (i < input.length - 1 && x > input[i]) i++;
	const a = input[i - 1], b = input[i], lo = output[i - 1], hi = output[i];
	if (x < input[0]) { if (extrapolateLeft === 'clamp') return output[0]; if (extrapolateLeft === 'identity') return x; }
	if (x > input[input.length - 1]) { if (extrapolateRight === 'clamp') return output[output.length - 1]; if (extrapolateRight === 'identity') return x; }
	const t = (x - a) / (b - a);
	return lo + (hi - lo) * easing(t);
}

const parseColor = (c: string): [number, number, number, number] => {
	const h = c.trim();
	if (h[0] === '#') {
		const s = h.length <= 5 ? h.slice(1).split('').map((x) => x + x).join('') : h.slice(1);
		const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
		return [n(0), n(2), n(4), s.length >= 8 ? n(6) / 255 : 1];
	}
	const m = h.match(/rgba?\(([^)]+)\)/);
	if (m) { const p = m[1].split(',').map((x) => parseFloat(x)); return [p[0], p[1], p[2], p[3] ?? 1]; }
	throw new Error(`interpolateColors: unsupported color "${c}" (use #hex or rgb/rgba)`);
};
/** Like interpolate, but between colors (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba()). Returns rgba(). */
export function interpolateColors(x: number, input: readonly number[], colors: readonly string[]): string {
	const cs = colors.map(parseColor);
	const ch = (k: number) => interpolate(x, input, cs.map((c) => c[k]), {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
	return `rgba(${Math.round(ch(0))}, ${Math.round(ch(1))}, ${Math.round(ch(2))}, ${+ch(3).toFixed(3)})`;
}

// ---------- spring: closed-form damped harmonic oscillator ----------
export type SpringConfig = {mass?: number; damping?: number; stiffness?: number; overshootClamping?: boolean};
const springAt = (t: number, {mass = 1, damping = 10, stiffness = 100}: SpringConfig) => {
	// x(0) = 0, x'(0) = 0, target 1. Returns position.
	const w0 = Math.sqrt(stiffness / mass), z = damping / (2 * Math.sqrt(stiffness * mass));
	if (z < 1) {
		const wd = w0 * Math.sqrt(1 - z * z);
		return 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + (z * w0 / wd) * Math.sin(wd * t));
	}
	if (z === 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
	const r1 = -w0 * (z - Math.sqrt(z * z - 1)), r2 = -w0 * (z + Math.sqrt(z * z - 1));
	return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
};
const settleMemo = new Map<string, number>();
/** Seconds until the spring stays within 0.5% of its target. */
const settleTime = (c: SpringConfig) => {
	const k = JSON.stringify(c);
	if (!settleMemo.has(k)) {
		let last = 0;
		for (let t = 0; t < 60; t += 1 / 240) if (Math.abs(springAt(t, c) - 1) > 0.005) last = t;
		settleMemo.set(k, last + 1 / 240);
	}
	return settleMemo.get(k)!;
};
export type SpringOptions = {frame: number; fps: number; config?: SpringConfig; from?: number; to?: number; delay?: number; durationInFrames?: number};
/** Physical spring from `from` to `to`. With durationInFrames, time is stretched so it settles exactly then. */
export function spring({frame, fps, config = {}, from = 0, to = 1, delay = 0, durationInFrames}: SpringOptions): number {
	let t = Math.max(0, frame - delay) / fps;
	if (durationInFrames) t *= settleTime(config) / (durationInFrames / fps);
	let x = springAt(t, config);
	if (config.overshootClamping) x = Math.min(x, 1);
	return from + (to - from) * x;
}

// ---------- easing ----------
const bezier = (x1: number, y1: number, x2: number, y2: number) => {
	const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
	const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
	const sx = (t: number) => ((ax * t + bx) * t + cx) * t, dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
	const sy = (t: number) => ((ay * t + by) * t + cy) * t;
	return (x: number) => {
		if (x <= 0 || x >= 1) return x;
		let t = x;
		for (let i = 0; i < 8; i++) { const d = dx(t); if (Math.abs(d) < 1e-6) break; t -= (sx(t) - x) / d; }
		if (t < 0 || t > 1 || Math.abs(sx(t) - x) > 1e-5) { let lo = 0, hi = 1; t = x; for (let i = 0; i < 30; i++) { if (sx(t) < x) lo = t; else hi = t; t = (lo + hi) / 2; } }
		return sy(t);
	};
};
type E = (t: number) => number;
export const Easing = {
	linear: (t: number) => t,
	ease: bezier(0.25, 0.1, 0.25, 1),
	quad: (t: number) => t * t,
	cubic: (t: number) => t * t * t,
	poly: (n: number) => (t: number) => Math.pow(t, n),
	sin: (t: number) => 1 - Math.cos((t * Math.PI) / 2),
	circle: (t: number) => 1 - Math.sqrt(1 - t * t),
	exp: (t: number) => (t === 0 ? 0 : Math.pow(2, 10 * (t - 1))),
	back: (s = 1.70158) => (t: number) => t * t * ((s + 1) * t - s),
	elastic: (bounciness = 1) => { const p = bounciness * Math.PI; return (t: number) => 1 - Math.pow(Math.cos((t * Math.PI) / 2), 3) * Math.cos(t * p); },
	bounce: (t: number) => {
		const n = 7.5625, d = 2.75;
		if (t < 1 / d) return n * t * t;
		if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
		if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
		return n * (t -= 2.625 / d) * t + 0.984375;
	},
	bezier,
	in: (e: E) => e,
	out: (e: E) => (t: number) => 1 - e(1 - t),
	inOut: (e: E) => (t: number) => (t < 0.5 ? e(t * 2) / 2 : 1 - e((1 - t) * 2) / 2),
};

/** Deterministic pseudo-random number in [0, 1) for a seed (same seed → same value on every machine). null → Math.random(). */
export function random(seed: string | number | null): number {
	if (seed === null) return Math.random();
	const s = String(seed);
	let h = 2166136261;   // FNV-1a
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	h += 0x6d2b79f5;      // one mulberry32 step to spread the bits
	let t = h;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
