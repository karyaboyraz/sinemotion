// The README demo. Rendered with: npx sinemotion render examples/showcase/video.tsx -o showcase.mp4
// No assets: everything is HTML and CSS, animated with sinemotion's spring/interpolate.
import React from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig, interpolate, spring, Easing} from 'sinemotion';

export const config = {width: 1280, height: 720, fps: 30, durationInFrames: 360};

const SANS = '"Segoe UI", "SF Pro Display", Helvetica, Arial, sans-serif';
const MONO = 'Consolas, Menlo, "SF Mono", monospace';
const ACCENT = '#ff6a3d', ACCENT2 = '#ffc24b', INK = '#f4f1ea', DIM = '#8d8a83', BG = '#0d0c0b';
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

const useSpring = (delay = 0, damping = 14) => { const f = useCurrentFrame(), {fps} = useVideoConfig(); return spring({frame: f - delay, fps, config: {damping}}); };

/** Slow drifting light behind everything. */
const Backdrop = () => {
	const f = useCurrentFrame();
	const blob = (x: number, y: number, c: string, s: number) => (
		<div style={{position: 'absolute', left: x, top: y, width: s, height: s, borderRadius: '50%', background: c, filter: 'blur(120px)', opacity: 0.35}} />
	);
	return (
		<AbsoluteFill style={{background: BG, overflow: 'hidden'}}>
			{blob(200 + Math.sin(f / 40) * 120, 80 + Math.cos(f / 55) * 60, ACCENT, 520)}
			{blob(760 + Math.cos(f / 47) * 140, 300 + Math.sin(f / 38) * 80, ACCENT2, 440)}
			<AbsoluteFill style={{backgroundImage: 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)', backgroundSize: '28px 28px'}} />
		</AbsoluteFill>
	);
};

const Title = () => {
	const f = useCurrentFrame();
	const word = 'sinemotion';
	const out = interpolate(f, [70, 90], [1, 0], clamp);
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', opacity: out}}>
			<div style={{display: 'flex', font: `800 132px ${SANS}`, color: INK, letterSpacing: -4}}>
				{word.split('').map((ch, i) => {
					const s = useSpring(i * 3, 11);
					return <span key={i} style={{display: 'inline-block', transform: `translateY(${(1 - s) * 90}px) rotate(${(1 - s) * 12}deg)`, opacity: s, color: i >= 4 ? ACCENT : INK}}>{ch}</span>;
				})}
			</div>
			<div style={{font: `500 30px ${SANS}`, color: DIM, marginTop: 8, opacity: interpolate(f, [30, 50], [0, 1], clamp)}}>
				React → MP4, drawn by Chrome straight into the GPU
			</div>
		</AbsoluteFill>
	);
};

const STAGES = ['React DOM', 'HTML-in-Canvas', 'WebGL texture', 'WebCodecs', 'MP4'];
const Pipeline = () => {
	const f = useCurrentFrame();
	const cmd = 'npx sinemotion render video.tsx';
	const typed = cmd.slice(0, Math.floor(interpolate(f, [5, 45], [0, cmd.length], clamp)));
	const out = interpolate(f, [105, 120], [1, 0], clamp);
	return (
		<AbsoluteFill style={{padding: '96px 90px', opacity: out}}>
			<div style={{font: `600 26px ${MONO}`, color: INK, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 14, padding: '22px 28px', width: 700}}>
				<span style={{color: ACCENT}}>$ </span>{typed}<span style={{opacity: f % 30 < 15 ? 1 : 0}}>▍</span>
			</div>
			<div style={{display: 'flex', alignItems: 'center', gap: 14, marginTop: 110}}>
				{STAGES.map((s, i) => {
					const p = useSpring(40 + i * 10, 13);
					const lit = f > 52 + i * 10;
					return (
						<React.Fragment key={s}>
							{i > 0 && <div style={{width: 34, height: 3, background: lit ? ACCENT : 'rgba(255,255,255,0.15)', transform: `scaleX(${p})`, transformOrigin: 'left'}} />}
							<div style={{font: `600 22px ${SANS}`, color: lit ? BG : INK, background: lit ? (i === STAGES.length - 1 ? ACCENT2 : ACCENT) : 'rgba(255,255,255,0.08)', borderRadius: 999, padding: '14px 22px', transform: `scale(${0.6 + p * 0.4})`, opacity: p, boxShadow: lit ? `0 0 32px ${ACCENT}88` : 'none', whiteSpace: 'nowrap'}}>{s}</div>
						</React.Fragment>
					);
				})}
			</div>
			<div style={{font: `500 24px ${SANS}`, color: DIM, marginTop: 56, opacity: interpolate(f, [80, 95], [0, 1], clamp)}}>
				No screenshots. No PNG pipe. The browser encodes the frames itself.
			</div>
		</AbsoluteFill>
	);
};

