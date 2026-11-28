/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Vue « graphe seul » dynamique, basée sur vis-network
 * (la bibliothèque JavaScript utilisée par pyvis).
 *
 * - Les sommets partent de leur position géographique (centrée sur l'origine,
 *   point vers lequel la gravité centrale de vis-network attire le graphe),
 *   puis la simulation physique les réorganise.
 * - « Dessin planaire » : calcule et anime un dessin sans croisement (PlanarLayout).
 * - Édition à la main : glisser les sommets ; double-clic sur une arête pour
 *   ajouter un point de pliage, double-clic sur un point de pliage pour le retirer.
 * - Les croisements d'arêtes sont comptés et marqués en direct.
 */
class GraphView {
  constructor(container, palette) {
    this.container = container;
    this.palette = palette;
    this.network = null;
    this.nodes = null;
    this.edges = null;
    this.regions = [];
    this.graph = [];
    this.physics = true;
    this.showCrossings = true;
    this.onNodeClick = null;
    this.onCrossings = null;      // callback(nombre de croisements)
    this._nodeCache = new Map();  // id -> signature du style courant
    this._edgeStyle = new Map();  // arête logique "u_v" -> { sig, style }
    this.chains = new Map();      // arête logique "u_v" -> [u, pli1, pli2, ..., v]
    this._bendCounter = 0;
    this._crossPts = [];
    this._crossCount = -1;
    this._anim = 0;               // jeton d'animation (annulation)
    this._autoFit = false;
  }

  static get available() {
    return typeof window.vis !== 'undefined' && !!window.vis.Network;
  }

  /** Interrompt l'animation en cours (et prévient son initiateur) */
  _cancel() {
    this._anim++;
    const f = this._onCancel;
    this._onCancel = null;
    if (f) f();
  }

  get isBuilt() {
    return this.network !== null;
  }

  /** Réglages physiques barnesHut (proches de ceux de pyvis) */
  _physicsOptions(enabled) {
    return {
      enabled,
      solver: 'barnesHut',
      barnesHut: {
        gravitationalConstant: -6000,
        centralGravity: 0.3,
        springLength: 95,
        springConstant: 0.04,
        damping: 0.09,
        avoidOverlap: 0.1
      },
      stabilization: { enabled: false }, // on voit les sommets quitter la carte
      minVelocity: 0.75
    };
  }

  build(regions, graph) {
    this.destroy();
    this.regions = regions;
    this.graph = graph;
    this._nodeCache.clear();
    this._edgeStyle.clear();
    this.chains.clear();
    this._crossCount = -1;

    // Coordonnées géographiques CENTRÉES sur l'origine, à une échelle
    // comparable à springLength
    const n = regions.length;
    const xs = regions.map(r => r.center.x), ys = regions.map(r => r.center.y);
    const mx = xs.reduce((a, b) => a + b, 0) / (n || 1);
    const my = ys.reduce((a, b) => a + b, 0) / (n || 1);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
    const k = Math.sqrt(n) * 90 / span;
    this._geo = regions.map(r => ({ x: (r.center.x - mx) * k, y: (r.center.y - my) * k }));

    const nodeData = regions.map((r, i) => ({
      id: i,
      label: String(i),
      x: this._geo[i].x,
      y: this._geo[i].y,
      title: `Région ${i} — ${graph[i].length} voisin${graph[i].length > 1 ? 's' : ''}`
    }));
    const edgeData = [];
    for (let u = 0; u < graph.length; u++) {
      for (const v of graph[u]) {
        if (u < v) {
          const id = u + '_' + v;
          this.chains.set(id, [u, v]);
          edgeData.push(this._segment(u, v, id));
        }
      }
    }

    this.nodes = new vis.DataSet(nodeData);
    this.edges = new vis.DataSet(edgeData);

    this.network = new vis.Network(this.container, { nodes: this.nodes, edges: this.edges }, {
      autoResize: true,
      nodes: {
        shape: 'circle',
        widthConstraint: { minimum: 26 },
        borderWidth: 1.5,
        font: { size: 13, face: 'system-ui, -apple-system, sans-serif' },
        color: { background: '#ffffff', border: '#1e1b4b' }
      },
      edges: {
        color: { color: '#a5a8c8', highlight: '#5546d9', hover: '#5546d9' },
        width: 1.5,
        smooth: false,
        selectionWidth: 1,
        hoverWidth: 1.5
      },
      physics: this._physicsOptions(this.physics),
      interaction: {
        hover: true,
        dragNodes: true,
        tooltipDelay: 150,
        keyboard: false,
        selectConnectedEdges: false
      }
    });

    // NB : vis-network remplit params.nodes / params.edges à partir de la
    // sélection courante, que l'on efface (voir plus bas). On détermine donc
    // nous-mêmes l'élément situé sous le pointeur.
    this.network.on('click', (params) => {
      const id = this.network.getNodeAt(params.pointer.DOM);
      if (typeof id === 'number' && this.onNodeClick) this.onNodeClick(id);
    });
    this.network.on('doubleClick', (params) => {
      const id = this.network.getNodeAt(params.pointer.DOM);
      if (typeof id === 'string') { this._removeBend(id); return; }
      if (id !== undefined) return;
      const seg = this._segmentAt(params.pointer.canvas);
      if (seg) this._addBend(seg, params.pointer.canvas);
    });
    // Pas de sélection persistante : elle masquerait les couleurs de l'algorithme
    this.network.on('selectNode', () => this.network.unselectAll());
    this.network.on('selectEdge', () => this.network.unselectAll());
    // Dès qu'on attrape un sommet, toute animation automatique s'arrête
    this.network.on('dragStart', (p) => { if (p.nodes.length) this._cancel(); });

    this.network.on('afterDrawing', (ctx) => this._drawCrossings(ctx));
    this.network.on('stabilized', () => {
      if (this._autoFit) { this._autoFit = false; this.fit(true); }
    });

    this._autoFit = this.physics;
    this.network.once('afterDrawing', () => this.fit(false));
  }

