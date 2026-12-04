// Pure-math checks (no browser): node test/math.test.mjs
import assert from 'node:assert/strict';
import {interpolate, interpolateColors, spring, Easing, random} from '../src/math.ts';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
near(interpolate(5, [0, 10], [0, 100]), 50);
near(interpolate(15, [0, 10], [0, 100]), 150);                                   // extend by default
near(interpolate(15, [0, 10], [0, 100], {extrapolateRight: 'clamp'}), 100);
near(interpolate(-5, [0, 10], [0, 100], {extrapolateLeft: 'clamp'}), 0);
near(interpolate(15, [0, 10], [0, 100], {extrapolateRight: 'identity'}), 15);
near(interpolate(15, [0, 10, 20], [0, 1, 0]), 0.5);                              // multi-segment
near(interpolate(5, [0, 10], [0, 1], {easing: Easing.quad}), 0.25);
assert.throws(() => interpolate(1, [0, 0], [0, 1]));
assert.equal(interpolateColors(5, [0, 10], ['#000000', '#ffffff']), 'rgba(128, 128, 128, 1)');

near(spring({frame: 0, fps: 30}), 0);
near(spring({frame: 300, fps: 30}), 1, 1e-3);                                    // settles
assert.ok(Math.max(...Array.from({length: 60}, (_, f) => spring({frame: f, fps: 30}))) > 1.05);   // default config overshoots
assert.ok(Math.max(...Array.from({length: 60}, (_, f) => spring({frame: f, fps: 30, config: {damping: 200}}))) <= 1 + 1e-9);   // overdamped does not
near(spring({frame: 20, fps: 30, durationInFrames: 20, config: {damping: 200}}), 1, 0.006);   // durationInFrames: settled at the end
near(spring({frame: 10, fps: 30, from: 10, to: 20, delay: 10}), 10);

for (const e of [Easing.ease, Easing.bezier(0.42, 0, 0.58, 1), Easing.inOut(Easing.cubic), Easing.out(Easing.sin), Easing.bounce]) { near(e(0), 0); near(e(1), 1, 1e-4); }
near(Easing.bezier(0.42, 0, 0.58, 1)(0.5), 0.5, 1e-4);

assert.equal(random('a'), random('a'));
assert.notEqual(random('a'), random('b'));
const xs = Array.from({length: 10000}, (_, i) => random(i));
assert.ok(xs.every((x) => x >= 0 && x < 1));
near(xs.reduce((a, b) => a + b) / xs.length, 0.5, 0.02);
console.log('math ok');