/** Bars grow at each engine's real speed: 60 s of 1080p30 video, RTX 3090 + 9800X3D (bench/RESULTS.md). */
const Race = () => {
	const f = useCurrentFrame();
	const T = 75;   // the slow engine's bar fills in T frames; times are proportional
	const rows = [{name: 'sinemotion', sec: 9.8, color: ACCENT}, {name: 'Remotion', sec: 34.9, color: '#6f6c66'}];
	return (
		<AbsoluteFill style={{padding: '110px 90px', opacity: interpolate(f, [110, 120], [1, 0], clamp)}}>
			<div style={{font: `700 40px ${SANS}`, color: INK}}>60 s of 1080p30 video</div>
			<div style={{font: `500 22px ${SANS}`, color: DIM, marginTop: 6}}>same composition, same machine (RTX 3090 + Ryzen 9800X3D)</div>
			<div style={{marginTop: 64, display: 'flex', flexDirection: 'column', gap: 34}}>
				{rows.map((r) => {
					const p = interpolate(f, [8, 8 + (T * r.sec) / 34.9], [0, 1], {...clamp, easing: Easing.linear});
					const shown = (p * r.sec).toFixed(1);
					return (
						<div key={r.name} style={{display: 'flex', alignItems: 'center', gap: 24}}>
							<div style={{font: `600 26px ${SANS}`, color: INK, width: 190}}>{r.name}</div>
							<div style={{flex: 1, height: 44, background: 'rgba(255,255,255,0.06)', borderRadius: 10, overflow: 'hidden'}}>
								<div style={{width: `${p * 100 * (r.sec / 34.9)}%`, height: '100%', background: r.color, borderRadius: 10}} />
							</div>
							<div style={{font: `700 30px ${MONO}`, color: p >= 1 ? r.color === ACCENT ? ACCENT2 : INK : DIM, width: 120, textAlign: 'right'}}>{shown} s</div>
						</div>
					);
				})}
			</div>
			<div style={{font: `600 26px ${SANS}`, color: INK, marginTop: 54, opacity: interpolate(f, [40, 55], [0, 1], clamp)}}>
				3.5× faster, at higher quality: <span style={{color: ACCENT2}}>VMAF 97.2</span> vs 95.0 at a similar file size
			</div>
		</AbsoluteFill>
	);
};

const Outro = () => {
	const s = useSpring(0, 15);
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', transform: `scale(${0.9 + s * 0.1})`, opacity: s}}>
			<div style={{font: `800 52px ${SANS}`, color: INK, textAlign: 'center', whiteSpace: 'nowrap'}}>This video was rendered with <span style={{color: ACCENT}}>sinemotion</span>.</div>
			<div style={{font: `500 26px ${MONO}`, color: DIM, marginTop: 18}}>examples/showcase/video.tsx · github.com/karyaboyraz/sinemotion</div>
		</AbsoluteFill>
	);
};

export default function Showcase() {
	return (
		<AbsoluteFill>
			<Backdrop />
			<Sequence from={0} durationInFrames={90}><Title /></Sequence>
			<Sequence from={90} durationInFrames={120}><Pipeline /></Sequence>
			<Sequence from={210} durationInFrames={120}><Race /></Sequence>
			<Sequence from={330}><Outro /></Sequence>
		</AbsoluteFill>
	);
}