  destroy() {
    this._cancel();
    if (this.network) {
      this.network.destroy();
      this.network = null;
    }
    this.nodes = null;
    this.edges = null;
  }

  setPhysics(enabled) {
    this.physics = enabled;
    if (!this.network) return;
    if (enabled) { this._cancel(); this._autoFit = true; }
    this.network.setOptions({ physics: this._physicsOptions(enabled) });
  }

  /** Replace chaque sommet au centre de sa région (et coupe la physique) */
  resetGeographic() {
    if (!this.network) return;
    this.setPhysics(false);
    this.clearBends();
    this._cancel();
    this._animateTo(this._geo, 500, () => this.fit(true), this._anim);
  }

  fit(animate = true) {
    if (this.network) this.network.fit({ animation: animate ? { duration: 400 } : false });
  }

  zoomBy(factor) {
    if (!this.network) return;
    this.network.moveTo({ scale: this.network.getScale() * factor, animation: { duration: 150 } });
  }

  // -------------------------------------------------------------
  // Dessin planaire
  // -------------------------------------------------------------

  /**
   * Calcule un dessin sans croisement et l'anime (dessin de Tutte puis affinage).
   * Renvoie false si le graphe n'est pas planaire.
   */
  planarLayout(onProgress, onDone) {
    if (!this.network) return false;
    const res = PlanarLayout.compute(this.graph, this.regions.map(r => r.center));
    if (!res.planar) return false;

    this.setPhysics(false);
    this.clearBends();
    this._cancel();
    const token = this._anim;
    this._onCancel = () => { if (onDone) onDone(false); };
    this._animateTo(res.tutte, 600, () => {
      this.fit(true);
      const loop = () => {
        if (token !== this._anim) return;
        const t0 = performance.now();
        while (!res.done && performance.now() - t0 < 14) res.relax();
        this._setPositions(res.positions());
        if (onProgress) onProgress(res.progress);
        if (res.done) {
          // Agrandissement final : les cercles des sommets ont une taille fixe,
          // on écarte donc le dessin pour limiter leurs chevauchements
          const pts = res.positions();
          const s = this._spreadFactor(pts);
          const finish = () => { this._onCancel = null; this.fit(true); if (onDone) onDone(true); };
          if (s > 1.05) this._animateTo(pts.map(p => ({ x: p.x * s, y: p.y * s })), 400, finish, token);
          else finish();
        } else {
          requestAnimationFrame(loop);
        }
      };
      requestAnimationFrame(loop);
    }, token);
    return true;
  }

