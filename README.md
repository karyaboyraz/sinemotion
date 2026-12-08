# sinemotion

![Demo: the code on the left draws the three.js sine waves on the right; then the render race. This video was rendered with sinemotion (examples/showcase/video.tsx).](docs/demo.webp)

Render React compositions to MP4, fast. Chrome paints your DOM straight into a GPU texture
([HTML-in-Canvas](https://github.com/WICG/html-in-canvas)), WebCodecs encodes it inside the browser
(hardware or software H.264), and several tabs render in parallel. No screenshots, no PNG pipes,
no per-frame round trips between Node and the browser.

> **Experimental.** sinemotion depends on HTML-in-Canvas, a Chrome API that is still being
> standardized and has had breaking renames (Chrome 150, 155). It works without flags in the Chrome
> versions listed under [Status](#status); a future Chrome may change or remove it. Pin your Chrome
> version for production use.

```bash
mkdir my-video && cd my-video && npm init -y
npm install sinemotion react react-dom
npx sinemotion render node_modules/sinemotion/examples/hello/video.tsx -o hello.mp4
```

That renders the bundled 5-second [hello example](examples/hello/video.tsx) ([here is the MP4 it makes](https://github.com/karyaboyraz/sinemotion/releases/download/v0.1.1/hello.mp4)).
Copy it next to your project to start your own video, and see [Requirements](#requirements) first: Chrome 157+, ffmpeg and Node 22.6+.

## How fast

60 s of 1080p30 motion graphics (text animation, CSS filters, images, a video clip, audio), same
machine for both (RTX 3090 + Ryzen 9800X3D, Windows 11), median of the runs, everything included
(bundling, browser start, audio):

| | time | video bitrate | quality (VMAF) |
|---|---:|---:|---:|
| **sinemotion** 0.1 (default `--qp 23`) | **9.8 s** | 9.6 Mbit/s | **97.2** |
| Remotion 4.0.533, fastest setting found (`--concurrency=16 --gl=angle`) | 34.9 s | 10.1 Mbit/s | 95.0 |

sinemotion ran in Chrome 158, Remotion in its own pinned Chrome Headless Shell 149. VMAF scores each MP4 against
its own engine's lossless PNG frames (sinemotion against sinemotion's, Remotion against Remotion's), so it measures what
each video pipeline loses, not whether the two engines draw identical frames ([details](bench/RESULTS.md#results-quality)).

The composition, the scripts and the raw numbers are in [`bench/`](bench/RESULTS.md); run them on
your machine. One machine and one OS so far; numbers on other hardware will differ. Please post yours with the
[benchmark result](https://github.com/karyaboyraz/sinemotion/issues/new?template=benchmark.yml) issue template; `node run.mjs --quality none` measures time and
size only and works with an ffmpeg that has no libvmaf.

## Requirements

- **Chrome 157 or newer** (HTML-in-Canvas). Found automatically, or `--chrome <path>` / `CHROME_PATH`.
- A GPU Chrome can use for rendering. Without one, `--allow-software-gl` renders on the CPU (slow). `--audio-only` needs no GPU.
- **ffmpeg** on `PATH` (or `FFMPEG_PATH`).
- Node 22.6+.

## Writing a video

A video is a `.tsx` file whose default export is a React component and which exports a `config`:

```tsx
import {AbsoluteFill, Sequence, Img, Audio, Video, staticFile, useCurrentFrame, interpolate, spring} from 'sinemotion';

export const config = {width: 1920, height: 1080, fps: 30, durationInFrames: 300};
// or computed from props: export const config = (props) => ({..., durationInFrames: props.frames});

export default function MyVideo({title}: {title: string}) {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{background: '#111', color: '#fff'}}>
      <h1 style={{opacity: interpolate(f, [0, 30], [0, 1], {extrapolateRight: 'clamp'})}}>{title}</h1>
      <Sequence from={60}>
        <Video src={staticFile('clip.mp4')} />
        <Audio src={staticFile('music.mp3')} volume={(f) => Math.min(1, f / 30)} />
      </Sequence>
    </AbsoluteFill>
  );
}
```

```bash
npx sinemotion render my-video.tsx --props '{"title":"Hello"}' -o out.mp4
npx sinemotion still  my-video.tsx --frame 45 -o frame.png
```

Every frame is plain HTML and CSS rendered by Chrome: flexbox, web fonts, filters, shadows, SVG,
gradients and blend modes all work as in the browser.

### API

| | |
|---|---|
| `useCurrentFrame()`, `useVideoConfig()` | the clock |
| `<Sequence from durationInFrames>`, `<Series>`, `<Loop>`, `<Freeze>` | time shifting |
| `<AbsoluteFill>`, `<Img>`, `staticFile(path)` | layout and files from `--public` |
| `<Video src trimBefore trimAfter playbackRate loop muted volume>` | decoded with WebCodecs |
| `<Audio src trimBefore trimAfter loop muted volume>` | `volume` may be a function of the frame |
| `interpolate`, `interpolateColors`, `spring`, `Easing`, `random(seed)` | animation math |
| `delayRender()` / `continueRender(handle)` | hold a frame until data or fonts are ready |

Audio plays from the start of its `<Sequence>` while that sequence is on screen. After rendering,
all clips are mixed sample-accurately with their per-frame volume (`--lufs -14` normalizes loudness).

### CLI options

```
sinemotion render <video.tsx> [-o out.mp4]
sinemotion still  <video.tsx> --frame <n>[,<n>...] [-o frame.png]
sinemotion serve  [--port 7311] [--root <dir>] [--idle <sec>]    warm preview server: GET /still?entry=&frame=&comp=&props=

--comp <id>           pick one of the entry's `compositions` instead of its default export
--props <file|json>   props for the composition
--public <dir>        static files for staticFile() (default: <video dir>/public)
--jobs <n>            parallel tabs (default 4)
--scale <x>           output size multiplier, e.g. 0.5 for previews
--frames <a-b>        render frames [a, b)
--encoder <hardware|software>  H.264 encoder (default hardware); on a 9800X3D software was ~2x faster than an RTX 3090
--qp <0-51>           constant quality, lower = better and bigger (default 23)
--lufs <n>            loudness-normalize the mix
--audio-only          write only the mixed audio (-o x.wav / x.m4a); no GPU needed
--remotion            compile `import … from 'remotion'` against sinemotion's compatible API
--chrome <path>       Chrome executable (or CHROME_PATH)
--keep                keep the work directory
```

`serve` only answers requests addressed to `127.0.0.1`/`localhost` and only reads files under `--root`.

### Coming from Remotion?

`--remotion` maps `import … from 'remotion'` (and `@remotion/media`) to a **partial, API-compatible
subset**. It is not a drop-in replacement. sinemotion is an independent implementation: it contains no
Remotion code and is not affiliated with or endorsed by Remotion.

| | |
|---|---|
| supported | `useCurrentFrame`, `useVideoConfig`, `AbsoluteFill`, `Sequence`, `Series`, `Loop`, `Freeze`, `Img`, `staticFile`, `Audio`, `Video`/`OffthreadVideo`/`Html5Video`, `interpolate`, `interpolateColors`, `spring`, `Easing`, `random`, `delayRender`/`continueRender`/`cancelRender`, `getRemotionEnvironment` |
| `trimBefore`/`startFrom`, `trimAfter`/`endAt`, `muted`, `loop`, `volume` (number or function) | supported on `Audio` and `Video` |
| differs | `random(seed)` returns different numbers for the same seed; `<Composition>`, `<Still>`, `<Folder>`, `registerRoot` are ignored: pass the component file directly, or export `compositions` and use `--comp` |
| not supported (warns once) | audio with `playbackRate ≠ 1`; `loop` together with `trimAfter` |
| not available | other `@remotion/*` packages (transitions, captions, three, …), Studio, Player, Lambda |

Importing a name the compatibility layer does not export fails at bundle time, so unsupported APIs
never render silently.

Audio sources: `staticFile()` files, files you `import`, and `http(s)` URLs are mixed.

## How it works

1. esbuild bundles your file with the engine.
2. Each tab renders frames `[a, b)` with React (`flushSync`), waits for images, fonts, video frames and
   `delayRender` handles, then asks Chrome to paint the subtree and uploads it with
   `texElementSubImage2D`. Unchanged frames skip the upload.
3. A `VideoEncoder` encodes the canvas (H.264, keyframe every 60 frames) and streams the Annex-B
   bitstream to the CLI, which wraps each range into MP4 and joins the ranges with `-c copy`.
4. `<Audio>`/`<Video>` record their volume for every frame they are on screen; the CLI mixes them.

For your own WebGL or three.js pipeline, `sinemotion/engine` exposes the pieces (`makeSurface`,
`decoder`, `install`).

## Status

Early (0.1), used in one production pipeline so far.

| platform | status |
|---|---|
| Windows 11, RTX 3090, Chrome 158 | used daily, test suite passes |
| macOS, Apple M5, Chrome 158 | test suite passes |
| Linux | not tested yet |

`npm test` needs Chrome with a GPU and ffmpeg; `npm run test:unit` needs neither. Issues and PRs welcome.

## License

sinemotion is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE).
Copyright (C) 2026 karyaboyraz.

- **Free for personal and noncommercial use:** learning, experiments, hobby projects, personal videos,
  and use by schools, charities, research and public institutions.
- **Commercial use needs a commercial license:** companies, client work, monetized channels, products
  and services built on sinemotion. Small creators (under $1,000 a year from videos made with it) are free; creators
  and teams of up to 3 people pay $99 a year. Tiers and how to buy: [COMMERCIAL.md](COMMERCIAL.md).
- **The license covers sinemotion's code.** It puts no license terms on the videos you make.

This is not an OSI open-source license. Contributions are accepted under the [CLA](CLA.md); see
[CONTRIBUTING](CONTRIBUTING.md).

Dependencies: [mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0), esbuild (MIT),
playwright-core (Apache-2.0).
