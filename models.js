// models.js — 3D models a card can carry (`model: "caffeine"`), drawn on a plain 2D canvas.
// Loaded only when a card with a model is on screen. buildModel() is pure and tested in node;
// mount() is the one part that touches the page. No WebGL, no library: everything is a ball, a
// stick or a flat face, sorted back to front.
// ponytail: painter's algorithm. Faces that cut through each other sort by their middles, so a
// self-crossing surface shows a ragged seam; a z-buffer would fix it if one ever matters.

const { PI, sin, cos, sqrt, abs, cosh } = Math, TAU = 2 * PI, PHI = (1 + sqrt(5)) / 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => sqrt(dot(a, a));
const mid = ps => [0, 1, 2].map(k => ps.reduce((n, p) => n + p[k], 0) / ps.length);

// Atom colours are chemistry's own convention (CPK), not the theme's: oxygen is red everywhere.
const ATOM = { H: ['#e8ecf2', .3], C: ['#76808e', .42], N: ['#4a6cf0', .42], O: ['#e5443c', .42], S: ['#e0c022', .55],
  Na: ['#a06be0', .5], Cl: ['#35b84a', .62], Cs: ['#a06be0', .62], Ca: ['#4db39a', .55], F: ['#35b84a', .42], Zn: ['#8a93a8', .5] };

/** Flat faces of the convex solid with these corners. */
function hull(v) {
  const faces = new Map();
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) for (let k = j + 1; k < v.length; k++) {
    let n = cross(sub(v[j], v[i]), sub(v[k], v[i]));
    const l = len(n); if (l < 1e-9) continue;
    n = n.map(x => x / l);
    const side = v.map(p => dot(n, sub(p, v[i])));
    if (side.some(s => s > 1e-6) && side.some(s => s < -1e-6)) continue;
    const on = v.map((_, m) => m).filter(m => abs(side[m]) < 1e-6);
    if (faces.has(on.join())) continue;
    const c = mid(on.map(m => v[m])), u = sub(v[on[0]], c), w = cross(n, u), at = m => Math.atan2(dot(sub(v[m], c), w), dot(sub(v[m], c), u));
    faces.set(on.join(), on.sort((a, b) => at(a) - at(b)).map(m => v[m]));
  }
  return { faces: [...faces.values()].map(p => ({ p, edge: true })) };
}
const signs = ps => ps.flatMap(p => [1, -1].flatMap(a => [1, -1].flatMap(b => [1, -1].map(c => [p[0] * a, p[1] * b, p[2] * c]))));
const uniq = ps => [...new Map(ps.map(p => [p.map(x => (x + 0).toFixed(4).replace('-0.0000', '0.0000')).join(), p])).values()];
const cyc = ps => ps.flatMap(([a, b, c]) => [[a, b, c], [b, c, a], [c, a, b]]);
const solid = ps => hull(uniq(signs(ps)));
const ring = (n, r, y, off = 0) => Array.from({ length: n }, (_, i) => [r * cos(TAU * i / n + off), y, r * sin(TAU * i / n + off)]);
const prism = (n, r = 1, h = .9) => hull([...ring(n, r, h), ...ring(n, r, -h)]);

/** A curved surface as a mesh of small quads. f(u, v) gives a point; tone(u, v) picks the second colour. */
function mesh(f, [u0, u1, nu], [v0, v1, nv], tone) {
  const faces = [], P = (i, j) => f(u0 + (u1 - u0) * i / nu, v0 + (v1 - v0) * j / nv);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const p = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
    if (p.flat().every(Number.isFinite)) faces.push({ p, two: tone?.(u0 + (u1 - u0) * (i + .5) / nu, v0 + (v1 - v0) * (j + .5) / nv) });
  }
  return { faces };
}
const both = (...ms) => ({ faces: ms.flatMap(m => m.faces) });
const disc = (r, y) => mesh((u, v) => [u * cos(v), y, u * sin(v)], [0, r, 4], [0, TAU, 40]);
const ball = (a, b, c, top = PI) => mesh((u, v) => [a * sin(u) * cos(v), b * cos(u), c * sin(u) * sin(v)], [0, top, 18], [0, TAU, 36]);
// A closed curve thickened into a tube.
function tube(curve, r, n) {
  return mesh((t, a) => {
    const d = sub(curve(t + .001), curve(t - .001)), T = d.map(x => x / len(d)), s = cross(T, [0, 1, .013]), S = s.map(x => x / len(s)), B = cross(T, S), c = curve(t);
    return c.map((x, k) => x + r * (cos(a) * S[k] + sin(a) * B[k]));
  }, [0, TAU, n], [0, TAU, 10]);
}
// |Y| drawn as distance from the middle, coloured by its sign: the usual picture of an orbital.
const orbital = Y => mesh((a, b) => { const x = [sin(a) * cos(b), cos(a), sin(a) * sin(b)], r = abs(Y(x[0], x[2], x[1])); return x.map(k => k * r); },
  [0, PI, 40], [0, TAU, 48], (a, b) => Y(sin(a) * cos(b), sin(a) * sin(b), cos(a)) < 0);

const atoms = (list, bonds, scale = 1) => ({
  balls: list.map(([el, ...p]) => ({ p, r: ATOM[el][1] * scale, c: ATOM[el][0] })),
  sticks: bonds.map(([a, b, n = 1]) => ({ a: list[a].slice(1), b: list[b].slice(1), ca: ATOM[list[a][0]][0], cb: ATOM[list[b][0]][0], n })) });
function molecule(text) {
  const [a, b] = text.split('|');
  return atoms(a.split(' ').map(s => { const el = s.match(/^[A-Z][a-z]?/)[0]; return [el, ...s.slice(el.length).split(',').map(Number)]; }),
    b.split(' ').map(s => s.split(/[-x]/).map(Number)));
}
const near = (list, d) => list.flatMap((p, i) => list.slice(i + 1).flatMap((q, j) => abs(len(sub(p.slice(1), q.slice(1))) - d) < .06 ? [[i, i + 1 + j]] : []));

// Shapes of molecules (VSEPR): a middle atom, what hangs off it, and the lone pairs that push.
const deg = (t, p) => [sin(t * PI / 180) * cos(p * PI / 180), cos(t * PI / 180), sin(t * PI / 180) * sin(p * PI / 180)].map(x => x * 1.4);
const shape = (arms, lone = []) => {
  const m = atoms([['S', 0, 0, 0], ...arms.map(a => ['O', ...deg(...a)])], arms.map((_, i) => [0, i + 1]));
  m.balls.push(...lone.map(a => ({ p: deg(...a).map(x => x * .62), r: .34, c: '#8fa3c0', ghost: true })));
  return m;
};

