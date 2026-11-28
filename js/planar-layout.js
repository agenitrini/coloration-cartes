/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Dessin planaire (sans croisement d'arêtes) d'un graphe.
 *
 *  1. Test de planarité « Left-Right » (Brandes), portage de l'implémentation
 *     de networkx (check_planarity), qui fournit un plongement combinatoire :
 *     l'ordre cyclique des voisins autour de chaque sommet.
 *  2. Ajout d'arêtes fictives pour rendre le graphe 2-connexe (portage de
 *     networkx.triangulate_embedding) ; la plus grande face devient la face
 *     extérieure, et chaque face intérieure est triangulée par un sommet
 *     fictif placé en son centre.
 *  3. Dessin barycentrique de Tutte : la face extérieure est placée sur un
 *     cercle, chaque autre sommet au barycentre de ses voisins. Le théorème
 *     de Tutte (Floater) garantit un dessin sans aucun croisement.
 *  4. Affinage : les sommets sont écartés par des forces (ressorts, répulsion,
 *     attraction douce vers la position géographique) mais un déplacement
 *     n'est accepté que s'il ne crée aucun croisement.
 */
class PlanarLayout {

  // ===================================================================
  // 1. Plongement combinatoire
  // ===================================================================

  /** Plongement vide : emb[v] = Map(voisin -> { cw, ccw }), leftmost[v] */
  static _newEmbedding(n) {
    return { emb: Array.from({ length: n }, () => new Map()), leftmost: new Array(n).fill(null) };
  }

  static _addHalfEdge(E, s, e, { cw = null, ccw = null } = {}) {
    const succ = E.emb[s];
    if (succ.size === 0) {
      succ.set(e, { cw: e, ccw: e });
      E.leftmost[s] = e;
      return;
    }
    if (cw !== null) {
      const refCcw = succ.get(cw).ccw;
      succ.set(e, { cw, ccw: refCcw });
      succ.get(refCcw).cw = e;
      succ.get(cw).ccw = e;
      if (cw === E.leftmost[s]) E.leftmost[s] = e;
    } else if (ccw !== null) {
      const refCw = succ.get(ccw).cw;
      succ.set(e, { cw: refCw, ccw });
      succ.get(refCw).ccw = e;
      succ.get(ccw).cw = e;
    } else {
      throw new Error('référence cw/ccw manquante');
    }
  }

  static _addHalfEdgeFirst(E, s, e) {
    this._addHalfEdge(E, s, e, { cw: E.emb[s].size ? E.leftmost[s] : null });
  }

  static _nextFaceHalfEdge(E, v, w) {
    return [w, E.emb[w].get(v).ccw];
  }

  /** Sommets de la face située à droite de la demi-arête (v, w) */
  static _traverseFace(E, v, w, marked) {
    const face = [v];
    marked.add(v + ',' + w);
    let prev = v, cur = w;
    const incoming = E.emb[v].get(w).cw;
    let guard = 0;
    while (cur !== v || prev !== incoming) {
      face.push(cur);
      [prev, cur] = this._nextFaceHalfEdge(E, prev, cur);
      const key = prev + ',' + cur;
      if (marked.has(key) || ++guard > 1e6) throw new Error('plongement invalide');
      marked.add(key);
    }
    return face;
  }

  static _faces(E) {
    const marked = new Set();
    const faces = [];
    E.emb.forEach((succ, v) => {
      for (const w of succ.keys()) {
        if (!marked.has(v + ',' + w)) faces.push(this._traverseFace(E, v, w, marked));
      }
    });
    return faces;
  }