  /** Facteur d'échelle pour que 90 % des sommets soient à plus de 34 unités de leur plus proche voisin */
  _spreadFactor(pts) {
    const n = pts.length;
    if (n < 2) return 1;
    const step = Math.max(1, Math.floor(n / 600));
    const nn = [];
    for (let v = 0; v < n; v += step) {
      let best = Infinity;
      for (let u = 0; u < n; u++) {
        if (u !== v) best = Math.min(best, Math.hypot(pts[u].x - pts[v].x, pts[u].y - pts[v].y));
      }
      nn.push(best);
    }
    nn.sort((a, b) => a - b);
    const q = nn[Math.floor(nn.length * 0.1)] || 1;
    return Math.min(5, Math.max(1, 34 / q));
  }

  /** Positions exactes (getPositions() arrondit à l'entier, ce qui fausse le compte des croisements) */
  _exactPositions() {
    const body = this.network.body && this.network.body.nodes;
    if (!body) return this.network.getPositions();
    const out = {};
    for (const id of this.nodes.getIds()) {
      const nd = body[id];
      if (nd) out[id] = { x: nd.x, y: nd.y };
    }
    return out;
  }

  /** moveNode conserve les décimales (une mise à jour du DataSet tronque x et y à l'entier) */
  _setPositions(points) {
    points.forEach((p, i) => this.network.moveNode(i, p.x, p.y));
  }

  _animateTo(targets, duration, done, token) {
    const start = this._exactPositions();
    const t0 = performance.now();
    const step = (now) => {
      if (token !== this._anim || !this.network) return;
      const t = Math.min(1, (now - t0) / duration);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this._setPositions(targets.map((p, i) => ({
        x: start[i].x + (p.x - start[i].x) * e,
        y: start[i].y + (p.y - start[i].y) * e
      })));
      if (t < 1) requestAnimationFrame(step);
      else if (done) done();
    };
    requestAnimationFrame(step);
  }

  // -------------------------------------------------------------
  // Points de pliage des arêtes
  // -------------------------------------------------------------

  _segment(a, b, logical) {
    const seg = { id: `${a}>${b}`, from: a, to: b, logical, title: 'Double-clic : ajouter un point de pliage' };
    const st = this._edgeStyle.get(logical);
    if (st) Object.assign(seg, st.style);
    return seg;
  }

  /** Segment d'arête le plus proche d'un point (tolérance de 8 pixels écran) */
  _segmentAt(pt) {
    const pos = this._exactPositions();
    const tol = 8 / this.network.getScale();
    let best = null, bestD = tol * tol;
    for (const e of this.edges.get({ fields: ['id', 'from', 'to'] })) {
      const a = pos[e.from], b = pos[e.to];
      if (!a || !b) continue;
      const d = PlanarLayout._pointSegDist2(pt.x, pt.y, a.x, a.y, b.x, b.y);
      if (d < bestD) { bestD = d; best = e.id; }
    }
    return best;
  }

  _addBend(segId, point) {
    const seg = this.edges.get(segId);
    if (!seg) return;
    const chain = this.chains.get(seg.logical);
    const i = chain.findIndex((x, k) => x === seg.from && chain[k + 1] === seg.to);
    if (i < 0) return;
    const h = 'h' + (++this._bendCounter);
    this.nodes.add({
      id: h, x: point.x, y: point.y, shape: 'dot', size: 5, physics: false,
      color: { background: '#5546d9', border: '#ffffff', highlight: { background: '#f59e0b', border: '#ffffff' },
               hover: { background: '#f59e0b', border: '#ffffff' } },
      borderWidth: 1.5, title: 'Point de pliage — glisser pour déplacer, double-clic pour supprimer'
    });
    chain.splice(i + 1, 0, h);
    this.edges.remove(segId);
    this.edges.add([this._segment(seg.from, h, seg.logical), this._segment(h, seg.to, seg.logical)]);
  }

  _removeBend(h) {
    for (const [logical, chain] of this.chains) {
      const i = chain.indexOf(h);
      if (i < 0) continue;
      const a = chain[i - 1], b = chain[i + 1];
      this.edges.remove([`${a}>${h}`, `${h}>${b}`]);
      chain.splice(i, 1);
      this.edges.add(this._segment(a, b, logical));
      this.nodes.remove(h);
      return;
    }
  }

