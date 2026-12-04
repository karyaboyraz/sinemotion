// Default harness: renders the user's composition (the module the CLI aliases to NOVAMOTION_ENTRY) with React into the engine surface.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
// @ts-ignore resolved by the CLI's esbuild plugin
import * as Mod from 'NOVAMOTION_ENTRY';
import {FrameContext, audioSink, renderGate, type VideoConfig} from './index';
import {makeSurface, install, lap} from './engine';

const q = new URLSearchParams(location.search);
// a plain object: `config`/`compositions` are optional exports (direct namespace access would be a bundle error)
const M: Record<string, any> = {...Mod};
const props = await (await fetch('/props.json')).json();
// an entry either default-exports one composition (+ `config`), or exports `compositions` {id: {component, width, height, fps?, durationInFrames?, defaultProps?, calculateMetadata?}} picked with --comp
const comps = M.compositions as Record<string, any> | undefined, id = q.get('comp');
if (id && !comps?.[id]) throw new Error(`composition "${id}" not found` + (comps ? ': ' + Object.keys(comps).join(', ') : ' (the entry has no `compositions` export)'));
const sel = id ? comps![id] : {component: M.default, ...(typeof M.config === 'function' ? M.config(props) : M.config)};
if (id) Object.assign(props, {...sel.defaultProps, ...props});
const Comp = sel.component as React.FC<any>;
if (typeof Comp !== 'function') throw new Error(id ? `composition "${id}" has no component` : 'The composition file must `export default` a React component (or export `compositions` and pass --comp)');
const {component: _c, defaultProps: _d, calculateMetadata, ...meta} = sel;
const cfg: VideoConfig = {width: 1920, height: 1080, fps: 30, durationInFrames: 1, ...meta, ...calculateMetadata?.({props})};
const scale = +(q.get('scale') ?? 1);
const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);   // H.264 needs even sizes
const W = even(cfg.width * scale), H = even(cfg.height * scale);

// ?audio=1 (--audio-only): run the composition for its <Audio>/<Video> records only; no drawing, no GPU needed
const audioOnly = q.has('audio');
const surface = audioOnly ? null : makeSurface(W, H, cfg.width, cfg.height);
const root = createRoot(surface?.root ?? document.body.appendChild(Object.assign(document.createElement('div'), {hidden: true})));
install({
	fps: cfg.fps, durationInFrames: cfg.durationInFrames, width: W, height: H, canvas: surface?.canvas ?? document.createElement('canvas'),
	audio: () => [...audioSink.clips.values()],
	frame: async (g) => {
		let t = performance.now();
		flushSync(() => root.render(<FrameContext.Provider value={{f: g, base: 0, cfg}}><Comp {...props} /></FrameContext.Provider>));
		t = lap('react', t);
		if (!audioOnly) await renderGate();
		lap('gate', t);
		await surface?.capture();
	},
});
