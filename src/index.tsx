// sinemotion: public API used inside compositions. Everything here is pure React + math; the engine (page.tsx) drives the clock.
import React, {createContext, useContext} from 'react';
export {interpolate, interpolateColors, spring, Easing, random} from './math';
export {getLength, getPointAtLength} from './paths';
export type {SpringConfig} from './math';

export type VideoConfig = {width: number; height: number; fps: number; durationInFrames: number};
/** f: frame relative to the nearest <Sequence>; base: absolute frame where that sequence starts. */
export type FrameState = {f: number; base: number; cfg: VideoConfig};
export const FrameContext = createContext<FrameState>({f: 0, base: 0, cfg: {width: 1920, height: 1080, fps: 30, durationInFrames: 1}});

export const useCurrentFrame = () => useContext(FrameContext).f;
export const useVideoConfig = () => useContext(FrameContext).cfg;

/** Files passed with --public are served under /public/. */
export const staticFile = (p: string) => '/public/' + p.replace(/^\/+/, '');

const fill: React.CSSProperties = {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', flexDirection: 'column'};
export const AbsoluteFill: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({style, ...p}) => <div {...p} style={{...fill, ...style}} />;

type SeqProps = {from?: number; durationInFrames?: number; layout?: 'absolute-fill' | 'none'; style?: React.CSSProperties; name?: string; children?: React.ReactNode};
/** Shifts time for its children by `from` and hides them outside [from, from + durationInFrames). */
export const Sequence: React.FC<SeqProps> = ({from = 0, durationInFrames = Infinity, layout = 'absolute-fill', style, children}) => {
	const c = useContext(FrameContext);
	const f = c.f - from;
	if (f < 0 || f >= durationInFrames) return null;
	return <FrameContext.Provider value={{...c, f, base: c.base + from}}>{layout === 'none' ? children : <AbsoluteFill style={style}>{children}</AbsoluteFill>}</FrameContext.Provider>;
};

type SeriesItem = {durationInFrames: number; offset?: number; layout?: SeqProps['layout']; style?: React.CSSProperties; children?: React.ReactNode};
const SeriesSequence: React.FC<SeriesItem> = () => null;
/** Plays its <Series.Sequence> children one after another. */
export const Series = Object.assign(({children}: {children?: React.ReactNode}) => {
	let at = 0;
	const out: React.ReactNode[] = [];
	React.Children.forEach(children, (ch, i) => {
		if (!React.isValidElement<SeriesItem>(ch)) return;
		const {durationInFrames, offset = 0, layout, style, children: inner} = ch.props;
		const from = at + offset;
		at = from + durationInFrames;
		out.push(<Sequence key={i} from={from} durationInFrames={durationInFrames} layout={layout} style={style}>{inner}</Sequence>);
	});
	return <>{out}</>;
}, {Sequence: SeriesSequence});

export const Freeze: React.FC<{frame: number; children?: React.ReactNode}> = ({frame, children}) => {
	const c = useContext(FrameContext);
	return <FrameContext.Provider value={{...c, f: frame}}>{children}</FrameContext.Provider>;
};
export const Loop: React.FC<{durationInFrames: number; children?: React.ReactNode}> = ({durationInFrames, children}) => {
	const c = useContext(FrameContext);
	const k = Math.floor(c.f / durationInFrames);
	return <FrameContext.Provider value={{...c, f: c.f - k * durationInFrames, base: c.base + k * durationInFrames}}>{children}</FrameContext.Provider>;
};

export const Img: React.FC<React.ImgHTMLAttributes<HTMLImageElement>> = (p) => <img {...p} />;

// ---------- render gate (wait for fonts, data, ...) ----------
const pending = new Set<number>();
let nextHandle = 0;
/** Holds the next captured frame until continueRender(handle) is called (e.g. while a font or data loads). */
export const delayRender = (_label?: string) => { const h = ++nextHandle; pending.add(h); return h; };
export const continueRender = (h: number) => { pending.delete(h); };
export const cancelRender = (e: unknown) => { throw e instanceof Error ? e : new Error(String(e)); };
export const renderGate = async (timeoutMs = 60000) => {
	const t0 = performance.now();
	while (pending.size) {
		if (performance.now() - t0 > timeoutMs) throw new Error(`delayRender: ${pending.size} handle(s) never continued`);
		await new Promise((r) => setTimeout(r, 5));
	}
};

// ---------- media ----------
/** Every <Audio>/<Video> records, for each frame it is on screen, its volume. The CLI mixes from these records. */
export type AudioClip = {src: string; at: number; startFrom: number; loop: boolean; vol: Record<number, number>};
export const audioSink = {clips: new Map<string, AudioClip>()};
type Volume = number | ((frame: number) => number);
const track = (c: FrameState, src: string, startFrom: number, loop: boolean, volume: Volume) => {
	const k = `${src}@${c.base}@${startFrom}`;
	let a = audioSink.clips.get(k);
	if (!a) audioSink.clips.set(k, (a = {src, at: c.base, startFrom, loop, vol: {}}));
	a.vol[c.base + c.f] = typeof volume === 'function' ? volume(c.f) : volume;
};

/** Things sinemotion does not do yet print once in the CLI instead of silently rendering something else. */
const unsupported = (what: string) => console.warn(`sinemotion: ${what} is not supported yet and is ignored`);
// trimBefore/startFrom and trimAfter/endAt are frames of the source file (at 1x)
const span = (p: {startFrom?: number; trimBefore?: number; endAt?: number; trimAfter?: number; loop?: boolean}) => {
	const from = p.trimBefore ?? p.startFrom ?? 0, end = p.trimAfter ?? p.endAt;
	if (end != null && p.loop) unsupported('loop together with trimAfter/endAt');
	return {from, end: p.loop ? undefined : end};
};

type Trim = {startFrom?: number; trimBefore?: number; endAt?: number; trimAfter?: number};
type AudioProps = Trim & {src: string; volume?: Volume; loop?: boolean; muted?: boolean; playbackRate?: number};
/** Plays from the start of its <Sequence> while that sequence is on screen, until trimAfter/endAt. */
export const Audio: React.FC<AudioProps> = (p) => {
	const c = useContext(FrameContext), {from, end} = span(p);
	if ((p.playbackRate ?? 1) !== 1) unsupported('<Audio playbackRate>');
	if (!p.muted && (end == null || from + c.f < end)) track(c, p.src, from, !!p.loop, p.volume ?? 1);
	return null;
};

type VideoProps = Trim & {src: string; playbackRate?: number; volume?: Volume; muted?: boolean; loop?: boolean; style?: React.CSSProperties; className?: string};
/** Decoded with WebCodecs and painted into a canvas before the frame is captured. Ends (renders nothing) after trimAfter/endAt. */
export const Video: React.FC<VideoProps> = (p) => {
	const c = useContext(FrameContext), {from, end} = span(p), rate = p.playbackRate ?? 1;
	const at = from + c.f * rate;
	if (end != null && at >= end) return null;
	if (!p.muted && rate !== 1) unsupported('audio of <Video playbackRate≠1> (use muted, or a separate <Audio>)');
	if (!p.muted && rate === 1) track(c, p.src, from, !!p.loop, p.volume ?? 1);
	return <canvas data-nm-video={p.src} data-nm-t={(at / c.cfg.fps).toFixed(5)} data-nm-loop={p.loop ? '1' : undefined} className={p.className} style={{width: '100%', height: '100%', objectFit: 'cover', display: 'block', ...p.style}} />;
};