  /**
   * Test de planarité Left-Right. Renvoie un plongement, ou null si le graphe
   * n'est pas planaire.
   */
  static lrEmbedding(n, adj) {
    let m = 0;
    adj.forEach(nb => { m += nb.length; });
    m /= 2;
    if (n > 2 && m > 3 * n - 6) return null;

    const key = (v, w) => v * n + w;
    const src = (e) => Math.floor(e / n);
    const dst = (e) => e % n;

    const height = new Int32Array(n).fill(-1);
    const parentEdge = new Float64Array(n).fill(-1);
    const lowpt = new Map(), lowpt2 = new Map(), nesting = new Map();
    const oriented = new Set();
    const dgOut = Array.from({ length: n }, () => []);
    const roots = [];

    const dfsOrientation = (v) => {
      const e = parentEdge[v];
      for (const w of adj[v]) {
        if (oriented.has(key(v, w)) || oriented.has(key(w, v))) continue;
        const vw = key(v, w);
        oriented.add(vw);
        dgOut[v].push(w);
        lowpt.set(vw, height[v]);
        lowpt2.set(vw, height[v]);
        if (height[w] === -1) { // arête d'arbre
          parentEdge[w] = vw;
          height[w] = height[v] + 1;
          dfsOrientation(w);
        } else {                 // arête retour
          lowpt.set(vw, height[w]);
        }
        nesting.set(vw, 2 * lowpt.get(vw) + (lowpt2.get(vw) < height[v] ? 1 : 0));
        if (e !== -1) {
          const le = lowpt.get(e), lvw = lowpt.get(vw);
          if (lvw < le) {
            lowpt2.set(e, Math.min(le, lowpt2.get(vw)));
            lowpt.set(e, lvw);
          } else if (lvw > le) {
            lowpt2.set(e, Math.min(lowpt2.get(e), lvw));
          } else {
            lowpt2.set(e, Math.min(lowpt2.get(e), lowpt2.get(vw)));
          }
        }
      }
    };

    for (let v = 0; v < n; v++) {
      if (height[v] === -1) {
        height[v] = 0;
        roots.push(v);
        dfsOrientation(v);
      }
    }

    const orderedAdjs = dgOut.map((list, v) =>
      list.slice().sort((a, b) => nesting.get(key(v, a)) - nesting.get(key(v, b))));

    // --- Phase de test ---
    const ref = new Map(), side = new Map();
    const stackBottom = new Map(), lowptEdge = new Map();
    const S = [];
    const top = () => (S.length ? S[S.length - 1] : null);
    const iv = (low = null, high = null) => ({ low, high });
    const empty = (I) => I.low === null && I.high === null;
    const conflicting = (I, b) => !empty(I) && lowpt.get(I.high) > lowpt.get(b);
    const lowest = (P) => {
      if (empty(P.left)) return lowpt.get(P.right.low);
      if (empty(P.right)) return lowpt.get(P.left.low);
      return Math.min(lowpt.get(P.left.low), lowpt.get(P.right.low));
    };
    const swap = (P) => { const t = P.left; P.left = P.right; P.right = t; };
    const getSide = (e) => (side.has(e) ? side.get(e) : 1);

    const addConstraints = (ei, e) => {
      const P = { left: iv(), right: iv() };
      for (;;) {
        const Q = S.pop();
        if (!empty(Q.left)) swap(Q);
        if (!empty(Q.left)) return false;
        if (lowpt.get(Q.right.low) > lowpt.get(e)) {
          if (empty(P.right)) P.right = { ...Q.right };
          else ref.set(P.right.low, Q.right.high);
          P.right.low = Q.right.low;
        } else {
          ref.set(Q.right.low, lowptEdge.get(e));
        }
        if (top() === stackBottom.get(ei)) break;
      }
      while (S.length && (conflicting(top().left, ei) || conflicting(top().right, ei))) {
        const Q = S.pop();
        if (conflicting(Q.right, ei)) swap(Q);
        if (conflicting(Q.right, ei)) return false;
        if (P.right.low !== null) ref.set(P.right.low, Q.right.high);
        if (Q.right.low !== null) P.right.low = Q.right.low;
        if (empty(P.left)) P.left = { ...Q.left };
        else ref.set(P.left.low, Q.left.high);
        P.left.low = Q.left.low;
      }
      if (!(empty(P.left) && empty(P.right))) S.push(P);
      return true;
    };

    const removeBackEdges = (e) => {
      const u = src(e);
      while (S.length && lowest(top()) === height[u]) {
        const P = S.pop();
        if (P.left.low !== null) side.set(P.left.low, -1);
      }
      if (S.length) {
        const P = S.pop();
        while (P.left.high !== null && dst(P.left.high) === u) P.left.high = ref.has(P.left.high) ? ref.get(P.left.high) : null;
        if (P.left.high === null && P.left.low !== null) {
          ref.set(P.left.low, P.right.low);
          side.set(P.left.low, -1);
          P.left.low = null;
        }
        while (P.right.high !== null && dst(P.right.high) === u) P.right.high = ref.has(P.right.high) ? ref.get(P.right.high) : null;
        if (P.right.high === null && P.right.low !== null) {
          ref.set(P.right.low, P.left.low);
          side.set(P.right.low, -1);
          P.right.low = null;
        }
        S.push(P);
      }
      if (lowpt.get(e) < height[u] && S.length) {
        const hl = top().left.high, hr = top().right.high;
        if (hl !== null && (hr === null || lowpt.get(hl) > lowpt.get(hr))) ref.set(e, hl);
        else ref.set(e, hr);
      }
    };

    const dfsTesting = (v) => {
      const e = parentEdge[v];
      for (const w of orderedAdjs[v]) {
        const ei = key(v, w);
        stackBottom.set(ei, top());
        if (ei === parentEdge[w]) {
          if (!dfsTesting(w)) return false;
        } else {
          lowptEdge.set(ei, ei);
          S.push({ left: iv(), right: iv(ei, ei) });
        }
        if (lowpt.get(ei) < height[v]) {
          if (w === orderedAdjs[v][0]) lowptEdge.set(e, lowptEdge.get(ei));
          else if (!addConstraints(ei, e)) return false;
        }
      }
      if (e !== -1) removeBackEdges(e);
      return true;
    };

    for (const r of roots) if (!dfsTesting(r)) return null;

    // --- Phase de plongement ---
    const sign = (e) => {
      const r = ref.has(e) ? ref.get(e) : null;
      if (r !== null) {
        side.set(e, getSide(e) * sign(r));
        ref.set(e, null);
      }
      return getSide(e);
    };
    for (let v = 0; v < n; v++) {
      for (const w of dgOut[v]) {
        const e = key(v, w);
        nesting.set(e, sign(e) * nesting.get(e));
      }
    }

    const E = this._newEmbedding(n);
    for (let v = 0; v < n; v++) {
      orderedAdjs[v] = dgOut[v].slice().sort((a, b) => nesting.get(key(v, a)) - nesting.get(key(v, b)));
      let prev = null;
      for (const w of orderedAdjs[v]) {
        this._addHalfEdge(E, v, w, { ccw: prev });
        prev = w;
      }
    }

    const leftRef = new Array(n).fill(null), rightRef = new Array(n).fill(null);
    const dfsEmbedding = (v) => {
      for (const w of orderedAdjs[v]) {
        const ei = key(v, w);
        if (ei === parentEdge[w]) {
          this._addHalfEdgeFirst(E, w, v);
          leftRef[v] = w;
          rightRef[v] = w;
          dfsEmbedding(w);
        } else if (getSide(ei) === 1) {
          this._addHalfEdge(E, w, v, { ccw: rightRef[w] });
        } else {
          this._addHalfEdge(E, w, v, { cw: leftRef[w] });
          leftRef[w] = v;
        }
      }
    };
    for (const r of roots) dfsEmbedding(r);
    return E;
  }