// One repeating box of a crystal, drawn with its edges.
const CORNERS = [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z => [x, y, z])));
const FACES = [0, 1].flatMap(s => [[s, .5, .5], [.5, s, .5], [.5, .5, s]]);
const EDGES = [0, 1].flatMap(a => [0, 1].flatMap(b => [[.5, a, b], [a, .5, b], [a, b, .5]]));
const TETRA = [[.25, .25, .25], [.75, .75, .25], [.75, .25, .75], [.25, .75, .75]];
const EIGHTHS = [.25, .75].flatMap(x => [.25, .75].flatMap(y => [.25, .75].map(z => [x, y, z])));
function cell(sites, d = 0, size = 3) {
  const list = sites.flatMap(([el, ps]) => ps.map(p => [el, ...p.map(x => (x - .5) * size)]));
  const m = atoms(list, d ? near(list, d * size) : [], .8);
  const c = CORNERS.map(p => p.map(x => (x - .5) * size));
  m.lines = c.flatMap((p, i) => c.slice(i + 1).filter(q => abs(len(sub(p, q)) - size) < .01).map(q => [p, q]));
  return m;
}
function c60() {
  const v = uniq(signs(cyc([[0, 1, 3 * PHI], [1, 2 + PHI, 2 * PHI], [PHI, 2, 2 * PHI + 1]]))).map(p => ['C', ...p]);
  return atoms(v, near(v, 2), 1);
}
function nanotube() {           // a (6,6) "armchair" roll of graphene
  const list = [], r = 2.9;
  for (let k = 0; k < 7; k++) for (let i = 0; i < 6; i++) for (const o of (k % 2 ? [1, 2] : [0, 0].map((_, j) => j ? 2.5 + 1 : 2.5)))
    { const a = TAU * (i + (k % 2 ? (o - 1) / 3 + .0 : (o - 2.5) / 3 + .5)) / 6; list.push(['C', r * cos(a), (k - 3) * 1.23, r * sin(a)]); }
  return atoms(list, list.flatMap((p, i) => list.slice(i + 1).flatMap((q, j) => len(sub(p.slice(1), q.slice(1))) < 1.75 ? [[i, i + 1 + j]] : [])), .8);
}
function graphite() {
  const list = [];
  for (const [y, s] of [[1.7, 0], [-1.7, 1]]) for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (const b of [0, 1]) {
    const x = 2.46 * (i + j / 2) + (b ? 1.23 : 0) + (s ? 1.23 : 0), z = 2.13 * j + (b ? .71 : 0) + (s ? .71 : 0);
    if (x * x + z * z < 15) list.push(['C', x, y, z]);
  }
  return atoms(list, near(list, 1.42), .75);
}
function dna() {
  const balls = [], sticks = [], n = 22, C = ['#e5443c', '#4a6cf0', '#35b84a', '#e0c022'];
  const at = (i, o) => [cos(TAU * i / 10.5 + o), (i - n / 2) * .34, -sin(TAU * i / 10.5 + o)];
  for (let i = 0; i <= n; i++) {
    const a = at(i, 0), b = at(i, 2.4), k = (i * 7 + (i >> 2)) % 4;       // 2.4 rad apart: a wide groove and a narrow one
    balls.push({ p: a, r: .16, c: '#8fa3c0' }, { p: b, r: .16, c: '#c98a4b' });
    sticks.push({ a, b, ca: C[k], cb: C[k ^ 1], n: 1, w: .09 });
    if (i) sticks.push({ a: at(i - 1, 0), b: a, ca: '#8fa3c0', cb: '#8fa3c0', n: 1, w: .13 }, { a: at(i - 1, 2.4), b, ca: '#c98a4b', cb: '#c98a4b', n: 1, w: .13 });
  }
  return { balls, sticks };
}

