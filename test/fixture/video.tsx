// Render test: red → video (solid blue clip) → green with audio. test/render.test.mjs checks colors, frame count and audio timing.
import React from 'react';
import {AbsoluteFill, Sequence, Video, Audio, staticFile, useCurrentFrame} from 'novamotion';

export const config = {width: 640, height: 360, fps: 30, durationInFrames: 90};

const Label = () => <div style={{position: 'absolute', bottom: 10, left: 10, font: '20px sans-serif', color: '#fff'}}>frame {useCurrentFrame()}</div>;

export default function Fixture() {
	return (
		<AbsoluteFill style={{background: '#ff0000'}}>
			<Sequence from={30} durationInFrames={30}><Video src={staticFile('clip.mp4')} muted /></Sequence>
			<Sequence from={60}><AbsoluteFill style={{background: '#00ff00'}} /></Sequence>
			{/* sounds only while its sequence is on screen (frames 60-74), volume ramps from 0 */}
			<Sequence from={60} durationInFrames={15}><Audio src={staticFile('tone.wav')} volume={(f) => Math.min(1, f / 5)} /></Sequence>
			{/* tone patches: catch range/matrix tagging errors (pure red/green survive them, grays do not) */}
			<div style={{position: 'absolute', left: 20, top: 20, width: 80, height: 80, background: '#202020'}} />
			<div style={{position: 'absolute', left: 120, top: 20, width: 80, height: 80, background: '#808080'}} />
			<div style={{position: 'absolute', left: 220, top: 20, width: 80, height: 80, background: '#e0e0e0'}} />
			<Label />
		</AbsoluteFill>
	);
}