  // ===================================================================
  // 2. Triangulation (la face extérieure est conservée)
  // ===================================================================

  static _addEdgeInFace(E, v1, v2, v3) {
    // ajoute l'arête v1—v3 dans la face qui contient v1 → v2 → v3
    this._addHalfEdge(E, v1, v3, { ccw: v2 });
    this._addHalfEdge(E, v3, v1, { cw: v2 });
  }

  static _makeBiconnected(E, start, out, counted) {
    if (counted.has(start + ',' + out)) return [];
    counted.add(start + ',' + out);
    let v1 = start, v2 = out;
    const face = [start];
    const faceSet = new Set(face);
    let [, v3] = this._nextFaceHalfEdge(E, v1, v2);
    let guard = 0;
    while ((v2 !== start || v3 !== out) && ++guard < 1e6) {
      if (faceSet.has(v2) && !E.emb[v1].has(v3) && v1 !== v3) {
        // v2 rencontré deux fois : on ajoute une arête pour la 2-connexité
        this._addEdgeInFace(E, v1, v2, v3);
        counted.add(v2 + ',' + v3);
        counted.add(v3 + ',' + v1);
        v2 = v1;
      } else if (!faceSet.has(v2)) {
        faceSet.add(v2);
        face.push(v2);
      }
      v1 = v2;
      [v2, v3] = this._nextFaceHalfEdge(E, v2, v3);
      counted.add(v1 + ',' + v2);
    }
    return face;
  }

