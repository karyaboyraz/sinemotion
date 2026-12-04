// Benchmark composition: 60 s, 1920x1080, 30 fps. Typical motion graphics: text animation, spring/interpolate,
// CSS gradients/filters/shadows/backdrop-filter, images, a video clip, music + a second audio track.
// Written against Remotion's API; sinemotion renders it unchanged with --remotion. Deterministic (no random()).
// Assets come from gen-assets.mjs (ffmpeg test sources, no third-party content).
import React from 'react';
import {AbsoluteFill, Audio, Easing, Img, OffthreadVideo, Sequence, interpolate, interpolateColors, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';

export const config = {width: 1920, height: 1080, fps: 30, durationInFrames: 1800};

const SCENE = 300;
const FONT = 'Arial, Helvetica, sans-serif';
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const IMGS = [1, 2, 3, 4, 5, 6].map((i) => staticFile(`img${i}.jpg`));

const Background = () => {
	const f = useCurrentFrame();
	const a = interpolateColors(f, [0, 600, 1200, 1800], ['#1b1f4a', '#3a1450', '#0f3b46', '#1b1f4a']);
	const b = interpolateColors(f, [0, 900, 1800], ['#e2563b', '#2a8cff', '#e2563b']);
	return <AbsoluteFill style={{background: `radial-gradient(circle at ${30 + 20 * Math.sin(f / 90)}% 30%, ${b} 0%, ${a} 55%, #05060c 100%)`}} />;
};

const Letters = ({text, size, delay = 0}: {text: string; size: number; delay?: number}) => {
	const f = useCurrentFrame(), {fps} = useVideoConfig();
	return (
		<div style={{display: 'flex', font: `900 ${size}px ${FONT}`, color: '#fff', letterSpacing: -2, textShadow: '0 8px 30px rgba(0,0,0,.55), 0 0 2px rgba(255,255,255,.6)'}}>
			{[...text].map((c, i) => {
				const s = spring({frame: f - delay - i * 2, fps, config: {damping: 12, stiffness: 120}});
				return <span key={i} style={{display: 'inline-block', whiteSpace: 'pre', transform: `translateY(${(1 - s) * 120}px) rotate(${(1 - s) * -25}deg)`, opacity: s}}>{c}</span>;
			})}
		</div>
	);
};

const Title = () => {
	const f = useCurrentFrame();
	const blur = interpolate(f, [30, 70], [20, 0], clamp);
	const out = interpolate(f, [270, 300], [1, 0], clamp);
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column', opacity: out}}>
			<Letters text="MOTION BENCH" size={170} />
			<div style={{marginTop: 30, font: `400 52px ${FONT}`, color: 'rgba(255,255,255,.9)', filter: `blur(${blur}px)`, opacity: interpolate(f, [30, 70], [0, 1], clamp)}}>
				springs · gradients · filters · video · audio
			</div>
			<div style={{marginTop: 50, width: interpolate(f, [60, 140], [0, 900], {...clamp, easing: Easing.inOut(Easing.cubic)}), height: 6, borderRadius: 3, background: 'linear-gradient(90deg, #ff7a1a, #ffd23f, #2ad1ff)', boxShadow: '0 0 24px #ffb13b'}} />
		</AbsoluteFill>
	);
};

const Cards = () => {
	const f = useCurrentFrame(), {fps} = useVideoConfig();
	return (
		<AbsoluteFill style={{padding: 120, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 50, perspective: 1600}}>
			{IMGS.map((src, i) => {
				const s = spring({frame: f - i * 6, fps, config: {damping: 15}});
				const filt = [`saturate(${interpolate(f, [100 + i * 10, 160 + i * 10], [0.2, 1.4], clamp)})`, `contrast(${1 + 0.2 * Math.sin(f / 20 + i)})`, i % 2 ? `hue-rotate(${f * 1.5}deg)` : 'grayscale(0)'].join(' ');
				return (
					<div key={i} style={{borderRadius: 28, overflow: 'hidden', boxShadow: '0 30px 60px rgba(0,0,0,.6), 0 0 0 3px rgba(255,255,255,.15)', transform: `scale(${s}) rotateY(${(1 - s) * 60 + 6 * Math.sin(f / 40 + i)}deg) translateY(${8 * Math.sin(f / 25 + i)}px)`, opacity: s}}>
						<Img src={src} style={{width: '100%', height: '100%', objectFit: 'cover', filter: filt, transform: `scale(${1.1 + 0.08 * Math.sin(f / 60 + i)})`}} />
					</div>
				);
			})}
		</AbsoluteFill>
	);
};

const Clip = () => {
	const f = useCurrentFrame(), {fps} = useVideoConfig();
	const s = spring({frame: f, fps, config: {damping: 18}});
	const lower = spring({frame: f - 45, fps});
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
			<div style={{width: 1500, height: 844, borderRadius: 36, overflow: 'hidden', transform: `scale(${0.6 + 0.4 * s})`, filter: 'drop-shadow(0 40px 50px rgba(0,0,0,.7))'}}>
				<OffthreadVideo src={staticFile('clip.mp4')} volume={0.5} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
			</div>
			<div style={{position: 'absolute', left: 260, bottom: 150, padding: '22px 40px', borderRadius: 18, background: 'rgba(10,12,30,.55)', backdropFilter: 'blur(18px)', border: '1px solid rgba(255,255,255,.25)', transform: `translateX(${(1 - lower) * -700}px)`}}>
				<div style={{font: `700 54px ${FONT}`, color: '#fff'}}>Lower third over video</div>
				<div style={{font: `400 30px ${FONT}`, color: '#ffd23f'}}>backdrop-filter · drop-shadow · spring</div>
			</div>
		</AbsoluteFill>
	);
};

