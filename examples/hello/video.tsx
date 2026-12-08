// npx sinemotion render examples/hello/video.tsx -o hello.mp4   (from an npm install: node_modules/sinemotion/examples/hello/video.tsx)
import React from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig, interpolate, spring, Easing} from 'sinemotion';

export const config = {width: 1920, height: 1080, fps: 30, durationInFrames: 150};

const Title = ({text}: {text: string}) => {
	const f = useCurrentFrame(), {fps} = useVideoConfig();
	const s = spring({frame: f, fps, config: {damping: 14}});
	return <h1 style={{font: '800 140px system-ui, sans-serif', color: '#fff', margin: 0, letterSpacing: -4, transform: `translateY(${(1 - s) * 80}px) scale(${0.9 + 0.1 * s})`, opacity: s}}>{text}</h1>;
};

export default function Hello() {
	const f = useCurrentFrame();
	const hue = interpolate(f, [0, 150], [220, 280]);
	const sub = interpolate(f, [40, 70], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
	return (
		<AbsoluteFill style={{background: `radial-gradient(circle at 30% 20%, hsl(${hue} 80% 45%), hsl(${hue + 40} 70% 12%))`, alignItems: 'center', justifyContent: 'center'}}>
			<Title text="sinemotion" />
			<p style={{font: '400 44px system-ui, sans-serif', color: 'rgba(255,255,255,.85)', opacity: sub, transform: `translateY(${(1 - sub) * 20}px)`}}>React → MP4, on the GPU</p>
			<Sequence from={90}>
				<div style={{position: 'absolute', bottom: 80, left: 0, right: 0, textAlign: 'center', font: '500 32px ui-monospace, monospace', color: '#fff', opacity: interpolate(f, [90, 110], [0, 1], {extrapolateRight: 'clamp'})}}>frame {f}</div>
			</Sequence>
		</AbsoluteFill>
	);
}