const MOLECULES = {
  'water': 'O-0.29,-0.22,0.15 H-0.02,0.67,0.41 H0.31,-0.46,-0.56|0-1 0-2',
  'carbon-dioxide': 'O-1.2,0,0 O1.2,0,0 C0,0,0|0-2x2 1-2x2',
  'methane': 'C0,-0,0 H0.55,0.8,0.5 H0.68,-0.81,-0.25 H-0.78,-0.37,0.67 H-0.46,0.39,-0.91|0-1 0-2 0-3 0-4',
  'ammonia': 'N-0.19,-0.03,-0.22 H-0.63,0.26,0.65 H0.53,0.66,-0.41 H0.29,-0.9,-0.01|0-1 0-2 0-3',
  'ethane': 'C-0.76,0,0 C0.76,0,0 H-1.14,0.66,0.78 H-1.14,0.35,-0.96 H-1.14,-1.01,0.18 H1.14,-0.35,0.96 H1.14,1.01,-0.18 H1.14,-0.66,-0.78|0-1 0-2 0-3 0-4 1-5 1-6 1-7',
  'ethene': 'C-0.67,0,0 C0.67,0,0 H-1.22,-0.93,0.07 H-1.22,0.93,-0.07 H1.22,0.93,-0.07 H1.22,-0.93,0.07|0-1x2 0-2 0-3 1-4 1-5',
  'ethyne': 'C-0.6,0,0 C0.6,0,0 H-1.67,0,-0 H1.67,0,0|0-1x3 0-2 1-3',
  'ethanol': 'O-1.54,0.31,-0.09 C-0.41,-0.55,-0.09 C0.85,0.28,-0.09 H-0.46,-1.2,0.79 H-0.46,-1.18,-0.98 H1.74,-0.36,-0.11 H0.88,0.94,-0.96 H0.9,0.92,0.8 H-1.49,0.85,0.72|0-1 0-8 1-2 1-3 1-4 2-5 2-6 2-7',
  'acetic-acid': 'O-0.8,1.26,-0 O-1.47,-0.91,-0 C0.88,-0.38,-0 C-0.58,-0.07,0 H1.34,0.03,-0.9 H1.35,0.04,0.9 H1.03,-1.46,0.01 H-1.75,1.48,-0|0-3 0-7 1-3x2 2-3 2-4 2-5 2-6',
  'benzene': 'C-1.21,-0.69,-0 C-1.2,0.71,0 C-0.01,-1.39,-0 C0.01,1.39,-0 C1.2,-0.71,-0 C1.21,0.69,-0 H-2.16,-1.22,-0 H-2.14,1.26,0 H-0.02,-2.48,-0 H0.02,2.48,-0 H2.14,-1.26,0 H2.16,1.22,-0|0-1x2 0-2 0-6 1-3 1-7 2-4x2 2-8 3-5x2 3-9 4-5 4-10 5-11',
  'cyclohexane': 'C-0.04,-1.46,-0.23 C1.24,-0.77,0.23 C-1.28,-0.69,0.23 C1.28,0.69,-0.23 C-1.24,0.77,-0.23 C0.04,1.46,0.23 H-0.05,-1.54,-1.32 H-0.07,-2.48,0.17 H1.31,-0.81,1.32 H2.11,-1.3,-0.17 H-2.18,-1.17,-0.17 H-1.36,-0.73,1.32 H2.18,1.17,0.17 H1.36,0.73,-1.32 H-1.31,0.81,-1.32 H-2.11,1.3,0.17 H0.05,1.54,1.32 H0.07,2.48,-0.17|0-1 0-2 0-6 0-7 1-3 1-8 1-9 2-4 2-10 2-11 3-5 3-12 3-13 4-5 4-14 4-15 5-16 5-17',
  'glucose': 'O-0.76,-1.22,-0.6 O-0.49,2.22,0.69 O2.14,1.71,-0.33 O2.88,-1.08,-0.08 O0.59,-2.17,1.11 O-3.39,-0.82,-0.06 C-0.17,1.11,-0.14 C1.27,0.69,0.17 C-1.15,-0.05,0.12 C1.6,-0.63,-0.52 C0.54,-1.7,-0.24 C-2.57,0.29,-0.33 H-0.25,1.44,-1.18 H1.45,0.63,1.25 H-1.19,-0.29,1.19 H1.67,-0.46,-1.6 H0.75,-2.57,-0.86 H-2.61,0.5,-1.4 H-2.96,1.16,0.21 H0.04,2.98,0.39 H2,2.51,0.21 H2.83,-1.26,0.87 H0.81,-1.43,1.69 H-3.03,-1.58,-0.55|0-8 0-10 1-6 1-19 2-7 2-20 3-9 3-21 4-10 4-22 5-11 5-23 6-7 6-8 6-12 7-9 7-13 8-11 8-14 9-10 9-15 10-16 11-17 11-18',
  'caffeine': 'O0.41,2.53,0 O-3.19,-0.49,-0 N-1.03,-1.36,-0 N2.15,0.1,-0 N-1.41,1.04,-0 N1.35,-1.98,-0 C0.79,0.22,-0 C0.33,-1.07,-0 C-0.03,1.38,-0 C-1.97,-0.29,-0 C2.44,-1.24,-0 C-1.49,-2.74,0 C3.13,1.16,-0 C-2.36,2.14,0 H3.45,-1.62,0 H-1.11,-3.24,-0.89 H-2.58,-2.8,0 H-1.11,-3.24,0.9 H4.14,0.74,-0 H2.98,1.77,-0.9 H2.98,1.77,0.9 H-1.87,3.12,-0 H-3,2.06,0.89 H-3,2.06,-0.89|0-8x2 1-9x2 2-7 2-9 2-11 3-6 3-10 3-12 4-8 4-9 4-13 5-7 5-10x2 6-7x2 6-8 10-14 11-15 11-16 11-17 12-18 12-19 12-20 13-21 13-22 13-23',
  'aspirin': 'O1.14,0.4,0.79 O-0.79,-2.87,-0.74 O0.7,-2.34,0.88 O1.68,0.66,-1.47 C-0.18,0.45,0.45 C-0.89,-0.71,0.13 C-0.83,1.69,0.42 C-2.24,-0.63,-0.21 C-2.18,1.77,0.08 C-2.88,0.61,-0.24 C-0.24,-2.01,0.16 C2.01,0.52,-0.3 C3.43,0.44,0.17 H-0.28,2.6,0.67 H-2.82,-1.52,-0.45 H-2.68,2.73,0.06 H-3.94,0.67,-0.5 H3.63,1.26,0.87 H4.11,0.54,-0.68 H3.61,-0.52,0.65 H-0.35,-3.75,-0.73|0-4 0-11 1-10 1-20 2-10x2 3-11x2 4-5 4-6x2 5-7x2 5-10 6-8 6-13 7-9 7-14 8-9x2 8-15 9-16 11-12 12-17 12-18 12-19',
  'paracetamol': 'O4.15,0.6,0 O-2.3,1.55,-0 N-1.27,-0.57,-0 C0.1,-0.28,-0 C0.52,1.05,0 C1.03,-1.31,-0 C1.89,1.34,-0 C2.4,-1.02,-0 C2.82,0.31,-0 C-2.35,0.32,0 C-3.67,-0.4,0 H-0.14,1.9,0 H0.71,-2.35,-0 H-1.5,-1.56,-0 H2.21,2.38,0 H3.12,-1.83,-0 H-3.76,-1,-0.91 H-4.49,0.33,0.03 H-3.74,-1.04,0.88 H4.27,1.56,0|0-8 0-19 1-9x2 2-3 2-9 2-13 3-4x2 3-5 4-6 4-11 5-7x2 5-12 6-8x2 6-14 7-8 7-15 9-10 10-16 10-17 10-18',
  'glycine': 'O-1.93,0.5,-0.01 O-0.76,-1.45,0 N1.62,-0.23,-0.01 C0.45,0.63,0.01 C-0.78,-0.22,0.01 H0.45,1.27,-0.88 H0.47,1.26,0.91 H1.59,-0.84,-0.83 H1.61,-0.85,0.81 H-2.72,-0.07,-0.02|0-4 0-9 1-4x2 2-3 2-7 2-8 3-4 3-5 3-6',
  'alanine': 'O1.97,-0.79,0.34 O1.76,1.37,-0.33 N-0.9,1.41,0.26 C-0.2,0.14,0.47 C-0.82,-0.94,-0.4 C1.26,0.35,0.1 H-0.26,-0.12,1.53 H-0.35,-1.91,-0.21 H-1.89,-1.06,-0.18 H-0.71,-0.72,-1.47 H-1.88,1.3,0.51 H-0.9,1.64,-0.74 H2.92,-0.68,0.12|0-5 0-12 1-5x2 2-3 2-10 2-11 3-4 3-5 3-6 4-7 4-8 4-9',
  'urea': 'O-1.79,-0,0 N0.2,-1.15,0 N0.2,1.15,0 C-0.57,-0,-0 H1.21,-1.11,-0 H-0.23,-2.07,0 H-0.23,2.07,0 H1.21,1.11,-0|0-3x2 1-3 1-4 1-5 2-3 2-6 2-7',
  'adenine': 'N-1.31,-1.01,-0 N-2.18,1.04,-0 N-0.07,2.25,-0 N1.89,0.81,-0 N1.72,-1.58,-0 C-0.24,-0.15,0 C-0.81,1.12,0 C1.13,-0.31,-0 C-2.45,-0.25,-0 C1.25,2,-0 H-1.26,-2.02,-0 H-3.43,-0.69,-0 H1.9,2.87,-0 H2.73,-1.66,0 H1.14,-2.42,0|0-5 0-8 0-10 1-6 1-8x2 2-6x2 2-9 3-7 3-9x2 4-7 4-13 4-14 5-6 5-7x2 8-11 9-12',
  'thymine': 'O-1.07,2.15,-0 O3.29,0.64,-0 N1.12,1.41,0 N1.57,-0.88,-0 C-0.71,-0.2,0 C-0.26,1.23,0 C0.23,-1.15,-0 C-2.18,-0.47,-0 C2.08,0.4,0 H-0.03,-2.21,-0 H1.45,2.37,0 H2.21,-1.67,-0 H-2.65,-0.04,-0.89 H-2.65,-0.04,0.89 H-2.39,-1.55,-0|0-5x2 1-8x2 2-5 2-8 2-10 3-6 3-8 3-11 4-5 4-6x2 4-7 6-9 7-12 7-13 7-14',
  'guanine': 'O-0.01,2.68,-0 N-2.27,0.67,0 N1.37,0.81,-0 N0.55,-1.44,-0 N-1.92,-1.53,-0 N2.85,-1,0 C-0.92,0.5,-0 C-0.73,-0.86,-0 C0.14,1.46,-0 C1.55,-0.58,-0 C-2.83,-0.58,0 H-2.77,1.55,0 H2.2,1.39,0 H-3.9,-0.73,0 H3.09,-1.99,0 H3.62,-0.34,0|0-8x2 1-6 1-10 1-11 2-8 2-9 2-12 3-7 3-9x2 4-7 4-10x2 5-9 5-14 5-15 6-7x2 6-8 10-13',
  'cytosine': 'O2.8,1.13,-0 N0.53,0.99,-0 N-1.85,0.93,-0 N1.88,-0.96,-0 C-0.65,0.28,-0 C-0.57,-1.06,-0 C1.8,0.42,-0 C0.78,-1.64,0 H0.46,2.01,0 H-1.43,-1.72,-0 H0.83,-2.74,0 H-2.72,0.41,0 H-1.86,1.95,0|0-6x2 1-4 1-6 1-8 2-4 2-11 2-12 3-6 3-7x2 4-5x2 5-7 5-9 7-10',
  'dopamine': 'O-2.8,2.05,0.07 O-3.92,-0.47,0.4 N3.85,0.35,0.36 C1.6,0.07,-0.65 C0.14,-0.07,-0.37 C2.42,0.19,0.64 C-0.66,1.07,-0.28 C-0.42,-1.33,-0.2 C-2.03,0.94,-0.02 C-1.78,-1.47,0.06 C-2.59,-0.33,0.15 H1.95,-0.79,-1.23 H1.77,0.95,-1.28 H2.29,-0.7,1.27 H2.08,1.05,1.24 H-0.23,2.06,-0.4 H0.2,-2.23,-0.27 H-2.21,-2.46,0.18 H3.99,1.18,-0.22 H4.17,-0.44,-0.19 H-3.72,1.78,0.25 H-4.13,-1.42,0.49|0-8 0-20 1-10 1-21 2-5 2-18 2-19 3-4 3-5 3-11 3-12 4-6x2 4-7 5-13 5-14 6-8 6-15 7-9x2 7-16 8-10x2 9-10 9-17',
  'serotonin': 'O3.22,2.32,0.14 N0.59,-2.49,-0.07 N-3.76,1.43,-0.24 C-0.71,-0.75,0.38 C0.63,-0.28,0.22 C-1.89,0.08,0.69 C1.42,-1.39,-0.06 C-0.7,-2.11,0.2 C-2.61,0.6,-0.57 C1.24,0.99,0.29 C2.8,-1.3,-0.27 C2.62,1.1,0.08 C3.39,-0.03,-0.2 H-2.6,-0.52,1.29 H-1.6,0.92,1.32 H-1.49,-2.84,0.23 H0.89,-3.44,-0.24 H-2.94,-0.25,-1.19 H-1.91,1.18,-1.18 H0.64,1.87,0.51 H3.4,-2.18,-0.49 H4.46,0.07,-0.37 H-4.17,1.8,-1.1 H-3.46,2.23,0.3 H2.54,2.99,0.34|0-11 0-24 1-6 1-7 1-16 2-8 2-22 2-23 3-4 3-5 3-7x2 4-6x2 4-9 5-8 5-13 5-14 6-10 7-15 8-17 8-18 9-11x2 9-19 10-12x2 10-20 11-12 12-21',
  'vitamin-c': 'O0.6,-1.17,0.53 O-0.84,0.03,-1.5 O1.35,2.33,0.17 O-3.39,-0.26,-0.45 O3.53,0.51,-0.72 O2.5,-2.21,-0.25 C0.17,0.2,0.67 C-1.1,0.4,-0.15 C1.33,0.97,0.17 C-2.24,-0.47,0.37 C2.31,0.17,-0.22 C1.86,-1.21,-0 H-0.01,0.4,1.73 H-1.41,1.45,-0.16 H-1.99,-1.53,0.32 H-2.49,-0.2,1.4 H-0.59,-0.91,-1.51 H0.51,2.64,0.56 H-4.1,-0.82,-0.09 H4.01,-0.32,-0.9|0-6 0-11 1-7 1-16 2-8 2-17 3-9 3-18 4-10 4-19 5-11x2 6-7 6-8 6-12 7-9 7-13 8-10x2 9-14 9-15 10-11',
  'cholesterol': 'O7.98,1.58,-0.24 C-0.34,-1.11,-0.12 C0.36,-0.44,1.08 C1.88,-0.57,1.04 C2.42,0.06,-0.28 C-1.82,-0.85,0.27 C0.12,-0.39,-1.39 C3.99,-0.08,-0.39 C-0.4,-0.98,2.29 C1.66,-0.44,-1.54 C-1.85,-1.13,1.79 C2.52,0.13,2.25 C-2.88,-1.62,-0.5 C-0.06,-2.63,-0.25 C4.67,0.27,0.95 C4.5,0.9,-1.48 C3.99,0.37,2.1 C4.41,-1.53,-0.76 C6.16,0.51,0.93 C6.02,1.08,-1.52 C-4.31,-1.28,-0.05 C6.56,1.5,-0.16 C-2.74,-1.35,-2 C-4.71,0.2,-0.15 C-6.12,0.49,0.37 C-6.55,1.96,0.21 C-6.49,2.43,-1.25 C-5.66,2.86,1.07 H0.13,0.64,1.04 H2.16,-1.63,1.08 H2.2,1.14,-0.21 H-1.99,0.23,0.13 H-0.19,0.66,-1.37 H-0.28,-0.82,-2.31 H-0.34,-0.31,3.15 H-0,-1.96,2.6 H1.94,-1.46,-1.79 H1.93,0.18,-2.4 H-2.21,-2.14,2.02 H-2.51,-0.42,2.3 H2.35,-0.49,3.14 H2.04,1.09,2.44 H-2.75,-2.7,-0.34 H-0.51,-3.05,-1.15 H1.01,-2.85,-0.3 H-0.45,-3.2,0.6 H4.05,1.89,-1.33 H4.17,0.56,-2.48 H4.51,0.64,3.02 H4.09,-1.79,-1.78 H5.49,-1.67,-0.74 H3.98,-2.27,-0.07 H6.52,0.88,1.9 H6.68,-0.44,0.78 H6.51,0.15,-1.85 H6.29,1.83,-2.27 H-5.02,-1.88,-0.64 H-4.45,-1.61,0.99 H6.18,2.51,0.09 H-2.56,-0.3,-2.23 H-3.65,-1.64,-2.53 H-1.95,-1.97,-2.45 H-4,0.8,0.42 H-4.63,0.5,-1.2 H8.3,1.86,0.63 H-6.18,0.21,1.43 H-6.84,-0.15,-0.16 H-7.58,2.05,0.56 H-7.03,1.74,-1.9 H-6.95,3.42,-1.34 H-5.46,2.51,-1.62 H-5.63,2.51,2.11 H-6.05,3.88,1.08 H-4.63,2.91,0.7|0-21 0-64 1-2 1-5 1-6 1-13 2-3 2-8 2-28 3-4 3-11 3-29 4-7 4-9 4-30 5-10 5-12 5-31 6-9 6-32 6-33 7-14 7-15 7-17 8-10 8-34 8-35 9-36 9-37 10-38 10-39 11-16 11-40 11-41 12-20 12-22 12-42 13-43 13-44 13-45 14-16x2 14-18 15-19 15-46 15-47 16-48 17-49 17-50 17-51 18-21 18-52 18-53 19-21 19-54 19-55 20-23 20-56 20-57 21-58 22-59 22-60 22-61 23-24 23-62 23-63 24-25 24-65 24-66 25-26 25-27 25-67 26-68 26-69 26-70 27-71 27-72 27-73',
  'hydrogen-peroxide': 'O0.72,0.33,-0.02 O-0.72,0.33,-0.02 H0.82,-0.37,-0.69 H-0.82,-0.29,0.73|0-1 0-2 1-3',
  'formaldehyde': 'O1.21,-0,0 C-0.01,-0,0 H-0.6,0.24,-0.9 H-0.6,-0.24,0.9|0-1x2 1-2 1-3',
  'acetone': 'O0,-1.85,-0 C0,-0.62,0 C1.28,0.17,-0 C-1.28,0.17,-0 H1.33,0.79,-0.9 H1.33,0.79,0.89 H2.14,-0.51,0 H-2.14,-0.52,0 H-1.33,0.79,-0.9 H-1.33,0.79,0.89|0-1x2 1-2 1-3 2-4 2-5 2-6 3-7 3-8 3-9',
  'toluene': 'C-0.71,-0,-0 C-0.02,1.21,-0 C-0.02,-1.21,-0 C-2.21,0,-0 C1.38,1.21,-0 C1.38,-1.21,-0 C2.08,-0,-0 H-0.55,2.16,-0 H-0.55,-2.16,-0 H-2.6,-0.88,0.52 H-2.6,0.88,0.52 H-2.58,-0,-1.03 H1.92,2.15,-0 H1.92,-2.15,-0 H3.16,-0,-0|0-1x2 0-2 0-3 1-4 1-7 2-5x2 2-8 3-9 3-10 3-11 4-6x2 4-12 5-6 5-13 6-14',
  'naphthalene': 'C0,0.71,0 C0,-0.71,0 C1.23,1.39,0 C1.23,-1.39,0 C-1.22,1.39,0 C-1.22,-1.39,0 C2.43,0.7,-0 C2.43,-0.7,0 C-2.43,0.7,0 C-2.43,-0.7,-0 H1.25,2.48,-0 H1.25,-2.48,0 H-1.25,2.48,0 H-1.25,-2.48,-0 H3.37,1.24,-0 H3.37,-1.24,-0 H-3.37,1.24,0 H-3.37,-1.24,-0|0-1 0-2x2 0-4 1-3x2 1-5 2-6 2-10 3-7 3-11 4-8x2 4-12 5-9x2 5-13 6-7x2 6-14 7-15 8-9 8-16 9-17',
  'propane': 'C-0,-0.62,0 C-1.26,0.23,0 C1.26,0.23,0 H-0,-1.27,0.88 H-0,-1.27,-0.88 H-1.3,0.87,0.89 H-1.3,0.87,-0.89 H-2.15,-0.4,-0 H2.15,-0.4,0 H1.3,0.87,0.89 H1.3,0.87,-0.89|0-1 0-2 0-3 0-4 1-5 1-6 1-7 2-8 2-9 2-10',
  'sulfuric-acid': 'S0,-0,-0.58 O1.27,0.03,0.43 O-1.28,-0.03,0.43 O-0.03,1.26,-1.31 O0.04,-1.26,-1.3 H1.21,0.69,1.17 H-1.21,-0.69,1.16|0-1 0-2 0-3x2 0-4x2 1-5 2-6',
  'nitric-acid': 'O-0.22,-1,0 O-1.28,0.94,0 O0.96,0.87,0 N-0.18,0.4,-0 H0.73,-1.2,0|0-3 0-4 1-3 2-3x2',
  'menthol': 'O0.41,2.55,0.44 C0.7,0.15,0.45 C-0.08,1.34,-0.14 C0.11,-1.18,-0.05 C-2.16,-0.1,-0.36 C-1.58,1.23,0.14 C-1.38,-1.28,0.24 C2.19,0.23,0.11 C-3.64,-0.2,-0.02 C2.96,-0.89,0.8 C2.39,0.18,-1.41 H0.6,0.19,1.54 H0.04,1.42,-1.22 H0.6,-2.03,0.43 H0.24,-1.3,-1.13 H-2.05,-0.13,-1.45 H-2.1,2.07,-0.33 H-1.76,1.34,1.22 H-1.77,-2.22,-0.17 H-1.54,-1.33,1.32 H2.59,1.18,0.48 H-4.2,0.63,-0.47 H-4.06,-1.14,-0.4 H-3.81,-0.17,1.06 H2.77,-1.87,0.35 H4.04,-0.71,0.71 H2.72,-0.94,1.86 H2.1,-0.77,-1.86 H3.47,0.28,-1.62 H1.91,0.99,-1.94 H0.28,2.5,1.4|0-2 0-30 1-2 1-3 1-7 1-11 2-5 2-12 3-6 3-13 3-14 4-5 4-6 4-8 4-15 5-16 5-17 6-18 6-19 7-9 7-10 7-20 8-21 8-22 8-23 9-24 9-25 9-26 10-27 10-28 10-29',
  'capsaicin': 'O-3.45,-0.88,-1.62 O-0.19,3.16,-1.66 O1.07,3.81,0.73 N-3.42,-0.67,0.7 C-0.53,-2.46,-0.26 C-1.73,-3.09,0.45 C0.79,-2.64,0.5 C-3.04,-2.84,-0.3 C3.94,-0.49,-0.38 C1.97,-2.04,-0.21 C-3.32,-1.36,-0.49 C2.75,-1.09,0.33 C-3.69,0.75,0.77 C-2.42,1.56,0.75 C5.22,-0.77,0.41 C3.74,1.01,-0.56 C-1.88,1.99,-0.46 C-1.79,1.89,1.95 C-0.71,2.74,-0.47 C-0.62,2.64,1.94 C-0.08,3.07,0.73 C-0.9,2.78,-2.84 H-0.44,-2.89,-1.26 H-0.7,-1.38,-0.4 H-1.79,-2.71,1.47 H-1.58,-4.17,0.53 H0.68,-2.22,1.51 H0.98,-3.71,0.63 H-3.88,-3.28,0.26 H-3.02,-3.32,-1.28 H4.05,-0.94,-1.37 H2.19,-2.41,-1.2 H2.53,-0.72,1.33 H-4.25,0.94,1.69 H-4.34,1.04,-0.07 H-3.32,-1.16,1.58 H6.09,-0.36,-0.1 H5.38,-1.85,0.53 H5.18,-0.32,1.41 H3.64,1.53,0.4 H4.59,1.45,-1.1 H2.84,1.22,-1.14 H-2.42,1.71,-1.36 H-2.2,1.56,2.9 H-0.14,2.89,2.88 H1.37,3.93,1.65 H-0.34,3.19,-3.69 H-1.9,3.22,-2.87 H-0.92,1.69,-2.97|0-10x2 1-18 1-21 2-20 2-45 3-10 3-12 3-35 4-5 4-6 4-22 4-23 5-7 5-24 5-25 6-9 6-26 6-27 7-10 7-28 7-29 8-11 8-14 8-15 8-30 9-11x2 9-31 11-32 12-13 12-33 12-34 13-16x2 13-17 14-36 14-37 14-38 15-39 15-40 15-41 16-18 16-42 17-19x2 17-43 18-20x2 19-20 19-44 21-46 21-47 21-48',
  'penicillin-g': 'S-0.86,0.84,0.56 O-2.34,-2.93,-1.16 O-5.41,0.69,-0.78 O-5.18,-1.09,0.64 O2.1,-2.43,1.26 N-2.54,-1.13,0.34 N0.51,-1.77,-0.3 C-1.37,-0.81,1.17 C-2.63,1.28,0.15 C-3.23,-0.05,-0.35 C-0.67,-2.02,0.54 C-1.98,-2.21,-0.26 C-3.28,1.83,1.43 C-2.64,2.34,-0.95 C-4.69,-0.23,-0.09 C1.81,-2,0.14 C2.84,-1.65,-0.92 C3.81,-0.58,-0.48 C3.51,0.75,-0.73 C4.99,-0.94,0.16 C4.4,1.74,-0.33 C5.88,0.05,0.56 C5.59,1.39,0.32 H-1.58,-0.87,2.24 H-3.06,-0.2,-1.42 H-0.51,-2.85,1.24 H-3.33,1.09,2.23 H-2.73,2.7,1.81 H-4.3,2.17,1.23 H-2.13,3.26,-0.62 H-2.14,1.99,-1.86 H-3.66,2.62,-1.22 H0.38,-1.4,-1.24 H-6.38,0.59,-0.62 H3.39,-2.58,-1.15 H2.36,-1.35,-1.86 H2.58,1.03,-1.23 H5.22,-1.99,0.35 H4.17,2.79,-0.51 H6.8,-0.23,1.06 H6.29,2.16,0.63|0-7 0-8 1-11x2 2-14 2-33 3-14x2 4-15x2 5-7 5-9 5-11 6-10 6-15 6-32 7-10 7-23 8-9 8-12 8-13 9-14 9-24 10-11 10-25 12-26 12-27 12-28 13-29 13-30 13-31 15-16 16-17 16-34 16-35 17-18x2 17-19 18-20 18-36 19-21x2 19-37 20-22x2 20-38 21-22 21-39 22-40',
  'nicotine': 'N-1.22,-0.82,0.09 N2.78,-0.74,1.35 C-0.4,0.28,-0.44 C-1.01,1.56,0.17 C-2.2,1.07,0.99 C-2.54,-0.26,0.36 C1.07,0.13,-0.12 C-1.28,-1.98,-0.79 C2.04,0.68,-0.95 C1.49,-0.56,1 C3.39,0.52,-0.63 C3.7,-0.19,0.52 H-0.52,0.34,-1.53 H-1.36,2.22,-0.63 H-0.32,2.13,0.8 H-1.91,0.94,2.04 H-3.04,1.78,0.96 H-3.13,-0.89,1.04 H-3.12,-0.11,-0.56 H-1.88,-2.77,-0.34 H-0.28,-2.39,-0.96 H-1.71,-1.73,-1.77 H1.76,1.23,-1.84 H0.79,-1,1.71 H4.16,0.94,-1.26 H4.73,-0.34,0.81|0-2 0-5 0-7 1-9 1-11x2 2-3 2-6 2-12 3-4 3-13 3-14 4-5 4-15 4-16 5-17 5-18 6-8 6-9x2 7-19 7-20 7-21 8-10x2 8-22 9-23 10-11 10-24 11-25',
};