const Chart = () => {
	const f = useCurrentFrame();
	const vals = [42, 77, 58, 91, 66, 35, 84, 50];
	const pts = vals.map((v, i) => `${80 + i * 190},${560 - v * 5}`).join(' ');
	const dash = interpolate(f, [60, 200], [1600, 0], {...clamp, easing: Easing.out(Easing.quad)});
	return (
		<AbsoluteFill style={{padding: '100px 160px', flexDirection: 'column'}}>
			<div style={{font: `800 80px ${FONT}`, color: '#fff', textShadow: '0 6px 24px rgba(0,0,0,.5)'}}>
				Revenue <span style={{color: '#2ad1ff'}}>{Math.round(interpolate(f, [0, 120], [0, 1284], {...clamp, easing: Easing.out(Easing.exp)}))}</span>k
			</div>
			<div style={{position: 'relative', flex: 1, marginTop: 40, display: 'flex', alignItems: 'flex-end', gap: 70, padding: '0 40px'}}>
				{vals.map((v, i) => (
					<div key={i} style={{flex: 1, height: `${interpolate(f, [i * 8, i * 8 + 50], [0, v], {...clamp, easing: Easing.out(Easing.back(1.6))})}%`, borderRadius: '16px 16px 0 0',
						background: `linear-gradient(180deg, hsl(${190 + i * 18} 90% 60%), hsl(${230 + i * 18} 80% 35%))`, boxShadow: '0 0 30px rgba(42,209,255,.35)'}} />
				))}
				<svg width={1600} height={600} style={{position: 'absolute', left: 0, top: 0}}>
					<polyline points={pts} fill="none" stroke="#ffd23f" strokeWidth={8} strokeLinejoin="round" strokeDasharray={1600} strokeDashoffset={dash} style={{filter: 'drop-shadow(0 0 10px #ffb13b)'}} />
				</svg>
			</div>
		</AbsoluteFill>
	);
};

const Kinetic = () => {
	const f = useCurrentFrame(), {fps} = useVideoConfig();
	const words = 'RENDER EVERY FRAME AS HTML AND CSS THEN ENCODE IT FAST'.split(' ');
	return (
		<AbsoluteFill>
			<Img src={IMGS[2]} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.05 + f / 1500}) translateX(${-f / 6}px)`, filter: 'blur(3px) brightness(.6)'}} />
			<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
				<div style={{width: 1400, padding: 60, borderRadius: 40, background: 'linear-gradient(135deg, rgba(255,255,255,.18), rgba(255,255,255,.05))', backdropFilter: 'blur(24px) saturate(1.4)', border: '1px solid rgba(255,255,255,.3)', display: 'flex', flexWrap: 'wrap', gap: '10px 28px'}}>
					{words.map((w, i) => {
						const s = spring({frame: f - i * 9, fps, config: {mass: 0.8, damping: 10}});
						return <span key={i} style={{font: `900 96px ${FONT}`, color: i % 3 === 1 ? '#ffd23f' : '#fff', transform: `translateX(${(1 - s) * 300}px) skewX(${(1 - s) * -20}deg)`, opacity: interpolate(s, [0, 0.4], [0, 1], clamp), textShadow: '0 10px 30px rgba(0,0,0,.4)'}}>{w}</span>;
					})}
				</div>
			</AbsoluteFill>
		</AbsoluteFill>
	);
};

const Outro = () => {
	const f = useCurrentFrame(), {fps} = useVideoConfig();
	const s = spring({frame: f - 20, fps, config: {damping: 9}});
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
			{Array.from({length: 240}, (_, i) => {
				const a = i * 2.39996 + f / 80, r = 60 + ((i * 37) % 700) + 40 * Math.sin(f / 30 + i);
				return <div key={i} style={{position: 'absolute', left: 960 + r * Math.cos(a), top: 540 + r * 0.6 * Math.sin(a), width: 10 + (i % 7) * 4, height: 10 + (i % 7) * 4, borderRadius: '50%',
					background: `hsl(${(i * 13 + f) % 360} 90% 65%)`, boxShadow: `0 0 ${10 + (i % 5) * 6}px hsl(${(i * 13 + f) % 360} 90% 60%)`, opacity: 0.85}} />;
			})}
			<div style={{transform: `scale(${s})`, padding: '40px 80px', borderRadius: 999, background: 'conic-gradient(from 0deg, #ff7a1a, #ffd23f, #2ad1ff, #b04bff, #ff7a1a)', boxShadow: '0 30px 80px rgba(0,0,0,.6)'}}>
				<div style={{font: `900 120px ${FONT}`, color: '#0b0d1f', mixBlendMode: 'multiply'}}>THE END</div>
			</div>
		</AbsoluteFill>
	);
};

export default function Bench() {
	return (
		<AbsoluteFill style={{background: '#05060c', overflow: 'hidden'}}>
			<Background />
			{[Title, Cards, Clip, Chart, Kinetic, Outro].map((S, i) => (
				<Sequence key={i} from={i * SCENE} durationInFrames={SCENE}><S /></Sequence>
			))}
			<Audio src={staticFile('music.wav')} volume={(f) => interpolate(f, [0, 30, 1740, 1800], [0, 0.8, 0.8, 0], clamp)} />
			<Sequence from={SCENE * 3} durationInFrames={SCENE}>
				<Audio src={staticFile('voice.wav')} />
			</Sequence>
		</AbsoluteFill>
	);
}
