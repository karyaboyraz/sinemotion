// The README demo, rendered with sinemotion: npx sinemotion render examples/showcase/video.tsx -o showcase.mp4
// The code on the left is what draws the scene on the right: sine waves in three.js, driven by the frame, plus crisp React DOM on top.
// Numbers: bench/RESULTS.md (60 s of 1080p30, RTX 3090 + Ryzen 9800X3D).
import React, {useLayoutEffect, useRef} from 'react';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {AbsoluteFill, useCurrentFrame, interpolate, Easing} from 'sinemotion';

export const config = {width: 1280, height: 720, fps: 30, durationInFrames: 360};

const W = 1280, H = 720;
const SANS = '"Segoe UI", "SF Pro Display", Helvetica, Arial, sans-serif';
const MONO = 'Consolas, Menlo, "SF Mono", monospace';
const BG = '#141210', PANEL = '#1c1916', LINE = '#2c2824', INK = '#f2eee8', DIM = '#97918a', ACCENT = '#ff6a3d';
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const ease = {...clamp, easing: Easing.inOut(Easing.cubic)};

// ---------- the scene: one studio-lit object, a shadow, a slow camera ----------
type World = {r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; ribbons: THREE.Mesh[]};

/** The sine in sinemotion: a tube along y = sin(x), shifted by `phase` (the frame drives it). */
const sine = (phase: number, amp = 0.55, z = 0) => new THREE.TubeGeometry(
	new THREE.CatmullRomCurve3(Array.from({length: 64}, (_, i) => { const x = -3.2 + (6.4 * i) / 63; return new THREE.Vector3(x, Math.sin(x * 1.6 + phase) * amp * Math.cos(x * 0.45), z); })),
	256, 0.13, 24, false);
function build(canvas: HTMLCanvasElement): World {
	const r = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true});
	r.setSize(W, H, false);
	r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
	r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
	const scene = new THREE.Scene();
	scene.background = new THREE.Color('#e9e4dc');
	scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
	const cam = new THREE.PerspectiveCamera(32, W / H, 0.1, 100);
	const key = new THREE.DirectionalLight('#ffffff', 2.2);
	key.position.set(3, 6, 4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6;
	Object.assign(key.shadow.camera, {left: -4, right: 4, top: 4, bottom: -4});
	scene.add(key);
	const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({opacity: 0.18}));
	floor.rotation.x = -Math.PI / 2; floor.position.y = -1.25; floor.receiveShadow = true; scene.add(floor);
	// three waves, one accent: the front one in the brand color, the ones behind in deeper tones of it
	const ribbons = ['#ff6a3d', '#d9532d', '#a8401f'].map((color) => {
		const m = new THREE.Mesh(sine(0), new THREE.MeshPhysicalMaterial({color, roughness: 0.22, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08}));
		m.castShadow = true; scene.add(m); return m;
	});
	return {r, scene, cam, ribbons};
}

const Scene = () => {
	const f = useCurrentFrame();
	const ref = useRef<HTMLCanvasElement>(null), world = useRef<World | null>(null);
	useLayoutEffect(() => {   // runs inside the frame's flushSync, before sinemotion captures it
		const w = (world.current ??= build(ref.current!));
		w.ribbons.forEach((m, i) => { m.geometry.dispose(); m.geometry = sine(f / 12 + i * 0.9, 0.55 - i * 0.08, -i * 0.55); });
		const a = interpolate(f, [0, 360], [-0.35, 0.45]);
		w.cam.position.set(Math.sin(a) * 6.4, 1.3, Math.cos(a) * 6.4);
		w.cam.lookAt(0, -0.1, 0);
		w.r.render(w.scene, w.cam);
	}, [f]);
	return <canvas ref={ref} width={W} height={H} style={{position: 'absolute', inset: 0, width: W, height: H}} />;
};

// ---------- the code that draws it ----------
const CODE: [string, string][][] = [
	[['t', 'const '], ['v', 'f'], ['t', ' = '], ['f', 'useCurrentFrame'], ['t', '();']],
	[['f', 'useLayoutEffect'], ['t', '(() => {']],
	[['t', '  ribbon.geometry = '], ['f', 'sine'], ['t', '('], ['v', 'f'], ['t', ' / 12);']],
	[['t', '  renderer.'], ['f', 'render'], ['t', '(scene, camera);']],
	[['t', '}, ['], ['v', 'f'], ['t', ']);']],
	[['t', 'return <><'], ['k', 'canvas'], ['t', ' ref={ref} />']],
	[['t', '  <'], ['k', 'h1'], ['t', '>Hello, video</'], ['k', 'h1'], ['t', '></>;']],
];
const COLOR: Record<string, string> = {k: '#ff8a65', t: '#d6d1ca', f: '#86c6ff', v: '#f0c674'};