const SHAPES = {
  // solids
  tetrahedron: () => hull([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]),
  cube: () => solid([[1, 1, 1]]),
  cuboid: () => solid([[1.5, .8, .7]]),
  octahedron: () => solid(cyc([[1, 0, 0]])),
  dodecahedron: () => solid([[1, 1, 1], ...cyc([[0, PHI, 1 / PHI]])]),
  icosahedron: () => solid(cyc([[0, 1, PHI]])),
  cuboctahedron: () => solid(cyc([[1, 1, 0]])),
  'rhombic-dodecahedron': () => solid([[1, 1, 1], ...cyc([[2, 0, 0]])]),
  'truncated-icosahedron': () => solid(cyc([[0, 1, 3 * PHI], [1, 2 + PHI, 2 * PHI], [PHI, 2, 2 * PHI + 1]])),
  'triangular-prism': () => prism(3, 1, 1),
  'pentagonal-prism': () => prism(5),
  'hexagonal-prism': () => prism(6),
  'square-pyramid': () => hull([[1, -.7, 1], [1, -.7, -1], [-1, -.7, -1], [-1, -.7, 1], [0, .9, 0]]),
  'square-antiprism': () => hull([...ring(4, 1, .6), ...ring(4, 1, -.6, PI / 4)]),
  cone: () => both(mesh((u, v) => [u * cos(v), 1 - 2 * u, u * sin(v)], [0, 1, 12], [0, TAU, 40]), disc(1, -1)),
  cylinder: () => both(mesh((u, v) => [.85 * cos(v), u, .85 * sin(v)], [-1, 1, 10], [0, TAU, 40]), disc(.85, 1), disc(.85, -1)),
  sphere: () => ball(1, 1, 1),
  hemisphere: () => both(ball(1, 1, 1, PI / 2), disc(1, 0)),
  torus: () => mesh((u, v) => [(1 + .42 * cos(v)) * cos(u), .42 * sin(v), (1 + .42 * cos(v)) * sin(u)], [0, TAU, 40], [0, TAU, 18]),
  // surfaces
  ellipsoid: () => ball(1.5, .7, 1),
  paraboloid: () => mesh((u, v) => [u * cos(v), 1.4 * u * u - .8, u * sin(v)], [0, 1.1, 14], [0, TAU, 36]),
  saddle: () => mesh((x, z) => [x, .8 * (x * x - z * z), z], [-1, 1, 22], [-1, 1, 22]),
  'monkey-saddle': () => mesh((r, a) => [r * cos(a), .8 * r ** 3 * cos(3 * a), r * sin(a)], [0, 1.1, 14], [0, TAU, 48]),
  'hyperboloid-one-sheet': () => mesh((u, v) => [.55 * cosh(u) * cos(v), .75 * Math.sinh(u), .55 * cosh(u) * sin(v)], [-1.25, 1.25, 20], [0, TAU, 36]),
  'hyperboloid-two-sheets': () => both(...[1, -1].map(s => mesh((u, v) => [.5 * Math.sinh(u) * cos(v), s * .4 * cosh(u), .5 * Math.sinh(u) * sin(v)], [0, 1.6, 12], [0, TAU, 36]))),
  'double-cone': () => mesh((u, v) => [.8 * u * cos(v), u, .8 * u * sin(v)], [-1, 1, 20], [0, TAU, 36]),
  catenoid: () => mesh((u, v) => [.5 * cosh(u) * cos(v), .7 * u, .5 * cosh(u) * sin(v)], [-1.4, 1.4, 20], [0, TAU, 36]),
  helicoid: () => mesh((u, v) => [u * cos(v), v / 4 - TAU / 8 * 1.5, u * sin(v)], [-1, 1, 14], [0, TAU * 1.5, 54]),
  pseudosphere: () => mesh((u, v) => [cos(v) / cosh(u), u - Math.tanh(u), sin(v) / cosh(u)], [-2.4, 2.4, 28], [0, TAU, 36]),
  'gabriels-horn': () => mesh((x, v) => [x - 3, cos(v) / x, sin(v) / x], [1, 5.5, 34], [0, TAU, 30]),
  'mobius-strip': () => mesh((u, v) => [(1 + v * cos(u / 2)) * cos(u), v * sin(u / 2), (1 + v * cos(u / 2)) * sin(u)], [0, TAU, 72], [-.38, .38, 6]),
  'klein-bottle': () => mesh((u, v) => {
    const r = 4 * (1 - cos(u) / 2), far = u > PI;
    return [(6 * cos(u) * (1 + sin(u)) + r * cos(far ? v + PI : v) * (far ? 1 : cos(u))) / 10,
      (16 * sin(u) + (far ? 0 : r * sin(u) * cos(v))) / 10, r * sin(v) / 10];
  }, [0, TAU, 56], [0, TAU, 26]),
  'trefoil-knot': () => tube(t => [sin(t) + 2 * sin(2 * t), cos(t) - 2 * cos(2 * t), -sin(3 * t)], .42, 120),
  'figure-eight-knot': () => tube(t => [(2 + cos(2 * t)) * cos(3 * t), (2 + cos(2 * t)) * sin(3 * t), sin(4 * t)], .28, 150),
  // orbitals
  'orbital-s': () => orbital(() => 1),
  'orbital-p': () => orbital((x, y, z) => z),
  'orbital-dz2': () => orbital((x, y, z) => (3 * z * z - 1) / 2),
  'orbital-dxy': () => orbital((x, y) => 2 * x * y),
  'orbital-fz3': () => orbital((x, y, z) => (5 * z ** 3 - 3 * z) / 2),
  'orbital-fxyz': () => orbital((x, y, z) => 5 * x * y * z),
  // shapes of molecules
  'shape-linear': () => shape([[0, 0], [180, 0]]),
  'shape-bent': () => shape([[128, 0], [128, 180]], [[52, 90], [52, 270]]),
  'shape-trigonal-planar': () => shape([[90, 0], [90, 120], [90, 240]]),
  'shape-tetrahedral': () => shape([[0, 0], [109.5, 0], [109.5, 120], [109.5, 240]]),
  'shape-trigonal-pyramidal': () => shape([[112, 0], [112, 120], [112, 240]], [[0, 0]]),
  'shape-trigonal-bipyramidal': () => shape([[0, 0], [180, 0], [90, 0], [90, 120], [90, 240]]),
  'shape-seesaw': () => shape([[0, 0], [180, 0], [90, 60], [90, 300]], [[90, 180]]),
  'shape-t': () => shape([[0, 0], [180, 0], [90, 0]], [[90, 120], [90, 240]]),
  'shape-octahedral': () => shape([[0, 0], [180, 0], [90, 0], [90, 90], [90, 180], [90, 270]]),
  'shape-square-pyramidal': () => shape([[0, 0], [90, 0], [90, 90], [90, 180], [90, 270]], [[180, 0]]),
  'shape-square-planar': () => shape([[90, 0], [90, 90], [90, 180], [90, 270]], [[0, 0], [180, 0]]),
  // crystals
  'crystal-simple-cubic': () => cell([['Zn', CORNERS]]),
  'crystal-bcc': () => cell([['Zn', [...CORNERS, [.5, .5, .5]]]]),
  'crystal-fcc': () => cell([['Zn', [...CORNERS, ...FACES]]]),
  'crystal-diamond': () => cell([['C', [...CORNERS, ...FACES, ...TETRA]]], sqrt(3) / 4),
  'crystal-zincblende': () => cell([['Zn', [...CORNERS, ...FACES]], ['S', TETRA]], sqrt(3) / 4),
  'crystal-rock-salt': () => cell([['Cl', [...CORNERS, ...FACES]], ['Na', [...EDGES, [.5, .5, .5]]]], .5),
  'crystal-caesium-chloride': () => cell([['Cl', CORNERS], ['Cs', [[.5, .5, .5]]]]),
  'crystal-fluorite': () => cell([['Ca', [...CORNERS, ...FACES]], ['F', EIGHTHS]], sqrt(3) / 4),
  graphite, 'buckyball': c60, 'nanotube': nanotube, dna,
  // worlds: a picture wrapped round a ball
  'globe-earth': () => ({ globe: 'pics/map-earth.webp' }),
  'globe-moon': () => ({ globe: 'pics/map-moon.webp' }),
  'globe-mars': () => ({ globe: 'pics/map-mars.webp' }),
  'globe-jupiter': () => ({ globe: 'pics/map-jupiter.webp' }),
};