  /** Rend le graphe connexe puis 2-connexe (toutes les faces deviennent des cycles simples) */
  static _biconnect(E, n) {
    // Connexité : relier les composantes entre elles
    const comp = new Int32Array(n).fill(-1);
    const reps = [];
    for (let s = 0; s < n; s++) {
      if (comp[s] !== -1) continue;
      reps.push(s);
      comp[s] = s;
      const stack = [s];
      while (stack.length) {
        const x = stack.pop();
        for (const y of E.emb[x].keys()) if (comp[y] === -1) { comp[y] = s; stack.push(y); }
      }
    }
    for (let i = 0; i + 1 < reps.length; i++) {
      const a = reps[i], b = reps[i + 1];
      this._addHalfEdge(E, a, b, { cw: E.emb[a].size ? E.leftmost[a] : null });
      this._addHalfEdge(E, b, a, { cw: E.emb[b].size ? E.leftmost[b] : null });
    }
    // 2-connexité : arête ajoutée dès qu'un sommet apparaît deux fois autour d'une face
    const counted = new Set();
    for (let v = 0; v < n; v++) {
      let w = E.leftmost[v];
      const startW = w;
      const nbrs = [];
      if (w !== null) do { nbrs.push(w); w = E.emb[v].get(w).cw; } while (w !== startW);
      for (const x of nbrs) this._makeBiconnected(E, v, x, counted);
    }
  }

  // ===================================================================
  // 3. Dessin de Tutte (gradient conjugué sur le laplacien)
  // ===================================================================

  static _tutte(n, nbrs, outer, R, weight = () => 1) {
    const pos = new Float64Array(2 * n);
    const fixed = new Uint8Array(n);
    outer.forEach((v, k) => {
      const a = (2 * Math.PI * k) / outer.length;
      pos[2 * v] = R * Math.cos(a);
      pos[2 * v + 1] = R * Math.sin(a);
      fixed[v] = 1;
    });
    const free = [];
    for (let v = 0; v < n; v++) if (!fixed[v]) free.push(v);
    const idx = new Int32Array(n).fill(-1);
    free.forEach((v, i) => { idx[v] = i; });
    const m = free.length;
    if (m === 0) return pos;

    const W = nbrs.map((list, v) => list.map(u => weight(v, u)));
    const Wsum = W.map(ws => ws.reduce((a, b) => a + b, 0));
    for (const dim of [0, 1]) {
      const b = new Float64Array(m);
      free.forEach((v, i) => {
        nbrs[v].forEach((u, k) => { if (fixed[u]) b[i] += W[v][k] * pos[2 * u + dim]; });
      });
      const mul = (x, out) => {
        for (let i = 0; i < m; i++) {
          const v = free[i];
          let s = Wsum[v] * x[i];
          const list = nbrs[v], ws = W[v];
          for (let k = 0; k < list.length; k++) if (!fixed[list[k]]) s -= ws[k] * x[idx[list[k]]];
          out[i] = s;
        }
      };
      const x = new Float64Array(m);
      const r = Float64Array.from(b), p = Float64Array.from(b), Ap = new Float64Array(m);
      // Précision maximale : le dessin de Tutte peut entasser des sommets à 1e-5 près
      let rr = r.reduce((s, t) => s + t * t, 0);
      const tol = 1e-30 * Math.max(1, rr);
      for (let it = 0; it < 20 * m + 100 && rr > tol; it++) {
        mul(p, Ap);
        let pAp = 0;
        for (let i = 0; i < m; i++) pAp += p[i] * Ap[i];
        const alpha = rr / pAp;
        let rr2 = 0;
        for (let i = 0; i < m; i++) { x[i] += alpha * p[i]; r[i] -= alpha * Ap[i]; rr2 += r[i] * r[i]; }
        const beta = rr2 / rr;
        for (let i = 0; i < m; i++) p[i] = r[i] + beta * p[i];
        rr = rr2;
      }
      free.forEach((v, i) => { pos[2 * v + dim] = x[i]; });
    }
    return pos;
  }

  // ===================================================================
  // Géométrie
  // ===================================================================

  static _orient(ax, ay, bx, by, cx, cy) {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  }

  /** Croisement propre de [a,b] et [c,d] (extrémités communes exclues par l'appelant) */
  static segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
    const d1 = this._orient(cx, cy, dx, dy, ax, ay);
    const d2 = this._orient(cx, cy, dx, dy, bx, by);
    const d3 = this._orient(ax, ay, bx, by, cx, cy);
    const d4 = this._orient(ax, ay, bx, by, dx, dy);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  static intersection(ax, ay, bx, by, cx, cy, dx, dy) {
    const den = (ax - bx) * (cy - dy) - (ay - by) * (cx - dx);
    const t = ((ax - cx) * (cy - dy) - (ay - cy) * (cx - dx)) / den;
    return { x: ax + t * (bx - ax), y: ay + t * (by - ay) };
  }

