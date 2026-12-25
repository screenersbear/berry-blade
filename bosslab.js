// BOSS LAB (Starky, 2026-12-25: "apply all the movement rules we've been applying to the main characters as well, so that they move dynamically and not like Lego
// characters"). The bosses that have a drawing (Glos, Cuss, Van Van, Vinella, Sirocco, Turtle) are models whose skin bends (models/bosses.js), and this moves them: the
// whole body at once, the way movelab.js moves Rose and Camila. ?oldbosses is the game with the bosses as they were.
//   1 no pops         a new pose starts from where the body is and how fast it's going; the difference dies away
//   2 planted feet    a foot on the floor stays on that spot; walking, it's left behind; standing or striking, she steps to catch up
//   3 weight          the hips lead, the chest follows, then the arms, then the head (LAG); hips sink under a blow, landings are taken in the knees
//   4 limits          a knee and an elbow only bend their own way, never quite straight
//   5 drag            hair, tails, coats, ears and fins trail on springs of their own (soft)
//   6 faces           eyes blink, narrow before a blow, screw up when hit; jaws open on a shout
// A pose is a set of numbers (CH), written for a boss facing right: A is the arm and leg nearest you, B the far ones. Facing left, all of it is mirrored.
"use strict";
window.BerryBoss = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, ez = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }, D = Math.PI / 180, TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a);
  // hx hy hz: the hips forward, up, toward you (in leg lengths) · hr: the hips' turn · lean: over forward · side: over toward you · tw: the chest's turn, the A shoulder forward · nod: the
  // head down · ht: the head's turn toward you · hc: cocked over · spin: the whole body round · flip: the whole body over forward · sq: stretched (+) or squashed (-)
  // an arm: p its swing (0 hanging, 90 forward, 180 up, -90 back) · o out to the side · r how far out the hand is (1 straight) · f the elbow lifted out · w the wrist · g a fist (1)
  // a foot: x forward · y up · z out · t the toe down. Angles in degrees
  const NAMES = "hx hy hz hr lean side tw nod ht hc spin flip sq jaw Ap Ao Ar Af Aw Ag Bp Bo Br Bf Bw Bg ax ay az at bx by bz bt".split(" "), I = {}, N = NAMES.length; NAMES.forEach((n, i) => I[n] = i);
  const LAG = NAMES.map(n => /^h[xyzr]$|^[ab][xyzt]$|spin|flip|sq/.test(n) ? .022 : /^[AB][po]/.test(n) ? -.012 : /^[AB]/.test(n) ? -.03 : /nod|ht|hc|jaw/.test(n) ? -.035 : 0), LAGS = [...new Set(LAG)];
  const TURN = ["hr", "side", "tw", "ht", "hc", "spin", "hz"].map(n => I[n]), PAIR = NAMES.map((n, i) => /^A/.test(n) ? [i, I["B" + n.slice(1)]] : /^a/.test(n) ? [i, I["b" + n.slice(1)]] : null).filter(Boolean);
  const o = { BOSS: {}, MOVES: {}, NAMES };
  const vec = (P, base) => { const v = base ? Float32Array.from(base) : new Float32Array(N); for (const k in P) if (k in I) v[I[k]] = P[k]; return v; };
  o.vec = vec;
  // a line of poses: [when, {what's different from standing}, ease]. ease: "in" gathers speed, "out" lands soft, "snap" is a blow, none both
  const line = (L, base) => L.map(([t, P, e]) => ({ t, v: vec(P, base), e }));
  const easeOf = (e, u) => e === "snap" ? 1 - (1 - u) ** 3 : e === "in" ? u * u : e === "out" ? 1 - (1 - u) * (1 - u) : e === "lin" ? u : ez(u);
  function along(L, from, t, out, ch) {               // the pose at t on the line, for channel ch (from: what it starts out of)
    let a = from, ta = 0, i = 0; while (i < L.length && L[i].t <= t) { a = L[i].v; ta = L[i].t; i++; }
    if (i >= L.length) return a[ch]; const b = L[i], u = b.t > ta ? clamp((t - ta) / (b.t - ta), 0, 1) : 1; return lerp(a[ch], b.v[ch], easeOf(b.e, u));
  }

  // ───────────── who they are ─────────────
  // stand: how each one holds itself · walk: arm swing, bounce, lean, step height · soft: what trails [the bones in a row, stiffness, damping, weight] · land: how deep it takes a landing
  // idle(p, t, k): what it does with itself, waiting (p.add) · gest: things it does now and then, each a line of poses
  const BOSS = o.BOSS;
  BOSS.glos = { hl: .075, land: 1, sway: 1, stand: { hy: -.075, hr: -14, tw: 10, lean: 9, nod: 2, Ap: 24, Ao: 13, Ar: .9, Af: 30, Ag: .25, Bp: 6, Bo: 16, Br: .93, Bf: 25, Bg: .25, ax: -.17, az: .02, bx: .2, bz: .02 },
    walk: { arm: 24, lean: 7, lift: .2, sway: 8, hip: 10, len: 1.05 }, soft: [[["Tail0", "Tail1", "Tail2", "Tail3", "Tail4", "Tail5", "Tail6", "TailEnd"], 26, 3.2, 9], [["EarL"], 120, 5, 0], [["EarR"], 120, 5, 0]],
    idle: (p, t) => { p.add("hz", .1 * Math.sin(t * 1.15)); p.add("side", -4 * Math.sin(t * 1.15 - .5)); p.add("hr", 6 * Math.sin(t * 1.15)); p.add("tw", -7 * Math.sin(t * 1.15 - .7)); p.add("Ap", 9 * Math.sin(t * 1.15 - 1.1)); p.add("Bp", -9 * Math.sin(t * 1.15 - 1.3)); p.add("Aw", 16 * Math.sin(t * 1.15 - 1.8)); p.add("hc", 5 * Math.sin(t * 1.15 - 1)); },
    gest: [[[.28, { Ap: 150, Ar: .62, Ao: 20, Af: 60, hc: 12, lean: 2, hr: -20, tw: 20 }], [.62, { Ap: 128, Ar: .72, Ao: 24, Af: 60, hc: -8, lean: 2, hr: -20, tw: 20, Aw: 30 }], [.9, { Ap: 150, Ar: .62, Ao: 20, Af: 60, hc: 8, lean: 2, hr: -20, tw: 20, Aw: -20 }], [1.25, {}]],
      [[.35, { Bp: -20, Bo: 60, Br: .45, Bf: 85, Ap: -20, Ao: 60, Ar: .45, Af: 85, hz: .14, side: -8, hc: 10, lean: -4 }], [1.2, { Bp: -20, Bo: 60, Br: .45, Bf: 85, Ap: -20, Ao: 60, Ar: .45, Af: 85, hz: -.1, side: 7, hc: -10, lean: -4 }], [1.6, {}]]] };
  BOSS.duck = { hl: .06, land: 1.3, stand: { hy: -.1, lean: 4, nod: 3, Ap: 38, Ao: 34, Ar: .66, Af: 50, Ag: .8, Bp: 52, Bo: 30, Br: .6, Bf: 45, Bg: .8, ax: -.2, az: .12, bx: .26, bz: .12, hr: -10, tw: 6 },
    walk: { arm: 34, lean: 9, lift: .42, sway: 15, hip: 14, len: 1.5 }, soft: [[["Tail0", "Tail1"], 150, 7, 0], [["Tuft0", "Tuft1"], 420, 13, 0]],
    idle: (p, t) => { const b = Math.abs(Math.sin(t * 3.4)); p.add("hy", .09 * b - .03); p.add("side", 5 * Math.sin(t * 3.4)); p.add("Ap", 14 * Math.sin(t * 3.4 + .5)); p.add("Bp", -14 * Math.sin(t * 3.4 + .5)); p.add("hc", -5 * Math.sin(t * 3.4 - .6)); p.add("Ar", .05 * b); },
    gest: [[[.12, { Ao: 80, Bo: 80, Ar: .8, Br: .8, hy: .05 }], [.24, { Ao: 25, Bo: 25, Ar: .8, Br: .8, hy: -.15 }], [.36, { Ao: 85, Bo: 85, Ar: .85, Br: .85, hy: .05, jaw: 18 }], [.48, { Ao: 25, Bo: 25, Ar: .8, Br: .8, hy: -.15 }], [.6, { Ao: 85, Bo: 85, Ar: .85, Br: .85, hy: .05, jaw: 18, nod: -14 }], [.95, {}]],
      [[.2, { Ap: 92, Ao: 5, Ar: .9, Aw: -30, lean: 10, Ag: 0 }], [.4, { Ap: 95, Ao: 5, Ar: .75, Aw: 40, lean: 8, Ag: .6 }], [.6, { Ap: 92, Ao: 5, Ar: .9, Aw: -30, lean: 10, Ag: 0 }], [.8, { Ap: 95, Ao: 5, Ar: .75, Aw: 40, lean: 8, Ag: .6 }], [1.1, {}]]] };
  BOSS.vanvan = { hl: .085, land: 1, stand: { hy: -.05, lean: 11, nod: -4, Ap: 46, Ao: 10, Ar: .74, Af: 28, Ag: .5, Bp: 40, Bo: 10, Br: .7, Bf: 28, Bg: .5, ax: -.16, az: .05, bx: .2, bz: .05, hr: -10, tw: 8 },
    walk: { arm: 22, lean: 8, lift: .22, sway: 5, hip: 7, len: 1.1 }, soft: [[["Brain"], 90, 2.4, 0], [["EarL"], 160, 5, 0], [["EarR"], 160, 5, 0]],
    idle: (p, t) => { const r = Math.sin(t * 7); p.add("Ar", .025 * r); p.add("Br", -.025 * r); p.add("hc", 7 * Math.sin(t * .9)); p.add("hy", .02 * Math.sin(t * 1.9)); p.add("lean", 2.4 * Math.sin(t * 1.9 - .5)); p.add("hz", .05 * Math.sin(t * .8)); p.add("Aw", 12 * Math.sin(t * 7)); p.add("Bw", -12 * Math.sin(t * 7)); },
    gest: [[[.25, { Ap: 100, Ar: .97, Ao: 4, Ag: .7, lean: 16, nod: 4 }], [.9, { Ap: 100, Ar: .97, Ao: 4, Ag: .7, lean: 16, nod: 4 }], [1.3, {}]],
      [[.2, { lean: -10, nod: -22, jaw: 1, Ap: 20, Ao: 40, Ar: .8, Bp: 20, Bo: 40, Br: .8 }], [.35, { lean: -5, nod: -12, hy: -.1, Ap: 20, Ao: 40, Ar: .8, Bp: 20, Bo: 40, Br: .8 }], [.5, { lean: -10, nod: -22, Ap: 20, Ao: 40, Ar: .8, Bp: 20, Bo: 40, Br: .8 }], [.65, { lean: -5, nod: -12, hy: -.1, Ap: 20, Ao: 40, Ar: .8, Bp: 20, Bo: 40, Br: .8 }], [.8, { lean: -10, nod: -22, Ap: 20, Ao: 40, Ar: .8, Bp: 20, Bo: 40, Br: .8 }], [1.2, {}]]] };
  BOSS.vinella = { hl: .08, land: .9, stand: { hy: -.06, lean: 6, nod: -3, Ap: 12, Ao: 15, Ar: .93, Af: 30, Ag: .45, Bp: 24, Bo: 17, Br: .9, Bf: 30, Bg: .45, ax: .22, az: .06, bx: -.18, bz: .06, hr: 12, tw: -12 },
    walk: { arm: 20, lean: 6, lift: .24, sway: 7, hip: 11, len: 1.15 }, soft: [[["Quiff0", "Quiff1"], 95, 4, 3], [["CoatL"], 42, 4, 8], [["CoatR"], 42, 4, 8], [["CoatB"], 34, 3.6, 8], [["CollarL"], 150, 6, 0], [["CollarR"], 150, 6, 0], [["EarL"], 170, 5, 0], [["EarR"], 170, 5, 0]],
    idle: (p, t) => { p.add("hz", .08 * Math.sin(t * 1.3)); p.add("side", -3 * Math.sin(t * 1.3 - .5)); p.add("hr", 5 * Math.sin(t * 1.3)); p.add("tw", -5 * Math.sin(t * 1.3 - .6)); p.add("hy", .02 * Math.sin(t * 2.6)); p.add("Ap", 5 * Math.sin(t * 1.3 - 1)); p.add("Bp", -5 * Math.sin(t * 1.3 - 1)); p.add("ht", 6 * Math.sin(t * .6)); },
    gest: [[[.3, { Ap: 165, Ar: .72, Ao: 25, Af: 70, hc: -12, nod: -8, lean: -2 }], [.5, { Ap: 172, Ar: .76, Ao: 32, Af: 70, hc: 10, nod: -14, lean: -5, Aw: -30 }], [.75, { Ap: 110, Ar: .9, Ao: 60, Af: 60, hc: 6, nod: -10, lean: -5 }], [1.15, {}]],
      [[.4, { Ap: 78, Ar: .45, Ao: 6, Af: 80, Bp: -30, Bo: 34, Br: .9, lean: 34, nod: 10, hy: -.12 }], [.95, { Ap: 78, Ar: .45, Ao: 6, Af: 80, Bp: -30, Bo: 34, Br: .9, lean: 34, nod: -8, hy: -.12 }], [1.4, {}]]] };
  BOSS.sirocco = { hl: .09, land: 1.5, knuckle: true, stand: { hy: -.04, lean: 3, Ap: 14, Ao: 12, Ar: .97, Af: 34, Ag: .8, Bp: 22, Bo: 12, Br: .97, Bf: 34, Bg: .8, ax: 0, bx: 0 },
    walk: { arm: 20, lean: 6, lift: .5, sway: 5, hip: 6, len: 1.5 }, soft: [[["Fin"], 220, 6, 0]],
    idle: (p, t) => { const b = Math.sin(t * 1.7); p.add("hy", .1 * b); p.add("sq", .012 * b); p.add("lean", 2 * Math.sin(t * 1.7 - .6)); p.add("side", 2 * Math.sin(t * .85)); p.add("jaw", 5 + 4 * b); },
    gest: [[[.3, { Ap: 95, Ao: 30, Ar: .75, Bp: 95, Bo: 30, Br: .75, lean: -8, hy: .25, jaw: 25 }], [.5, { Ap: 78, Ao: -4, Ar: .72, Bp: 78, Bo: -4, Br: .72, lean: 5, jaw: 5 }], [.7, { Ap: 95, Ao: 30, Ar: .75, Bp: 95, Bo: 30, Br: .75, lean: -8, hy: .25, jaw: 25 }], [.9, { Ap: 78, Ao: -4, Ar: .72, Bp: 78, Bo: -4, Br: .72, lean: 5, jaw: 5 }], [1.3, {}]]] };
  BOSS.turtle = { hl: .09, land: 1.1, stand: { hy: -.12, lean: 12, nod: 0, Ap: 40, Ao: 26, Ar: .86, Af: 40, Bp: 26, Bo: 26, Br: .88, Bf: 40, ax: -.2, az: .1, bx: .24, bz: .1, hr: -8, tw: 6 },
    walk: { arm: 24, lean: 9, lift: .26, sway: 11, hip: 9, len: 1.2 }, soft: [[["Tail0", "Tail1"], 90, 5, 6], [["Horn"], 260, 7, 0]],
    idle: (p, t) => { p.add("hy", .03 * Math.sin(t * 1.5)); p.add("lean", 4 * Math.sin(t * 1.5 - .5)); p.add("nod", -5 * Math.sin(t * 1.5 - 1)); p.add("ht", 9 * Math.sin(t * .75)); p.add("Ap", 7 * Math.sin(t * 1.5 - 1)); p.add("Bp", 7 * Math.sin(t * 1.5 - 1.4)); p.add("hz", .05 * Math.sin(t * .75)); },
    gest: [[[.25, { ay: .22, ax: .1, Ao: 40, lean: 8 }], [.36, { ay: 0, ax: .1, Ao: 30, lean: 14, hy: -.16 }], [.55, { ay: .22, ax: .1, Ao: 40, lean: 8 }], [.66, { ay: 0, ax: .1, Ao: 30, lean: 14, hy: -.16 }], [1, {}]],
      [[.35, { lean: 30, nod: -16, hc: 16, hy: -.14 }], [.9, { lean: 30, nod: -10, hc: -16, hy: -.14 }], [1.3, {}]]] };
  // poses they all share, each on top of its own stance
  const ALL = {
    crouch: { hy: -.34, lean: 34, nod: -16, Ap: -48, Ao: 24, Ar: .85, Bp: -52, Bo: 24, Br: .85 }, rise: { hy: .02, lean: 7, Ap: 128, Ao: 34, Ar: .8, Bp: 40, Bo: 50, Br: .75, ax: .3, ay: .5, at: 30, bx: -.24, by: .16, bt: 50, sq: .04 },
    fall: { lean: 14, nod: 12, Ap: 60, Ao: 74, Ar: .8, Bp: 40, Bo: 78, Br: .8, ax: .18, ay: .24, at: 14, bx: -.14, by: .1, bt: 24 }, hurt: { hx: -.16, hy: -.1, lean: -24, nod: -20, hc: 10, tw: -16, Ap: 74, Ao: 46, Ar: .72, Bp: 58, Bo: 54, Br: .76, jaw: 14 },
    dashF: { hx: .12, hy: -.22, lean: 38, nod: -20, Ap: -40, Ao: 24, Ar: .85, Bp: -48, Bo: 26, Br: .85 }, dashB: { hx: -.1, hy: -.16, lean: -10, nod: 10, Ap: 70, Ao: 20, Ar: .7, Bp: 78, Bo: 22, Br: .72 },
    tired: { hy: -.2, lean: 38, nod: 16, Ap: 14, Ao: 12, Ar: .97, Bp: 6, Bo: 14, Br: .97, ax: .1, bx: -.14, Ag: 0, Bg: 0 }, tuck: { hy: -.2, lean: 62, nod: 34, Ap: 80, Ao: 12, Ar: .42, Bp: 80, Bo: 12, Br: .42, ax: .34, ay: .55, bx: .3, by: .52 },
    down1: { hx: -.2, hy: -.12, lean: -32, nod: -28, Ap: 100, Ao: 60, Ar: .85, Bp: 85, Bo: 60, Br: .85 }, down2: { hx: 0, hy: -.5, lean: 34, nod: 34, hc: 14, Ap: 6, Ao: 16, Ar: .98, Bp: 10, Bo: 16, Br: .98, ax: -.4, bx: .1 },
    wind: { hx: -.1, hy: -.14, lean: -8, tw: 30, hr: 12, Ap: -58, Ao: 26, Ar: .62, Bp: 70, Bo: 10, Br: .7 }, blow: { hx: .16, hy: -.18, lean: 24, tw: 34, hr: 20, Ap: 88, Ao: 6, Ar: .98, Bp: -30, Bo: 24, Br: .6, bx: .42, ax: -.3 },
    crawl: { hy: -.52, hx: -.1, lean: 78, nod: -62, Ap: 34, Ao: 18, Ar: .9, Bp: 50, Bo: 18, Br: .9, ax: -.55, bx: -.35 }, tell: { Ap: 100, Ar: .92, Ao: 6, lean: 14, nod: 6, hr: -10, tw: 16 } };

  // ───────────── the body ─────────────
  o.setup = (THREE, G) => {                           // G: what it needs of the game (index.html, BOSS_API)
    const V3 = THREE.Vector3, Q4 = THREE.Quaternion, X1 = new V3(1, 0, 0), Y1 = new V3(0, 1, 0), Z1 = new V3(0, 0, 1);
    const qE = (y, z, x) => new Q4().setFromAxisAngle(Y1, y).multiply(new Q4().setFromAxisAngle(Z1, z)).multiply(new Q4().setFromAxisAngle(X1, x));
    const m4 = new THREE.Matrix4(), ta = new V3(), tb = new V3(), tc = new V3(), td = new V3(), te = new V3();
    const frame = (dir, pole) => { const y = ta.copy(dir).normalize().negate(), x = tb.copy(pole).addScaledVector(y, -pole.dot(y)); if (x.lengthSq() < 1e-8) x.set(1, 0, 0).addScaledVector(y, -y.x); x.normalize(); return new Q4().setFromRotationMatrix(m4.makeBasis(x, y, tc.crossVectors(x, y))); };   // (a limb's own axes: along it, and which way its joint points)
    const poleArm = (d, side, fl) => { const p = new V3(d.y, -d.x, 0); if (p.lengthSq() < .02) p.add(td.set(-.2, -.2, 0)); return p.normalize().multiplyScalar(Math.cos(fl)).add(td.set(0, 0, side * Math.sin(fl))); };
    function bend(S, T, l1, l2, pole) {                // two bones from S reaching for T, the joint on the pole's side: [the joint, where it got to]
      const d = new V3().subVectors(T, S), L0 = d.length() || 1e-6, L = clamp(L0, Math.abs(l1 - l2) + .02 * (l1 + l2), (l1 + l2) * .992); d.multiplyScalar(1 / L0);
      const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), p = pole.clone().addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-8) p.set(0, 1, 0).addScaledVector(d, -d.y); p.normalize();
      return [S.clone().addScaledVector(d, a).addScaledVector(p, h), S.clone().addScaledVector(d, L)];
    }
    o.has = id => !!(G.models[id] && BOSS[id]);
    o.attach = (r, id) => {                            // the model on a boss's rig: the code-built body hidden, what the game asks of a rig (arms, legs, head, mats) pointed at the model
      const src = G.models[id], C = BOSS[id], m = G.clone(src), B = {}, mats = new Map(), hold = new THREE.Group(), turn = new THREE.Group(); r.body.children.slice().forEach(c => r.body.remove(c)); r.chains = [];
      m.traverse(x => { if (x.isBone) B[x.name] = x; }); const old = r.mats.length; r.mats.length = 0;
      m.traverse(x => { if (!x.isMesh) return; const c = x.material; if (!mats.has(c)) { const t = r.M(c.color.clone(), { side: c.side }); if (c.transparent || c.opacity < 1) { t.transparent = true; t.opacity = c.opacity; t.depthWrite = false; } t.name = c.name; mats.set(c, t); } x.material = mats.get(c); x.frustumCulled = false; });
      turn.add(m); hold.add(turn); r.body.add(hold); m.updateMatrixWorld(true);
      const P = {}, list = []; m.traverse(x => { if (x.isBone) { const p = new V3(); for (let b = x; b && b.isBone; b = b.parent) p.add(b.position); P[x.name] = p; list.push(x); } });
      const has = n => !!B[n], tors = ["Hips", "Spine", "Body", "Chest"].filter(has), sides = ["L", "R"], cen = {}, cnt = {}, box = new THREE.Box3(), v = new V3(); let half = 0;
      m.traverse(x => { if (!x.isSkinnedMesh) return; const g = x.geometry, A = g.attributes, bs = x.skeleton.bones, st = 1; for (let i = 0; i < A.position.count; i += st) { v.fromBufferAttribute(A.position, i); const j = A.skinWeight.getX(i) > .6 ? 0 : A.skinWeight.getY(i) > .6 ? 1 : A.skinWeight.getZ(i) > .6 ? 2 : -1; if (j < 0) continue;
        const n = bs[A.skinIndex.getComponent(i, j)].name; (cen[n] || (cen[n] = new V3())).add(v); cnt[n] = (cnt[n] || 0) + 1; if (n === "Head") box.expandByPoint(v); if (tors.includes(n)) half = Math.max(half, Math.abs(v.z)); } });
      for (const n in cen) cen[n].multiplyScalar(1 / cnt[n]);
      const L = r.bl = { id, C, B, P, m, hold, turn, list, tors, T: 0, stand: vec(C.stand), cur: null, vel: new Float32Array(N), off: new Float32Array(N), offv: new Float32Array(N), key: "", face: 1, ph: Math.random(), blink: rnd(1, 3), gT: rnd(2, 4), kick: { lean: 0, leanV: 0, tw: 0, twV: 0, hy: 0, hyV: 0 }, tr: {}, mats };
      L.half = half; L.neck = ["Neck", "Neck2"].filter(has); L.hipY = P.Hips.y;
      L.arm = sides.map((q, i) => { const s = i ? 1 : -1, a = P["Arm" + q], f = P["Fore" + q], h = P["Hand" + q], d1 = f.clone().sub(a), d2 = h.clone().sub(f), pole = poleArm(d1.clone().normalize(), s, .5), tip = cen["Fing" + q] || h; return { q, s, l1: d1.length(), l2: d2.length(), r1: frame(d1, pole).invert(), r2: frame(d2, pole).invert(), low: h.y - (cen["Fing" + q] ? Math.min(cen["Fing" + q].y, h.y) : h.y), tip: tip.clone().sub(h) }; });
      L.leg = ["", "2"].flatMap(k => sides.map((q, i) => ({ k, q, i }))).filter(x => has("Leg" + x.k + x.q)).map(({ k, q, i }) => { const s = i ? 1 : -1, a = P["Leg" + k + q], f = P["Shin" + k + q], h = P["Foot" + k + q], d1 = f.clone().sub(a), d2 = h.clone().sub(f), pole = new V3(1, 0, s * .12);
        return { k, q, i, s, l1: d1.length(), l2: d2.length(), r1: frame(d1, pole).invert(), r2: frame(d2, pole).invert(), rest: h.clone(), ank: h.y, ph: (i ? 0 : .5) + (k ? .5 : 0), w: null, st: null, toe: has("Toe" + q) && !k ? P["Toe" + q].clone().sub(h) : null }; });
      L.LL = L.leg.reduce((a, l) => a + l.l1 + l.l2, 0) / L.leg.length;
      L.soft = (C.soft || []).filter(([b]) => b.every(has)).map(([b, k, d, g]) => ({ k, d, g, b: b.map((n, i) => { const e = b[i + 1] ? P[b[i + 1]].clone() : (cen[n] || P[n].clone().add(new V3(0, -.2, 0))).clone(), dir = e.sub(P[n]); return { n, len: Math.max(.12, dir.length()), dir: dir.normalize(), p: null, v: new V3() }; }) }));
      const g = (n, at) => { const x = new THREE.Group(); x.position.copy(P[at] || new V3()); return x; };           // (stand-ins for the groups the code-built bosses had: nothing drawn hangs on them)
      r.arms = sides.map(q => g("a", "Arm" + q)); r.legs = sides.map(q => g("l", "Leg" + q)); r.head = new THREE.Group(); B.Head.add(r.head); r.headBox = box.clone().translate(P.Head.clone().negate()); r.fores = r.shins = null; r.tail = null; r.ears = null; r.animate = null; r.jointed = true; r.sp = []; r.kT = 0;
      return r;
    };

    const tmpV = [new Float32Array(N), new Float32Array(N)];
    const mixTo = (v, P, base, k) => { for (const n in P) { const i = I[n]; if (i !== undefined) v[i] = lerp(v[i], P[n], k); } return v; };
    const swap = v => { PAIR.forEach(([a, b]) => { const t = v[a]; v[a] = v[b]; v[b] = t; }); TURN.forEach(i => { v[i] = -v[i]; }); };
    const poses = L => L.lines || (L.lines = {}), compiled = (L, name, M) => { const S = poses(L); return S[name] || (S[name] = { wind: line(M.pose.wind, L.stand), act: line(M.pose.act, L.stand) }); };
    // what it's doing now: a key (a change of it starts a new pose out of the old one) and the pose it's after
    function aim(e, r, L, dt, v) {
      const C = L.C, t = L.T, st = L.stand, add = (n, x) => { v[I[n]] += x; }; v.set(st); let key = "idle", hl = C.hl, free = false, gait = 0;
      const M = e.atk ? G.move(e.move) : null, ax = Math.abs(e.vx), low = e.maxHp ? 1 - clamp((e.hp ?? e.maxHp) / e.maxHp, 0, 1) : 0;
      if (e.dead) { key = "dead" + (e.deathT < .22 ? 1 : 2); hl = .06; mixTo(v, e.deathT < .22 ? ALL.down1 : ALL.down2, st, 1); }
      else if (e.under && e.under.phase !== "up") { key = "crawl"; mixTo(v, ALL.crawl, st, 1); gait = ax > 5 ? 1 : 0; if (e.move === "underswipe") { key = "swipe"; const u = e.under.t; mixTo(v, u < .22 ? { Ap: 150, Ar: .9, Ao: 40, tw: -20 } : { Ap: 70, Ar: 1, Ao: -8, tw: 26, hx: .06 }, st, 1); hl = u < .22 ? .07 : .03; } }
      else if (e.rollB || (e.dodgeHop && !e.onGround)) { key = e.rollB ? "roll" : "flip"; hl = .05; free = true; mixTo(v, ALL.tuck, st, 1); v[I.flip] = 0; }
      else if (e.tuck) { key = "shell"; hl = .05; free = true; mixTo(v, { hy: -.62, lean: 84, nod: 30, Ap: 40, Ao: 16, Ar: .4, Bp: 40, Bo: 16, Br: .4, ax: .1, ay: .5, bx: .1, by: .5 }, st, 1); }
      else if (e.swimB) { key = "swim"; hl = .08; free = true; const k = t * 13; mixTo(v, { lean: 14, Ap: 150 + 40 * Math.sin(k), Ao: 40, Ar: .9, Bp: 150 - 40 * Math.sin(k), Bo: 40, Br: .9, jaw: 20, ay: .2 + .12 * Math.sin(k), by: .2 - .12 * Math.sin(k), side: 12 * Math.sin(k * .5) }, st, 1); }
      else if (M && M.pose) { key = e.move + (e.atk === "act" ? "!" : "?") + (e.seq || 0); hl = e.atk === "act" ? .02 : .06; free = !!M.free; const S = compiled(L, e.move, M);
        const u = e.atk === "charge" ? 1 - e.atkTm / (e.chargeTot || M.charge) : 0, last = S.wind.length ? S.wind[S.wind.length - 1].v : st;
        for (const lg of LAGS) for (let i = 0; i < N; i++) if (LAG[i] === lg) v[i] = e.atk === "charge" ? along(S.wind, st, clamp(u + lg * .6, 0, 1), v, i) : along(S.act, last, Math.max(0, e.actT + lg), v, i);
        if (e.atk === "charge") { const k = u * u; add("side", Math.sin(t * 47) * .8 * k); add("Aw", Math.sin(t * 41) * 5 * k); } if (M.live) M.live(e, r, v, add, t); }
      else if (e.atk) { key = "old" + e.atk; hl = e.atk === "act" ? .035 : .08; mixTo(v, e.atk === "charge" ? ALL.wind : ALL.blow, st, e.atk === "charge" ? ez(1 - e.atkTm / (e.chargeTot || 1)) : 1); }
      else if (e.hurtT > 0 && !e.iceT) { key = "hurt" + (e.hitN || 0) % 2; hl = .035; mixTo(v, ALL.hurt, st, clamp(e.hurtT / .2, 0, 1)); if ((e.hitN || 0) % 2) { v[I.tw] = -v[I.tw]; v[I.hc] = -v[I.hc]; } }
      else if (e.windup > 0) { key = "crouch"; hl = .045; mixTo(v, ALL.crouch, st, 1); }
      else if (!e.onGround) { key = e.vy < -80 ? "rise" : "fall"; hl = .09; free = true; mixTo(v, e.vy < -80 ? ALL.rise : ALL.fall, st, 1); add("lean", clamp(e.vx * e.dir / 60, -8, 10)); }
      else if (e.dashT > 0) { key = e.vx * e.dir > 0 ? "dashF" : "dashB"; hl = .05; mixTo(v, ALL[key], st, 1); }
      else if (e.chide && e.chide.t > 0) { key = "tell"; mixTo(v, ALL.tell, st, 1); add("Aw", 22 * Math.sin(t * 9)); }
      else if (ax > 22) { key = "walk"; gait = 1; hl = .09; }
      else if (e.tireT > 0) { key = "tired"; hl = .13; mixTo(v, ALL.tired, st, 1); const b = Math.sin(t * 7.5); add("hy", .03 * b); add("lean", 4 * b); add("nod", -5 * b); add("jaw", 8 + 6 * b); }
      else { const p = { add }; C.idle(p, t); const b = Math.sin(t * (1.9 + 1.6 * low)); add("lean", 1.1 * b * (1 + low)); add("hy", .008 * b); if (low > .5) { add("lean", 7 * (low - .4)); add("hy", -.05 * low); add("nod", 5 * low); }
        if (dt > 0 && !G.freeze) { L.gT -= dt; if (L.gest) { L.gestT += dt; if (L.gestT > L.gest[L.gest.length - 1].t) { L.gest = null; L.gT = rnd(2.6, 5) * (1 + low); } } else if (L.gT <= 0) { const g = C.gest[Math.floor(Math.random() * C.gest.length)]; L.gest = line(g, st); L.gestT = 0; } }
        if (L.gest) { key = "gest"; for (let i = 0; i < N; i++) v[i] += along(L.gest, st, L.gestT, v, i) - st[i]; } }
      if (key !== "idle" && key !== "gest") L.gest = null;
      return { key, hl, free, gait, M };
    }

    o.sync = (e, r, dt = 0) => {
      if (e.gone) return; const L = r.bl, C = L.C, P = L.P, B = L.B; dt = Math.min(dt, .05); const frozen = e.iceT > 0; if (frozen) dt = 0; L.T += dt; const t = L.T, ks = r.size || 1;
      const hidden = !!e.hide; r.root.visible = r.shadow.visible = !hidden; if (hidden) { L.leg.forEach(l => { l.w = null; }); }
      // where it is
      const sh = e.dead ? .05 * (1 - Math.min(1, e.deathT)) + .02 : e.zapT > 0 ? .05 : 0; r.root.position.set(G.X(e.x) + rnd(-sh, sh) + G.jolt(e), G.Y(e.y), e.z || 0); r.yaw.rotation.y = e.yaw + G.twY(e); r.bob.position.y = 0; r.tilt.rotation.set(0, 0, 0);
      const face = Math.cos(e.yaw) >= 0 ? 1 : -1, v = tmpV[0], A = aim(e, r, L, dt, v);
      if (face !== L.face) { if (L.cur) { swap(L.cur); swap(L.vel); swap(L.off); swap(L.offv); } L.face = face; }
      const first = !L.cur; if (first) L.cur = Float32Array.from(v);
      if (e.flash > .1 && L.fl !== e.hitT) { L.fl = e.hitT; e.hitN = (e.hitN || 0) + 1; const from = Math.sign(G.player() ? G.player().x - e.x : 1) * e.dir || 1, big = e.atk ? .6 : 1; L.kick.leanV -= 420 * from * big; L.kick.twV += (Math.random() < .5 ? -1 : 1) * 380 * big; L.kick.hyV -= 1.6 * big; L.wince = .3; }
      if (e.landT !== undefined && e.landT < .06 && !L.landed) { L.landed = true; L.kick.hyV -= 7.5 * (e.landK || .5) * C.land; L.kick.leanV += 150 * (e.landK || .5); } if ((e.landT ?? 9) > .1) L.landed = false;
      if (e.sqv === 0 && e.sq > .25 && !L.pop) { L.pop = true; } else L.pop = false;
      // the gait: how far through a stride it is, the planted foot kept to the ground
      const run = clamp((Math.abs(e.vx) / (e.def.speed || 80) - 1.5) / 1.4, 0, 1), W = C.walk, dirv = Math.sign(e.vx) * (Math.cos(e.yaw) >= 0 ? 1 : -1) || 1, LL = L.LL, duty = lerp(.6, .42, run), vU = Math.abs(e.vx) * G.S / ks;
      let len = LL * W.len * lerp(.8, 1.5, run) * (dirv < 0 ? .75 : 1); const cad = vU * duty / len; if (cad > 3.4) len = vU * duty / 3.4; if (A.gait) L.ph = (L.ph + dt * vU * duty / len) % 1;
      if (A.gait) { const c1 = Math.cos(L.ph * TAU), s1 = Math.sin(L.ph * TAU), k = A.key === "crawl" ? .4 : 1, s2 = Math.cos(L.ph * 2 * TAU - .9), am = lerp(1, 1.9, run), g = face;       // (ph 0: the right foot just down in front)
        v[I.hr] = lerp(v[I.hr], 0, .7) - W.hip * -c1 * g * am * .6 * k; v[I.tw] = lerp(v[I.tw], 0, .7) - W.hip * c1 * g * 1.5 * am * .6 * k; v[I.side] += -W.sway * s1 * g * .5 * k * (1 - .4 * run); v[I.hz] += .07 * s1 * g * (1 - run * .5) * (W.sway / 8);
        v[I.hy] += (-.035 - .05 * run) - (.028 + .05 * run) * s2; v[I.lean] += (W.lean * (1 + 2 * run)) * dirv * (k === 1 ? 1 : 0) + 1.5 * s2; v[I.nod] += -2 * s2 + (k === 1 ? -W.lean * run : 0);
        const a = W.arm * am * dirv * g; v[I.Ap] += -a * c1; v[I.Bp] += a * c1; if (run > 0 && k === 1) { v[I.Ar] = lerp(v[I.Ar], .7, run * .8); v[I.Br] = lerp(v[I.Br], .7, run * .8); } }
      // the pose: out of the last one
      const cur = L.cur, key = A.key; if (key !== L.key || L.seq !== e.seq) { if (!first && L.key !== undefined) for (let i = 0; i < N; i++) { L.off[i] = cur[i] - v[i]; if (i === I.spin || i === I.flip) L.off[i] -= Math.round(L.off[i] / 360) * 360; L.offv[i] = L.vel[i]; } L.hl = L.key.endsWith("!") && !key.endsWith("!") ? Math.max(.1, A.hl) : A.hl; L.key = key; L.seq = e.seq; }
      const hl = L.hl || .08, y = 1.3863 / hl, ex = Math.exp(-y * dt), pv = L.prev || (L.prev = Float32Array.from(cur));
      for (let i = 0; i < N; i++) { const x = L.off[i], j = L.offv[i] + x * y; L.off[i] = ex * (x + j * dt); L.offv[i] = ex * (L.offv[i] - j * y * dt); cur[i] = v[i] + L.off[i]; if (dt > 0) { L.vel[i] = clamp((cur[i] - pv[i]) / dt, -3000, 3000); pv[i] = cur[i]; } }
      const K = L.kick, sp = (x, w, z) => { if (dt <= 0) return; const h = dt / 2; for (let i = 0; i < 2; i++) { K[x + "V"] += (-w * w * K[x] - 2 * z * w * K[x + "V"]) * h; K[x] += K[x + "V"] * h; } }; sp("lean", 15, .42); sp("tw", 15, .4); sp("hy", 13, .55);
      const g = face, q = i => cur[I[i]] * D, hyk = clamp(K.hy * .1, -.4, .12), alean = (e.atk || e.hurtT > 0 ? 0 : clamp((e.accLean || 0) * 60, -18, 16));
      const lean = q("lean") + (clamp(K.lean, -40, 30) + alean) * D, hr = q("hr") * g, tw = (q("tw") + clamp(K.tw, -30, 30) * D) * g, side = q("side") * g;
      const sq = 1 + cur[I.sq] + (e.dead ? e.deathT * .1 : 0) + clamp(e.sq || 0, -.2, .14) * .35; r.root.scale.set(ks * (1 - (sq - 1) * .5), ks * sq, ks * (1 - (sq - 1) * .5));
      // the whole of it turned over or round, about its middle
      let flip = q("flip"), spin = q("spin") * g; if (e.rollB) flip += ez(e.rollB.t / G.ROLL_T) * TAU * 2; if (e.dodgeHop && !e.onGround) { L.fk = Math.min(1, (L.fk || 0) + dt / .5); flip -= ez(L.fk) * TAU; } else L.fk = 0;
      if (e.tuck) { L.sp = (L.sp || 0) + dt * 17 * g; spin += L.sp; } else L.sp = 0;
      const mid = L.hipY * (e.rollB || L.fk ? .8 : .95); L.hold.position.set(0, mid, 0); L.hold.rotation.set(0, spin, 0); L.turn.rotation.set(0, 0, -flip); L.turn.position.set(0, -mid + mid * 0, 0); if (flip) { L.turn.position.set(0, 0, 0); L.m.position.set(0, -mid, 0); } else L.m.position.set(0, 0, 0);
      r.root.updateMatrixWorld(true);
      // hips, spine, chest, neck, head
      const pos = {}, rot = {}, H = new V3(cur[I.hx] * LL, L.hipY + (cur[I.hy] + hyk) * LL, cur[I.hz] * LL * g + P.Hips.z); pos.Hips = H; const nT = L.tors.length;
      L.tors.forEach((n, i) => { const u = nT > 1 ? i / (nT - 1) : 1; rot[n] = qE(hr + tw * u, -lean * lerp(.3, 1, u), side * lerp(.4, 1, u)); if (i) { const pr = L.tors[i - 1]; pos[n] = P[n].clone().sub(P[pr]).applyQuaternion(rot[pr]).add(pos[pr]); } });
      const last = L.tors[nT - 1], pl = G.player(), look = pl && !e.dead ? clamp(Math.atan2((pl.y - 55) - (e.y - (e.def.h || 150) * .8), Math.abs(pl.x - e.x) + 80), -.45, .5) : 0, sb = L.id === "sirocco";
      const qh = sb ? rot[last].clone() : qE(hr * .3 + tw * .3 + q("ht") * g, -(lean * .22 + q("nod") + look * (e.hurtT > 0 ? 0 : .6)), side * .15 + q("hc") * g); let pr = last;
      L.neck.forEach((n, i) => { rot[n] = rot[last].clone().slerp(qh, (i + 1) / (L.neck.length + 1)); pos[n] = P[n].clone().sub(P[pr]).applyQuaternion(rot[pr]).add(pos[pr]); pr = n; });
      if (e.tuck) rot[pr] = rot[pr]; rot.Head = qh; pos.Head = P.Head.clone().sub(P[pr]).applyQuaternion(rot[pr]).add(pos[pr]);
      // the feet: planted, stepping, or thrown
      const inv = m4.clone().copy(L.m.matrixWorld).invert(), mw = L.m.matrixWorld, free = A.free || Math.abs(spin) > .02 || Math.abs(flip) > .02 || first || hidden, gyR = G.Y(e.y);
      const grd = w => { if (e.under || !e.onGround) return gyR; const y0 = G.ground(w.x); return y0 === null || Math.abs(y0 - gyR) > .75 ? gyR : y0; };
      L.leg.forEach(l => { const near = (l.s > 0) === (g > 0), c = near ? "a" : "b", fx = cur[I[c + "x"]], fy = cur[I[c + "y"]], fz = cur[I[c + "z"]], base = l.k ? l.rest.x : l.rest.x * .3, F = new V3(fx * LL + base + cur[I.hx] * LL * (l.k || sb ? 1 : 0), 0, l.rest.z + l.s * fz * LL), toe = cur[I[c + "t"]] * D; let pit = toe, wpos;
        if (A.gait) { const u = (L.ph + l.ph) % 1; let x, up = 0; if (u < duty) x = lerp(.5, -.5, u / duty); else { const k = (u - duty) / (1 - duty); x = lerp(-.5, .5, ez(k)); up = Math.sin(Math.PI * Math.pow(k, .8)) * W.lift * LL * (1 + .8 * run); pit += (k < .5 ? (1 - k * 2) * .7 : -(k - .5) * .5) * (l.ank > .1 ? 1 : 0); } if (u > duty - .16 && u < duty) pit += (u - duty + .16) / .16 * .7;
          F.x = base + x * len * dirv + (A.key === "crawl" ? -.45 * LL : cur[I.hx] * LL * .6); wpos = F.clone().applyMatrix4(mw); wpos.y = grd(wpos) + up * ks; l.w = wpos.clone(); l.w.y = grd(l.w); l.st = null; }
        else if (free || fy > .02) { F.y = fy * LL; wpos = F.applyMatrix4(mw); if (!free) wpos.y = Math.max(wpos.y, grd(wpos)); l.w = wpos.clone(); l.st = null; if (first) l.w.y = gyR; }
        else { const want = F.applyMatrix4(mw); want.y = grd(want); if (!l.w || l.w.distanceTo(want) > 3.2 * LL * ks) l.w = want.clone();                          // (standing: on its spot, a step when it's been left too far behind)
          if (l.w.y > want.y + .02 && !l.st) l.w.y = Math.max(want.y, l.w.y - dt * 9 * LL); const T = e.atk === "act" ? .09 : .15, far = l.w.distanceTo(want), other = L.leg.some(x => x !== l && x.st && (x.k === l.k)), lim = (e.atk ? .1 : .26) * LL * ks;
          if (!l.st && far > lim && (!other || far > lim * 3)) l.st = { from: l.w.clone(), t: 0 }; if (l.st) { l.st.t += dt; const k = clamp(l.st.t / T, 0, 1); l.w.lerpVectors(l.st.from, want, ez(k)); wpos = l.w.clone(); wpos.y += Math.sin(Math.PI * k) * .16 * LL * ks; pit += Math.sin(Math.PI * k) * .4; if (k >= 1) l.st = null; } else wpos = l.w.clone(); }
        const T = wpos.applyMatrix4(inv), n = "Leg" + l.k + l.q, S = P[n].clone().sub(P.Hips).applyQuaternion(rot.Hips).add(H), qf = qE(hr * .4 + (l.st || A.gait ? 0 : -l.s * .1), -pit, 0), ank = new V3(0, l.ank, 0); if (pit > 0 && l.toe) ank.sub(tb.copy(l.toe).setY(0)).applyQuaternion(qf).add(tb.copy(l.toe).setY(0)); else ank.applyQuaternion(qf); T.add(ank);
        const pole = new V3(1, 0, l.s * (.14 + .3 * clamp(-cur[I.hy], 0, .5))).applyAxisAngle(Y1, hr * .6), [Kn, An] = bend(S, T, l.l1, l.l2, pole); pos[n] = S; const d1 = Kn.clone().sub(S), d2 = An.clone().sub(Kn), bw = pole.clone();
        rot[n] = frame(d1, bw).multiply(l.r1); rot["Shin" + l.k + l.q] = frame(d2, bw).multiply(l.r2); rot["Foot" + l.k + l.q] = qf; if (B["Toe" + l.q] && !l.k) rot["Toe" + l.q] = pit > 0 && !free ? qE(hr * .4, 0, 0) : qf; l.at = An; });
      // the arms, round the chest
      const qa = qE(hr + tw, -lean * .45, side * .6);
      L.arm.forEach(a => { const c = (a.s > 0) === (g > 0) ? "A" : "B", n = "Arm" + a.q, S = P[n].clone().sub(P[last]).applyQuaternion(rot[last]).add(pos[last]), p = q(c + "p"), out = q(c + "o"), full = a.l1 + a.l2, R = clamp(cur[I[c + "r"]], .3, .99);
        const d = new V3(Math.sin(p) * Math.cos(out), -Math.cos(p) * Math.cos(out), a.s * Math.sin(out)); let T = d.clone().applyQuaternion(qa).multiplyScalar(R * full).add(S), pole = poleArm(d, a.s, q(c + "f")).applyQuaternion(qa);
        if (C.knuckle && (A.key === "idle" || A.key === "walk" || A.key === "tired" || A.key.startsWith("old"))) {     // (Sirocco goes on his knuckles: his hands walk too)
          const u = (L.ph + (a.s > 0 ? .5 : 0)) % 1, up = A.gait ? (u < .55 ? 0 : Math.sin((u - .55) / .45 * Math.PI)) : 0, x = A.gait ? (u < .55 ? lerp(.5, -.5, u / .55) : lerp(-.5, .5, ez((u - .55) / .45))) * Math.min(1.6, len * 1.4) * dirv : .25 * (c === "A" ? -1 : 1), w = new V3(S.x * .3 + .5 + x, a.low + .16 + up * .55, a.s * (Math.abs(P["Hand" + a.q].z) * .93)); L.kn = lerp(L.kn ?? 1, 1, 1 - Math.exp(-dt * 10)); T.lerp(w, L.kn); pole = new V3(-.35, .1, a.s); }
        else if (C.knuckle) L.kn = 0;
        if (Math.abs(T.z) < L.half * .8 && T.x < L.half * .75 && T.x > -L.half * .9 && T.y < pos[last].y && T.y > H.y - .2 && c === "A" && !e.tuck) T.z = lerp(T.z, a.s * L.half * .85, .8);          // (a hand kept out of its own ribs)
        const [E, Wr] = bend(S, T, a.l1, a.l2, pole), d1 = E.clone().sub(S), d2 = Wr.clone().sub(E); pos[n] = S; rot[n] = frame(d1, pole).multiply(a.r1); rot["Fore" + a.q] = frame(d2, pole).multiply(a.r2);
        const ax = new V3().crossVectors(d2, pole.clone().negate()).normalize(), qw = new Q4().setFromAxisAngle(ax, clamp(q(c + "w"), -1.1, 1.1)); rot["Hand" + a.q] = qw.multiply(rot["Fore" + a.q].clone()); const gr = cur[I[c + "g"]];
        if (B["Fing" + a.q]) rot["Fing" + a.q] = new Q4().setFromAxisAngle(ax, gr * 1.35).multiply(rot["Hand" + a.q].clone()); if (B["Thumb" + a.q]) rot["Thumb" + a.q] = new Q4().setFromAxisAngle(ax, gr * .5).multiply(rot["Hand" + a.q].clone()); });
      // jaws, fans, lamps: what's its own
      const ch = e.atk === "charge" ? 1 - e.atkTm / (e.chargeTot || 1) : 0, act = e.atk === "act"; if (B.Jaw) rot.Jaw = rot[B.Jaw.parent.name].clone().multiply(new Q4().setFromAxisAngle(Z1, -clamp(cur[I.jaw] + (L.shout || 0) * 22, 0, 42) * D));
      if (B.Fan) { const want = act && /fire|inhale|furnace/.test(e.move) ? 34 : /fire|inhale|furnace/.test(e.move || "") && ch ? 6 + 26 * ch : 5; L.fan = lerp(L.fan || 5, want * (e.fanBack ? -1 : 1), 1 - Math.exp(-dt * 5)); L.fanA = (L.fanA || 0) + L.fan * dt; const bq = rot.Body; rot.Fan = bq.clone().multiply(new Q4().setFromAxisAngle(X1, L.fanA)); if (B.Fan2) rot.Fan2 = bq.clone().multiply(new Q4().setFromAxisAngle(X1, -L.fanA * .7)); const j = act && /mortar/.test(e.move) ? Math.max(0, Math.sin(e.actT * 20)) : 0; ["L", "R"].forEach(k => B["Gun" + k].scale.set(1, 1, 1 - .16 * j)); }
      if (L.id === "turtle") { L.tk = lerp(L.tk || 0, e.tuck ? 1 : 0, 1 - Math.exp(-dt * 20)); const k = 1 - .62 * L.tk; ["ArmL", "ArmR", "LegL", "LegR"].forEach(n => B[n].scale.setScalar(k)); B.Head.scale.setScalar(1 - .14 * L.tk); }   // (in his shell: arms and legs drawn in)
      if (B.Bulb) B.Bulb.scale.setScalar(1 + (ch ? .16 * ch * Math.sin(t * 40) : .03 * Math.sin(t * 3))); if (B.Brain) { const b = 1 + (.03 + .07 * ch) * Math.sin(t * (4 + 20 * ch)); B.Brain.scale.set(b, 2 - b, b); }
      // faces
      if (dt > 0) { L.blink -= dt; if (L.blink < -.11) L.blink = rnd(1.6, 4.5); L.wince = Math.max(0, (L.wince || 0) - dt); L.shout = lerp(L.shout || 0, act && e.actT < .5 ? 1 : 0, 1 - Math.exp(-dt * 16)); L.fierce = lerp(L.fierce || 0, e.atk ? 1 : e.tireT > 0 ? -.6 : low(e) * .3, 1 - Math.exp(-dt * 12)); }
      const shut = e.dead || L.wince > 0 || (e.hurtT > .12) ? .16 : L.blink < 0 ? .08 : 1 - .26 * Math.max(0, L.fierce) + (ch > .85 ? .3 : 0) - (e.tireT > 0 ? .4 : 0); ["L", "R"].forEach((k, i) => { const E = B["Eye" + k]; if (E) E.scale.set(1, lerp(E.scale.y || 1, clamp(shut, .06, 1.15), dt > 0 ? .55 : 1), 1); const Br = B["Brow" + k]; if (Br) { rot["Brow" + k] = rot.Head.clone().multiply(new Q4().setFromAxisAngle(X1, (i ? 1 : -1) * -.22 * L.fierce)); } }); if (B.Mouth) { const s = L.shout || 0; B.Mouth.scale.set(1, 1 + s * .9, 1 - s * .12); }
      // onto the bones, and what trails
      const W_ = {}; const put = b => { const n = b.name, pq = b.parent.isBone ? W_[b.parent.name] : null; const w = rot[n] || (pq ? pq.clone() : new Q4()); W_[n] = w; b.quaternion.copy(pq ? pq.clone().invert().multiply(w) : w); if (n === "Hips") b.position.copy(H); }; L.list.forEach(put);
      const wq = new Q4(), ms = L.m.matrixWorld.decompose(td, wq, te); void ms; const wi = wq.clone().invert(), gd = new V3(0, -1, 0);
      if (L.soft.length) { L.m.updateMatrixWorld(true); const flick = dt > 0;
        L.soft.forEach(S => { S.b.forEach((x, i) => { const b = B[x.n], par = b.parent, pw = new V3(), qb = W_[par.name].clone(); b.updateWorldMatrix(true, false); b.getWorldPosition(pw); const rd = x.dir.clone().applyQuaternion(qb).applyQuaternion(wq), len = x.len * ks, rest = pw.clone().addScaledVector(rd, len);
            if (!x.p || first || hidden || x.p.distanceTo(rest) > len * 6 + 1) { x.p = rest.clone(); x.v.set(0, 0, 0); }
            else if (flick) { const n = 2, h = dt / n; for (let j = 0; j < n; j++) { x.v.addScaledVector(tb.subVectors(rest, x.p), S.k * h * (1 + i * .0)).multiplyScalar(Math.exp(-S.d * h)); x.v.y -= S.g * h; x.p.addScaledVector(x.v, h); } tb.subVectors(x.p, pw); const l = tb.length() || 1; tb.multiplyScalar(1 / l); const ca = tb.dot(rd); if (ca < .05) { tb.addScaledVector(rd, .12 - ca).normalize(); x.v.multiplyScalar(.7); } x.p.copy(pw).addScaledVector(tb, len); const fl = gyR + .06; if (x.p.y < fl) { x.p.y = fl; x.v.y = Math.max(0, x.v.y); } x.v.addScaledVector(tb, -x.v.dot(tb)); }
            const nd = tb.subVectors(x.p, pw).normalize().applyQuaternion(wi), od = x.dir.clone().applyQuaternion(qb), w = new Q4().setFromUnitVectors(od, nd).multiply(qb); W_[x.n] = w; b.quaternion.copy(qb.clone().invert().multiply(w)); b.updateMatrixWorld(true); }); }); }
      else L.m.updateMatrixWorld(true);
      trail(e, r, L, dt);
      // the game's own lights on it: hit, armour, the telegraph's glow
      G.tint(e, r); const gy = G.Y(G.groundBelow(e)), ss = clamp(1 - (G.Y(e.y) - gy) / 9, .3, 1); r.shadow.position.set(G.X(e.x), gy + .02, e.z || 0); r.shadow.scale.setScalar(ss * ks);
    };
    const low = e => e.maxHp ? 1 - clamp((e.hp ?? e.maxHp) / e.maxHp, 0, 1) : 0;

    // where a hand, a foot or any bone of it is, in the game's px: "A", "B" its hands, "a", "b" its feet
    o.at = (e, w) => { const r = e.def.rig, L = r.bl; if (!L) return { x: e.x + e.dir * 60, y: e.y - 60 }; const near = L.face > 0 ? "R" : "L", far = L.face > 0 ? "L" : "R", n = w === "A" ? "Hand" + near : w === "B" ? "Hand" + far : w === "a" ? "Foot" + near : w === "b" ? "Foot" + far : w, b = L.B[n]; if (!b) return { x: e.x + e.dir * 60, y: e.y - 60 };
      const a = L.arm[n.endsWith("L") ? 0 : 1], p = /^Hand/.test(n) ? b.localToWorld(ta.copy(a.tip)) : b.getWorldPosition(ta); return { x: G.px(p.x), y: G.py(p.y), z: p.z }; };

    // a sweep of colour behind a striking hand, foot or tail while the blow is live
    const TN = 14, trailM = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    function trail(e, r, L, dt) {
      const M = e.atk === "act" ? G.move(e.move) : null, on = M && M.trail ? M.trail.filter(([a, b]) => e.actT >= a && e.actT <= b).map(x => x[2]) : []; [...new Set([...on, ...Object.keys(L.tr)])].forEach(w => {
        let T = L.tr[w]; if (!T) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TN * 6), 3)); g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(TN * 8), 4)); const ix = []; for (let i = 0; i < TN - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(ix); T = L.tr[w] = { m: new THREE.Mesh(g, trailM), pts: [], k: 0 }; T.m.frustumCulled = false; T.m.renderOrder = 3; G.add(T.m); }
        const live = on.includes(w); T.k = live ? 1 : Math.max(0, T.k - dt * 7); if (dt > 0) { if (live) { const p = o.at(e, w), wx = G.X(p.x), wy = G.Y(p.y), pr = T.pts[0]; const dx = pr ? wx - pr.x : 1, dy = pr ? wy - pr.y : 0, l = Math.hypot(dx, dy) || 1, hw = (M.trailW || .28) * (r.size || 1); const pt = (x, y, z) => { const o0 = T.pts[0], ex = o0 ? x - o0.x : 1, ey = o0 ? y - o0.y : 0, el = Math.hypot(ex, ey) || 1; T.pts.unshift({ x, y, z, nx: -ey / el * hw, ny: ex / el * hw }); };
          if (pr && l > .5 && l < 9) { const cx = r.root.position.x, cy = r.root.position.y + L.hipY * 1.5 * (r.size || 1), a0 = Math.atan2(pr.y - cy, pr.x - cx), r0 = Math.hypot(pr.x - cx, pr.y - cy), r1 = Math.hypot(wx - cx, wy - cy); let da = Math.atan2(wy - cy, wx - cx) - a0; da -= Math.round(da / TAU) * TAU; const n = Math.min(6, Math.ceil(l / .5)); for (let i = 1; i < n; i++) { const u = i / n, R = lerp(r0, r1, u); pt(cx + Math.cos(a0 + da * u) * R, cy + Math.sin(a0 + da * u) * R, lerp(pr.z, (p.z || 0) + .1, u)); } }   // (a fast blow crosses half a circle in a frame: filled in along its curve)
          pt(wx, wy, (p.z || 0) + .1); } else T.pts.pop(); T.pts.length = Math.min(T.pts.length, TN); }
        T.m.visible = T.k > 0 && T.pts.length > 1; if (!T.m.visible) { if (!live) T.pts.length = 0; return; } const pa = T.m.geometry.attributes.position, ca = T.m.geometry.attributes.color, c = T.c || (T.c = new THREE.Color(M && M.col || "#ffffff"));
        if (M && M.col) c.set(M.col); for (let i = 0; i < TN; i++) { const q = T.pts[Math.min(i, T.pts.length - 1)], u = 1 - i / (TN - 1), k = Math.sqrt(u); pa.setXYZ(i * 2, q.x + q.nx * k, q.y + q.ny * k, q.z); pa.setXYZ(i * 2 + 1, q.x - q.nx * k, q.y - q.ny * k, q.z); const al = T.k * u * .55; ca.setXYZW(i * 2, c.r, c.g, c.b, al); ca.setXYZW(i * 2 + 1, c.r, c.g, c.b, al * .5); } pa.needsUpdate = ca.needsUpdate = true; });
    }
    return o;
  };
  return o;
})();