export const MODELS = [...Object.keys(SHAPES), ...Object.keys(MOLECULES)];

const built = new Map();
/** A model by name, centred and scaled to fit a ball of radius 1; null when there is none. */
export function buildModel(name) {
  if (!MODELS.includes(name)) return null;
  if (built.has(name)) return built.get(name);
  const m = MOLECULES[name] ? molecule(MOLECULES[name]) : SHAPES[name]();
  const out = { balls: [], sticks: [], faces: [], lines: [], ...m };
  const pts = [...out.balls.map(b => b.p), ...out.faces.flatMap(f => f.p), ...out.lines.flat()];
  if (pts.length) {
    const box = [0, 1, 2].map(k => { let a = Infinity, b = -Infinity; for (const p of pts) { a = Math.min(a, p[k]); b = Math.max(b, p[k]); } return (a + b) / 2; });
    let R = 0;
    for (const p of pts) R = Math.max(R, len(sub(p, box)));
    for (const b of out.balls) R = Math.max(R, len(sub(b.p, box)) + b.r);
    const fit = p => sub(p, box).map(x => x / R);
    out.balls = out.balls.map(b => ({ ...b, p: fit(b.p), r: b.r / R }));
    // A bond starts at the skin of its atom, not its middle, or it shows through the front of the ball.
    const skin = new Map(out.balls.map(b => [b.p.join(), b.r * .9]));
    out.sticks = out.sticks.map(s => {
      const a = fit(s.a), b = fit(s.b), d = sub(b, a), l = len(d) || 1, from = (skin.get(a.join()) || 0) / l, to = (skin.get(b.join()) || 0) / l;
      return { ...s, a: a.map((x, k) => x + d[k] * from), b: b.map((x, k) => x - d[k] * to), w: (s.w || .13) / R };
    });
    out.faces = out.faces.map(f => ({ ...f, p: f.p.map(fit) }));
    out.lines = out.lines.map(l => l.map(fit));
  }
  built.set(name, out);
  return out;
}

