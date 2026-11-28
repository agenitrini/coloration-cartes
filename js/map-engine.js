/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Moteur de rendu et de segmentation de carte
 * Gère le canvas interactif, la segmentation d'image, le pan/zoom et l'affichage du graphe dual.
 */
class MapEngine {
  constructor(canvas, overlayCanvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas.getContext('2d');

    this.width = 0;
    this.height = 0;

    // Données de segmentation
    this.labels = null;   // Int32Array (largeur * hauteur) : -2 = frontière, >=0 = index de région
    this.regions = [];    // [{ id, pixels: Int32Array, center: {x, y} }]
    this.graph = [];      // [[voisins...], ...]
    this.sharedFrontiers = new Map(); // "u_v" -> Int32Array des pixels de frontière partagée

    // État visuel
    this.currentColors = [];          // [colorIndex ou null, ...]
    this.mergedBorders = new Set();   // "u_v"
    this.activeRegion = null;
    this.kempeChain = null;
    this.palette = null;
    this.conflictRegions = new Set(); // paires "u_v" en conflit (mode manuel)

    // Mode manuel
    this.manualMode = false;
    this.onRegionClick = null; // callback(regionIndex)
    this.onAfterRender = null; // callback() après chaque rendu (synchronisation des vues)

    // Options d'affichage
    this.showNumbers = options.showNumbers !== false;
    this.showDualGraph = options.showDualGraph || false;
    this.highlightMerged = options.highlightMerged !== false;
    this.graphOnly = false; // masque la carte et ne garde que le graphe dual

    // Pan & Zoom (coordonnées CSS)
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.isDragging = false;
    this.dragStart = { x: 0, y: 0 };
    this._mouseDownPos = null; // pour distinguer clic et glisser

    this.initEvents();
  }

  setPalette(palette) {
    this.palette = palette;
  }

  /** Taille CSS de la zone d'affichage */
  _viewSize() {
    const c = this.canvas.parentElement;
    return { w: c.clientWidth || 800, h: c.clientHeight || 600 };
  }

  _zoomAt(px, py, factor) {
    const newScale = Math.min(10, Math.max(0.1, this.scale * factor));
    this.panX = px - (px - this.panX) * (newScale / this.scale);
    this.panY = py - (py - this.panY) * (newScale / this.scale);
    this.scale = newScale;
    this.draw();
  }