  static _pointSegDist2(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy;
    let t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = ax + t * vx - px, qy = ay + t * vy - py;
    return qx * qx + qy * qy;
  }

  /** Rotation (+ symétrie éventuelle) qui aligne au mieux pos sur geo (Procuste) */
  static _alignTo(pos, geo, n) {
    const best = { score: -Infinity };
    for (const flip of [1, -1]) {
      let sc = 0, ss = 0;
      for (let v = 0; v < n; v++) {
        const x = pos[2 * v], y = flip * pos[2 * v + 1], gx = geo[2 * v], gy = geo[2 * v + 1];
        sc += x * gx + y * gy;
        ss += x * gy - y * gx;
      }
      const score = Math.hypot(sc, ss);
      if (score > best.score) Object.assign(best, { score, flip, angle: Math.atan2(ss, sc) });
    }
    const c = Math.cos(best.angle), s = Math.sin(best.angle);
    for (let v = 0; v < n; v++) {
      const x = pos[2 * v], y = best.flip * pos[2 * v + 1];
      pos[2 * v] = c * x - s * y;
      pos[2 * v + 1] = s * x + c * y;
    }
  }

  // ===================================================================
  // API
  // ===================================================================

  /**
   * graph : listes d'adjacence ; geoPoints : [{x, y}] (positions géographiques).
   * Renvoie { planar:false } ou { planar:true, positions:[{x,y}], relax(): nb de sommets déplacés, done }
   */
  static compute(graph, geoPoints) {
    const n = graph.length;
    const adj = graph.map(nb => Array.from(new Set(nb)).filter(w => w !== undefined));
    const edges = [];
    adj.forEach((nb, u) => nb.forEach(v => { if (u < v) edges.push([u, v]); }));

    // Géographie centrée-réduite
    const geo = new Float64Array(2 * n);
    let mx = 0, my = 0;
    geoPoints.forEach(p => { mx += p.x; my += p.y; });
    mx /= n || 1; my /= n || 1;
    let rms = 0;
    geoPoints.forEach((p, v) => {
      geo[2 * v] = p.x - mx; geo[2 * v + 1] = p.y - my;
      rms += geo[2 * v] ** 2 + geo[2 * v + 1] ** 2;
    });
    rms = Math.sqrt(rms / (n || 1)) || 1;

    const L = 70;                                   // longueur d'arête visée
    // Rayon du disque de dessin : assez grand pour n sommets, et pour l'anneau
    // des voisins du sommet de plus fort degré
    const maxDeg = Math.max(...adj.map(nb => nb.length));
    const R = L * Math.max(Math.sqrt(n / Math.PI) * 1.25, (maxDeg / (2 * Math.PI)) * 1.1);

    if (n <= 2) {
      const positions = Array.from({ length: n }, (_, v) => ({ x: v * L, y: 0 }));
      return { planar: true, positions, relax: () => 0 };
    }

    const E = this.lrEmbedding(n, adj);
    if (!E) return { planar: false };

    this._biconnect(E, n);
    const faces = this._faces(E).map(f => Array.from(new Set(f)));
    const baseNbrs = E.emb.map(m => Array.from(m.keys()));

    // Dessin de Tutte pour une face extérieure donnée : les autres faces non
    // triangulaires reçoivent un sommet fictif central (étoilement), ce qui
    // évite de créer des sommets de très haut degré.
    const tutteFor = (outerIdx) => {
      const nb = baseNbrs.map(l => l.slice());
      faces.forEach((f, j) => {
        if (j === outerIdx || f.length <= 3) return;
        const d = nb.length;
        nb.push(f.slice());
        for (const v of f) nb[v].push(d);
      });
      const deg = nb.map(l => l.length);
      // Poids symétriques qui atténuent l'attraction des sommets de fort degré
      // (une région « mer » voisine de 40 départements écraserait sinon le dessin)
      const mode = PlanarLayout.weightMode;
      const weight = mode === 'uniform' ? () => 1
        : mode === 'inv' ? (u, v) => 1 / (deg[u] * deg[v])
        : (u, v) => 1 / Math.sqrt(deg[u] * deg[v]);
      return this._tutte(nb.length, nb, faces[outerIdx], R, weight).slice(0, 2 * n);
    };

    // Qualité : nombre de paires de sommets trop proches (grille de hachage)
    const crowding = (p) => {
      const cell = L * 0.35, grid = new Map();
      let bad = 0;
      for (let v = 0; v < n; v++) {
        const gx = Math.floor(p[2 * v] / cell), gy = Math.floor(p[2 * v + 1] / cell);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (const u of grid.get((gx + dx) + ',' + (gy + dy)) || []) {
            if (Math.hypot(p[2 * u] - p[2 * v], p[2 * u + 1] - p[2 * v + 1]) < cell) bad++;
          }
        }
        const k = gx + ',' + gy;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(v);
      }
      return bad;
    };