const Code = () => {
	const f = useCurrentFrame();
	let left = Math.floor(interpolate(f, [8, 95], [0, 190], clamp));
	return (
		<div style={{font: `500 23px/1.8 ${MONO}`, whiteSpace: 'pre'}}>
			{CODE.map((row, i) => (
				<div key={i}>{row.map(([k, txt], j) => { const n = Math.max(0, Math.min(txt.length, left)); left -= txt.length; return <span key={j} style={{color: COLOR[k]}}>{txt.slice(0, n)}</span>; })}</div>
			))}
		</div>
	);
};

/** Frame counter: 1800 frames in `sec` seconds, the race compressed so the slower engine takes 100 frames. */
const Lane = ({name, sec, color}: {name: string; sec: number; color: string}) => {
	const f = useCurrentFrame();
	const p = interpolate(f, [175, 175 + (100 * sec) / 34.9], [0, 1], clamp);
	return (
		<div style={{display: 'flex', alignItems: 'center', gap: 18}}>
			<div style={{font: `600 20px ${SANS}`, color: INK, width: 130}}>{name}</div>
			<div style={{flex: 1, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.14)'}}><div style={{width: `${p * 100}%`, height: '100%', borderRadius: 4, background: color}} /></div>
			<div style={{font: `600 22px ${MONO}`, color: p >= 1 ? INK : DIM, width: 250, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums'}}>
				{String(Math.round(p * 1800)).padStart(4, ' ')} / 1800 · {(p * sec).toFixed(1).padStart(4, ' ')} s
			</div>
		</div>
	);
};

export default function Showcase() {
	const f = useCurrentFrame();
	// the output panel grows from the right half to the whole frame
	const g = interpolate(f, [125, 165], [0, 1], ease);
	const box = {x: interpolate(g, [0, 1], [628, 0]), y: interpolate(g, [0, 1], [150, 0]), w: interpolate(g, [0, 1], [612, W])};
	const s = box.w / W;
	const codeOut = interpolate(f, [125, 150], [1, 0], clamp);
	const end = interpolate(f, [272, 290], [0, 1], clamp);
	return (
		<AbsoluteFill style={{background: BG}}>
			{/* header + code */}
			<div style={{position: 'absolute', left: 48, top: 44, opacity: codeOut}}>
				<div style={{font: `800 34px ${SANS}`, color: INK}}>sine<span style={{color: ACCENT}}>motion</span> <span style={{font: `500 22px ${SANS}`, color: DIM, marginLeft: 10}}>React in, MP4 out</span></div>
			</div>
			<div style={{position: 'absolute', left: 40, top: 150, width: 560, height: 344, background: PANEL, border: `1px solid ${LINE}`, borderRadius: 10, padding: '26px 26px', opacity: codeOut}}>
				<Code />
			</div>
			{/* output: the three.js canvas with React DOM on top, scaled into its panel */}
			<div style={{position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.w * (H / W), overflow: 'hidden', borderRadius: 10 * (1 - g), opacity: interpolate(f, [92, 110], [0, 1], clamp)}}>
				<div style={{position: 'absolute', left: 0, top: 0, width: W, height: H, transform: `scale(${s})`, transformOrigin: '0 0'}}>
					<Scene />
					<div style={{position: 'absolute', left: 64, top: 52, font: `800 64px ${SANS}`, color: '#1d1a17', letterSpacing: -1.5}}>Hello, video</div>
				</div>
			</div>
			{/* the race, as a strip over the full-frame scene */}
			<div style={{position: 'absolute', left: 0, right: 0, bottom: 0, padding: '22px 48px 26px', background: 'rgba(20,18,16,0.88)', display: 'flex', flexDirection: 'column', gap: 12,
				transform: `translateY(${interpolate(f, [160, 175], [140, 0], ease)}px)`}}>
				<Lane name="sinemotion" sec={9.8} color={ACCENT} />
				<Lane name="Remotion" sec={34.9} color="#8a847c" />
			</div>
			{/* the claim, held until the loop restarts */}
			<AbsoluteFill style={{background: BG, opacity: end, alignItems: 'center', justifyContent: 'center'}}>
				<div style={{display: 'flex', gap: 90, alignItems: 'flex-end'}}>
					<div style={{textAlign: 'center'}}>
						<div style={{font: `800 150px/1 ${SANS}`, color: ACCENT, fontVariantNumeric: 'tabular-nums'}}>9.8<span style={{fontSize: 60, color: DIM}}> s</span></div>
						<div style={{font: `600 28px ${SANS}`, color: INK, marginTop: 14}}>sinemotion</div>
					</div>
					<div style={{textAlign: 'center'}}>
						<div style={{font: `800 150px/1 ${SANS}`, color: '#6f6a63', fontVariantNumeric: 'tabular-nums'}}>34.9<span style={{fontSize: 60}}> s</span></div>
						<div style={{font: `600 28px ${SANS}`, color: DIM, marginTop: 14}}>Remotion</div>
					</div>
				</div>
				<div style={{font: `500 24px ${SANS}`, color: DIM, marginTop: 40}}>60 s of 1080p30 · same machine · VMAF 97.2 vs 95.0 · this video: rendered with sinemotion</div>
			</AbsoluteFill>
		</AbsoluteFill>
	);
}