  /**
   * Région sous un point écran (coordonnées relatives au canvas).
   * Un clic sur une frontière noire est rattaché à la région la plus proche.
   * En mode graphe seul, on cherche le sommet le plus proche.
   */
  regionAt(canvasX, canvasY) {
    if (!this.labels) return -1;
    const mx = (canvasX - this.panX) / this.scale;
    const my = (canvasY - this.panY) / this.scale;

    if (this.graphOnly) {
      const maxDist = 16 / this.scale;
      let best = -1, bestD = maxDist;
      for (let r = 0; r < this.regions.length; r++) {
        const c = this.regions[r].center;
        const d = Math.hypot(c.x - mx, c.y - my);
        if (d < bestD) { bestD = d; best = r; }
      }
      return best;
    }

    const x0 = Math.round(mx), y0 = Math.round(my);
    const W = this.width, H = this.height;
    let best = -1, bestD = Infinity;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = x0 + dx, y = y0 + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const l = this.labels[y * W + x];
        if (l >= 0 && l < this.regions.length) {
          const d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = l; }
        }
      }
    }
    return best;
  }

  initEvents() {
    const el = this.overlayCanvas;

    // Zoom molette centré sur la souris
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      this._zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });

    // Glisser (pan) ou clic (mode manuel)
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this._mouseDownPos = { x: e.clientX, y: e.clientY };
      this.dragStart = { x: e.clientX - this.panX, y: e.clientY - this.panY };
      if (!this.manualMode) el.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isDragging) return;
      this.panX = e.clientX - this.dragStart.x;
      this.panY = e.clientY - this.dragStart.y;
      this.draw();
    });

    window.addEventListener('mouseup', (e) => {
      if (!this.isDragging) return;
      const wasDrag = this._mouseDownPos &&
        (Math.abs(e.clientX - this._mouseDownPos.x) > 5 ||
         Math.abs(e.clientY - this._mouseDownPos.y) > 5);
      this.isDragging = false;
      this._mouseDownPos = null;
      el.style.cursor = '';

      if (this.manualMode && !wasDrag && this.onRegionClick) {
        const rect = el.getBoundingClientRect();
        const r = this.regionAt(e.clientX - rect.left, e.clientY - rect.top);
        if (r >= 0) this.onRegionClick(r);
      }
    });

    // Tactile : glisser à un doigt, pincer pour zoomer, toucher pour colorier
    let lastTouchDist = 0;
    let tapStart = null;
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        this.isDragging = true;
        this.dragStart = { x: t.clientX - this.panX, y: t.clientY - this.panY };
        tapStart = { x: t.clientX, y: t.clientY };
      } else if (e.touches.length === 2) {
        this.isDragging = false;
        tapStart = null;
        lastTouchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    }, { passive: true });

    el.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1 && this.isDragging) {
        const t = e.touches[0];
        if (tapStart && Math.hypot(t.clientX - tapStart.x, t.clientY - tapStart.y) > 8) tapStart = null;
        this.panX = t.clientX - this.dragStart.x;
        this.panY = t.clientY - this.dragStart.y;
        this.draw();
      } else if (e.touches.length === 2) {
        const [a, b] = e.touches;
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (lastTouchDist > 0) {
          const rect = el.getBoundingClientRect();
          const cx = (a.clientX + b.clientX) / 2 - rect.left;
          const cy = (a.clientY + b.clientY) / 2 - rect.top;
          this._zoomAt(cx, cy, dist / lastTouchDist);
        }
        lastTouchDist = dist;
      }
    }, { passive: true });

    el.addEventListener('touchend', (e) => {
      if (tapStart && this.manualMode && this.onRegionClick && e.changedTouches.length === 1) {
        const rect = el.getBoundingClientRect();
        const t = e.changedTouches[0];
        const r = this.regionAt(t.clientX - rect.left, t.clientY - rect.top);
        if (r >= 0) this.onRegionClick(r);
      }
      tapStart = null;
      this.isDragging = false;
      lastTouchDist = 0;
    }, { passive: true });
  }

  fitToView() {
    if (!this.width || !this.height) return;
    const { w, h } = this._viewSize();
    this.scale = Math.min((w - 40) / this.width, (h - 40) / this.height, 1.5);
    this.panX = (w - this.width * this.scale) / 2;
    this.panY = (h - this.height * this.scale) / 2;
    this.draw();
  }

  zoomIn() {
    const { w, h } = this._viewSize();
    this._zoomAt(w / 2, h / 2, 1.25);
  }

  zoomOut() {
    const { w, h } = this._viewSize();
    this._zoomAt(w / 2, h / 2, 0.8);
  }

  resetZoom() {
    this.fitToView();
  }

  /**
   * Charge une carte (image + métadonnées éventuelles)
   */
  async loadMap(mapInfo) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        this.width = img.naturalWidth || img.width;
        this.height = img.naturalHeight || img.height;
        this.canvas.width = this.width;
        this.canvas.height = this.height;
        this.segmentImage(img, mapInfo);
        this.fitToView();
        resolve(this);
      };
      img.onerror = (err) => reject(err);
      img.src = mapInfo.dataUrl || mapInfo.imagePath;
    });
  }

  /**
   * Segmentation pixel par pixel (flood-fill BFS), graphe d'adjacence
   * et frontières partagées.
   */
  segmentImage(img, mapInfo) {
    const W = this.width;
    const H = this.height;
    const total = W * H;

    const offCanvas = document.createElement('canvas');
    offCanvas.width = W;
    offCanvas.height = H;
    const offCtx = offCanvas.getContext('2d');
    offCtx.fillStyle = '#ffffff';            // les zones transparentes comptent comme blanches
    offCtx.fillRect(0, 0, W, H);
    offCtx.drawImage(img, 0, 0);
    const data = offCtx.getImageData(0, 0, W, H).data;

    // Binarisation : la carte de base est strictement noir & blanc
    const bw = new Uint8ClampedArray(total * 4);
    const labels = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
      const x = i % W, y = (i / W) | 0;
      const isBorder = lum < 128 || x === 0 || y === 0 || x === W - 1 || y === H - 1;
      labels[i] = isBorder ? -2 : -1;
      const v = lum < 128 ? 0 : 255;
      bw[idx] = bw[idx + 1] = bw[idx + 2] = v;
      bw[idx + 3] = 255;
    }
    this.baseImageData = new ImageData(bw, W, H);
    this.currentImageData = new ImageData(new Uint8ClampedArray(bw), W, H);

    // Composantes connexes (4-connexité)
    const raw = [];
    const queue = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      if (labels[i] !== -1) continue;
      const rawId = raw.length;
      let head = 0, tail = 0;
      queue[tail++] = i;
      labels[i] = rawId;
      let sumX = 0, sumY = 0;
      while (head < tail) {
        const curr = queue[head++];
        const cx = curr % W, cy = (curr / W) | 0;
        sumX += cx; sumY += cy;
        if (cx > 0 && labels[curr - 1] === -1) { labels[curr - 1] = rawId; queue[tail++] = curr - 1; }
        if (cx < W - 1 && labels[curr + 1] === -1) { labels[curr + 1] = rawId; queue[tail++] = curr + 1; }
        if (cy > 0 && labels[curr - W] === -1) { labels[curr - W] = rawId; queue[tail++] = curr - W; }
        if (cy < H - 1 && labels[curr + W] === -1) { labels[curr + W] = rawId; queue[tail++] = curr + W; }
      }
      raw.push({
        id: rawId,
        pixels: queue.slice(0, tail),
        center: { x: sumX / tail, y: sumY / tail }
      });
    }

    // Les artéfacts de moins de 15 pixels sont ignorés (assimilés à de la frontière)
    const big = raw.filter(r => r.pixels.length >= 15);
    const remap = new Int32Array(raw.length).fill(-2);
    let precomputedGraph = null;

    if (mapInfo && mapInfo.centers && mapInfo.graph) {
      // Association avec les régions précalculées par MapColoring.py :
      // centre le plus proche, pondéré par l'écart de taille. Les plus grandes
      // régions sont associées d'abord ; les petites (même < 15 px) sont admises.
      const minCount = Math.min(...mapInfo.centers.map(c => c.count || Infinity));
      const candidates = raw.filter(r => r.pixels.length >= Math.min(15, Math.max(1, Math.floor(minCount / 2))));
      const order = mapInfo.centers.map((_, i) => i)
        .sort((a, b) => (mapInfo.centers[b].count || 0) - (mapInfo.centers[a].count || 0));
      const used = new Set();
      this.regions = new Array(mapInfo.centers.length);
      for (const i of order) {
        const target = mapInfo.centers[i];
        let best = null, bestCost = Infinity;
        for (const r of candidates) {
          if (used.has(r.id)) continue;
          const d = Math.hypot(r.center.x - target.x, r.center.y - target.y);
          const sizeGap = target.count ? Math.abs(Math.log(r.pixels.length / target.count)) : 0;
          const cost = (d + 1) * (1 + sizeGap);
          if (cost < bestCost) { bestCost = cost; best = r; }
        }
        const center = { x: target.x, y: target.y };
        if (!best) { this.regions[i] = { id: i, pixels: new Int32Array(0), center }; continue; }
        used.add(best.id);
        remap[best.id] = i;
        this.regions[i] = { id: i, pixels: best.pixels, center };
      }
      precomputedGraph = mapInfo.graph.map(nb => nb.slice());
    } else {
      this.regions = big.map((r, idx) => {
        remap[r.id] = idx;
        return { id: idx, pixels: r.pixels, center: { x: Math.round(r.center.x), y: Math.round(r.center.y) } };
      });
    }

    for (let i = 0; i < total; i++) {
      if (labels[i] >= 0) labels[i] = remap[labels[i]];
    }
    this.labels = labels;
    this.graph = precomputedGraph || this._buildAdjacency();

    // Frontières partagées (pixels noirs proches à la fois de u et de v)
    this.sharedFrontiers.clear();
    const frontierLists = new Map();
    for (let i = 0; i < total; i++) {
      if (labels[i] !== -2) continue;
      const cx = i % W, cy = (i / W) | 0;
      const touching = [];
      for (let dy = -2; dy <= 2; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= W) continue;
          const l = labels[ny * W + nx];
          if (l >= 0 && !touching.includes(l)) touching.push(l);
        }
      }
      for (let a = 0; a < touching.length; a++) {
        for (let b = a + 1; b < touching.length; b++) {
          const key = Math.min(touching[a], touching[b]) + '_' + Math.max(touching[a], touching[b]);
          let list = frontierLists.get(key);
          if (!list) frontierLists.set(key, list = []);
          list.push(i);
        }
      }
    }
    for (const [k, list] of frontierLists) {
      this.sharedFrontiers.set(k, new Int32Array(list));
    }

    this.currentColors = new Array(this.regions.length).fill(null);
    this.mergedBorders.clear();
    this.activeRegion = null;
    this.kempeChain = null;
    this.conflictRegions = new Set();
    this.render();
  }

  /**
   * Même règle que MapColoring.py (sontvoisins) : deux régions sont voisines
   * si leurs frontières partagent deux pixels 4-adjacents. Deux régions qui ne
   * se touchent que par un coin ne sont donc PAS voisines.
   */
  _buildAdjacency() {
    const W = this.width, H = this.height, labels = this.labels;
    const adj = Array.from({ length: this.regions.length }, () => new Set());
    const z4 = (i) => {
      const x = i % W, y = (i / W) | 0, out = [];
      const add = (n) => { const l = labels[n]; if (l >= 0 && !out.includes(l)) out.push(l); };
      if (x > 0) add(i - 1);
      if (x < W - 1) add(i + 1);
      if (y > 0) add(i - W);
      if (y < H - 1) add(i + W);
      return out;
    };
    for (let i = 0; i < W * H; i++) {
      if (labels[i] !== -2) continue;
      const a = z4(i);
      if (a.length < 2) continue;
      const x = i % W, y = (i / W) | 0;
      for (const q of [x < W - 1 ? i + 1 : -1, y < H - 1 ? i + W : -1]) {
        if (q < 0 || labels[q] !== -2) continue;
        const common = z4(q).filter(l => a.includes(l));
        for (let s = 0; s < common.length; s++) {
          for (let t = s + 1; t < common.length; t++) {
            adj[common[s]].add(common[t]);
            adj[common[t]].add(common[s]);
          }
        }
      }
    }
    return adj.map(s => Array.from(s).sort((a, b) => a - b));
  }

  /**
   * Met à jour l'état visuel (appelé par le Player à chaque étape)
   */
  updateState(step) {
    if (!step) return;
    this.currentColors = step.colors ? step.colors.slice() : new Array(this.regions.length).fill(null);
    this.mergedBorders = new Set(step.mergedBorders || []);
    this.activeRegion = step.activeRegion !== undefined ? step.activeRegion : null;
    this.kempeChain = step.kempeChain || null;
    this.render();
  }

  /**
   * Rendu complet : recalcul des pixels colorés puis dessin de la vue.
   */
  render() {
    if (!this.baseImageData) return;
    this._paintPixels();
    this.draw();
    if (this.onAfterRender) this.onAfterRender();
  }

  _paintPixels() {
    const curData = this.currentImageData.data;
    curData.set(this.baseImageData.data);

    if (this.palette) {
      for (let r = 0; r < this.regions.length; r++) {
        const colorIdx = this.currentColors[r];
        if (colorIdx === null || colorIdx === undefined) continue;
        const rgb = this.palette.getRgb(colorIdx);
        const px = this.regions[r].pixels;
        for (let p = 0; p < px.length; p++) {
          const idx = px[p] * 4;
          curData[idx] = rgb.r;
          curData[idx + 1] = rgb.g;
          curData[idx + 2] = rgb.b;
        }
      }
    }

    // Frontières fusionnées (Euler / Kempe) : peintes de la couleur de la super-région
    if (this.highlightMerged && this.mergedBorders.size > 0) {
      for (const key of this.mergedBorders) {
        const borderPixels = this.sharedFrontiers.get(key);
        if (!borderPixels) continue;
        const [u, v] = key.split('_').map(Number);
        const cu = this.currentColors[u], cv = this.currentColors[v];
        const colIdx = (cu !== null && cu !== undefined) ? cu : cv;
        const rgb = (colIdx !== null && colIdx !== undefined && this.palette)
          ? this.palette.getRgb(colIdx) : { r: 255, g: 255, b: 255 };
        for (let p = 0; p < borderPixels.length; p++) {
          const idx = borderPixels[p] * 4;
          curData[idx] = rgb.r;
          curData[idx + 1] = rgb.g;
          curData[idx + 2] = rgb.b;
        }
      }
    }

    this.ctx.putImageData(this.currentImageData, 0, 0);
  }

  /**
   * Dessin de la vue (pan / zoom) sans recalcul des pixels.
   */
  draw() {
    if (!this.baseImageData) return;

    // Taille du canvas d'affichage, en tenant compte de la densité de l'écran (Retina)
    const { w: cw, h: ch } = this._viewSize();
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    if (this.overlayCanvas.width !== bw || this.overlayCanvas.height !== bh) {
      this.overlayCanvas.width = bw;
      this.overlayCanvas.height = bh;
    }

    const octx = this.overlayCtx;
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, bw, bh);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.translate(this.panX, this.panY);
    octx.scale(this.scale, this.scale);

    const s = this.scale;
    const graphVisible = this.graphOnly || this.showDualGraph;

    if (this.graphOnly) {
      octx.fillStyle = '#ffffff';
      octx.fillRect(0, 0, this.width, this.height);
      octx.strokeStyle = '#e2e5f0';
      octx.lineWidth = 1 / s;
      octx.strokeRect(0, 0, this.width, this.height);
    } else {
      // Lissage uniquement en dézoom (sinon les traits fins de 1 px disparaissent)
      octx.imageSmoothingEnabled = s * dpr < 1;
      octx.drawImage(this.canvas, 0, 0);
    }

    const center = (r) => this.regions[r]?.center;

    // Arêtes du graphe dual
    if (graphVisible && this.graph) {
      octx.strokeStyle = this.graphOnly ? '#a5a8c8' : 'rgba(79, 70, 229, 0.45)';
      octx.lineWidth = (this.graphOnly ? 1.5 : 2) / s;
      octx.beginPath();
      for (let u = 0; u < this.graph.length; u++) {
        const cu = center(u);
        if (!cu) continue;
        for (const v of this.graph[u]) {
          const cv = center(v);
          if (u < v && cv) { octx.moveTo(cu.x, cu.y); octx.lineTo(cv.x, cv.y); }
        }
      }
      octx.stroke();

      // Arêtes contractées (frontières effacées par Euler / Kempe)
      if (this.highlightMerged && this.mergedBorders.size > 0) {
        octx.strokeStyle = this.graphOnly ? 'rgba(245, 158, 11, 0.85)' : 'rgba(245, 158, 11, 0.55)';
        octx.lineWidth = (this.graphOnly ? 6 : 3) / s;
        octx.lineCap = 'round';
        octx.beginPath();
        for (const key of this.mergedBorders) {
          const [u, v] = key.split('_').map(Number);
          const cu = center(u), cv = center(v);
          if (cu && cv) { octx.moveTo(cu.x, cu.y); octx.lineTo(cv.x, cv.y); }
        }
        octx.stroke();
        octx.lineCap = 'butt';
      }
    }

    // Arêtes en conflit (mode manuel)
    if (this.conflictRegions && this.conflictRegions.size > 0) {
      octx.strokeStyle = '#d93d56';
      octx.lineWidth = 3 / s;
      octx.setLineDash([6 / s, 4 / s]);
      octx.beginPath();
      for (const key of this.conflictRegions) {
        const [u, v] = key.split('_').map(Number);
        const cu = center(u), cv = center(v);
        if (cu && cv) { octx.moveTo(cu.x, cu.y); octx.lineTo(cv.x, cv.y); }
      }
      octx.stroke();
      octx.setLineDash([]);
    }

    // Sommets du graphe dual (remplis avec la couleur de la région)
    const nodeR = (this.graphOnly ? 11 : 5) / s;
    if (graphVisible) {
      for (let u = 0; u < this.regions.length; u++) {
        const cu = center(u);
        if (!cu) continue;
        const ci = this.currentColors[u];
        const colored = ci !== null && ci !== undefined && this.palette;
        octx.fillStyle = colored ? this.palette.getColor(ci) : (this.graphOnly ? '#ffffff' : '#4f46e5');
        octx.strokeStyle = this.graphOnly ? '#1e1b4b' : '#312e81';
        octx.lineWidth = 1.5 / s;
        octx.beginPath();
        octx.arc(cu.x, cu.y, nodeR, 0, 2 * Math.PI);
        octx.fill();
        octx.stroke();
      }
    }

    const ring = (r, radius, stroke, fill, width) => {
      const c = center(r);
      if (!c) return;
      if (fill) {
        octx.fillStyle = fill;
        octx.beginPath();
        octx.arc(c.x, c.y, radius + 4 / s, 0, 2 * Math.PI);
        octx.fill();
      }
      octx.strokeStyle = stroke;
      octx.lineWidth = width / s;
      octx.beginPath();
      octx.arc(c.x, c.y, radius, 0, 2 * Math.PI);
      octx.stroke();
    };

    // Chaîne de Kempe
    if (this.kempeChain && this.kempeChain.length > 0) {
      for (const node of this.kempeChain) ring(node, Math.max(14 / s, nodeR + 3 / s), '#ec4899', 'rgba(236, 72, 153, 0.25)', 3);
    }

    // Régions en conflit
    if (this.conflictRegions && this.conflictRegions.size > 0) {
      const nodes = new Set();
      for (const key of this.conflictRegions) key.split('_').forEach(n => nodes.add(Number(n)));
      for (const node of nodes) ring(node, Math.max(20 / s, nodeR + 4 / s), '#d93d56', this.graphOnly ? null : 'rgba(217, 61, 86, 0.18)', 4);
    }

    // Région active
    if (this.activeRegion !== null && this.activeRegion !== undefined) {
      ring(this.activeRegion, Math.max(18 / s, nodeR + 5 / s), '#f59e0b', 'rgba(245, 158, 11, 0.25)', 4);
    }

    // Numéros des régions (taille constante à l'écran)
    if (this.showNumbers && (this.graphOnly || s > 0.3)) {
      const fontSize = (this.graphOnly ? 11 : 12) / s;
      octx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      for (let r = 0; r < this.regions.length; r++) {
        const c = center(r);
        if (!c) continue;
        const text = String(r);
        if (this.graphOnly) {
          const ci = this.currentColors[r];
          const hex = (ci !== null && ci !== undefined && this.palette) ? this.palette.getColor(ci) : '#ffffff';
          octx.fillStyle = this.palette ? this.palette.textColorFor(hex) : '#1e1b4b';
          octx.fillText(text, c.x, c.y + 0.5 / s);
          continue;
        }
        const tw = octx.measureText(text).width;
        octx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        octx.beginPath();
        octx.roundRect(c.x - tw / 2 - 3 / s, c.y - fontSize / 2 - 2 / s, tw + 6 / s, fontSize + 4 / s, 3 / s);
        octx.fill();
        octx.fillStyle = '#1e1b4b';
        octx.fillText(text, c.x, c.y);
      }
    }
  }
}

window.MapEngine = MapEngine;