// ---- drawing ----

const spin = (m, yaw, pitch) => {            // turn as the viewer sees it, whatever way up it is now
  const cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch);
  const r = [[cy, 0, sy], [sp * sy, cp, -sp * cy], [-cp * sy, sp, cp * cy]];
  return r.map(row => [0, 1, 2].map(k => row[0] * m[0][k] + row[1] * m[1][k] + row[2] * m[2][k]));
};
const START = spin(spin([[1, 0, 0], [0, 1, 0], [0, 0, 1]], .6, 0), 0, .45);
const rgb = c => {
  const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  x.fillStyle = c; x.fillRect(0, 0, 1, 1);
  return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3);
};
const shade = (c, l) => `rgb(${c.map(x => Math.round(l < 1 ? x * l : x + (255 - x) * (l - 1))).join()})`;
const turns = new Map();       // how each model was left, so a redraw does not snap it back
let maps = new Map();

/** Draw a model on a canvas and let it be turned. Returns turn(yaw, pitch) for the keyboard. */
export function mount(canvas, name, { still = false } = {}) {
  const m = buildModel(name), ctx = canvas.getContext('2d');
  if (!m) return null;
  const css = getComputedStyle(canvas), dpr = Math.min(2, devicePixelRatio || 1), size = canvas.clientWidth || 260;
  const W = canvas.width = canvas.height = Math.round(size * dpr), R = W * .46;
  const one = rgb(css.getPropertyValue('--cyan') || '#39c'), two = rgb(css.getPropertyValue('--copper') || '#c83'), ink = css.color;
  const tint = new Map(), col = c => tint.get(c) || (tint.set(c, rgb(c)), tint.get(c));
  let rot = turns.get(name) || START, auto = !still && !matchMedia('(prefers-reduced-motion: reduce)').matches, from = null, moved = 0, last = 0;
  const see = p => [dot(rot[0], p), dot(rot[1], p), dot(rot[2], p)];
  const put = ([x, y, z]) => { const k = R * 3.6 / (4 - z) * 1.02; return [W / 2 + x * k, W / 2 - y * k, k]; };

  let tex = null;
  if (m.globe) {
    const use = t => { tex = t; paint(); };
    if (maps.has(m.globe)) use(maps.get(m.globe));
    else { const img = new Image(); img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
      const t = x.getImageData(0, 0, c.width, c.height); maps.set(m.globe, t); use(t); }; img.src = m.globe; }
  }
  function globe() {
    if (!tex) return;
    const out = ctx.createImageData(W, W), r = W * .47, [a, b, c] = rot;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const X = (x + .5 - W / 2) / r, Y = (W / 2 - y - .5) / r, q = 1 - X * X - Y * Y;
      if (q < 0) continue;
      const Z = sqrt(q), u = a[0] * X + b[0] * Y + c[0] * Z, v = a[1] * X + b[1] * Y + c[1] * Z, w = a[2] * X + b[2] * Y + c[2] * Z;
      const s = Math.min(tex.width - 1, (Math.atan2(u, w) / TAU + .5) * tex.width | 0), t = Math.min(tex.height - 1, Math.acos(Math.max(-1, Math.min(1, v))) / PI * tex.height | 0);
      const i = (y * W + x) * 4, j = (t * tex.width + s) * 4, l = Math.min(1, .35 + .75 * Math.max(0, -.4 * X + .4 * Y + .82 * Z));
      out.data[i] = tex.data[j] * l; out.data[i + 1] = tex.data[j + 1] * l; out.data[i + 2] = tex.data[j + 2] * l;
      out.data[i + 3] = Math.min(255, q * r * 255);
    }
    ctx.putImageData(out, 0, 0);
  }
  function paint() {
    ctx.clearRect(0, 0, W, W);
    if (m.globe) return globe();
    const todo = [];
    for (const f of m.faces) { const p = f.p.map(see); todo.push([mid(p)[2], () => {
      let n = [0, 0, 0];                    // Newell's normal: right even where a quad has shrunk to a triangle
      p.forEach((a, i) => { const b = p[(i + 1) % p.length]; n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])]; });
      const l = len(n) || 1, lit = abs(-.35 * n[0] + .5 * n[1] + .8 * n[2]) / l;
      ctx.beginPath(); for (const a of p) { const [x, y] = put(a); ctx.lineTo(x, y); } ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = shade(f.two ? two : one, .38 + .78 * lit); ctx.fill();
      if (f.edge) { ctx.strokeStyle = ink; ctx.lineWidth = 1.6 * dpr; } else ctx.lineWidth = 1;
      ctx.lineJoin = 'round'; ctx.stroke(); }]); }
    for (const l of m.lines) { const [a, b] = l.map(see); todo.push([(a[2] + b[2]) / 2 - .5, () => {
      ctx.beginPath(); ctx.moveTo(...put(a).slice(0, 2)); ctx.lineTo(...put(b).slice(0, 2)); ctx.strokeStyle = ink; ctx.globalAlpha = .35; ctx.lineWidth = dpr; ctx.stroke(); ctx.globalAlpha = 1; }]); }
    for (const s of m.sticks) {
      const a = see(s.a), b = see(s.b), h = a.map((x, k) => (x + b[k]) / 2);
      for (const [p, c] of [[a, s.ca], [b, s.cb]]) todo.push([(p[2] + h[2]) / 2, () => {
        const P = put(p), H = put(h), dx = H[0] - P[0], dy = H[1] - P[1], d = Math.hypot(dx, dy) || 1, w = s.w * P[2] * (s.n > 1 ? .75 : 1.3);
        ctx.lineCap = 'butt'; ctx.lineWidth = w; ctx.strokeStyle = shade(col(c), .82);
        for (let i = 0; i < s.n; i++) { const o = (i - (s.n - 1) / 2) * w * 1.7, ox = -dy / d * o, oy = dx / d * o;
          ctx.beginPath(); ctx.moveTo(P[0] + ox, P[1] + oy); ctx.lineTo(H[0] + ox, H[1] + oy); ctx.stroke(); } }]);
    }
    for (const b of m.balls) { const p = see(b.p); todo.push([p[2], () => {
      const [x, y, k] = put(p), r = b.r * k, g = ctx.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r), c = col(b.c);
      g.addColorStop(0, shade(c, 1.65)); g.addColorStop(.45, shade(c, 1)); g.addColorStop(1, shade(c, .45));
      ctx.globalAlpha = b.ghost ? .45 : 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }]); }
    for (const [, go] of todo.sort((a, b) => a[0] - b[0])) go();
  }
  const turn = (yaw, pitch) => { auto = false; rot = spin(rot, yaw, pitch); turns.set(name, rot); paint(); };
  canvas.addEventListener('pointerdown', e => { e.stopPropagation(); from = [e.clientX, e.clientY]; moved = 0; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!from) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1];
    moved += abs(dx) + abs(dy); from = [e.clientX, e.clientY];
    if (moved > 4) turn(dx * .011, dy * .011);
  });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { from = null; });
  // Turning the model must not also flip the card it sits on.
  canvas.addEventListener('click', e => { if (moved > 4) { e.preventDefault(); e.stopPropagation(); moved = 0; } });
  paint();
  requestAnimationFrame(function step(now) {
    if (!canvas.isConnected || !auto) return;
    if (last) { rot = spin(rot, Math.min(50, now - last) * .0005, 0); turns.set(name, rot); paint(); }
    last = now;
    requestAnimationFrame(step);
  });
  return turn;
}