    // On essaie les plus grandes faces comme face extérieure et on garde le meilleur dessin
    // Candidats : les plus grandes faces, et les faces les plus éloignées du
    // sommet de plus fort degré (une « mer » voisine de presque toutes les
    // régions se dessine bien mieux au centre, entourée de ses voisines).
    const nCand = n > 800 ? 3 : n > 300 ? 8 : 16;
    let hub = 0;
    for (let v = 1; v < n; v++) if (adj[v].length > adj[hub].length) hub = v;
    const dist = new Int32Array(n).fill(n);
    dist[hub] = 0;
    for (let q = [hub], h = 0; h < q.length; h++) {
      for (const w of adj[q[h]]) if (dist[w] === n) { dist[w] = dist[q[h]] + 1; q.push(w); }
    }
    const remote = faces.map(f => Math.min(...f.map(v => dist[v])));
    const ids = faces.map((f, i) => i);
    const bySize = ids.slice().sort((i, j) => faces[j].length - faces[i].length);
    const byRemote = ids.slice().sort((i, j) => remote[j] - remote[i] || faces[j].length - faces[i].length);
    const candidates = Array.from(new Set([...bySize.slice(0, nCand), ...byRemote.slice(0, nCand)]));
    let pos = null, best = Infinity;
    for (const i of candidates) {
      const p = tutteFor(i);
      const c = crowding(p);
      if (c < best) { best = c; pos = p; }
      if (c === 0) break;
    }

    for (let v = 0; v < 2 * n; v++) geo[v] *= (R * 0.75) / rms;
    this._alignTo(pos, geo, n);

    const positions = () => Array.from({ length: n }, (_, v) => ({ x: pos[2 * v], y: pos[2 * v + 1] }));
    const tutte = positions();

    // --- 4. Affinage qui préserve la planarité ---
    const incident = Array.from({ length: n }, () => []);
    edges.forEach(([a, b], i) => { incident[a].push(i); incident[b].push(i); });
    const minGap2 = (L * 0.22) ** 2;
    let temperature = L * 0.6;
    const passes = 150;
    let pass = 0;

    const eps2 = (L * 0.004) ** 2;
    const validMove = (v, qx, qy) => {
      const ox = pos[2 * v], oy = pos[2 * v + 1];
      // 1) aucune arête incidente à v ne doit croiser une autre arête,
      //    ni passer (quasiment) sur un autre sommet
      for (const ei of incident[v]) {
        const [a, b] = edges[ei];
        const w = a === v ? b : a;
        const wx = pos[2 * w], wy = pos[2 * w + 1];
        for (let j = 0; j < edges.length; j++) {
          const [c, d] = edges[j];
          if (c === v || d === v || c === w || d === w) continue;
          if (this.segmentsCross(qx, qy, wx, wy, pos[2 * c], pos[2 * c + 1], pos[2 * d], pos[2 * d + 1])) return false;
        }
        for (let u = 0; u < n; u++) {
          if (u === v || u === w) continue;
          const ux = pos[2 * u], uy = pos[2 * u + 1];
          const dNew = this._pointSegDist2(ux, uy, qx, qy, wx, wy);
          if (dNew < eps2 && dNew < 0.25 * this._pointSegDist2(ux, uy, ox, oy, wx, wy)) return false;
        }
      }
      // 2) v ne doit pas se poser sur une arête non incidente (seuil relatif :
      //    dans les zones très denses, les distances sont bien inférieures à eps)
      for (let j = 0; j < edges.length; j++) {
        const [c, d] = edges[j];
        if (c === v || d === v) continue;
        const cx = pos[2 * c], cy = pos[2 * c + 1], dx = pos[2 * d], dy = pos[2 * d + 1];
        const dNew = this._pointSegDist2(qx, qy, cx, cy, dx, dy);
        if (dNew < eps2 && dNew < 0.25 * this._pointSegDist2(ox, oy, cx, cy, dx, dy)) return false;
      }
      return true;
    };