  clearBends() {
    if (!this.network) return;
    const handles = [];
    const segs = [];
    for (const [logical, chain] of this.chains) {
      if (chain.length === 2) continue;
      handles.push(...chain.slice(1, -1));
      for (let k = 0; k + 1 < chain.length; k++) segs.push(`${chain[k]}>${chain[k + 1]}`);
      const u = chain[0], v = chain[chain.length - 1];
      this.chains.set(logical, [u, v]);
    }
    if (!handles.length) return;
    this.edges.remove(segs);
    this.nodes.remove(handles);
    const fresh = [];
    for (const [logical, chain] of this.chains) {
      if (!this.edges.get(`${chain[0]}>${chain[1]}`)) fresh.push(this._segment(chain[0], chain[1], logical));
    }
    this.edges.add(fresh);
  }

  // -------------------------------------------------------------
  // Croisements
  // -------------------------------------------------------------

  _drawCrossings(ctx) {
    if (!this.network) return;
    const segs = this.edges.get({ fields: ['from', 'to'] }).map(e => [e.from, e.to]);
    const now = performance.now();
    if (segs.length < 2500 || !this._lastCross || now - this._lastCross > 500) {
      this._lastCross = now;
      this._crossPts = PlanarLayout.crossings(segs, this._exactPositions());
      if (this._crossPts.length !== this._crossCount) {
        this._crossCount = this._crossPts.length;
        if (this.onCrossings) this.onCrossings(this._crossCount);
      }
    }
    if (!this.showCrossings || this._crossPts.length === 0) return;
    const r = 5 / this.network.getScale();
    ctx.save();
    ctx.strokeStyle = '#d93d56';
    ctx.fillStyle = 'rgba(217, 61, 86, 0.25)';
    ctx.lineWidth = 1.5 / this.network.getScale();
    for (const p of this._crossPts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  get crossingCount() {
    return Math.max(0, this._crossCount);
  }

  // -------------------------------------------------------------
  // Styles (couleurs de l'algorithme / du mode manuel)
  // -------------------------------------------------------------

  /**
   * state = { colors, mergedBorders:Set, activeRegion, kempeChain, conflicts:Set,
   *           showNumbers, highlightMerged }
   */
  update(state) {
    if (!this.network) return;
    const kempe = new Set(state.kempeChain || []);
    const conflictNodes = new Set();
    for (const key of state.conflicts) key.split('_').forEach(n => conflictNodes.add(Number(n)));

    const nodeUpdates = [];
    for (let i = 0; i < this.regions.length; i++) {
      const ci = state.colors[i];
      const bg = (ci !== null && ci !== undefined) ? this.palette.getColor(ci) : '#ffffff';
      let border = '#1e1b4b', bw = 1.5, size = 13;
      if (kempe.has(i)) { border = '#ec4899'; bw = 4; }
      if (conflictNodes.has(i)) { border = '#d93d56'; bw = 4; }
      if (i === state.activeRegion) { border = '#f59e0b'; bw = 5; size = 16; }
      const label = state.showNumbers ? String(i) : ' ';
      const sig = `${bg}|${border}|${bw}|${size}|${label}`;
      if (this._nodeCache.get(i) === sig) continue;
      this._nodeCache.set(i, sig);
      nodeUpdates.push({
        id: i,
        label,
        borderWidth: bw,
        color: {
          background: bg, border,
          highlight: { background: bg, border },
          hover: { background: bg, border: border === '#1e1b4b' ? '#5546d9' : border }
        },
        font: { size, color: this.palette.textColorFor(bg) }
      });
    }
    if (nodeUpdates.length) this.nodes.update(nodeUpdates);

    const edgeUpdates = [];
    for (const [logical, chain] of this.chains) {
      let color = '#a5a8c8', width = 1.5, dashes = false;
      if (state.highlightMerged && state.mergedBorders.has(logical)) { color = '#f59e0b'; width = 6; }
      if (state.conflicts.has(logical)) { color = '#d93d56'; width = 4; dashes = [6, 4]; }
      const sig = `${color}|${width}|${dashes}`;
      const prev = this._edgeStyle.get(logical);
      if (prev && prev.sig === sig) continue;
      const style = { width, dashes, color: { color, highlight: color, hover: color } };
      this._edgeStyle.set(logical, { sig, style });
      for (let k = 0; k + 1 < chain.length; k++) {
        edgeUpdates.push({ id: `${chain[k]}>${chain[k + 1]}`, ...style });
      }
    }
    if (edgeUpdates.length) this.edges.update(edgeUpdates);
  }
}

window.GraphView = GraphView;
