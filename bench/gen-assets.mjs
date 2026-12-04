// Generates the benchmark's assets into bench/public with ffmpeg's built-in test sources (no third-party content).
// node gen-assets.mjs   (FFMPEG_PATH to pick an ffmpeg; existing files are kept)
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const FF = process.env.FFMPEG_PATH || 'ffmpeg';
fs.mkdirSync(PUB, {recursive: true});
const make = (name, args) => {
	const out = path.join(PUB, name);
	if (fs.existsSync(out)) return;
	const r = spawnSync(FF, ['-hide_banner', '-v', 'error', '-y', ...args, out], {stdio: 'inherit'});
	if (r.status !== 0) throw new Error(`ffmpeg failed for ${name}`);
	console.log('generated', name);
};
const still = (src, t = 0) => ['-f', 'lavfi', '-i', src, '-ss', String(t), '-frames:v', '1', '-q:v', '2'];

make('img1.jpg', still('mandelbrot=s=1600x1000:start_scale=1.2', 0));
make('img2.jpg', still('mandelbrot=s=1600x1000:start_x=-0.743643887:start_y=0.131825904:start_scale=0.01', 0));
make('img3.jpg', still('gradients=s=1920x1080:n=6:seed=7:type=radial', 0));
make('img4.jpg', still('testsrc2=s=1600x1000', 0));
make('img5.jpg', still('cellauto=s=1600x1000:rule=110:seed=3', 3));
make('img6.jpg', still('life=s=400x250:seed=5:mold=10:life_color=#ff7a1a:death_color=#101030,scale=1600:1000:flags=neighbor', 2));
// 12 s 1080p30 H.264 clip with a 330 Hz tone (decoded by both engines; its audio is mixed at volume 0.5)
make('clip.mp4', ['-f', 'lavfi', '-i', 'mandelbrot=s=1920x1080:r=30:end_scale=0.02:maxiter=400', '-f', 'lavfi', '-i', 'sine=f=330:sample_rate=48000',
	'-t', '12', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-shortest']);
// 60 s stereo "music": a slow chord with tremolo; 10 s "voice": a gliding, pulsing tone
make('music.wav', ['-f', 'lavfi', '-i', "aevalsrc=0.12*sin(2*PI*220*t)*(0.7+0.3*sin(2*PI*0.5*t))+0.09*sin(2*PI*277.18*t)+0.07*sin(2*PI*329.63*t)|0.12*sin(2*PI*220.5*t)+0.09*sin(2*PI*329.63*t)*(0.7+0.3*sin(2*PI*0.25*t)):s=48000:d=60"]);
make('voice.wav', ['-f', 'lavfi', '-i', 'aevalsrc=0.35*sin(2*PI*(260+60*sin(2*PI*2*t))*t)*abs(sin(2*PI*1.7*t)):s=48000:d=10']);