    const relax = () => {
      if (pass >= passes) return 0;
      pass++;
      let moved = 0;
      const k2 = L * L;
      for (let v = 0; v < n; v++) {
        const x = pos[2 * v], y = pos[2 * v + 1];
        let fx = 0, fy = 0;
        for (const u of adj[v]) {            // ressorts (arêtes réelles uniquement)
          const dx = pos[2 * u] - x, dy = pos[2 * u + 1] - y;
          const d = Math.hypot(dx, dy) || 1e-6;
          fx += (dx * d) / L; fy += (dy * d) / L;
        }
        for (let u = 0; u < n; u++) {        // répulsion
          if (u === v) continue;
          const dx = x - pos[2 * u], dy = y - pos[2 * u + 1];
          const d2 = dx * dx + dy * dy;
          if (d2 > 9 * k2) continue;
          const d2s = Math.max(d2, 1e-6);
          fx += (dx * k2) / d2s; fy += (dy * k2) / d2s;
        }
        for (let j = 0; j < edges.length; j++) {   // répulsion des arêtes trop proches
          const [c, d] = edges[j];
          if (c === v || d === v) continue;
          const cx = pos[2 * c], cy = pos[2 * c + 1], ex = pos[2 * d] - cx, ey = pos[2 * d + 1] - cy;
          const l2 = ex * ex + ey * ey || 1e-9;
          const t = Math.max(0, Math.min(1, ((x - cx) * ex + (y - cy) * ey) / l2));
          const dx = x - (cx + t * ex), dy = y - (cy + t * ey);
          const d2 = dx * dx + dy * dy;
          if (d2 > minGap2 * 4) continue;
          const d2s = Math.max(d2, 1e-6);
          fx += (dx * k2 * 0.5) / d2s; fy += (dy * k2 * 0.5) / d2s;
        }
        fx += 0.08 * (geo[2 * v] - x);       // souvenir de la géographie
        fy += 0.08 * (geo[2 * v + 1] - y);
        const f = Math.hypot(fx, fy);
        if (f < 1e-9) continue;
        // Pas adaptatif : les zones très denses du dessin de Tutte exigent de tout petits pas
        let step = Math.min(f, temperature);
        for (let tries = 0; tries < 30 && step > 1e-7; tries++) {
          const qx = x + (fx / f) * step, qy = y + (fy / f) * step;
          if (validMove(v, qx, qy)) { pos[2 * v] = qx; pos[2 * v + 1] = qy; moved++; break; }
          step /= 2;
        }
      }
      temperature = Math.max(L * 0.03, temperature * 0.97);
      return moved;
    };

    return {
      planar: true,
      tutte,
      positions,
      relax,
      get done() { return pass >= passes; },
      get progress() { return pass / passes; }
    };
  }

  /**
   * Croisements d'un dessin : segments = [[idA, idB], ...], pos = id -> {x, y}.
   * Renvoie la liste des points de croisement.
   */
  static crossings(segments, pos) {
    const pts = [];
    const S = segments.map(([a, b]) => {
      const p = pos[a], q = pos[b];
      return { a, b, ax: p.x, ay: p.y, bx: q.x, by: q.y,
        minx: Math.min(p.x, q.x), maxx: Math.max(p.x, q.x), miny: Math.min(p.y, q.y), maxy: Math.max(p.y, q.y) };
    });
    S.sort((s, t) => s.minx - t.minx);
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      for (let j = i + 1; j < S.length && S[j].minx <= s.maxx; j++) {
        const t = S[j];
        if (t.miny > s.maxy || t.maxy < s.miny) continue;
        if (s.a === t.a || s.a === t.b || s.b === t.a || s.b === t.b) continue;
        if (this.segmentsCross(s.ax, s.ay, s.bx, s.by, t.ax, t.ay, t.bx, t.by)) {
          pts.push(this.intersection(s.ax, s.ay, s.bx, s.by, t.ax, t.ay, t.bx, t.by));
        }
      }
    }
    return pts;
  }
}

PlanarLayout.weightMode = 'inv';
window.PlanarLayout = PlanarLayout;
