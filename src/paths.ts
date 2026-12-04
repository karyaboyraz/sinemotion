// SVG path measuring via the browser's own SVGPathElement (no path parser to maintain)
const cache = new Map<string, SVGPathElement>();
const el = (d: string) => {
	let p = cache.get(d);
	if (!p) { p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); cache.set(d, p); }
	return p;
};
export const getLength = (d: string) => el(d).getTotalLength();
export const getPointAtLength = (d: string, length: number) => { const q = el(d).getPointAtLength(length); return {x: q.x, y: q.y}; };
