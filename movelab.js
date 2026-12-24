// MOVE LAB (Starky, 2026-12-22: "analyze everything you can about 3d animation and weight and movement and make a 1-room version of berry beach that implements
// what you learned"). In every level since the same day (MOVE in index.html; ?oldmove is the game without it); ?beachtest is the room to try it in.
// One layer over the heroes' models, after the pose is worked out and before it's put on the bones (heroModelSync calls pose()):
//   1 no pops        a limb that would jump to a new pose carries on from where it was, and the difference dies away (inertialization)
//   2 planted feet   a foot on the ground stays on that spot; the heel peels up as she passes it; standing, she steps to catch up instead of sliding
//   3 body mechanics running, the hips sink as a foot takes the weight and rise between steps; they turn with the stride, the chest against them, the head steady
//   4 landings       taken by the hips and knees, then the chest, then the head, in place of squashing the whole figure
//   5 limits         knees, elbows and wrists stay inside what a real joint does
//   6 no clipping    a forearm or hand that would go through her body, head or legs is swung clear; legs that would cross through each other are parted
//   7 combat styles  how the body gets behind a blow (STYLES), the blow's timing with it
// Everything is in her body's own space: she faces +x, +y up, z across her (+z her right), feet at y 0. Lengths in world units, angles in radians
"use strict";
window.BerryMove = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, DEG = Math.PI / 180;
  // how each of them carries herself: Rose light and quick, Camila heavier, lower, slower to settle
  const WHO = {
    rose:   { bounce: .032, twist: .30, drop: .20, counter: 1.25, landW: 18, landZ: .72, landK: .27, landMax: .17, stepT: .12, sway: .010 },
    camila: { bounce: .048, twist: .24, drop: .13, counter: 1.05, landW: 12.5, landZ: .8, landK: .27, landMax: .22, stepT: .16, sway: .014 } };
  // the combat styles. hips / chest: how far each turns after the arm that's reaching (the hips first, the chest lag seconds later) · shift: the weight sent onto the
  // front foot · sink: down into the blow · over: the chest carried past it, and back · wind / hit / rest: the speed of the wind-up, the blow and the recovery (1 the
  // game's own) · stop: the freeze on contact, times the game's own · knock: how far it sends them
  const STYLES = {
    game:   { name: "AS IT IS", hips: 0, chest: 0, lag: 0, shift: 0, sink: 0, over: 0, wind: 1, hit: 1, rest: 1, stop: 1, knock: 1 },
    body:   { name: "BODY FIRST", hips: .42, chest: .5, lag: .045, shift: .13, sink: .05, over: .12, wind: 1, hit: 1.1, rest: 1, stop: 1.15, knock: 1.1 },
    snappy: { name: "SNAPPY", hips: .22, chest: .34, lag: .015, shift: .08, sink: .02, over: .2, wind: 1.35, hit: 1.25, rest: 1.35, stop: .8, knock: .9 },
    heavy:  { name: "HEAVY", hips: .5, chest: .62, lag: .07, shift: .2, sink: .13, over: .24, wind: .68, hit: 1.15, rest: .78, stop: 1.7, knock: 1.45 },
    flow:   { name: "FLOWING", hips: .55, chest: .75, lag: .09, shift: .12, sink: .06, over: .1, wind: .95, hit: .95, rest: 1.15, stop: .7, knock: 1 } };
  const LIM = { knee: 142 * DEG, elbow: 146 * DEG, wrist: 70 * DEG, ankleUp: 32 * DEG, ankleDown: 58 * DEG };   // (CDC's normal ranges: knee 142, elbow 150; a wrist about 70 to 80)
  const o = { on: true, style: "body", STYLES, WHO, LIM, bigArm: typeof location === "undefined" || !/[?&]oldbigarm(&|$)/.test(location.search) };   // (bigArm: her grown arm inside its limits, her other hand round the front to it; ?oldbigarm: as it was)

  o.setup = (THREE, api) => {                        // api: hinge(t, s, front, side) → the two bones' turns, the game's hmHinge
    const V3 = THREE.Vector3, Q4 = THREE.Quaternion, UP = new V3(0, 1, 0), DOWN = new V3(0, -1, 0), X1 = new V3(1, 0, 0), Z1 = new V3(0, 0, 1), SD = ["L", "R"];
    const rv = q => { const s = q.w < 0 ? -1 : 1, v = new V3(q.x * s, q.y * s, q.z * s), l = v.length(); return l < 1e-7 ? v.set(0, 0, 0) : v.multiplyScalar(2 * Math.atan2(l, q.w * s) / l); };   // (a turn as axis x angle, the short way)
    const qv = v => { const l = v.length(); return l < 1e-7 ? new Q4() : new Q4().setFromAxisAngle(v.clone().divideScalar(l), l); };
    const about = (ax, a) => new Q4().setFromAxisAngle(ax, a);

    // the shape of her, for clipping: a capsule round each bone, measured once off the model's own skin (the 60th percentile of how far the skin is from the bone)
    const SEG = { hips: "spine", spine: "chest", chest: "head", head: null, forearmL: "handL", forearmR: "handR", handL: null, handR: null, thighL: "shinL", thighR: "shinR", shinL: "footL", shinR: "footR", footL: null, footR: null };
    function shape(M) {
      const pts = {}, C = {}; M.hold.traverse(m => { if (!m.isSkinnedMesh) return; const g = m.geometry, P = g.attributes.position, I = g.attributes.skinIndex, W = g.attributes.skinWeight; if (!P || !I || !W) return;
        for (let v = 0, st = Math.max(1, Math.floor(P.count / 4000)); v < P.count; v += st) { let bj = 0, bw = 0; for (let j = 0; j < 4; j++) { const w = W.getComponent(v, j); if (w > bw) { bw = w; bj = I.getComponent(v, j); } }
          const b = bw >= .6 && m.skeleton.bones[bj]; if (!b || !(b.name in SEG)) continue; (pts[b.name] || (pts[b.name] = [])).push(new V3().fromBufferAttribute(P, v).applyMatrix4(m.bindMatrix).applyMatrix4(m.skeleton.boneInverses[bj])); } });
      const k = M.hk ?? M.hold.scale.y;
      for (const n in SEG) { const p = pts[n]; if (!p || p.length < 6) continue; const e = SEG[n] ? M.B[SEG[n]].position : null; let a = new V3(), b = e ? e.clone() : null;
        if (!b || b.length() < 1e-4) { a = p.reduce((s, q) => s.add(q), new V3()).divideScalar(p.length); b = a.clone(); }
        const d = b.clone().sub(a), L = d.lengthSq(), ds = p.map(q => q.distanceTo(a.clone().addScaledVector(d, L ? clamp(q.clone().sub(a).dot(d) / L, 0, 1) : 0))).sort((x, y) => x - y);
        const inv = M.rest.get(M.B[n]).q.clone();                                       // (the bone's own frame to her body's, at rest: so a capsule turns with how far the bone has turned)
        C[n] = { a: a.applyQuaternion(inv).multiplyScalar(k), b: b.applyQuaternion(inv).multiplyScalar(k), r: ds[Math.floor(ds.length * .6)] * k }; }
      return C;
    }
    const _d1 = new V3(), _d2 = new V3(), _r = new V3(), _pa = new V3(), _pb = new V3();
    function near(p1, q1, p2, q2, out) {               // the closest points of two segments: [the distance, how far along the first]; out: from the second to the first
      const d1 = _d1.subVectors(q1, p1), d2 = _d2.subVectors(q2, p2), r = _r.subVectors(p1, p2), a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), c = d1.dot(r); let s, t;
      if (a < 1e-9) { s = 0; t = e < 1e-9 ? 0 : clamp(f / e, 0, 1); } else if (e < 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
      else { const b = d1.dot(d2), den = a * e - b * b; s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); } }
      _pa.copy(p1).addScaledVector(d1, s); _pb.copy(p2).addScaledVector(d2, t); if (out) out.subVectors(_pa, _pb); return [_pa.distanceTo(_pb), s];
    }

    // 1 no pops: x, v the difference still to die away (axis x angle, or a place), halved every hl seconds with its speed carried (Holden's spring damper)
    const decay = (x, v, hl, dt) => { const y = 1.3863 / Math.max(hl, 1e-4), e = Math.exp(-y * dt), jx = v.x + x.x * y, jy = v.y + x.y * y, jz = v.z + x.z * y;
      x.set(e * (x.x + jx * dt), e * (x.y + jy * dt), e * (x.z + jz * dt)); v.set(e * (v.x - jx * y * dt), e * (v.y - jy * y * dt), e * (v.z - jz * y * dt)); };
    function calm(st, n, q, dt, lim, hl) {             // q: this frame's turn for part n. Further from last frame's than its speed explains (past lim, radians a 60th): the rest is taken up and let go of
      const c = st.calm[n] || (st.calm[n] = { x: new V3(), v: new V3(), q: null, w: new V3() });
      if (dt > 0) {
        if (c.q) { const w = rv(q.clone().multiply(c.q.clone().invert())), j = w.clone().sub(c.w.clone().multiplyScalar(dt * 60)), k = dt * 60;
          if (!c.go && j.length() > lim * k && w.length() > lim * k) { const out = c.o, want = qv(c.w.clone().multiplyScalar(k * .7)).multiply(out); c.x.copy(rv(want.multiply(q.clone().invert()))); c.v.set(0, 0, 0); c.go = true; } else { c.w.copy(w).divideScalar(k); c.go = false; } }   // (go: the frame after, its new speed's taken as it comes, or a fast swing would be held back every frame)
        if (c.x.lengthSq() > 1e-8) decay(c.x, c.v, hl, dt); else c.x.set(0, 0, 0);
        c.q = q.clone();
      }
      const r = c.x.lengthSq() > 1e-8 ? qv(c.x).multiply(q) : q.clone(); c.o = r.clone(); return r;
    }

    // her grown arm (Camila, sizes 2 to 4; Starky, 2026-12-22: "camila's bigger arms break in weird places"). Coming out of a rest, a spin or a wind-up it folded flat, its wrist
    // bent right back (up to 176 degrees) or wrung round, and it crossed to the other side of her in one frame. Now: a shoulder that doesn't go through her, an elbow no further
    // than its cuff lets it, a wrist inside BIG's limits (the forearm takes some of the turn), clear of her body and legs, off the ground, and never there in a jump
    const BIG = { fold: [132, 124, 116], bend: 42 * DEG, twist: 48 * DEG, roll: 28 * DEG, quick: 72 * DEG, slow: 26 * DEG }, IQ = new Q4();
    const two = (S, l1, l2, T, pole, fold) => {        // its two lengths to T, the elbow out toward pole, folded no further than fold
      const u = T.clone().sub(S), mn = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(fold)), d = clamp(u.length(), mn, l1 + l2 - .002); if (u.lengthSq() < 1e-8) u.copy(DOWN); u.normalize();
      const v = pole.clone().sub(S); v.addScaledVector(u, -v.dot(u)); if (v.lengthSq() < 1e-6) v.copy(X1).negate().addScaledVector(u, u.x); v.normalize();
      const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1); return [S.clone().addScaledVector(u, l1 * c).addScaledVector(v, l1 * Math.sqrt(1 - c * c)), S.clone().addScaledVector(u, d)]; };
    const turnOf = (q, ax) => { const v = q.x * ax.x + q.y * ax.y + q.z * ax.z; return 2 * Math.atan2(v, q.w); }, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    const capTo = (from, to, lim) => { const an = from.angleTo(to); return an > lim ? from.clone().slerp(to, lim / an) : to; };
    function grown(p, r, e, st, D, at, a, body, GIVE, atk, into, flip) {
      const M = e.M, dt = e.dt, G = r.giant, s = a.s, sd = a.i ? 1 : -1, hs = G.hmHs || 1, l1 = a.la, l2 = a.lf, S = a.S, fold = BIG.fold[clamp((M.lv || 1) - 1, 0, 2)] * DEG, K = st.bg || (st.bg = { c: new V3(), tw: 0, q: {} }), hang = M.hang["hand" + s];
      const C = M.mvC, rf = a.rf / .92, rb = M.gi.br * hs, ballAt = (W, q) => M.gi.bc.clone().multiplyScalar(hs).applyQuaternion(q.clone().multiply(hang)).add(W);
      let t = DOWN.clone().applyQuaternion(D["upperarm" + s]), v = DOWN.clone().applyQuaternion(D["forearm" + s]), qH = D["hand" + s].clone();
      const gd = atk ? 0 : st.guard || 0; if (gd > .001) { t.lerp(new V3(.66, -.42, sd * .62).normalize(), gd).normalize(); v.lerp(new V3(.42, .9, -sd * .28).normalize(), gd).normalize(); }   // (blocking: the big forearm up in front of her, a shield; it had gone over her head and behind it)
      { const ci = D.chest.clone().invert(), c = t.clone().applyQuaternion(ci), z = c.z * -sd, mx = c.x < 0 ? .12 : .12 + .4 * c.x; if (z > mx) { c.z = -sd * (mx + (z - mx) * .15); t = c.normalize().applyQuaternion(D.chest); } }   // (the shoulder: across her chest only so far, and hardly at all behind her back)
      let E = S.clone().addScaledVector(t, l1), W = E.clone().addScaledVector(v, l2); [E, W] = two(S, l1, l2, W, E, fold);
      // clear of her: the forearm and the fist out of her trunk, head and legs, out to her side
      const legs = SD.map(k => C["shin" + k] && { a: C["shin" + k].a.clone().applyQuaternion(D["shin" + k]).add(at["shin" + k]), b: C["shin" + k].b.clone().applyQuaternion(D["shin" + k]).add(at["shin" + k]), r: C["shin" + k].r }).filter(Boolean), all = body.concat(legs), n = new V3(), tot = new V3();
      for (let q = 0; q < 8; q++) { const Wq = W.clone().add(tot), ps = new V3(), bl = ballAt(Wq, qH); let c = 0;
        all.forEach((b, j) => { const gv = GIVE[j] ?? .95, one = (A0, B0, rr, k) => { const m = (b.r + rr) * gv, [d] = near(A0, B0, b.a, b.b, n); if (d >= m) return; c += m - d; n.z += sd * m * .35; if (n.z * sd < 0) n.z *= -.3; ps.addScaledVector(n.normalize(), (m - d) * k); };
          one(E.clone().lerp(Wq, .3), Wq, rf, .9); one(bl, bl, rb, .9); });
        if (c < .004) break; tot.addScaledVector(ps, .8); if (tot.length() > .8) tot.setLength(.8); }
      if (dt > 0) K.c.lerp(tot, 1 - Math.exp(-dt / (tot.length() > K.c.length() ? .02 : .09)));
      if (K.c.lengthSq() > 1e-6) [E, W] = two(S, l1, l2, W.add(K.c), E.addScaledVector(K.c, .5), fold);
      const set = () => { t = E.clone().sub(S).normalize(); v = W.clone().sub(E).normalize(); const f = X1.clone().applyQuaternion(D["forearm" + s]); f.addScaledVector(t, -f.dot(t)); return api.hinge(t, v, f.lengthSq() > 1e-6 ? f.normalize() : X1.clone(), 1); };
      let [qU, qF] = set();
      // the wrist: the hand's turn off the forearm, as a bend and a twist
      const rel = qF.clone().invert().multiply(qH), hd = DOWN.clone().applyQuaternion(rel), sw = new Q4().setFromUnitVectors(DOWN, hd.dot(DOWN) < -.999 ? new V3(.05, .998, 0).normalize() : hd), raw = wrap(turnOf(sw.clone().invert().multiply(rel), DOWN));
      let tw = K.tw + wrap(raw - K.tw); if (Math.abs(tw) > Math.PI * 1.25 || Math.abs(raw) < 1.2) tw = raw; if (dt > 0) K.tw = tw;   // (the same way round as the frame before, so it never flips over from one end to the other)
      const roll = clamp(tw * .45, -BIG.roll, BIG.roll); qF.multiply(about(DOWN, roll)); tw = clamp(tw - roll, -BIG.twist, BIG.twist);
      const an = DOWN.angleTo(hd), sw2 = an > BIG.bend ? IQ.clone().slerp(sw, BIG.bend / an) : sw; sw2.premultiply(about(DOWN, -roll)).multiply(about(DOWN, roll)); qH = qF.clone().multiply(sw2).multiply(about(DOWN, tw));
      if (gd > .001) qH.slerp(qF.clone(), gd);
      // never there in a jump: what's left of the way is made up over the next few frames, a blow landing quicker than the rest
      const hl = into ? .014 : .05, lim = into ? 50 * DEG : 16 * DEG, cap = into ? BIG.quick : BIG.slow, Q = K.q; [["u", qU], ["f", qF], ["h", qH]].forEach(([k, q]) => { let c = calm(st, "big" + k, q, dt, lim, hl); if (Q[k] && dt > 0) { c = capTo(Q[k], c, cap * dt * 60); st.calm["big" + k].o = c.clone(); } if (dt > 0) Q[k] = c.clone(); if (k === "u") qU = c; else if (k === "f") qF = c; else qH = c; });
      const unbend = () => { const fd = DOWN.clone().applyQuaternion(qF), h0 = DOWN.clone().applyQuaternion(qH), al = fd.angleTo(h0), mx = 58 * DEG; if (al > mx) qH.premultiply(new Q4().setFromUnitVectors(h0, h0.clone().applyAxisAngle(h0.clone().cross(fd).normalize(), al - mx))); };
      { const rl = qF.clone().invert().multiply(qH), h1 = DOWN.clone().applyQuaternion(rl), s1 = new Q4().setFromUnitVectors(DOWN, h1), w1 = wrap(turnOf(s1.clone().invert().multiply(rl), DOWN)), mx = BIG.twist + 12 * DEG; if (Math.abs(w1) > mx) qH = qF.clone().multiply(s1).multiply(about(DOWN, K.tw < 0 ? -mx : mx)); }
      unbend(); E = S.clone().addScaledVector(DOWN.clone().applyQuaternion(qU), l1); W = E.clone().addScaledVector(DOWN.clone().applyQuaternion(qF), l2);
      if (!flip && G.hmFy !== undefined) for (let q = 0; q < 4; q++) { const lo = Math.min(ballAt(W, qH).y - rb, W.y - rf * .9, E.y - rf), dd = G.hmFy + .004 - lo; if (dd <= .002) break; const v0 = DOWN.clone().applyQuaternion(qF), out = Math.max(0, .3 - (W.z - S.z) * sd) * Math.min(1, dd * 4);
        [E, W] = two(S, l1, l2, W.clone().add(new V3(0, dd, sd * out)), E.clone().add(new V3(-.1, 0, sd * .15)), fold); const v1 = W.clone().sub(E).normalize(), dq = new Q4().setFromUnitVectors(v0, v1); qF.premultiply(dq); qH.premultiply(dq); unbend(); }   // (never in the ground: the hand comes up with the forearm, out to her side)
      { const t1 = E.clone().sub(S).normalize(), v1 = W.clone().sub(E).normalize(), f = X1.clone().applyQuaternion(qF); f.addScaledVector(t1, -f.dot(t1)); const [u1, f1] = api.hinge(t1, v1, f.lengthSq() > 1e-6 ? f.normalize() : X1.clone(), 1), rw = wrap(turnOf(f1.clone().invert().multiply(qF), DOWN)), mx = 48 * DEG; qU = u1; if (Math.abs(rw) > mx) { const x = about(v1, -(rw - Math.sign(rw) * mx)); qF.premultiply(x); qH.premultiply(x); }
        if (Q.u1 && dt > 0) { const lm = 80 * DEG * dt * 60, u0 = DOWN.clone().applyQuaternion(Q.u1), f0 = DOWN.clone().applyQuaternion(Q.f1); if (u0.angleTo(t1) > lm || f0.angleTo(v1) > lm) { qU = capTo(Q.u1, qU, lm); qF = capTo(Q.f1, qF, lm); qH = capTo(Q.h1, qH, lm); E = S.clone().addScaledVector(DOWN.clone().applyQuaternion(qU), l1); W = E.clone().addScaledVector(DOWN.clone().applyQuaternion(qF), l2); } } }   // (the upper arm's roll goes by the elbow, so nothing wrings between them)
      if (dt > 0) { Q.u = Q.u1 = qU.clone(); Q.f = Q.f1 = qF.clone(); Q.h = Q.h1 = qH.clone(); }
      D["upperarm" + s] = qU; D["forearm" + s] = qF; D["hand" + s] = qH; a.E = E; a.W = W; a.ball = ballAt(W, qH); a.rh = rb; a.ru = rf * .62; a.rf = rf;
    }
    // her other hand, reaching over to hold the big arm (Starky, 2026-12-22: "her right arm clips when reaching over to the left arm still"): only where it can get there
    // round the front of her, elbow, forearm and hand all clear of her chest and of the big arm; where it can't, it lets go and is held out at her side, against the weight
    function other(p, st, D, at, h, a, body, GIVE, atk, dt) {
      const K = st.arm[h.i], sd = h.i ? 1 : -1, S = h.S, l1 = h.la, l2 = h.lf, n = new V3(), cq = D.chest, ax = q => q.clone().applyQuaternion(cq), fold = LIM.elbow, U = a.E.clone().sub(a.S), F = a.W.clone().sub(a.E);
      const bigs = [{ a: a.S.clone().addScaledVector(U, .3), b: a.E, r: a.ru }, { a: a.E, b: a.W, r: a.rf }, { a: a.ball, b: a.ball, r: a.rh }];
      const bad = (E, W) => { let c = 0; const e1 = E.clone().lerp(W, .1); body.forEach((b, j) => { const m = (b.r + h.rf) * Math.min(1, GIVE[j] + .13); c += Math.max(0, m - near(e1, W, b.a, b.b, null)[0]) + .8 * Math.max(0, (b.r + h.rh) * GIVE[j] - near(W, W, b.a, b.b, null)[0]); }); bigs.forEach(b => { c += Math.max(0, (b.r + h.rf) * .9 - near(e1, E.clone().lerp(W, .8), b.a, b.b, null)[0]) + Math.max(0, b.r + h.rh * .55 - near(W, W, b.a, b.b, null)[0]); }); return c; };
      let best = null, bc = 1e9; const fwd = ax(X1), pole0 = S.clone().add(ax(new V3(-.2, -.7, sd * .75)));
      for (const [k, o0, d0, rr] of [[.45, a.S, U, a.ru], [.7, a.S, U, a.ru], [.95, a.S, U, a.rf], [.3, a.E, F, a.rf]]) { const c = o0.clone().addScaledVector(d0, k), dn = d0.clone().normalize();
        for (const w of [ax(new V3(.4, .2, sd)), ax(new V3(1, 0, sd * .5)), ax(new V3(.5, 1, sd * .3)), ax(new V3(1, .6, 0))]) { w.addScaledVector(dn, -w.dot(dn)); if (w.lengthSq() < 1e-4) continue; const T = c.clone().addScaledVector(w.normalize(), rr + h.rh * .75), far = Math.max(0, T.distanceTo(S) - (l1 + l2) * .97), cross = Math.max(0, .1 - T.clone().sub(S).dot(fwd)); if (far > .03) continue;
          for (let q = -2; q <= 2; q++) { const u = T.clone().sub(S).normalize(), pl = pole0.clone().sub(S).applyAxisAngle(u, q * .45).add(S), [E, W] = two(S, l1, l2, T, pl, fold), c1 = bad(E, W) * 6 + far * 4 + cross + Math.abs(q) * .03 + (K.gT ? K.gT.distanceTo(T) * .5 : 0); if (c1 < bc) { bc = c1; best = [T, pl]; } } } }
      const ok = best && bc < (K.hold ? .5 : .3); if (dt > 0) { K.hold = !!ok; st.gw = clamp((st.gw || 0) + (ok ? dt / .12 : -dt / .1), 0, 1); }
      if (ok) { if (!K.gT) { K.gT = best[0].clone(); K.gP = best[1].clone(); } else if (dt > 0) { const k = 1 - Math.exp(-dt / .035); K.gT.lerp(best[0], k); K.gP.lerp(best[1], k); } } else if (!(st.gw > 0)) K.gT = null;
      const rn = atk ? 0 : st.run || 0, sg = Math.sin(p.gaitPh || 0) * rn, pull = clamp(ax(X1).dot(a.W.clone().sub(a.S)) / (a.la + a.lf), -1, 1), Tf = S.clone().add(ax(new V3(l1 * ((.75 - pull * .55) * (1 - rn * .55) + sg * .55), -l1 * (1.0 - .25 * Math.abs(pull) + .25 * rn), sd * l1 * (.72 - .12 * rn)))), Pf = S.clone().add(ax(new V3(-.8, -.45, sd * .7)));   // (let go: held out to her side, drawn back as the big fist goes out and forward as it's drawn back; running, it swings with her stride)
      const w = K.gT ? ss(0, 1, st.gw) : 0, T = Tf.clone(), P = Pf.clone(); if (w > 0) { T.lerp(K.gT, w).addScaledVector(fwd, .26 * Math.sin(Math.PI * w)); P.lerp(K.gP, w); }
      const [E, W] = two(S, l1, l2, T, P, fold), t = E.clone().sub(S).normalize(), v = W.clone().sub(E).normalize(), [qU, qF] = api.hinge(t, v, v.clone().addScaledVector(t, -v.dot(t)).normalize(), 1);
      D["upperarm" + h.s] = calm(st, "oth1", qU, dt, 14 * DEG, .04); D["forearm" + h.s] = calm(st, "oth2", qF, dt, 14 * DEG, .04); D["hand" + h.s] = D["forearm" + h.s].clone(); h.E = S.clone().addScaledVector(DOWN.clone().applyQuaternion(D["upperarm" + h.s]), l1); h.W = h.E.clone().addScaledVector(DOWN.clone().applyQuaternion(D["forearm" + h.s]), l2);
    }

    const fresh = () => ({ calm: {}, foot: [{}, {}], arm: [{ sw: 0, c: new V3() }, { sw: 0, c: new V3() }], dip: 0, dipV: 0, fall: 0, g: true, hy: null, bent: 0, hY: 0, cY: 0, cV: 0, dY: 0, sink: 0, run: 0, lead: 1, yaw: null, yv: 0, part: 0, t: 0 });
    o.hitAt = S => S && S.hits && S.hits[0] ? S.hits[0].t0 : null;
    o.rate = (p, S) => { const T = STYLES[o.style], h = o.hitAt(S); if (!o.on || !T || h === null || !S.dur) return 1; const a = p.atkT, e = S.hits[S.hits.length - 1].t1 ?? h + .08; const last = p.chain && p.chain.list.length > 2 && p.atkIdx === p.chain.list.length - 1;
      const k = !o.ideas.rhythm || !p.chain || p.chain.list.length < 3 ? 1 : last && S.flowAll ? (a < h - .1 ? 1.1 : a < h - .03 ? .7 : a < e ? 1.1 : .9) : last ? (a < h - .1 ? .9 : a < h - .03 ? .42 : a < e ? 1.15 : .8) : a < h - .03 ? 1.15 : a < e ? 1 : 1.3;   // (COMBO RHYTHM: two quick ones, then the third held at the top a moment before it falls. The new attacks, flowAll, have that hold in their own keys)
      return k * (a < h - .03 ? T.wind : a < e ? T.hit : T.rest); };   // (how fast the blow's clock runs now)
    // the eight combat ideas: on everywhere since 2026-12-22 (Starky). ?noideas turns them off, ?noideas=tells,idle only those; the test room has a button for each
    o.IDEAS = { rhythm: "COMBO RHYTHM", pause: "HIT PAUSE", direct: "HIT DIRECTION", counter: "COUNTERWEIGHT", follow: "FOLLOW-THROUGH", tells: "CLEAR TELLS", runin: "RUN-IN", idle: "FIGHT IDLE" };
    const no = typeof location === "undefined" ? null : /[?&]noideas(?:=([^&]*))?(?:&|$)/.exec(location.search); o.ideas = {}; for (const k in o.IDEAS) o.ideas[k] = !no || (!!no[1] && !no[1].split(",").includes(k));
    const keyAt = (K, t) => { if (!K || !K.length) return 0; let q = K[0]; for (const k of K) { if (k[0] >= t) return k[0] === q[0] ? k[1] : q[1] + (k[1] - q[1]) * Math.max(0, (t - q[0]) / (k[0] - q[0])); q = k; } return q[1]; };
    const strikeSide = (p, r, S, t) => {               // which arm throws the blow that's on, 0 her left, 1 her right: the one its keys move the most into the hit (F is always the hand with the weapon)
      const own = (r.spec.move && r.spec.move.anims || {})[p.atkKind], K = own ? { ...S.keys, ...own } : S.keys || {}, h = S.hits.filter(q => q.t0 - .08 <= t).pop() || S.hits[0], go = X => { let m = 0; for (let u = h.t0 - .08; u < h.t1; u += .02) m += Math.abs(keyAt(K["arm" + X], u + .02) - keyAt(K["arm" + X], u)) + Math.abs(keyAt(K["elb" + X], u + .02) - keyAt(K["elb" + X], u)); return m; };
      const f = r.spec.outfit.prop && r.spec.outfit.prop.side === "left" ? 0 : 1; return go("F") >= go("B") ? f : 1 - f; };
    o.swing = (p, r, S) => {                           // how far round the blow that's on is swung, by her own twist through it, radians about the up axis (none for one straight down)
      const own = (r.spec.move && r.spec.move.anims || {})[p.atkKind], K = own ? { ...S.keys, ...own } : S.keys || {}, h = S.hits && S.hits.filter(q => q.t0 - .08 <= p.atkT).pop() || S.hits && S.hits[0]; if (!h) return 0;
      const pr = r.spec.outfit.prop, far = !!pr && pr.kind !== "none" && pr.side !== "near" && (pr.side === "left") === (p.face > 0), t = u => keyAt(K.twist, u) + keyAt(K.twistU, u); return (t(h.t1) - t(Math.max(0, h.t0 - .08))) * (far ? -1 : 1); };
    o.styleNow = () => o.on ? STYLES[o.style] || STYLES.game : STYLES.game;
    o.reset = p => { if (p) p.mv = null; };

    // e: { M, W, H, dt, S (the strike's own data, or null), floorAt(x) her ground's height off her own feet at a world x, or null; big: which arm is her grown one, or -1 }
    o.pose = (p, r, e) => {
      const { M, W, H, dt } = e, B = M.B; if (!o.on || p.climb || p.sit || p.swim || p.dive || p.zip || p.crawl || p.ledge || p.dead || p.perch || p.ball || p.floatB || p.eat > 0 || p.heaveK > 0 || p.consSit || p.chair || p.tcPose) { p.mv = null; return; }
      const st = p.mv || (p.mv = fresh()), P = WHO[r.id] || WHO.rose, sty = STYLES[o.style] || STYLES.game, atk = p.atkT >= 0 && !!p.atkKind, g = !!p.onGround, sp = Math.abs(p.vx || 0), run = g ? clamp(p.gaitAmt || 0, 0, 1) * ss(20, 90, sp) : 0;
      st.t += dt; if (!M.mvC) { M.mvC = shape(M); M.mvR = n => M.rest.get(B[n]); }
      const C = M.mvC, R = M.mvR, turn = (n, h) => W.get(B[n]).clone().multiply((h ? M.hang[n] : R(n).q).clone().invert());
      const Bm = r.body.matrixWorld, Bi = new THREE.Matrix4().copy(Bm).invert(), yaw = r.yaw ? r.yaw.rotation.y : 0, big = e.big, flip = Math.abs(p.rot || 0) > .3 || Math.abs((p.out || {}).flip || 0) > .3 || Math.abs((p.out || {}).wheel || 0) > .3;
      // the pose as it came: turns from rest, and where her ankles are
      const D = {}; ["hips", "spine", "chest", "head"].forEach(n => { D[n] = turn(n); }); SD.forEach(s => { D["upperarm" + s] = turn("upperarm" + s, 1); D["forearm" + s] = turn("forearm" + s, 1); D["hand" + s] = turn("hand" + s, 1); D["thigh" + s] = turn("thigh" + s); D["shin" + s] = turn("shin" + s); D["foot" + s] = turn("foot" + s); });
      const L1 = M.l1, L2 = M.l2, reach = L1 + L2 - .004, hip0 = i => M.thighOff[i].clone().applyQuaternion(D.hips).add(H);
      const leg = SD.map((s, i) => { const h = hip0(i), k = h.clone().addScaledVector(DOWN.clone().applyQuaternion(D["thigh" + s]), L1), a = k.clone().addScaledVector(DOWN.clone().applyQuaternion(D["shin" + s]), L2), u = a.clone().sub(h).normalize(), v = k.clone().sub(h), cap = X1.clone().applyQuaternion(D["thigh" + s]); v.addScaledVector(u, -v.dot(u)); const kk = v.length() / L1; v.normalize().lerp(cap.addScaledVector(u, -cap.dot(u)).normalize(), 1 - ss(.05, .25, kk)); return { a, v: v.normalize(), low: r.feet[i].position.y }; });

      const wr0 = SD.map((s, i) => { const c = R("chest").p.clone().sub(R("spine").p).applyQuaternion(D.spine).add(R("spine").p.clone().sub(R("hips").p).applyQuaternion(D.hips)).add(R("upperarm" + s).p.clone().sub(R("chest").p).applyQuaternion(D.chest)); return c.addScaledVector(DOWN.clone().applyQuaternion(D["upperarm" + s]), R("forearm" + s).p.distanceTo(R("upperarm" + s).p)).addScaledVector(DOWN.clone().applyQuaternion(D["forearm" + s]), R("hand" + s).p.distanceTo(R("forearm" + s).p)); }), hq0 = D["handL"].clone(), hq1 = D["handR"].clone();   // (her wrists as the pose has them: two hands on a hilt have to stay as far apart as this)

      // 1 (the trunk calmer than the arms; nothing taken off a blow on its way to landing)
      const h0 = atk ? o.hitAt(e.S) : null, into = atk && h0 !== null && p.atkT < h0 + .05;
      ["hips", "spine", "chest", "head"].forEach(n => { D[n] = calm(st, n, D[n], dt, 9 * DEG, into ? .02 : .05); });
      SD.forEach((s, i) => { if (i === big) return; ["upperarm", "forearm", "hand"].forEach(n => { D[n + s] = calm(st, n + s, D[n + s], dt, (into ? 48 : 20) * DEG, into ? .012 : .045); }); });

      // 4 landings: the fall's speed goes into the hips, which sink and come back up; the chest folds after them, the head after that
      if (dt > 0) { if (!g) st.fall = Math.max(0, p.vy || 0); if (g && !st.g && st.fall > 150) { st.dipV += st.fall / 40 * P.landK; st.fall = 0; } st.landT = g && !st.g ? 0 : (st.landT ?? 9) + dt; st.g = g;
        for (let n = Math.ceil(dt * 120), h = dt / n; n > 0; n--) { st.dipV += (-P.landW * P.landW * st.dip - 2 * P.landZ * P.landW * st.dipV) * h; st.dip = clamp(st.dip + st.dipV * h, -.03, P.landMax); }
        st.fold = lerp(st.fold || 0, st.dip, 1 - Math.exp(-dt * 16)); st.nod = lerp(st.nod || 0, st.fold, 1 - Math.exp(-dt * 12)); }
      if (g) { D.spine.premultiply(about(Z1, -st.fold * .7)); D.chest.premultiply(about(Z1, -st.fold * 1.3)); D.head.premultiply(about(Z1, -st.nod * 1.1 + st.fold * .45)); }

      if (dt > 0) { if (st.hIn !== undefined && Math.abs(H.y - st.hIn) > .06 * dt * 60) st.hOff = (st.hOff || 0) + st.hIn - H.y; st.hIn = H.y; st.hOff = (st.hOff || 0) * Math.exp(-dt / .05); } H.y += clamp(st.hOff || 0, -.3, .3);   // (the pose's hips dropping or rising all at once: taken over a few frames)
      // 3 running: the hips lowest as a foot takes the weight, highest between steps; turned with the front leg, dropped on the lifted side; the chest against them, the head still
      if (dt > 0) st.run += (run - st.run) * (1 - Math.exp(-dt / .07));
      const rn = st.run, dx = leg[1].a.x - leg[0].a.x, dl = clamp(leg[1].a.y, 0, .5) - clamp(leg[0].a.y, 0, .5);
      if (st.hy === null || !g) st.hy = H.y; else if (dt > 0) st.hy += (H.y - st.hy) * (1 - Math.exp(-dt / .16));
      if (rn > .001) { const ph = ((p.gaitPh || 0) / Math.PI) % 1; H.y = lerp(H.y, st.hy - P.bounce * Math.cos(2 * Math.PI * (ph - .86)), rn);
        const tw = clamp(dx * P.twist, -.26, .26) * rn, dr = clamp(dl * P.drop * 2, -.12, .12) * rn;
        D.hips.premultiply(about(UP, tw)).premultiply(about(X1, dr)); D.spine.premultiply(about(X1, -dr * .3)); D.chest.premultiply(about(UP, -tw * P.counter)).premultiply(about(X1, -dr * .6)); }
      if (g && rn < .5 && !atk) { const b = (1 - rn * 2) * P.sway; H.x += Math.sin(st.t * 1.15) * b; H.z += Math.sin(st.t * .74) * b; }   // (standing, her weight never quite still, over feet that are)
      if (dt > 0) { const dy = st.yaw === null ? 0 : Math.atan2(Math.sin(yaw - st.yaw), Math.cos(yaw - st.yaw)); st.yaw = yaw; st.yv += (clamp(dy / dt, -14, 14) - st.yv) * (1 - Math.exp(-dt / .05)); }
      if (Math.abs(st.yv) > .2) { D.head.premultiply(about(UP, st.yv * .018)); D.chest.premultiply(about(UP, st.yv * .010)); D.hips.premultiply(about(UP, -st.yv * .012)); }   // (turning round: the head looks first, the chest follows, the hips last)

      // 7 the body behind the blow: the hips turned after the arm that's reaching, the chest a beat later and past it, the weight over onto the front foot
      { const el = s => DOWN.clone().applyQuaternion(D["upperarm" + s]).add(DOWN.clone().applyQuaternion(D["forearm" + s])).x, on = atk && !flip && sty.chest ? 1 : 0;
        if (dt > 0) { const w = 1 - Math.exp(-dt / .05), tgt = on ? clamp((el("R") - el("L")) * .5, -1, 1) : 0; st.hv = (tgt - st.hY) / Math.max(dt, .008); st.hY += (tgt - st.hY) * (1 - Math.exp(-dt / .03));
          const k = 1 / Math.max(.02, sty.lag + .02); for (let n = Math.ceil(dt * 120), h = dt / n; n > 0; n--) { const z = 1 - Math.min(.55, sty.over * 1.8); st.cV += (k * k * 1.6 * (st.hY - st.cY) - 2 * z * k * 1.26 * st.cV) * h; st.cY += st.cV * h; }
          const land = on && h0 !== null ? ss(h0 - .1, h0, p.atkT) * (1 - ss(h0 + .08, h0 + .3, p.atkT)) : 0; st.sink += (land - st.sink) * (1 - Math.exp(-dt / .035)); st.amt = (st.amt || 0) + (on - (st.amt || 0)) * w; }
        if (st.amt > .005) { const T = sty; D.hips.premultiply(about(UP, st.hY * T.hips)); D.spine.premultiply(about(UP, (st.hY * T.hips + st.cY * T.chest) * .5)); D.chest.premultiply(about(UP, st.cY * T.chest)); D.head.premultiply(about(UP, st.cY * T.chest * .25));
          if (g) { H.y -= st.sink * T.sink; H.x += st.sink * T.shift; D.spine.premultiply(about(Z1, -st.sink * T.sink * 1.1)); D.chest.premultiply(about(Z1, -st.sink * T.sink * 1.6)); } } }
      const nearSide = r.spec.outfit.prop && r.spec.outfit.prop.side === "left" ? 0 : 1, twoH = r.prop && r.prop.kind === "sword" && ((p.out || {}).grip || 0) > .2, I = o.ideas, arm = atk && h0 !== null && e.S && e.S.hits ? strikeSide(p, r, e.S, p.atkT) : st.hitArm ?? nearSide; if (dt > 0) st.hitArm = arm;
      const swingArm = (i, q) => { if (i === big) return; const s = SD[i]; ["upperarm", "forearm", "hand"].forEach(n => D[n + s].premultiply(q)); };
      // COUNTERWEIGHT: the arm that isn't striking goes the other way, forward as the blow's drawn back and thrown behind as it lands; the back foot digs in (below)
      { const at = atk && I.counter && h0 !== null && !flip ? p.atkT - h0 : null, tg = at === null ? 0 : at < -.02 ? -.45 : at < .16 ? 1 : 0; if (dt > 0) { st.cw = (st.cw || 0) + (tg - (st.cw || 0)) * (1 - Math.exp(-dt / (tg ? .035 : .1))); }
        if (Math.abs(st.cw) > .01) { if (!twoH) swingArm(1 - arm, about(Z1, -st.cw * .8)); D.spine.premultiply(about(Z1, st.cw < 0 ? -st.cw * .2 : 0)); } }
      // FOLLOW-THROUGH: the striking arm carried on the way it was going when it landed, up to 42 degrees more (a straight punch hardly; the two-handed blade carried round by her whole upper body instead, out past her side, so it's clear of her legs), and back
      { const S = e.S, h1 = S && S.hits && S.hits.length ? S.hits[S.hits.length - 1].t1 : null, on = atk && I.follow && h1 !== null && !flip, i = arm, kd = on ? S.hits[S.hits.length - 1].kind : "", cap = (twoH ? 7 : /^(jab|punch)$/.test(kd) ? 14 : 42) * DEG, c = st.calm["upperarm" + SD[twoH ? nearSide : i]];
        if (!on || (h0 !== null && p.atkT < h0 - .03)) st.fw = null; else if (p.atkT <= h1 + .02 && c && c.w.length() > (st.fw ? st.fw.v.length() : .06)) st.fw = { v: c.w.clone(), i: twoH ? nearSide : i };
        if (st.fw && dt > 0) { const u = p.atkT - (h1 - .03), en = ss(0, .07, u) * (1 - ss(.12, .34, u)); st.fa = en * Math.min(cap, st.fw.v.length() * 3.2); st.fx = st.fw.v.clone().normalize(); st.fi = st.fw.i; } else if (dt > 0) st.fa = (st.fa || 0) * Math.exp(-dt / .05);
        if (st.fa > .01 && st.fx) { const q = about(st.fx, st.fa); swingArm(st.fi, q); D.chest.premultiply(about(st.fx, st.fa * .22)); }
        if (dt > 0) { const u = on && twoH ? p.atkT - (h1 - .03) : -1, w = u > 0 ? ss(0, .08, u) * (1 - ss(.14, .36, u)) : 0; if (u > 0 && !st.fyD) st.fyD = nearSide ? -1 : 1; if (u <= 0) st.fyD = 0; st.fy = w > 0 ? w * 32 * DEG * st.fyD : (st.fy || 0) * Math.exp(-dt / .05); }
        if (Math.abs(st.fy || 0) > .01) { const q = about(UP, st.fy); swingArm(0, q); swingArm(1, q); D.chest.premultiply(q); D.spine.premultiply(about(UP, st.fy * .5)); } }
      if (atk && p.atkKind === "run_slide" && g) H.y -= .15 * ss(.02, .1, p.atkT) * (1 - ss(.44, .62, p.atkT));   // (Rose's run-in: right down, her back knee on the sand)
      // FIGHT IDLE: Rose up on her toes, bouncing, ready to go; Camila down low behind her fists, swaying
      { const tg = e.fight && g && !atk && !flip && sp < 25 && !p.block && !p.crouch && p.hurtT <= 0 && I.idle ? 1 : 0; if (dt > 0) { st.fi8 = (st.fi8 || 0) + (tg - (st.fi8 || 0)) * (1 - Math.exp(-dt / (tg ? .16 : .06))); st.ft = (st.ft || 0) + dt; } const k = st.fi8 || 0;
        if (k > .005) { const light = r.id !== "camila", ph = st.ft * 2 * Math.PI * (light ? 1.9 : .75), b = Math.sin(ph);
          if (light) { const up = Math.abs(Math.sin(ph / 2)); H.y += k * (-.13 + .13 * up); H.x += k * .035 * Math.sin(ph / 2); D.spine.premultiply(about(Z1, -k * .1)); D.chest.premultiply(about(UP, k * .12 * Math.sin(ph / 2))); D.head.premultiply(about(Z1, k * .08)); st.toes = k * (.22 + .42 * up); }
          else { H.y -= k * (.2 + .025 * b); H.x += k * .05 * Math.sin(ph / 2); D.spine.premultiply(about(Z1, -k * .14)); D.chest.premultiply(about(Z1, -k * (.12 + .05 * b))).premultiply(about(X1, k * .1 * b)); D.head.premultiply(about(Z1, k * .16)); st.toes = 0; } } else st.toes = 0; }
      if (g) { const room = Math.max(0, H.y + M.thighOff[0].y - M.ankY - .56 * (M.l1 + M.l2)); H.y -= st.dip > 0 ? room * (1 - Math.exp(-st.dip / Math.max(room, .02))) : Math.max(-.03, st.dip); }   // (already down low, there's less further to go)

      // 2 feet. Each is on the ground (locked to a spot in the world) or on its way (the pose's own, taken up smoothly)
      if (dt > 0) { st.slow = lerp(st.slow || 0, g && !atk && sp < (st.sp || 0) - 60 * dt ? 1 : 0, 1 - Math.exp(-dt / .035)); st.sp = sp; }
      // turning round at speed: she's still sliding the old way with her body already the other. One foot goes down ahead of her and stays there while she comes to a stop over it; it's the one she then pushes off
      const skid = g && !flip && !atk && !p.tackle && !p.dodge && p.hurtT <= 0 && (p.vx || 0) * (p.face || 1) < -45; if (dt > 0) st.skT = skid ? .22 : Math.max(0, (st.skT || 0) - dt); if (!skid) st.brk = null;
      const stopping = st.slow > .5 && !skid, trav = !stopping && !skid && (run > .3 || (sp > 110 && !atk)), lead = atk ? 0 : clamp((p.vx || 0) * (p.face || 1) / 40 * .11, -.55, .55), mir = v => v.clone().applyMatrix4(Bm), inn = v => v.clone().applyMatrix4(Bi), tgt = [], pit = [0, 0], gnd = [0, 0]; H.y = Math.max(H.y, .3);
      const fmin = Math.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * Math.cos(LIM.knee)), fore = Math.sign((p.vx || 0) * (p.face || 1)) || 1;
      if (skid && st.brk === null) { const at = SD.map((s, i) => ((st.foot[i].lock ? inn(st.foot[i].lock).x : (st.foot[i].out || leg[i].a).x) - hip0(i).x) * fore + (st.foot[i].lock ? .12 : 0)); st.brk = at[0] > at[1] ? 0 : 1; }
      SD.forEach((s, i) => {
        const F = st.foot[i], L = leg[i], hp = hip0(i), pose = L.a.clone(), ank = M.ankY; let t = pose.clone(), fl = 0;
        if (e.floorAt && g) fl = e.floorAt(mir(pose).x) || 0;
        if (!skid) F.brk = false;
        const canLock = g && !flip && !p.tackle && !p.dodge && !(atk && sp > 330) && p.hurtT <= 0;
        if (!canLock) { F.lock = null; F.done = false; }
        else if (skid) { F.done = false; F.step = 0; F.yaw = yaw; const at = F.lock ? (inn(F.lock).x - hp.x) * fore : 0;
          if (F.lock && (at < -reach * .62 || (i === st.brk && !F.brk && at < .1))) { F.lock = null; F.new = true; }
          if (!F.lock && i === st.brk) { F.lock = mir(new V3(hp.x + Math.min(.62 * reach, .12 + sp * sp / 211200) * fore, ank + fl, pose.z)); F.new = true; F.st = 0; } if (i === st.brk) F.brk = true; }
        else if (trav) {                           // running: down when it's within reach ahead, held till it's as far behind as she can still touch
          const high = H.y - ank - fl + M.thighOff[i].y, rx = Math.sqrt(Math.max(.01, reach * reach * .995 - high * high));
          const ahead = (pose.x - hp.x) * fore; if (F.done && (L.low > .16 || F.rel > .11)) { F.done = false; F.new = true; }
          if (!F.lock && !F.done && L.low < .14 && ahead > 0 && ((ahead > rx && L.low < .03) || ahead < (F.ah ?? 9) - .01)) { F.lock = mir(new V3(hp.x + Math.min(ahead, rx) * fore, ank + fl, pose.z)); F.yaw = yaw; F.new = true; F.st = 0; }
          F.ah = ahead;
        } else {                                       // standing, or in a blow: held where it is; past a comfortable distance from where the pose wants it, a step
          F.done = false; const down = L.low < .07 || st.skT > 0 || ((st.landT < .25 || stopping) && !atk);
          if (!F.lock && down && !(F.step > 0)) { const w = mir(new V3((F.out || pose).x, ank + fl, (F.out || pose).z)); F.lock = w; F.yaw = yaw; F.new = true; }
          else if (F.lock && !down) F.lock = null;
          else if (F.lock) { const c = inn(F.lock), far = Math.hypot(c.x - pose.x - lead, c.z - pose.z), other = st.foot[1 - i], lim = atk ? .13 : .085 + Math.abs(lead) * .5 + (st.skT > 0 ? .3 : 0); if (st.skT > 0) F.yaw = yaw; if ((far > lim && (st.dip < .07 || sp > 60) && !(other.step > .3)) || (far > .8 && (st.dip < .07 || sp > 60)) || Math.abs(Math.atan2(Math.sin(yaw - F.yaw), Math.cos(yaw - F.yaw))) > .9) { F.lock = null; F.step = 1; F.hop = clamp(far * .32, .025, .1); } } }
        if (F.step > 0 && dt > 0) { F.step -= dt / (P.stepT * (atk ? .7 : 1)); if (F.step <= 0) F.step = 0; }
        if (!g && !flip && !atk && (p.vy || 0) > 0 && e.drop < 3.4) { const k = 1 - ss(.5, 3.4, e.drop); t.y = lerp(t.y, ank + (i ? 0 : .04), k); t.x = lerp(t.x, hp.x + (st.lead * (p.face || 1) * (i ? 1 : -1) > 0 ? .3 : -.28), k * .9); }   // (coming down: her legs reach for the ground, one a little before the other, the foot she stands with in front in front)
        if (F.lock) { t = inn(F.lock); if (st.cw > .01 && atk && (t.x - hp.x) < 0) t.x -= st.cw * .1; if (dt > 0) F.st = (F.st || 0) + dt;
          const c0 = hp.clone(); let ph = 0; const toe = .15;                        // (past her reach behind: up onto the ball of the foot, as far as an ankle and toes let it)
          if (trav && (t.x - hp.x) * fore < 0) { const ball = t.clone(); ball.x += toe * fore; ball.y -= ank; for (; ph < 1.05; ph += .05) { const q = t.clone().sub(ball).applyAxisAngle(Z1, -ph * fore).add(ball); if (q.distanceTo(c0) <= reach * .985) { t = q; break; } } if (ph >= 1.05) { F.lock = null; F.done = true; F.rel = 0; ph = 0; F.new = true; } }
          if (trav && F.lock && (t.x - hp.x) * fore > reach) { F.lock = null; t = pose.clone(); F.new = true; }
          pit[i] = -ph * fore; gnd[i] = F.lock ? 1 : 0; }
        if (F.done && trav) { F.rel += dt; t.set(Math.min(pose.x * fore, hp.x * fore - .42 - F.rel * 1.2) * fore, Math.max(pose.y, ank + .05 + Math.min(.13, F.rel * 1.6)), pose.z); }   // (just off the ground: on up and back behind her till the pose's own swing has caught up, never forward along the ground)
        if (!F.lock && g) { t.y = Math.max(t.y + fl, ank + fl); if (skid) { t.x = hp.x - fore * .16; t.y = ank + fl + .13; } else if (!trav && !atk) { t.x += lead; if (F.step > 0 || st.landT < .4 || stopping) t.y = ank + fl; } } if (F.step > 0) t.y += Math.sin(Math.PI * F.step) * F.hop;   // (slowing down or shuffling: she steps to where her weight will be, not where it is)
        { const mn = fmin * 1.04, dv = t.clone().sub(hp), dh = Math.hypot(dv.x, dv.z), need = Math.sqrt(Math.max(0, mn * mn - dv.y * dv.y)); if (dh < need) t.x = hp.x + (F.sg = Math.abs(dv.x) > .07 ? Math.sign(dv.x) : F.sg || 1) * Math.sqrt(Math.max(0, need * need - dv.z * dv.z)); }   // (right under her with the hips low: out a little, not a knee folded past its limit)
        // the switch between the two, and any other jump of the foot, taken up smoothly
        F.x = F.x || new V3(); F.v = F.v || new V3();
        if (dt > 0) { const k = dt * 60, lim = (trav ? .34 : .13) * k; if (F.out) { const j = t.clone().sub(F.in || t), jv = j.clone().sub(F.iv || (F.iv = new V3()).copy(j)); F.iv.copy(j); if (F.new || F.was !== !!F.lock || ((!F.go || jv.length() > lim * 2.2) && jv.length() > lim && j.length() > lim)) { const carry = F.lock ? inn(F.world) : F.out.clone(); F.x.copy(carry).sub(t); if (F.lock) F.x.multiplyScalar(.75); if (F.x.length() > 1.4) F.x.set(0, 0, 0); F.v.set(0, 0, 0); F.go = true; } else F.go = false; }
          F.new = false; F.was = !!F.lock; F.in = t.clone(); if (F.x.lengthSq() > 1e-8) decay(F.x, F.v, F.lock ? .018 : into ? .02 : .04, dt); }
        t.add(F.x); if (g && !flip) t.y = Math.max(t.y, ank + fl - .02); tgt[i] = t; F.fl = fl;
      });
      if (g && run < .1 && !atk && gnd[0] && gnd[1] && Math.abs(tgt[1].x - tgt[0].x) > .15) st.lead = Math.sign(tgt[1].x - tgt[0].x) * (p.face || 1);
      // 6 legs: shins and boots that would go through each other, parted (a foot that's down stays; the other goes round it)
      if (C.footL && C.footR && !flip) { const rr = C.shinL.r + C.shinR.r, d = tgt[0].clone().sub(tgt[1]); let want = 0; const flat = Math.hypot(d.x, d.y); if (flat < rr * 1.7) want = Math.max(0, rr * 1.2 - Math.abs(d.z)) * (1 - ss(rr * .9, rr * 1.7, flat));
        if (dt > 0) st.part += (want - st.part) * (1 - Math.exp(-dt / (want > st.part ? .025 : .1))); if (st.part > .001) { const s0 = d.z >= 0 && Math.abs(d.z) > .02 ? 1 : M.thighOff[0].z >= M.thighOff[1].z ? 1 : -1, a = gnd[0] && !gnd[1] ? 0 : gnd[1] && !gnd[0] ? 1 : .5; tgt[0].z += s0 * st.part * a; tgt[1].z -= s0 * st.part * (1 - a); } }
      // the hips no higher than a foot that's down can reach, eased, so a planted foot stays planted
      { let over = 0; SD.forEach((s, i) => { if (!gnd[i]) return; const h = hip0(i), t = tgt[i], hz = Math.hypot(t.x - h.x, t.z - h.z), m = t.y + Math.sqrt(Math.max(.02, reach * reach * .985 - hz * hz)); over = Math.max(over, h.y - m); }); over = clamp(over, 0, .16); if (dt > 0) st.bent += (over - st.bent) * (1 - Math.exp(-dt / (over > st.bent ? .02 : .09))); H.y -= g ? st.bent : 0; }
      SD.forEach((s, i) => {
        const F = st.foot[i], h = hip0(i); let t = tgt[i];
        const hx = X1.clone().applyQuaternion(D.hips), hy = UP.clone().applyQuaternion(D.hips), hz = Z1.clone().applyQuaternion(D.hips), side = clamp(leg[i].v.dot(hz), -.5, .5);
        const bend = t => { const u = t.clone().sub(h), d = clamp(u.length(), fmin, reach); u.normalize();   // (5: a knee folds 142 degrees at most)
          const v = hx.clone().multiplyScalar(-u.dot(hy)).addScaledVector(hy, u.dot(hx)).normalize().addScaledVector(hz, side); v.addScaledVector(u, -v.dot(u)).normalize();   // (the knee points the way her hips face, turned up as the leg lifts forward, down as it goes back: so it can never flip over. Only its turn out to the side is the pose's)
          const ca = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1), k = h.clone().addScaledVector(u, L1 * ca).addScaledVector(v, L1 * Math.sqrt(1 - ca * ca)), a = h.clone().addScaledVector(u, d), tt = k.clone().sub(h).normalize(), ts = a.clone().sub(k).normalize();
          return { v, a, k, tt, ts, lean: Math.atan2(-ts.x, -ts.y) }; };
        // an ankle bends the shin over the foot so far and no further: past it the heel comes up and she's on the ball of that foot
        { let want = 0; const roll = ph => { const b = t.clone(); b.x += .15; b.y -= M.ankY; return t.clone().sub(b).applyAxisAngle(Z1, -ph).add(b); }; if (gnd[i]) want = st.toes || 0; if (gnd[i]) while (want < 1.3 && bend(roll(want)).lean - want + pit[i] > LIM.ankleUp) want += .06;
          F.heel = F.heel || 0; if (dt > 0) F.heel += (want - F.heel) * (1 - Math.exp(-dt / .03)); if (F.heel > .01) t = roll(F.heel); if (gnd[i]) pit[i] -= F.heel; }
        const { v, a, tt, ts } = bend(t);
        const s0 = DOWN.clone().applyQuaternion(D["shin" + s]), [qT, qS] = api.hinge(tt, ts, v.clone().addScaledVector(tt, -v.dot(tt)).normalize(), -1); D["thigh" + s] = qT; D["shin" + s] = qS;
        let ft = D["foot" + s]; const sw = Math.atan2(ts.y, ts.x) - Math.atan2(s0.y, s0.x); const near0 = !g || flip ? 0 : trav ? ss(-.42, 0, (t.x - h.x) * fore) * (1 - ss(.45, .9, t.y - M.ankY - F.fl)) * (F.done ? 0 : 1) : 1 - ss(.1, .3, t.y - M.ankY - F.fl), kf = Math.max(gnd[i], near0); if (!gnd[i]) pit[i] = trav ? .2 * near0 : 0; F.k = F.k === undefined ? kf : dt > 0 ? F.k + (kf - F.k) * (1 - Math.exp(-dt / .03)) : F.k;   // (about to land: the toe comes up, the heel leads)
        ft = about(Z1, Math.atan2(Math.sin(sw), Math.cos(sw)) * .8).multiply(ft); const flat = about(Z1, pit[i]).multiply(about(UP, rv(D.hips).y * .4)); ft.slerp(flat, F.k * (run > .3 || atk ? .95 : .75)); D["foot" + s] = calm(st, "foot" + s, ft, dt, 16 * DEG, .035);
        if (g && !flip && !gnd[i]) { const fx = X1.clone().applyQuaternion(D["foot" + s]), dn = Math.asin(clamp(-fx.y, -1, 1)), ok = Math.asin(clamp((a.y - F.fl - M.ankY * .75) / (M.ankY * 1.5), .12, 1)); if (dn > ok) D["foot" + s] = about(Z1, (dn - ok) * Math.sign(fx.x || 1)).multiply(D["foot" + s]); }   // (a foot in the air near the ground: the toe no lower than the ground)
        { const fx = X1.clone().applyQuaternion(D["foot" + s]), rel = Math.atan2(-ts.x, -ts.y) - Math.atan2(-fx.y, Math.hypot(fx.x, fx.z) * (fx.x < 0 ? -1 : 1)), r1 = Math.atan2(Math.sin(rel), Math.cos(rel)), ex = r1 - clamp(r1, -LIM.ankleDown, LIM.ankleUp + .06); p.mvAnk = p.mvAnk || [0, 0]; p.mvAnk[i] = r1 - ex; if (ex && !flip) D["foot" + s] = about(Z1, -ex).multiply(D["foot" + s]); }
        F.out = a; F.world = mir(a); p.mvKnee = Math.max(i ? p.mvKnee : 0, Math.acos(clamp(tt.dot(ts), -1, 1)));
      });

      // 5, 6 arms: where they are now, then swung clear of her own body
      const at = {}; at.hips = H.clone(); const child = (n, par) => { at[n] = R(n).p.clone().sub(R(par).p).applyQuaternion(D[par]).add(at[par]); }; child("spine", "hips"); child("chest", "spine"); child("head", "chest"); SD.forEach((s, i) => { child("upperarm" + s, "chest"); const h = hip0(i); at["thigh" + s] = h; at["shin" + s] = h.clone().addScaledVector(DOWN.clone().applyQuaternion(D["thigh" + s]), L1); });
      const cap = n => C[n] && { a: C[n].a.clone().applyQuaternion(D[n]).add(at[n]), b: C[n].b.clone().applyQuaternion(D[n]).add(at[n]), r: C[n].r }, body = ["chest", "spine", "hips", "head", "thighL", "thighR"].map(cap).filter(Boolean), GIVE = [.8, .88, .92, .88, 1, 1];   // (GIVE: how close each may come, of the two thicknesses: clothes and flesh touch and press in, the head's hair less)
      const A = SD.map((s, i) => { const la = R("forearm" + s).p.distanceTo(R("upperarm" + s).p), lf = R("hand" + s).p.distanceTo(R("forearm" + s).p), S = at["upperarm" + s], E = S.clone().addScaledVector(DOWN.clone().applyQuaternion(D["upperarm" + s]), la); return { s, i, la, lf, S, E, W: E.clone().addScaledVector(DOWN.clone().applyQuaternion(D["forearm" + s]), lf), rf: (C["forearm" + s] || { r: .08 }).r * .92, rh: (C["hand" + s] || { r: .05 }).r + .03 }; });
      const pr = r.prop, sword = !!(pr && pr.kind === "sword"), pi = r.spec.outfit.prop && r.spec.outfit.prop.side === "left" ? 0 : r.spec.outfit.prop && r.spec.outfit.prop.side === "near" ? (p.face > 0 ? 1 : 0) : 1, two = sword && ((p.out || {}).grip || 0) > .2, n = new V3();
      if (dt > 0) st.guard = lerp(st.guard || 0, p.block && !atk ? 1 : 0, 1 - Math.exp(-dt / (p.block ? .05 : .12)));
      if (big >= 0 && M.gi && r.giant && !(r.giant.pk > .01) && o.bigArm) { const a = A.find(q => q.i === big), h = A.find(q => q.i !== big); grown(p, r, e, st, D, at, a, body, GIVE, atk, into, flip); if (!p.gripFree) other(p, st, D, at, h, a, body, GIVE, atk, dt); else st.gw = 0;
        body.push({ a: a.E.clone().lerp(a.S, .55), b: a.E.clone(), r: a.ru }, { a: a.E.clone(), b: a.W.clone(), r: a.rf }, { a: a.ball, b: a.ball.clone(), r: a.rh }); GIVE.push(.85, .85, .8); } else st.bg = null;   // (and her other arm keeps out of the big one)
      A.sort((a, b) => (b.i === pi) - (a.i === pi)).forEach(a => {   // (the sword hand first, so the other can find the hilt)
        if (a.i === big) return; const K = st.arm[a.i], held = two || (sword && a.i === pi && atk);   // (held: its hand is where the sword needs it, so only the elbow moves)
        if (two && a.i !== pi) { const m = A[0], dq = D["hand" + m.s].clone().multiply((pi ? hq1 : hq0).clone().invert()), w = wr0[a.i].clone().sub(wr0[pi]).applyQuaternion(dq).add(m.W); K.grip = w.sub(a.W); } else K.grip = null;
        const E0 = a.E.clone(), W0 = a.W.clone(); if (K.grip) W0.add(K.grip); const gd = held ? 0 : st.guard || 0; W0.x += gd * a.la * (sword ? .75 : 1.25); W0.y -= gd * a.la * (sword ? .1 : .6); const fu = r.id === "camila" && !held ? (st.fi8 || 0) * (1 - gd) : 0; W0.y += fu * a.la * .85; W0.x += fu * a.la * .05; if (gd > .001 || fu > .001) E0.sub(a.S).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(a.W.clone().sub(a.S).normalize(), W0.clone().sub(a.S).normalize())).add(a.S);   // (blocking: the guard held out in front of her face, not in it)
        const cost = (E, Wr, push) => { let c = 0; const e2 = E.clone().lerp(Wr, .25); body.forEach((b, j) => { let m = (b.r + a.rf) * GIVE[j], [d] = near(e2, Wr, b.a, b.b, n); if (d < m) { c += m - d; if (push) push.addScaledVector(n.lengthSq() > 1e-8 ? n.normalize() : n.set(0, 0, a.i ? 1 : -1), m - d); } m = (b.r + a.rh) * GIVE[j]; [d] = near(Wr, Wr, b.a, b.b, n); if (d < m) { c += (m - d) * .7; if (push) push.addScaledVector(n.lengthSq() > 1e-8 ? n.normalize() : n.set(0, 0, a.i ? 1 : -1), (m - d) * .7); } }); return c; };
        const ax = W0.clone().sub(a.S).normalize(), spin = an => E0.clone().sub(a.S).applyAxisAngle(ax, an).add(a.S), c0 = cost(E0, W0); let best = 0, bc = c0 + Math.abs(K.sw) * .012;
        if (c0 > .004 || Math.abs(K.sw) > .02) for (let q = -5; q <= 5; q++) { const an = q * .24, c = cost(spin(an), W0) + Math.abs(an) * .016 + Math.abs(an - K.sw) * .012; if (c < bc - 1e-4) { bc = c; best = an; } }
        if (dt > 0) K.sw += (best - K.sw) * (1 - Math.exp(-dt / (Math.abs(best) > Math.abs(K.sw) ? .03 : .11)));
        const tot = new V3(); if (!held) { let E = spin(K.sw), Wr = W0.clone(); for (let q = 0; q < 8; q++) { const ps = new V3(); if (cost(E, Wr, ps) < .003) break; ps.x *= .6; ps.multiplyScalar(.85); tot.add(ps); if (tot.length() > .5) tot.setLength(.5); Wr = W0.clone().add(tot); } }
        if (dt > 0) K.c.lerp(tot, 1 - Math.exp(-dt / (tot.length() > K.c.length() ? .022 : .1)));
        const moved = gd > .01 || !!K.grip || Math.abs(K.sw) > .004 || K.c.lengthSq() > 1e-6, emin = Math.sqrt(a.la * a.la + a.lf * a.lf + 2 * a.la * a.lf * Math.cos(LIM.elbow)), dn = W0.distanceTo(a.S);
        if (moved || dn < emin) { const Wr = W0.clone().add(K.c), u = Wr.clone().sub(a.S), d = clamp(u.length(), emin, a.la + a.lf - .003); u.normalize(); const v = spin(K.sw).sub(a.S); v.addScaledVector(u, -v.dot(u)); if (v.lengthSq() < 1e-6) v.copy(X1).negate(); v.normalize();
          const ca = clamp((a.la * a.la + d * d - a.lf * a.lf) / (2 * a.la * d), -1, 1), E = a.S.clone().addScaledVector(u, a.la * ca).addScaledVector(v, a.la * Math.sqrt(1 - ca * ca)), Wn = a.S.clone().addScaledVector(u, d);
          const t = E.clone().sub(a.S).normalize(), s = Wn.clone().sub(E).normalize(), f = v.clone().negate(); const fo = DOWN.clone().applyQuaternion(D["forearm" + a.s]), [qU, qF] = api.hinge(t, s, f.addScaledVector(t, -f.dot(t)).normalize(), 1); D["upperarm" + a.s] = qU; D["forearm" + a.s] = qF;
          if (!held) D["hand" + a.s].premultiply(new Q4().setFromUnitVectors(fo, s)); a.E = E; a.W = Wn; }
        if (!(sword && (a.i === pi || two))) { const f = DOWN.clone().applyQuaternion(D["forearm" + a.s]), h = DOWN.clone().applyQuaternion(D["hand" + a.s]), an = f.angleTo(h); if (an > LIM.wrist) { const x = h.clone().cross(f).normalize(); D["hand" + a.s].premultiply(about(x, an - LIM.wrist)); } }   // (5: a free hand bends no more than 70 degrees off its forearm; one on the sword is the blade's)
      });

      const put = (n, h) => W.set(B[n], D[n].clone().multiply(h ? M.hang[n] : R(n).q)); ["hips", "spine", "chest", "head"].forEach(n => put(n)); SD.forEach((s, i) => { ["thigh", "shin", "foot"].forEach(n => put(n + s)); if (i !== big || st.bg) ["upperarm", "forearm", "hand"].forEach(n => put(n + s, 1)); });
    };

    // ── THE MENDS (Starky, 2026-12-23, on the frame-by-frame sheets of every animation: "yes fix all of it"). A second layer, after the pose above and before it goes on the bones: whole poses for
    // what never had a proper one on the models (the crouch, the roll, being knocked out, crawling, the ladder, the pull up onto a ledge, the jumps' legs, charging up, the signals), more life
    // standing still, and three rules for everything: her sword never goes through the ground, no arm jumps from one place to another once a blow's over, and nor does the blade.
    // ?oldposes is the game without it. Each pose has a weight (kk) that eases in and out, so one runs into the next; a body part is only moved by the poses that name it
    o.mends = typeof location === "undefined" || !/[?&]oldposes(&|$)/.test(location.search);
    const _bw = new THREE.Matrix4(), SWJ = new V3();
    o.mend = (p, r, e) => {
      if (!o.on || !o.mends || p.sit || p.consSit || p.chair || p.zip || p.perch || p.floatB || p.eat > 0 || p.pat > 0 || p.heaveK > 0 || p.bstK > 0) { p.md = null; return; }
      const { M, W, H, dt, big } = e, B = M.B, Z = p.md || (p.md = { k: {}, t: 0, arm: {}, sl: null, slC: null, ko: 0, by: 0 }), rose = r.id !== "camila"; if (!M.mvC) { M.mvC = shape(M); M.mvR = n => M.rest.get(B[n]); }
      const C = M.mvC, R = M.mvR, D = {}, L1 = M.l1, L2 = M.l2, LEG = L1 + L2, ank = M.ankY, UPQ = ["hips", "spine", "chest", "head"], ARM = ["upperarm", "forearm", "hand"]; Z.t += dt;
      UPQ.forEach(n => { D[n] = W.get(B[n]).clone().multiply(R(n).q.clone().invert()); }); SD.forEach(s => { ["thigh", "shin", "foot"].forEach(n => { D[n + s] = W.get(B[n + s]).clone().multiply(R(n + s).q.clone().invert()); }); ARM.forEach(n => { D[n + s] = W.get(B[n + s]).clone().multiply(M.hang[n + s].clone().invert()); }); });
      const pr = r.prop, hasSw = !!(M.sw && pr && pr.kind === "sword" && pr.inner && !p.cons && !p.climb && !p.crawl && !p.sit && !p.zip && !p.consSit), sideP = r.spec.outfit.prop && r.spec.outfit.prop.side, wi = sideP === "left" ? 0 : 1, fi = 1 - wi, ws = SD[wi], fs = SD[fi], sgn = i => i ? 1 : -1, ff = rose ? fi : wi, bf = 1 - ff, lv = clamp(M.lv || 0, 0, 3);
      const g = !!p.onGround, sp = Math.abs(p.vx || 0), vy = p.vy || 0, S = e.S, atk = p.atkT >= 0 && !!p.atkKind, h0 = atk && S && S.hits && S.hits[0] ? S.hits[0].t0 : null, h1 = h0 !== null ? S.hits[S.hits.length - 1].t1 : null, o0 = p.out || {}, hurt = p.hurtT > 0;
      const turnAng = Math.abs(p.rot || 0), flip = turnAng > .3 || Math.abs(o0.flip || 0) > .3 || Math.abs(o0.wheel || 0) > .3, roll = !!(p.dodge && p.dodge.roll), sig = !atk && !hurt && p.pointKind || null, fid = p.fidget && !atk ? p.fidget.kind : null, own = p.eat > 0 || p.pat > 0 || p.cup > 0 || p.startle > 0 || p.shy > 0 || p.tkDig > 0 || p.ball > 0 || p.splat > 0 || p.popB > 0 || p.sit || p.zip || p.cons || p.consSit || p.upHop || p.upCoil || p.tcPose || p.petAct || p.tpose > 0 || p.tired > 0 || p.cheerK > .01 || p.bstK > .01 || p.heaveK > .01 || p.restK > .1, busy = atk || hurt || p.dead || p.tackle || p.dodge || p.combo || own;   // (own: a pose with something to say of its own, a cheer, a bite, a pat, a seat: left as it is)
      const kk = (n, on, a = .1, b = .12) => { let v = Z.k[n] || 0; if (dt > 0) v = Z.k[n] = clamp(v + (on ? dt / a : -dt / b), 0, 1); return v * v * (3 - 2 * v); };
      const yawBody = r.yaw ? r.yaw.rotation.y : 0, fk = {}, off = (n, par) => R(n).p.clone().sub(R(par).p);
      const spine = () => { fk.hips = H.clone(); fk.spine = off("spine", "hips").applyQuaternion(D.hips).add(H); fk.chest = off("chest", "spine").applyQuaternion(D.spine).add(fk.spine); fk.head = off("head", "chest").applyQuaternion(D.chest).add(fk.chest); SD.forEach((s, i) => { fk["S" + i] = off("upperarm" + s, "chest").applyQuaternion(D.chest).add(fk.chest); }); };
      const la = i => R("forearm" + SD[i]).p.distanceTo(R("upperarm" + SD[i]).p), lf = i => R("hand" + SD[i]).p.distanceTo(R("forearm" + SD[i]).p), hip = i => M.thighOff[i].clone().applyQuaternion(D.hips).add(H), dn = n => DOWN.clone().applyQuaternion(D[n]);
      const ankleOf = i => hip(i).addScaledVector(dn("thigh" + SD[i]), L1).addScaledVector(dn("shin" + SD[i]), L2), foot = [ankleOf(0), ankleOf(1)], chest0 = D.chest.clone(), hips0 = D.hips.clone(), H0 = H.clone(); let legs = false; const fq = [null, null], hands = [[], []], bl = [];
      // the ways a pose can move her: her trunk (pitch forward, yaw to her left, roll to her right), her hips, a foot (on the ground if y is 0), a hand (from its shoulder, or from her feet), the blade's way
      const ang = (pit, yw = 0, ro = 0) => about(UP, yw).multiply(about(X1, ro)).multiply(about(Z1, -pit)), trunk = (w, P) => { if (w < .002) return; UPQ.forEach(n => { if (P[n]) D[n].slerp(ang(...P[n]), w); }); }, add = (w, P) => { if (w < .002) return; UPQ.forEach(n => { if (P[n]) D[n].premultiply(ang(P[n][0] * w, (P[n][1] || 0) * w, (P[n][2] || 0) * w)); }); };
      const hips = (w, x, y, z = 0) => { if (w < .002) return; H.lerp(new V3(x, y, z), w); legs = true; }, sink = (d, x = 0) => { if (Math.abs(d) + Math.abs(x) < 1e-4) return; H.y -= d; H.x += x; legs = true; };
      const step = (i, w, x, y, z, pit) => { if (w < .002) return; foot[i].lerp(new V3(x, ank + y, z ?? sgn(i) * Math.abs(M.thighOff[i].z)), w); legs = true; if (pit !== undefined) { const q = about(Z1, -pit); fq[i] = fq[i] ? fq[i].slerp(q, w) : D["foot" + SD[i]].clone().slerp(q, w); } };
      const hand = (i, w, x, y, z, pole, body) => { if (w > .002 && i !== big) hands[i].push({ w, v: new V3(x, y, z * sgn(i)), pole: pole && new V3(pole[0], pole[1], pole[2] * sgn(i)), body }); }, blade = (w, x, y, z) => { if (w > .002 && hasSw) bl.push([w, new V3(x, y, z * sgn(wi)).normalize()]); };
      const still = g && sp < 25 && !busy && !p.block && !p.crouch && !p.crawl && !p.climb && !p.ledge && !p.swim && !p.dive && !p.grow && !sig && !(p.tired > 0) && !(p.restK > .1), T = Z.t, sin = Math.sin, charging = !atk && !hurt && p.chargeT > .12;
      const low = f => ank + LEG * f;          // (low: the hips this much of her legs' length above her ankles)

      const al = yawBody - (p.face < 0 ? -Math.PI : 0), AX = Math.cos(al), AZ = sin(al);   // (straight ahead as you see it: she stands turned part way to you)

      // standing: a breath you can see, her weight going from foot to foot, the free arm hanging easy
      { const w = kk("still", still && !charging && !(p.jcharge > 0), .3, .1), fw = kk("fight", still && !charging && e.fight, .22, .16), b = sin(T * 2.3), s = sin(T * .82), s2 = sin(T * .82 - .7), soft = fid && fid.startsWith("idle") ? .25 : 1, k = w * soft;
        if (k > .002) { const m = 1 - fw; sink(k * (.012 - .014 * b) * (rose ? 1 : 1.2), k * m * .03 * s); H.z += k * m * .045 * s; add(k, { hips: [0, .05 * s * m, .035 * s * m], spine: [-.03 * b, 0, -.02 * s2 * m], chest: [-.065 * b, -.06 * s2 * m, -.05 * s2 * m], head: [.035 * b, -.05 * s2 * m, .03 * s2 * m] }); }
        const lean = p.leanK || 0;
        if (rose) { const ez = k * (1 - fw) * (fid ? 0 : 1) * (1 - lean); if (lv === 0) hand(fi, ez, .16 + .03 * s2, -(la(fi) + lf(fi)) * .9 + .012 * b, .2, [-.5, -.5, .6]);
          if (lv === 0 && fw > .002) { const f = fw * (1 - lean), q = Math.abs(sin(T * 3.1)); hips(f * .9, -.05 + .03 * sin(T * 3.1), low(.8) + .035 * q); step(fi, f, .24, .05 * 4 * Z.k.fight * (1 - Z.k.fight), undefined, 0); step(wi, f, -.25, 0, undefined, .3); add(f, { spine: [.08, -.1], chest: [.1, -.22], head: [-.16, .12] }); hand(fi, f, .42, -.16, .06, [-.2, -.9, .4]); blade(f, .9, .42, .12); hand(wi, f, .1, -.42, .26, [-.8, -.3, .4]); }
          if (lv >= 2) { const d = k * (1 - lean), gr = Math.max(0, sin(T * .9)) ** 6 * d; add(d, { spine: [.05 + .02 * s, 0, 0], chest: [.05 - .05 * b, .07 * s], head: [-.08, .1 * sin(T * .47)] }); sink(d * (.03 + .015 * s), d * .035 * s); hand(fi, d * (fid ? 0 : 1), .1 + .04 * s2, -(la(fi) + lf(fi)) * .88 + .015 * b, .24, [-.5, -.5, .6]);
            if (gr > .01) { add(gr, { chest: [-.12, -.16, -.1], head: [.1, .2] }); sink(-gr * .02); } } }   // (now and then she shifts her grip, the shoulder rolling back against the weight)
        else if (lv >= 1) { add(k, { chest: [-.03 * b, .05 * s2, .055 * b], head: [0, .1 * sin(T * .47), 0] }); } }

      // her fidgets: the collar and the hair done with the free hand, the blade touched as she looks along it
      { const u = p.fidget ? p.fidget.t : 0, a = kk("hood", fid === "fidget_hood" && u < 1.32, .22, .22), tug = sin(u * 15) * ss(.3, .4, u) * (1 - ss(.85, 1, u));
        if (a > .002) { hand(fi, a, rose ? .24 : .28, (rose ? .1 : .12) + .05 * tug, rose ? -.08 : .02, [.1, -.8, .9]); hand(wi, a, rose ? .1 : .16, -.52, .3, [-.8, -.4, .4]); if (lv === 0) blade(a, .5, -.42, .5); add(a, { chest: [.02, .1 * sgn(fi) * -1, 0], head: [.1 + .04 * tug, 0, .12 * sgn(fi)] }); }
        const c = kk("blade", fid === "fidget_blade" && u > .2 && u < 1.45, .2, .2); if (c > .002 && lv === 0) { const sl = ss(.4, 1.2, u); hand(wi, c, .46, -.24, -.06, [-.2, -.8, .6]); blade(c, .42, .88, -.2); hand(fi, c, .5 + .08 * sl, -.06 + .26 * sl, .02, [0, -.8, .8]); add(c, { head: [-.05 * sl, 0, .06] }); } }

      { const w = kk("grow", rose && lv === 1 && !!p.grow && !busy && (Z.grT = p.grow ? (Z.grT || 0) + dt : 0) > .3, .2, .25); if (!p.grow) Z.grT = 0; if (w > .002) { hand(wi, w, .68 * AX, -.02, .68 * AZ * sgn(wi), [-.1, -.9, .5]); blade(w, .62 * AX, .78, .62 * AZ * sgn(wi)); add(w, { chest: [-.05], head: [-.12] }); } }   // (it's just grown: held out in front to look at, off her face)

      // the crouch: right down on her heels, head tucked, the sword laid back low (or her fists up under her chin)
      { const w = kk("crouch", p.crouch && !p.crawl && g && !busy, .09, .11), b = sin(T * 2.6) * .012; if (w > .002) { hips(w, -.1, low(rose ? .41 : .35) + b); step(ff, w, .2, 0, undefined, 0); step(bf, w, -.16, .05, undefined, .55); trunk(w, { hips: [.35, 0], spine: [.62, -.05], chest: [.78, -.1], head: [.22, -.05] });
        if (rose) { hand(fi, w, .3, -.42, .02, [.2, -.3, 1]); if (lv < 2) { hand(wi, w, -.12, -.5, .22, [-1, .2, .5]); blade(w, -.95, .22, .3); } } else hand(fi, w, .4, -.12, -.12, [0, -1, .5]); } }

      // charging up: lower and further round the bigger it gets, the weapon drawn back, a tremble at the end. A big jump's the same, straight down
      { const q = clamp((p.chargeT || 0) / 1.6, 0, 1), w = kk("charge", charging && g && sp < 60, .16, .07); if (dt > 0 && charging) Z.cq = q; const c = Z.cq || 0, sh = sin(T * 47) * .011 * ss(.55, 1, c) + sin(T * 31) * .006 * ss(.3, 1, c), dw = w * (.25 + .75 * c), tw = -sgn(wi) * 1;
        if (w > .002) { hips(dw, -.12 * c - .03, low((rose ? .9 : .76) - .38 * c) + sh); step(ff, w, .3 + .08 * c, 0, undefined, 0); step(bf, w, -.32 - .1 * c, 0, undefined, .22 + .2 * c); add(dw, { hips: [.05, tw * .25], spine: [.14, tw * .25], chest: [.22, tw * .5], head: [-.2, -tw * .1] });
          if (rose && lv < 2) { hand(wi, dw, -.32 - .1 * c, -.3 + sh, .2, [-.6, .5, .8]); blade(dw, -.9, .3 - .12 * c, .3); hand(fi, dw, .42, -.2 + .05 * c, .02, [0, -.9, .6]); } else if (rose) hand(fi, dw, .44, -.24, .05, [0, -.9, .6]);
          else { if (big < 0) hand(wi, dw, -.34 - .1 * c, -.12 + sh * 1.5, .2, [-1, .1, .5]); hand(fi, dw, .44, -.1 + sh, -.06, [0, -1, .4]); } }
        const j = kk("jcharge", p.jcharge > .02 && g && !busy, .1, .05), jq = clamp((p.jcharge || Z.jq || 0) * 1.5, 0, 1); if (p.jcharge > 0) Z.jq = p.jcharge;
        if (j > .002) { hips(j, -.1, low(.88 - (rose ? .47 : .53) * jq) + sin(T * 43) * .008 * ss(.7, 1, jq)); step(ff, j, .15, 0, undefined, 0); step(bf, j, -.13, .03, undefined, .3 * jq); trunk(j * jq, { hips: [.4], spine: [.6], chest: [.72], head: [.1] }); hand(fi, j, -.3, -.38, .28, [-.7, .5, .7]); if (lv < 2 && big < 0) { hand(wi, j, -.3, -.38, .28, [-.7, .5, .7]); blade(j, -.9, .25, .3); } }
        const s = kk("shot", !!sig && /^(wind_|rsw|slash)/.test(sig) || (sig && /charge|wave_c/.test(sig)), .16, .06); if (s > .002) { if (dt > 0) Z.shT = sig ? (Z.shT || 0) + dt : Z.shT; const c2 = ss(0, 1, (Z.shT || 0) / 1); sink(s * (.06 + LEG * .36 * c2) + sin(T * 45) * .007 * c2, -s * .08 * c2); step(ff, s * c2, .28, 0, undefined, 0); step(bf, s * c2, -.28, 0, undefined, .3 * c2); add(s, { hips: [0, tw * .3 * c2], spine: [-.1 * c2, tw * .42 * c2], chest: [-.2 * c2, tw * .6 * c2], head: [.1 * c2, -tw * .5 * c2] }); } else Z.shT = 0; }

      // blocking: her hips down, the shoulder in behind it, Rose's sword across her body with her other hand braced to the flat of it
      { const w = kk("block", p.block && g && !busy, .08, .12); if (w > .002) { sink(w * LEG * (rose ? .2 : .1), -w * .05); step(ff, w, .24, 0, undefined, 0); step(bf, w, -.28, 0, undefined, .25); const t = clamp(p.tpose || 0, 0, 1), k = w * (1 - t);
        if (rose) { add(k, { hips: [0, .25], spine: [.1, .3], chest: [.16, .45], head: [-.1, -.32] }); hand(wi, k, .32, -.36, -.02, [-.3, -.8, .7]); blade(k, lv ? .5 : .36, .74, -.62); hand(fi, k, .5, -.02, .04, [0, -.8, .8]); } else add(k, { spine: [.06], chest: [.1], head: [-.1] }); } }

      // the signals: the point at arm's length with her weight behind it, two fingers to her mouth, a hand put out to press, a wave from the elbow
      { const a = kk("point", sig === "point_sword", .12, .12); if (a > .002) { sink(a * .05, a * .09); step(ff, a, .3, 0, undefined, 0); step(bf, a, -.24, 0, undefined, .35); add(a, { hips: [.04, .3], spine: [.12, .3], chest: [.16, .5], head: [-.12, -.35] }); { const n = (la(wi) + lf(wi)) * .98; hand(wi, a, n * AX, .04, n * AZ * sgn(wi), [0, -1, .3]); blade(a, AX, .04, AZ * sgn(wi)); } hand(fi, a, -.24, -.4, .2, [-1, .2, .5]); }
        const b = kk("whistle", sig === "whistle", .12, .12); if (b > .002) { add(b, { spine: [-.05], chest: [-.1], head: [-.08] }); hand(wi, b, rose ? .06 : .1, -.56, .3, [-.8, -.3, .5]); if (lv < 2) blade(b, .5, -.45, .5); hands[fi].push({ w: b, mouth: true, pole: new V3(.3, -.6, 1.1 * sgn(fi)) }); }
        const c = kk("press", sig === "press", .14, .12), pu = c * (.75 + .25 * sin(T * 5)); if (c > .002) { sink(c * (rose ? .07 : .16), c * (rose ? .13 : .2)); step(ff, c, rose ? .38 : .6, .04 * 4 * Z.k.press * (1 - Z.k.press), undefined, 0); step(bf, c, rose ? -.22 : -.3, 0, undefined, .5); add(c, { hips: [.06, -.2], spine: [.14, -.2], chest: [.16, -.35], head: [-.02, .25] }); { const n = (la(fi) + lf(fi)) * (.86 + .1 * pu); hand(fi, c, n * AX, -.1, n * AZ * sgn(fi), [0, -.9, .6]); } hand(wi, c, -.1, -.5, .24, [-1, -.1, .5]); if (lv < 2) blade(c, -.62, -.42, .4); }
        const d = kk("wave", p.wave > 0 && !busy && !p.block, .12, .16), sw = sin(T * 13); if (d > .002) { { const n = (rose ? .4 : .05) + .2 * sw, h = (la(fi) + lf(fi)) * (rose ? .72 : .74); hand(fi, d, n * AX, h, n * AZ * sgn(fi) + (rose ? .12 : .42), [.35, .1, 1.1]); } hand(wi, d, .08, -.54, .26, [-.8, -.4, .4]); if (lv < 2) blade(d, .5, -.45, .5); add(d, { chest: [-.04, 0, .07 * sgn(wi)], head: [-.04, 0, .1 * sgn(fi) + .03 * sw] }); } }

      // in the air: she pushes off a straight leg, tucks as she slows, opens out again and reaches down for the ground; off a run, the stride's kept open
      { const air = !g && !busy && !flip && !p.climb && !p.ledge && !p.swim && !p.dive && !p.upHop && !p.upCoil && !(p.bounceT >= 0) && !p.ball && !p.splat; if (dt > 0) { if (air && !Z.air) { Z.air = true; Z.stride = sp > 150; Z.lead = Z.lead === 1 ? 0 : 1; } if (g) Z.air = false; }
        const w = kk("air", air, .06, .08); if (w > .002) { const up = ss(-120, -520, vy), top = 1 - ss(120, 420, Math.abs(vy + 20)), dnw = ss(60, 380, vy), land = dnw * (1 - ss(.35, 1.7, e.drop)), f = ff, b = bf, hy = H.y - ank, ru = Z.stride ? 1 : 0, lp = (a, b, c) => a * up + b * (1 - up) * (1 - dnw) + c * dnw, F = (x, y) => [x * LEG, Math.max(0, hy - LEG * y)];
          const A = ru ? F(lp(.52, .62, .5), lp(.55, .62, .74)) : F(lp(.34, .36, .3), lp(.6, .52, .74)), Q = ru ? F(lp(-.62, -.6, -.45), lp(.72, .5, .72)) : F(lp(-.16, -.16, -.28), lp(.95, .6, .74)), l = land * .85; A[0] = lerp(A[0], .24 * LEG, l); Q[0] = lerp(Q[0], -.16 * LEG, l);
          const ya = lerp(A[1], Math.max(0, hy - LEG * .95), l), yq = lerp(Q[1], Math.max(0, hy - LEG * .86), l); step(f, w, A[0], ya, undefined, lerp(.45, -.05, land)); step(b, w, Q[0], yq, undefined, lerp(.9, .3, land)); add(w, { spine: [lp(-.06, .1, .08)], chest: [lp(-.1, .16, .1), 0], head: [lp(.08, -.06, .1)] });
          if (rose) { if (lv < 2) { hand(wi, w, lp(-.3, -.26, -.1), lp(-.42, -.32, -.26), .34, [-.7, .4, .8]); blade(w, lp(-.72, -.86, -.72), lp(-.62, -.3, .2), .34); } hand(fi, w, lp(.2, .2, .14), lp(.28, .02, .12), lp(.3, .42, .46), [-.4, -.7, .6]); }
          else if (big < 0) { hand(wi, w, lp(.18, .24, .2), lp(.42, .08, .16), .3, [-.2, -.8, .7]); hand(fi, w, lp(-.28, -.05, .1), lp(-.32, -.12, .14), .38, [-.7, -.2, .7]); }
          else { add(w, { chest: [0, sgn(big) * lp(.35, .1, -.3), sgn(big) * lp(.12, 0, -.06)] }); const t = ss(-480, 520, vy); Z.bigAir = [w, lerp(-.8, .62, t), -.42 - .34 * sin(Math.PI * t)]; } } else Z.bigAir = null; }

      // the ladder: hand over hand, each one still on its rung while she goes up past it, the other reaching for the next; the feet the same, crossed over; her hips swung to the foot she's on
      { const L = p.climb, w = kk("ladder", !!L && !L.wallClimb && !hurt, .12, .1); if (w > .002) { const P = 78, ph = ((-p.y / P) % 1 + 1) % 1, cyc = u => { u = ((u % 1) + 1) % 1; const a = .48; return u < .55 ? [a * (1 - 2 * u / .55), 0] : [a * (-1 + 2 * ss(0, 1, (u - .55) / .45)), sin(Math.PI * (u - .55) / .45)]; };   // (a cycle of 78 px climbed: just over half of it holding on, the rest reaching)
          const swg = sin(2 * Math.PI * (ph + .1)); H.z += w * .075 * swg; add(w, { hips: [.02, 0, .13 * swg], spine: [.02, 0, -.03 * swg], chest: [.04, .1 * swg, -.13 * swg], head: [-.1, -.1 * swg, .06 * swg] }); legs = true;
          SD.forEach((s, i) => { const [y, off] = cyc(ph + (i ? .5 : 0)), [y2, of2] = cyc(ph + (i ? 0 : .5)); hand(i, w, .34 - .14 * off, .32 + y * .84, .14 + .05 * off, [-.5, -.7, .9]); step(i, w, .24 - .12 * of2, Math.max(-.1, .2 + y2 * .5 * LEG / .8), sgn(i) * .15, .1 + .3 * of2); }); } }
      // up a bare wall: her legs drive it, the knee coming up under each reach
      { const L = p.climb, w = kk("wall", !!L && !!L.wallClimb && !hurt, .12, .1); if (w > .002) { const u = (((p.climbPh || 0) / (2 * Math.PI)) % 1 + 1) % 1; SD.forEach((s, i) => { const v = (u + (i === wi ? .1 : .6)) % 1, up = v < .32 ? ss(0, .32, v) : 1 - (v - .32) / .68, hy = H.y - ank; step(i, w, .3 - .16 * sin(Math.PI * Math.min(1, v / .32)), hy - LEG * lerp(.95, .4, up), sgn(i) * .16, -.35 + .5 * (1 - up)); }); const d = sin(2 * Math.PI * (u + .1)); H.y += w * .05 * d; add(w, { hips: [.1, 0, .09 * d], chest: [0, .12 * d, 0] }); } }
      // caught a ledge: her hands stay on its edge while she's drawn up past them, the elbows bending, the chest over, a knee up on top, then stood
      { const L = p.ledge, w = kk("ledge", !!L, .05, .12); if (L && e.lip) { _bw.copy(r.body.matrixWorld).invert(); const wz = r.body.getWorldPosition(new V3()).z; Z.lip = new V3(e.lip.x, e.lip.y, wz).applyMatrix4(_bw); Z.lipK = [L.pull || 0, L.over || 0]; }
        if (w > .002 && Z.lip) { const [pu, ov] = Z.lipK, l = Z.lip, hang = 1 - ss(0, .3, pu), sw = sin(T * 5.5) * .1 * hang, k = w * (1 - ss(.35, 1, ov)), kn = ss(.5, .95, pu), hy = H.y - ank;
          H.x += k * (-.1 * hang + sw * .4); add(k, { hips: [lerp(-.08, .25, ss(.2, .8, pu)) - sw * .5, 0], spine: [lerp(.02, .42, ss(.25, .85, pu))], chest: [lerp(.04, .6, ss(.25, .85, pu))], head: [lerp(-.3, -.35, pu)] }); legs = true;
          SD.forEach((s, i) => { hand(i, k, l.x + .06, l.y + .05, .2, [-.6, -.2 + .9 * ss(.4, .8, pu), .8], true); }); if (lv < 2) blade(k, -.3, .4, .85);
          step(fi, k, lerp(-.2 + sw, .34, kn), lerp(hy - LEG * .84, Math.max(l.y - 0, hy - LEG * .5), kn), undefined, lerp(.9, .1, kn)); step(wi, k, lerp(-.34 + sw * 1.3, -.1, ss(.3, 1, pu)), lerp(hy - LEG * .7, hy - LEG * .93, ss(.2, .8, pu)), undefined, .95); } }

      // on hands and knees, for real: her back level, each hand down with the knee across from it, the sword flat along the ground beside her
      let crawlK = 0; { const w = crawlK = kk("crawl", !!p.crawl && !hurt && !atk, .16, .16); if (w > .002) { const ph = (p.crawlPh || 0) / (2 * Math.PI) * 110 / 64, A = .2 * Math.min(1, .3 + sp / 90), cyc = u => { u = ((u % 1) + 1) % 1; return u < .5 ? [1 - 4 * u, 0] : [-1 + 4 * (u - .5), sin(Math.PI * (u - .5) * 2)]; }, sw2 = sin(2 * Math.PI * ph);
          const rk = C.shinL.r * .72, hy = L1 * .97 + rk; H.lerp(new V3(-.3, hy + .012 * Math.cos(4 * Math.PI * ph), .03 * sw2), w); trunk(w, { hips: [1.12, .07 * sw2, .05 * sw2], spine: [1.2, 0, 0], chest: [1.26, -.09 * sw2, -.06 * sw2], head: [.3 + .03 * sw2, -.05 * sw2] });
          SD.forEach((s, i) => { const [x, up] = cyc(ph + (i ? .5 : 0)), [x2, up2] = cyc(ph + (i ? 0 : .5)); hands[i].push({ w: i === big ? 0 : w, v: new V3(.36 + A * x, .1 + .11 * up, sgn(i) * .2), body: true, pole: new V3(-.5, .3, sgn(i) * .9) });
            const th = Math.asin(clamp(A * x2 * .8 / L1, -.8, .8)), q = about(Z1, th), kn = hip(i).addScaledVector(DOWN.clone().applyQuaternion(q), L1), dy = clamp((kn.y + .05 * up2 - rk) / L2, -.6, .6), a = -Math.PI / 2 + dy; D["thigh" + s].slerp(q, w); D["shin" + s].slerp(about(Z1, a), w); D["foot" + s].slerp(about(Z1, a - .95), w); });  } }

      // the roll: tucked in a ball, chin on her chest, and the ball sits on the ground (settle, below); the blade held out flat to the side, so it never goes under her
      let ball = 0; { const t = roll ? p.dodge.t / .4 : 9; ball = kk("roll", roll && t < .8, .06, .1); if (ball > .002) { trunk(ball, { hips: [-.25], spine: [.5], chest: [1.1], head: [1.55] }); D.thighL.slerp(about(Z1, 2.05), ball); D.thighR.slerp(about(Z1, 2.0), ball); D.shinL.slerp(about(Z1, -.35), ball); D.shinR.slerp(about(Z1, -.3), ball); D.footL.slerp(about(Z1, -.7), ball); D.footR.slerp(about(Z1, -.7), ball); hand(fi, ball, .36, -.42, .1, [0, 0, 1]); hand(wi, ball, .34, -.36, .16, [0, 0, 1]); blade(ball, .08, .05, 1); } }
      // knocked out: thrown back, down flat on her back, one small bounce, and there she stays
      let down = 0; { if (p.dead) { if (dt > 0) { if (g) Z.ko += dt; Z.koA = (Z.koA || 0) + dt; } const a = ss(0, .5, Z.koA || 0) * .75, t = Z.ko, fall = clamp(t / .17, 0, 1), bo = t > .17 ? Math.max(0, sin(Math.PI * clamp((t - .17) / .24, 0, 1))) * .13 : 0; down = lerp(a * .55, 1, fall * fall); const rt = 1.5 * down - bo, fl = fall * (1 - bo * 2);
          const w = Math.min(1, (Z.koA || 0) / .12), un = r.spin ? r.spin.rotation.z : 0, q = z => about(Z1, z - un); D.hips.slerp(q(rt), w); D.spine.slerp(q(rt - .1 * (1 - fl)), w); D.chest.slerp(q(rt + .12 * (1 - fl)), w); D.head.slerp(q(rt - .3 * (1 - fl) + .05 * fl).multiply(about(UP, .35 * fl)), w);
          const kb = 1 - fl; D.thighL.slerp(q(rt + lerp(.5, .55, fl)), w); D.shinL.slerp(q(rt + lerp(-.3, -.55, fl)), w); D.thighR.slerp(q(rt + lerp(.2, .04, fl)), w); D.shinR.slerp(q(rt + lerp(-.35, .02, fl)), w); D.footL.slerp(q(rt - .5), w); D.footR.slerp(about(X1, .3 * fl).multiply(q(rt - .2)), w);
          SD.forEach((s, i) => { if (i === big) return; const out = sgn(i) * lerp(.7, 1.15, fl), v = new V3(lerp(.55, .12, fl), lerp(.7, i ? .1 : .5, fl), out).normalize(), v2 = v.clone().add(new V3(.05, i ? .1 : .45, 0)).normalize(), tr = x => x.applyQuaternion(q(rt)), a1 = tr(v), a2 = tr(v2); if (Math.abs(a1.dot(a2)) > .999) a2.add(new V3(0, .06, 0)).normalize(); const f = a2.clone().addScaledVector(a1, -a2.dot(a1)).normalize(), [u1, f1] = api.hinge(a1, a2, f, 1); D["upperarm" + s].slerp(u1, w); D["forearm" + s].slerp(f1, w); D["hand" + s].slerp(f1, w); });
          if (hasSw) { const d = new V3(-.25, .06, sgn(wi)); bl.push([w, d.applyQuaternion(about(Z1, -un)).normalize()]); } } else { Z.ko = 0; Z.koA = 0; } }

      // swimming: one arm out in front, the other pulled down and through, the blade laid back along her
      { const w = kk("swim", (p.swim || p.dive) && !g && !busy, .2, .15), go = clamp(Math.hypot(sp, vy) / 160, 0, 1); if (dt > 0) Z.swP = (Z.swP || 0) + dt * (.55 + .75 * go); if (w > .002) { const L = i => la(i) + lf(i), stroke = (i, u) => { u = ((u % 1) + 1) % 1; const pull = ss(.12, .55, u), rec = ss(.6, 1, u), a = pull * 2.75 * (1 - rec), out = .12 + .5 * sin(Math.PI * clamp((u - .1) / .5, 0, 1)) + .15 * sin(Math.PI * rec), b = 1 - .3 * sin(Math.PI * rec) - .12 * sin(Math.PI * clamp((u - .15) / .4, 0, 1));
            hand(i, w * go, L(i) * b * sin(a) * .95, L(i) * b * Math.cos(a) * .95, out * .6, [.2, -.2, 1]); }; stroke(fi, Z.swP); if (big < 0) stroke(wi, Z.swP + .5); const s = sin(2 * Math.PI * Z.swP); add(w * go, { chest: [0, .3 * s * sgn(fi)], hips: [0, .12 * s * sgn(fi)] }); if (lv < 3) blade(w * (rose && lv ? 1 : go), -.12, -.98, .3);
            const kick = sin(T * 9); SD.forEach((s2, i) => { const a = .2 * kick * sgn(i); D["thigh" + s2].slerp(about(Z1, .02 + a), w * go * .85); D["shin" + s2].slerp(about(Z1, -.16 + a * .6 - .14 * Math.max(0, -kick * sgn(i))), w * go * .85); D["foot" + s2].slerp(about(Z1, -.9 + a), w * go * .8); }); } }

      // walking, starting, stopping and turning with the small sword: held back and low past her hip, off the ground (the clamp below does the rest)
      { const w = kk("walk", rose && hasSw && lv < 2 && g && !busy && !flip && (lv === 0 && sp > 30 && sp < 165 || p.brake || p.skid || p.mHaltT != null) && !p.crouch && !p.crawl && !p.block && !sig, .12, .26); if (w > .002) { const s = sin(p.gaitPh || 0) * (p.gaitAmt || 0); hand(wi, w, -.14 + .07 * s, -.5, .26, [-1, 0, .5]); blade(w, -.93, .02 + .03 * s, .36); } }
      // leaning into it, sprinting with the biggest weapon, and Camila's second size run with the fist out behind
      { const w = kk("haul", lv >= 3 && g && !busy && sp > 330, .25, .2); if (w > .002) { add(w, { hips: [.1], spine: [.24], chest: [.32], head: [-.16] }); sink(w * .05, w * .06); } }
      if (!rose && lv === 1 && big >= 0) { const ok = g && !busy && !flip && !fid && !sig && !charging && !p.crouch && !p.crawl && !p.block && !(p.jcharge > 0), a = kk("fistUp", ok && still, .22, .1), b = kk("fistBack", ok && sp > 60 && !p.brake && !p.skid && p.mHaltT == null, .18, .14), n = a + b;
        if (n > .002 && !Z.bigAir) Z.bigAir = [Math.min(1, n), (a * .8 - b * .95) / n, (a * (-.42 + .03 * sin(T * 2.3)) + b * (-.5 + .06 * sin((p.gaitPh || 0) * 2))) / n]; }   // (standing, it's held out in front of her, clear of her boots, which are the same red)
      // leaning on her second-size sword, standing: its point planted on the ground behind her, her weight rocking onto it and off
      { const w = kk("lean", rose && hasSw && lv === 1 && still && !fid && (p.leanK || 0) > .001, .9, .2), b = sin(T * 2.1), s = sin(T * .9); if (w > .002) { sink(w * (.02 - .016 * b), w * (-.05 + .035 * s)); add(w, { hips: [-.03, 0, .04 * s], spine: [-.04 - .02 * b, 0, -.03 * s], chest: [-.03 - .04 * b, .06 * s, -.03 * s], head: [.05, .1 * sin(T * .47)] }); hand(wi, w, -.4, -.36 - .012 * b, .2, [-.6, -.1, .8]); blade(w, -.5, -.95, .16); } }
      // down from a plunge: she stays low over it a moment, then pulls it free and stands
      { const pl = atk && /^atk_[rc]_plunge/.test(p.atkKind); if (pl) Z.plT = 0; else if (dt > 0) Z.plT = Math.min(9, (Z.plT ?? 9) + dt); const u = ss(.12, .42, Z.plT ?? 9), w = kk("pull", g && sp < 60 && !p.block && !p.crouch && (pl || !busy && (Z.plT ?? 9) < .52), .05, .26), free = ss(.24, .5, Z.plT ?? 9);
        if (w > .002) { hips(w, .02 - .1 * u, low(.6 + .14 * u)); step(ff, w, .24, 0, undefined, 0); step(bf, w, -.3, .04, undefined, .45); add(w, { spine: [.16 - .14 * u], chest: [.22 - .3 * u], head: [-.12] }); if (rose) { hand(wi, w, .46, lerp(-.34, .02, u) + .1 * free, .02, [-.2, -.6, .8]); hand(fi, w * (1 - .8 * free), .44, lerp(-.28, .06, u), .02, [-.2, -.6, .8]); blade(w, lerp(.42, .9, free), lerp(-.95, .3, free), .1); } } }
      // back-step (Camila's): pushed off the front foot, leant back away from it
      { const D2 = p.dodge, w = kk("dodge", !!D2 && !D2.roll && !D2.fwd && !D2.flip && !rose, .05, .12); if (w > .002 && D2) Z.dT = D2.t; if (w > .002) { const u = Z.dT || 0, a = ss(0, .1, u), hy = H.y - ank; add(w, { hips: [-.2 * a], spine: [-.3 * a], chest: [-.34 * a], head: [.3 * a] }); step(ff, w, lerp(.34, .44, a), Math.max(0, lerp(0, hy - LEG * .72, a)), undefined, lerp(.5, -.25, a)); step(bf, w, lerp(-.1, -.12, a), Math.max(0, lerp(0, hy - LEG * .82, a)), undefined, .4); } }
      // spinning round on the ground: up on one foot under the middle of her, the other drawn up beside it, so nothing skates round
      { if (dt > 0) { const v = o0.spin || 0, dv = Math.abs(Math.atan2(sin(v - (Z.sp0 ?? v)), Math.cos(v - (Z.sp0 ?? v)))) / dt; Z.sp0 = v; Z.spV = lerp(Z.spV || 0, dv, .5); } const w = kk("pivot", atk && g && !flip && Z.spV > 5 && !/^sw_c/.test(p.atkKind), .06, .1); if (w > .002) { H.x = lerp(H.x, 0, w); H.z = lerp(H.z, 0, w); sink(w * .03); step(fi, w, .02, .02, sgn(fi) * .01, .3); step(wi, w, -.12, .2 * LEG / .8, sgn(wi) * .1, .7); } }
      // blows that needed a hand: the slide's front leg right out, the wheel round one planted foot, the hooks thrown with the whole shoulder, the launcher's arm in front of her hair
      const kd = atk ? p.atkKind : ""; { const w = kk("slide", rose && kd === "slide_kick" || rose && /slide/.test(kd), .05, .1); if (w > .002) { const hy = low(.34); hips(w, -.22, hy); step(fi, w, LEG * .86, .06, undefined, -.5); step(wi, w, -.12, .02, sgn(wi) * .2, .7); add(w, { spine: [-.3], chest: [-.34], head: [.3] }); }
        const a = kk("hook", !rose && /^atk_c_(hook|airhook)$/.test(kd) && p.atkT > h0 - .03 && p.atkT < h1 + .16, .05, .14); if (a > .002) { add(a, { hips: [0, sgn(fi) * -.25], spine: [.05, sgn(fi) * -.35], chest: [.08, sgn(fi) * -.5], head: [0, sgn(fi) * .3] }); hand(fi, a, .62, -.03, -.1, [0, .2, 1]); }
        const c = kk("launch", !rose && kd === "atk_c_launch" && p.atkT > h0 + .03 && p.atkT < h1 + .16, .06, .14); if (c > .002) hand(wi, c, .46, .6, -.02, [.2, -.6, .8]); }

      // THE BURDEN (index.html, burLink): hand in hand, a hand held in her sister's, whatever else she's doing
      { const l = p.link, w = kk("link", !!l && !p.climb && !p.dead, .14, .12); if (l) Z.lk = l.v.clone().applyMatrix4(_bw.copy(r.body.matrixWorld).invert());
        if (w > .002 && Z.lk) hands[fi].push({ w, v: Z.lk.clone(), body: true, pole: new V3(-.2, -.7, sgn(fi) * .8) }); }

      // ── putting it on her: the arms go round with the chest, then to where a pose wants the hands; the legs to where the feet are
      if (!p.dead) { const dq = D.chest.clone().multiply(chest0.invert()); SD.forEach((s, i) => ARM.forEach(n => { D[n + s].premultiply(dq); })); }
      spine();
      if (legs && !p.dead) SD.forEach((s, i) => { const h = hip(i), t = foot[i]; if (g && !flip && ball < .01 && !p.crawl) t.y = Math.max(t.y, ank - .02); const u = t.clone().sub(h), mn = Math.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * Math.cos(LIM.knee)), d = clamp(u.length(), mn, LEG - .003); u.normalize(); const hx = X1.clone().applyQuaternion(D.hips), hy = UP.clone().applyQuaternion(D.hips), hz = Z1.clone().applyQuaternion(D.hips), v = hx.clone().multiplyScalar(-u.dot(hy)).addScaledVector(hy, u.dot(hx)); if (v.lengthSq() < 1e-6) v.copy(hx); v.normalize().addScaledVector(hz, sgn(i) * .16); v.addScaledVector(u, -v.dot(u)).normalize();
        const ca = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1), k = h.clone().addScaledVector(u, L1 * ca).addScaledVector(v, L1 * Math.sqrt(1 - ca * ca)), a = h.clone().addScaledVector(u, d), tt = k.clone().sub(h).normalize(), ts = a.clone().sub(k).normalize(), s0 = dn("shin" + s), [qT, qS] = api.hinge(tt, ts, v.clone().addScaledVector(tt, -v.dot(tt)).normalize(), -1), cr = crawlK > .002 ? crawlK : 0;
        if (cr) { qT.slerp(D["thigh" + s], cr); qS.slerp(D["shin" + s], cr); } D["thigh" + s] = qT; D["shin" + s] = qS;
        if (fq[i]) D["foot" + s] = fq[i]; if (cr < .5) { const fx = X1.clone().applyQuaternion(D["foot" + s]), rel = Math.atan2(-ts.x, -ts.y) - Math.atan2(-fx.y, Math.hypot(fx.x, fx.z) * (fx.x < 0 ? -1 : 1)), r1 = Math.atan2(sin(rel), Math.cos(rel)), ex = r1 - clamp(r1, -LIM.ankleDown - .15, LIM.ankleUp + .12); if (ex && !flip) D["foot" + s].premultiply(about(Z1, -ex)); } });
      const wrist = i => fk["S" + i].clone().addScaledVector(dn("upperarm" + SD[i]), la(i)).addScaledVector(dn("forearm" + SD[i]), lf(i));
      SD.forEach((s, i) => { if (!hands[i].length || i === big) return; const S0 = fk["S" + i], E = S0.clone().addScaledVector(dn("upperarm" + s), la(i)), T0 = wrist(i), P = E.clone(), fo = dn("forearm" + s); let hw = 0;
        hands[i].forEach(q => { const t = q.mouth ? fk.head.clone().add(new V3(C.head.a.x + C.head.r * .86, C.head.a.y - C.head.r * (rose ? .52 : 1.12), sgn(i) * .06).applyQuaternion(D.head)) : q.body ? q.v.clone() : q.v.clone().add(S0); T0.lerp(t, q.w); hw = Math.max(hw, q.w); if (q.pole) P.lerp(S0.clone().add(q.pole), q.w); });
        // out of her own chest and head
        const n = new V3(); ["chest", "spine", "head"].forEach(b => { const c = C[b]; if (!c) return; const a = c.a.clone().applyQuaternion(D[b]).add(fk[b]), z = c.b.clone().applyQuaternion(D[b]).add(fk[b]), m = (c.r + .07) * (b === "head" ? .92 : .9), [d] = near(T0, T0, a, z, n); if (d < m) T0.addScaledVector(n.lengthSq() > 1e-8 ? n.normalize() : n.set(0, 0, sgn(i)), m - d); });
        const [E1, W1] = two(S0, la(i), lf(i), T0, P, LIM.elbow), t = E1.clone().sub(S0).normalize(), v = W1.clone().sub(E1).normalize(), f = v.clone().addScaledVector(t, -v.dot(t)); if (f.lengthSq() < 1e-6) f.copy(X1); const [qU, qF] = api.hinge(t, v, f.normalize(), 1); D["upperarm" + s] = qU; D["forearm" + s] = qF; const hq = D["hand" + s]; hq.premultiply(new Q4().setFromUnitVectors(fo, v)); if (!(hasSw && i === wi)) hq.slerp(qF.clone(), hw * .85); });
      if (Z.bigAir && big >= 0) { const [w, x, y] = Z.bigAir, s = SD[big], a = dn("upperarm" + s).add(dn("forearm" + s)).normalize(), b = new V3(x, y, sgn(big) * .45).normalize(), q = new Q4().slerp(new Q4().setFromUnitVectors(a, b), w * .85); ARM.forEach(n => D[n + s].premultiply(q)); }

      // turning round, her arms trail behind her and swing in after
      if (dt > 0) { const dy = Math.atan2(sin(yawBody - (Z.yw ?? yawBody)), Math.cos(yawBody - (Z.yw ?? yawBody))) / dt; Z.yw = yawBody; Z.tv = lerp(Z.tv || 0, atk || flip || o0.spin ? 0 : clamp(dy, -24, 24), 1 - Math.exp(-dt / .045)); } if (Math.abs(Z.tv) > .4) SD.forEach((s, i) => { if (i === big) return; const q = about(UP, -clamp(Z.tv * .045, -.75, .75)); ARM.forEach(n => D[n + s].premultiply(q)); });
      // no jumps: outside of a blow, an arm goes only so far in a frame, and catches up over the next few
      { const free = atk && h0 !== null && p.atkT >= h0 - .03 && p.atkT < h1 + .05 || flip && !roll && !fid; SD.forEach((s, i) => { if (dt <= 0) { const q = Z.arm[i]; if (q && !free && i !== big) ARM.forEach(n => { D[n + s] = q[n].clone(); }); return; } const q = Z.arm[i], wind = atk && h0 !== null && p.atkT < h0 - .03, lim = (i === big ? 15 : hasSw && i === wi ? 26 : 19) * (wind ? 1.7 : 1) * DEG * dt * 60; if (q && !free) ARM.forEach(n => { D[n + s] = capTo(q[n], D[n + s], n === "upperarm" ? lim : lim * 1.35).clone(); }); Z.arm[i] = Object.fromEntries(ARM.map(n => [n, D[n + s].clone()])); }); }

      // out of a roll, a crawl, a climb or the water: her legs and hips carried over from there, not put down new
      { const odd = roll || p.crawl || p.climb || p.ledge || p.swim || p.dive || p.dead || Math.abs(Z.tv || 0) > 5; if (dt > 0) { Z.eT = odd ? .2 : Math.max(0, (Z.eT || 0) - dt); if (Z.lq && Z.eT > 0 && !(odd && !(Math.abs(Z.tv || 0) > 5 && !roll && !p.dead))) { const lim = 15 * DEG * dt * 60; SD.forEach(s => ["thigh", "shin", "foot"].forEach(n => { D[n + s] = capTo(Z.lq[n + s], D[n + s], lim).clone(); })); H.y = clamp(H.y, Z.hy - .07 * dt * 60, Z.hy + .07 * dt * 60); } Z.hy = H.y; Z.lq = {}; SD.forEach(s => ["thigh", "shin", "foot"].forEach(n => { Z.lq[n + s] = D[n + s].clone(); })); } }

      // the ground under her, as her body has it (her whole figure may be turned over): up, and how high a point is off it
      const Bm = r.body.matrixWorld, bi = _bw.copy(Bm).invert(), upB = new V3(0, 1, 0).transformDirection(bi), fy = r.root.getWorldPosition(new V3()).y, sc = new V3().setFromMatrixScale(Bm).y, high = v => (SWJ.copy(v).applyMatrix4(Bm).y - fy) / sc; if (!g) { const d0 = Number.isFinite(e.drop) ? e.drop : 9; Z.fl = -Math.max(0, d0) / sc; } else Z.fl = 0;
      // settle: rolling, or down on her back, she's moved up or down till the lowest of her rests on the ground
      { const w = Math.max(ball, p.dead && g ? clamp(Z.ko / .06, 0, 1) : 0); if (w > .002) { spine(); let lo = 9; const pt = (v, rr) => { lo = Math.min(lo, high(v) - rr); }; ["hips", "spine", "chest", "head"].forEach(n => { const c = C[n]; if (!c) return; const rr = c.r * (n === "head" ? 1.3 : .95); pt(c.a.clone().applyQuaternion(D[n]).add(fk[n]), rr); pt(c.b.clone().applyQuaternion(D[n]).add(fk[n]), rr); });
          SD.forEach((s, i) => { const h = hip(i), k = h.clone().addScaledVector(dn("thigh" + s), L1), a = k.clone().addScaledVector(dn("shin" + s), L2); pt(k, .1); pt(a, .13); pt(a.clone().add(new V3(.16, -.08, 0).applyQuaternion(D["foot" + s])), .05); }); const dy = -lo * w; H.addScaledVector(upB, dy); } }

      // her sword: along the way a pose wants it, never through the ground (it goes round the side of her instead), and never from one side to the other in a frame
      if (hasSw) { spine(); const s = ws, hq = "hand" + s, G = M.sw, ax = G.a.clone().applyQuaternion(G.lq).applyQuaternion(M.hang[hq].clone()), GS = api.blade[lv], sx = pr.inner.scale.x / GS.L, len = G.tb1 * sx + G.O.length() + .06, hw = G.rho.y * (pr.W || .17) / 2 * pr.inner.scale.y / GS.W;
        let d = ax.clone().applyQuaternion(D[hq]).normalize(); const d0 = d.clone(); bl.forEach(([w, v]) => { const q = new Q4().setFromUnitVectors(d, v); d = d.clone().applyQuaternion(new Q4().slerp(q, w)).normalize(); });
        const at = wrist(wi), hh = high(at) - Z.fl, sd = sgn(wi), inHit = atk && h0 !== null && p.atkT > h0 - .12 && p.atkT < h1 + .03, fix = v => { if (p.dead && !g) return v; const y = v.dot(upB), dip = inHit ? .1 : (lv >= 2 ? .06 : .03) - (bl.length || p.dead ? 0 : (lv < 2 ? .1 : 0) + .36 * ss(-.85, -.4, v.x)), eg = hw * Math.sqrt(Math.max(0, 1 - y * y)) * (lv >= 2 ? .55 : .8), mn = clamp((hh - eg + dip) / len, -.2, 1); if (y >= -mn) return v; const f = v.clone().addScaledVector(upB, -y), side = new V3(0, 0, 1).addScaledVector(upB, -upB.z).normalize(), fz = f.dot(side), rest = f.addScaledVector(side, -fz); const rr = Math.sqrt(Math.max(0, 1 - mn * mn)); let x = rest.length(); if (x > rr) { rest.multiplyScalar(rr / x); x = rr; }
          const z = Math.sqrt(Math.max(0, rr * rr - x * x)), sg = Math.abs(fz) > .25 && !Z.sg ? Math.sign(fz) : Z.sg || (Math.abs(fz) > .25 ? Math.sign(fz) : sd); if (dt > 0) Z.sgN = sg; return rest.addScaledVector(side, z * sg).addScaledVector(upB, -mn).normalize(); };
        Z.sgN = 0; let v = fix(d); Z.sg = Z.sgN;
        if (dt > 0 && Z.sl && !inHit && !(atk && h0 !== null && p.atkT < h0 && S.flowAll && p.atkT > .1) && !(flip && !roll && !p.dead)) { const lim = [17, 13, 10.5, 9][lv] * DEG * dt * 60 * (atk ? 1.7 : 1), an = Z.sl.angleTo(v); if (an > lim) { const axs = Z.sl.clone().cross(v); if (axs.lengthSq() < 1e-6) axs.copy(upB); v = fix(Z.sl.clone().applyAxisAngle(axs.normalize(), lim)); } }
        if (dt > 0) Z.sl = v.clone(); const tq = new Q4().setFromUnitVectors(d0, v); D[hq].premultiply(tq); if (dt > 0) p.mdTip = hh + v.dot(upB) * len; }

      UPQ.forEach(n => W.set(B[n], D[n].clone().multiply(R(n).q))); SD.forEach(s => { ["thigh", "shin", "foot"].forEach(n => W.set(B[n + s], D[n + s].clone().multiply(R(n + s).q))); ARM.forEach(n => W.set(B[n + s], D[n + s].clone().multiply(M.hang[n + s]))); });
    };
    return o;
  };
  return o;
})();
