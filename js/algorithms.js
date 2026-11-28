/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Moteur d'algorithmes de coloration de graphes / cartes
 * Génère des suites d'étapes animables (snapshots) pour le lecteur.
 *
 * Euler et Kempe suivent fidèlement MapColoring.py : on contracte une
 * super-région g de degré ≤ 5 dans un voisin v0 (la frontière g|v0 s'efface),
 * puis, à la reconstruction, c'est TOUTE la super-région g qui reçoit une
 * couleur distincte de celles de ses (au plus 5) super-voisines.
 */
class ColoringAlgorithms {

  /** Ensembles d'adjacence (tests de voisinage en O(1)). */
  static _adjacency(graph) {
    return graph.map(nb => new Set(nb));
  }

  static _borderKey(u, w) {
    return u < w ? u + '_' + w : w + '_' + u;
  }

  /** Copie de l'état du graphe réduit : clé -> { vertices, neighbors } */
  static _snapshot(G) {
    const snap = new Map();
    for (const [k, v] of G) {
      snap.set(k, { vertices: v.vertices.slice(), neighbors: Array.from(v.neighbors) });
    }
    return snap;
  }

  /**
   * Phase commune à Euler et Kempe : contractions successives jusqu'à `limit`
   * super-régions. Chaque entrée de l'historique mémorise le graphe réduit
   * AVANT la contraction (nécessaire pour la reconstruction).
   */
  static _contract(graph, limit, algo, steps, colors, mergedBorders, adj) {
    const N = graph.length;
    const G = new Map();
    for (let i = 0; i < N; i++) {
      G.set(i, { vertices: [i], neighbors: new Set(graph[i]) });
    }
    const hist = [];

    while (G.size > limit) {
      // Premier sommet de degré ≤ 5 (comme recup5 en Python), sinon degré minimal
      let g, bestDeg = Infinity;
      for (const [k, v] of G) {
        if (v.neighbors.size <= 5) { g = k; break; }
        if (v.neighbors.size < bestDeg) { bestDeg = v.neighbors.size; g = k; }
      }
      const gNode = G.get(g);
      const deg = gNode.neighbors.size;

      let v0 = deg > 0 ? gNode.neighbors.values().next().value : undefined;
      if (v0 === undefined) {
        // Région isolée : on la regroupe avec n'importe quelle autre (aucune frontière)
        for (const k of G.keys()) if (k !== g) { v0 = k; break; }
      }
      const v0Node = G.get(v0);
      const snap = this._snapshot(G);

      // Frontières effacées par cette contraction
      const added = [];
      for (const u of gNode.vertices) {
        for (const w of v0Node.vertices) {
          if (adj[u].has(w)) {
            const key = this._borderKey(u, w);
            if (!mergedBorders.has(key)) { mergedBorders.add(key); added.push(key); }
          }
        }
      }

      // Contraction de l'arête (g, v0)
      for (const n of gNode.neighbors) {
        if (n === v0) continue;
        const nn = G.get(n);
        nn.neighbors.delete(g);
        nn.neighbors.add(v0);
        v0Node.neighbors.add(n);
      }
      v0Node.neighbors.delete(g);
      v0Node.vertices = v0Node.vertices.concat(gNode.vertices);
      G.delete(g);

      hist.push({ snap, g, v0, deg, added });

      const warn = deg > 5 ? ' ⚠️ Aucun sommet de degré ≤ 5 : le graphe n\'est pas planaire !' : '';
      steps.push({
        algorithm: algo,
        type: 'reduce',
        line: 4,
        description: `Réduction : la région ${g} (degré ${deg}${deg <= 5 ? ' ≤ 5' : ''}) est fusionnée avec sa voisine ${v0}, leur frontière est effacée. Reste ${G.size} super-régions.${warn}`,
        activeRegion: g,
        neighbor: v0,
        colors: [...colors],
        mergedBorders: Array.from(mergedBorders),
        stats: { coloredCount: 0, totalCount: N }
      });
    }
    return { G, hist };
  }

  /** Colorie les super-régions restantes avec des couleurs distinctes 0, 1, 2... */
  static _colorBase(G, colors) {
    let c = 0;
    for (const v of G.values()) {
      for (const z of v.vertices) colors[z] = c;
      c++;
    }
    return c;
  }

  /**
   * 1. ALGORITHME D'EULER (6 COULEURS)
   */
  static runEuler(graph) {
    const N = graph.length;
    const steps = [];
    const adj = this._adjacency(graph);
    const mergedBorders = new Set();
    const colors = new Array(N).fill(null);

    steps.push({
      algorithm: 'euler',
      type: 'init',
      line: 1,
      description: `Initialisation de l'algorithme d'Euler sur ${N} régions. Recherche de réductions successives (degré ≤ 5).`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: 0, totalCount: N }
    });

    // Phase 1 : réduction jusqu'à 6 super-régions
    const { G, hist } = this._contract(graph, 6, 'euler', steps, colors, mergedBorders, adj);

    // Phase 2 : coloration du graphe de base
    const nb = this._colorBase(G, colors);
    steps.push({
      algorithm: 'euler',
      type: 'base_color',
      line: 6,
      description: `Il reste ${nb} super-régions : on leur attribue ${nb} couleurs distinctes (0 à ${nb - 1}).`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: Array.from(mergedBorders),
      stats: { coloredCount: N, totalCount: N }
    });

    // Phase 3 : reconstruction en ordre inverse
    for (let i = hist.length - 1; i >= 0; i--) {
      const { snap, g, v0, added } = hist[i];
      const gEntry = snap.get(g);

      for (const k of added) mergedBorders.delete(k);
      for (const z of gEntry.vertices) colors[z] = null;

      steps.push({
        algorithm: 'euler',
        type: 'restore',
        line: 8,
        description: `Restauration de la super-région ${g}${gEntry.vertices.length > 1 ? ` (${gEntry.vertices.length} régions)` : ''} : sa frontière avec ${v0} réapparaît.`,
        activeRegion: g,
        colors: [...colors],
        mergedBorders: Array.from(mergedBorders),
        stats: { coloredCount: colors.filter(c => c !== null).length, totalCount: N }
      });

      const used = new Set(gEntry.neighbors.map(n => colors[snap.get(n).vertices[0]]));
      let chosen = 0;
      while (used.has(chosen)) chosen++;
      for (const z of gEntry.vertices) colors[z] = chosen;

      const usedTxt = Array.from(used).sort((a, b) => a - b).join(', ');
      steps.push({
        algorithm: 'euler',
        type: 'unroll',
        line: 10,
        description: `Les ${gEntry.neighbors.length} super-voisines de ${g} utilisent {${usedTxt}} : la couleur libre ${chosen} est attribuée à ${g}.${chosen >= 6 ? ' ⚠️ 7e couleur nécessaire (graphe non planaire).' : ''}`,
        activeRegion: g,
        colors: [...colors],
        mergedBorders: Array.from(mergedBorders),
        stats: { coloredCount: colors.filter(c => c !== null).length, totalCount: N, activeColor: chosen }
      });
    }

    const used = new Set(colors).size;
    steps.push({
      algorithm: 'euler',
      type: 'done',
      line: 10,
      description: `Coloration d'Euler terminée : carte entièrement coloriée avec ${used} couleur${used > 1 ? 's' : ''}, sans aucun conflit.`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: N, totalCount: N }
    });

    return this._number(steps);
  }

  /**
   * 2. ALGORITHME DE KEMPE (5 COULEURS)
   */
  static runKempe(graph) {
    const N = graph.length;
    const steps = [];
    const adj = this._adjacency(graph);
    const mergedBorders = new Set();
    const colors = new Array(N).fill(null);

    steps.push({
      algorithm: 'kempe',
      type: 'init',
      line: 1,
      description: `Initialisation de l'algorithme de Kempe sur ${N} régions (théorème des 5 couleurs).`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: 0, totalCount: N }
    });

    // Phase 1 : réduction jusqu'à 5 super-régions
    const { G, hist } = this._contract(graph, 5, 'kempe', steps, colors, mergedBorders, adj);

    // Phase 2 : coloration de base
    const nb = this._colorBase(G, colors);
    steps.push({
      algorithm: 'kempe',
      type: 'base_color',
      line: 5,
      description: `Il reste ${nb} super-régions : on leur attribue ${nb} couleurs distinctes (0 à ${nb - 1}).`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: Array.from(mergedBorders),
      stats: { coloredCount: N, totalCount: N }
    });

    const coloredCount = () => colors.filter(c => c !== null).length;

    // Phase 3 : reconstruction avec chaînes de Kempe
    for (let i = hist.length - 1; i >= 0; i--) {
      const { snap, g, v0, added } = hist[i];
      const gEntry = snap.get(g);
      const colorOf = n => colors[snap.get(n).vertices[0]];
      const setSuper = (n, c) => { for (const z of snap.get(n).vertices) colors[z] = c; };
      const verticesOf = keys => keys.flatMap(k => snap.get(k).vertices);

      for (const k of added) mergedBorders.delete(k);
      setSuper(g, null);

      steps.push({
        algorithm: 'kempe',
        type: 'restore',
        line: 7,
        description: `Restauration de la super-région ${g}${gEntry.vertices.length > 1 ? ` (${gEntry.vertices.length} régions)` : ''} : sa frontière avec ${v0} réapparaît.`,
        activeRegion: g,
        colors: [...colors],
        mergedBorders: Array.from(mergedBorders),
        stats: { coloredCount: coloredCount(), totalCount: N }
      });

      const neigh = gEntry.neighbors;
      let used = new Set(neigh.map(colorOf));
      let chosen = -1;
      for (let c = 0; c < 5; c++) if (!used.has(c)) { chosen = c; break; }

      if (chosen === -1) {
        steps.push({
          algorithm: 'kempe',
          type: 'kempe_blocked',
          line: 10,
          description: `Blocage : les ${neigh.length} super-voisines de ${g} occupent déjà les 5 couleurs. Recherche d'une chaîne de Kempe…`,
          activeRegion: g,
          colors: [...colors],
          mergedBorders: Array.from(mergedBorders),
          stats: { coloredCount: coloredCount(), totalCount: N }
        });

        let attempts = 0;
        outer:
        for (let a = 0; a < neigh.length; a++) {
          for (let b = a + 1; b < neigh.length; b++) {
            const va = neigh[a], vb = neigh[b];
            const ca = colorOf(va), cb = colorOf(vb);
            if (ca === cb || snap.get(va).neighbors.includes(vb)) continue;

            // Composante bicolore (ca, cb) contenant va, sans passer par g
            const comp = new Set([va]);
            const queue = [va];
            while (queue.length > 0) {
              const x = queue.shift();
              for (const y of snap.get(x).neighbors) {
                if (y === g || comp.has(y)) continue;
                const cy = colorOf(y);
                if (cy === ca || cy === cb) { comp.add(y); queue.push(y); }
              }
            }
            const chain = verticesOf(Array.from(comp));

            if (comp.has(vb)) {
              attempts++;
              steps.push({
                algorithm: 'kempe',
                type: 'kempe_chain',
                line: 12,
                description: `Voisines ${va} (couleur ${ca}) et ${vb} (couleur ${cb}) : elles sont reliées par une chaîne bicolore (${ca}, ${cb}). Échange impossible, on essaie une autre paire.`,
                activeRegion: g,
                kempeChain: chain,
                colors: [...colors],
                mergedBorders: Array.from(mergedBorders),
                stats: { coloredCount: coloredCount(), totalCount: N }
              });
              continue;
            }

            for (const x of comp) setSuper(x, colorOf(x) === ca ? cb : ca);
            chosen = ca;
            steps.push({
              algorithm: 'kempe',
              type: 'kempe_swap',
              line: attempts === 0 ? 13 : 14,
              description: `Voisines ${va} (couleur ${ca}) et ${vb} (couleur ${cb}) ne sont pas reliées : inversion ${ca} ↔ ${cb} dans la composante de ${va} (${chain.length} région${chain.length > 1 ? 's' : ''}). La couleur ${ca} est libérée !`,
              activeRegion: g,
              kempeChain: chain,
              colors: [...colors],
              mergedBorders: Array.from(mergedBorders),
              stats: { coloredCount: coloredCount(), totalCount: N, activeColor: ca }
            });
            break outer;
          }
        }

        // Sécurité (graphe non planaire) : première couleur réellement libre
        used = new Set(neigh.map(colorOf));
        if (chosen === -1 || used.has(chosen)) {
          chosen = 0;
          while (used.has(chosen)) chosen++;
        }
      }

      setSuper(g, chosen);
      steps.push({
        algorithm: 'kempe',
        type: 'unroll',
        line: chosen < 5 && steps[steps.length - 1].type === 'kempe_swap' ? 15 : 9,
        description: `La super-région ${g} reçoit la couleur ${chosen}.${chosen >= 5 ? ' ⚠️ 6e couleur nécessaire (graphe non planaire).' : ''}`,
        activeRegion: g,
        colors: [...colors],
        mergedBorders: Array.from(mergedBorders),
        stats: { coloredCount: coloredCount(), totalCount: N, activeColor: chosen }
      });
    }

    const usedTotal = new Set(colors).size;
    steps.push({
      algorithm: 'kempe',
      type: 'done',
      line: 15,
      description: `Coloration de Kempe terminée : ${usedTotal} couleur${usedTotal > 1 ? 's' : ''} utilisée${usedTotal > 1 ? 's' : ''}, aucun conflit.`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: N, totalCount: N }
    });

    return this._number(steps);
  }

  /** Numérote les étapes (stepNumber) */
  static _number(steps) {
    steps.forEach((s, i) => { s.stepNumber = i; });
    return steps;
  }

  /**
   * 3. ALGORITHME DE BACKTRACKING (k COULEURS)
   */
  static runBacktrack(graph, maxColors = 4, maxSteps = 5000, maxWork = 3000000) {
    const N = graph.length;
    const steps = [];
    const colors = new Array(N).fill(null);
    if (N === 0) return steps;

    // Ordre de visite BFS pour colorer de proche en proche (composante par composante)
    const visitOrder = [];
    const visited = new Uint8Array(N);
    for (let s = 0; s < N; s++) {
      if (visited[s]) continue;
      visited[s] = 1;
      const queue = [s];
      while (queue.length > 0) {
        const u = queue.shift();
        visitOrder.push(u);
        for (const v of graph[u]) {
          if (!visited[v]) { visited[v] = 1; queue.push(v); }
        }
      }
    }

    const colored = () => colors.filter(x => x !== null).length;
    const push = (step) => {
      steps.push(Object.assign({ algorithm: 'backtrack', mergedBorders: [], colors: [...colors] }, step));
    };

    push({
      type: 'init',
      line: 1,
      description: `Initialisation de la recherche avec Backtracking (${maxColors} couleurs disponibles). Parcours en largeur de la carte.`,
      activeRegion: visitOrder[0],
      stats: { coloredCount: 0, totalCount: N }
    });

    let found = false;
    let aborted = false;
    let work = 0;            // nombre total d'essais (animés ou non)
    const recording = () => steps.length < maxSteps;

    const backtrack = (idx) => {
      if (idx >= N) { found = true; return true; }

      const r = visitOrder[idx];
      const neighborColors = new Set();
      for (const nb of graph[r]) {
        if (colors[nb] !== null) neighborColors.add(colors[nb]);
      }

      let hasCandidate = false;
      for (let c = 0; c < maxColors; c++) {
        if (neighborColors.has(c)) continue;
        hasCandidate = true;
        if (++work > maxWork) { aborted = true; return false; }

        colors[r] = c;
        if (recording()) push({
          type: 'assign',
          line: 6,
          description: `Essai de la couleur ${c} pour la région ${r} (aucun voisin ne l'utilise). On passe à la région suivante.`,
          activeRegion: r,
          stats: { coloredCount: colored(), totalCount: N, activeColor: c }
        });

        if (backtrack(idx + 1)) return true;
        if (aborted) return false;

        colors[r] = null;
        if (recording()) push({
          type: 'backtrack',
          line: 8,
          description: `Impasse plus loin : retour sur trace, la couleur ${c} est retirée de la région ${r}.`,
          activeRegion: r,
          stats: { coloredCount: colored(), totalCount: N }
        });
      }

      if (!hasCandidate && recording()) {
        push({
          type: 'dead_end',
          line: 9,
          description: `Aucune couleur possible pour la région ${r} : ses voisins utilisent déjà {${Array.from(neighborColors).sort((a, b) => a - b).join(', ')}}. Retour à la région précédente.`,
          activeRegion: r,
          stats: { coloredCount: colored(), totalCount: N }
        });
      }
      return false;
    };

    backtrack(0);

    const truncated = steps.length >= maxSteps;
    const note = truncated ? ` (${work.toLocaleString('fr-FR')} essais au total ; seules les ${maxSteps} premières étapes sont animées)` : '';
    let description;
    if (found) description = `Recherche terminée ! Une coloration valide avec au plus ${maxColors} couleurs a été trouvée, sans aucun conflit${note}.`;
    else if (aborted) description = `Exploration interrompue après ${work.toLocaleString('fr-FR')} essais sans solution (coloration partielle affichée). Essayez avec plus de couleurs.`;
    else description = `Preuve d'impossibilité : il n'existe aucune coloration avec ${maxColors} couleurs${note}. Essayez avec plus de couleurs.`;

    push({
      type: found ? 'done' : 'fail',
      line: found ? 3 : 9,
      description,
      activeRegion: null,
      stats: { coloredCount: colored(), totalCount: N }
    });

    return this._number(steps);
  }

  /**
   * 4. ALGORITHME DE WELSH-POWELL
   */
  static runWelshPowell(graph) {
    const N = graph.length;
    const steps = [];
    const colors = new Array(N).fill(null);

    // Tri des sommets par degré décroissant
    const order = Array.from({ length: N }, (_, i) => i)
      .sort((a, b) => graph[b].length - graph[a].length);

    steps.push({
      stepNumber: 0,
      algorithm: 'welshPowell',
      type: 'init',
      line: 1,
      description: `Sommets triés par degré décroissant : [${order.slice(0, 10).map(i => `${i} (deg ${graph[i].length})`).join(', ')}${N > 10 ? '...' : ''}].`,
      activeRegion: order[0],
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: 0, totalCount: N }
    });

    let currentColor = 0;
    let coloredTotal = 0;

    while (coloredTotal < N) {
      // Trouver le premier sommet non coloré
      const first = order.find(i => colors[i] === null);
      if (first === undefined) break;

      colors[first] = currentColor;
      coloredTotal++;

      steps.push({
        stepNumber: steps.length,
        algorithm: 'welshPowell',
        type: 'assign',
        line: 3,
        description: `Nouvelle couleur ${currentColor} : attribuée au premier sommet non coloré ${first} (degré ${graph[first].length}).`,
        activeRegion: first,
        colors: [...colors],
        mergedBorders: [],
        stats: { coloredCount: coloredTotal, totalCount: N, activeColor: currentColor }
      });

      // Parcourir les autres sommets non colorés dans l'ordre
      for (const u of order) {
        if (colors[u] === null) {
          // Vérifier si u n'est adjacent à AUCUN sommet ayant currentColor
          const conflict = graph[u].some(nb => colors[nb] === currentColor);
          if (!conflict) {
            colors[u] = currentColor;
            coloredTotal++;

            steps.push({
              stepNumber: steps.length,
              algorithm: 'welshPowell',
              type: 'assign',
              line: 6,
              description: `Sommet ${u} non adjacent aux sommets de couleur ${currentColor} : colorié avec la couleur ${currentColor}.`,
              activeRegion: u,
              colors: [...colors],
              mergedBorders: [],
              stats: { coloredCount: coloredTotal, totalCount: N, activeColor: currentColor }
            });
          }
        }
      }
      currentColor++;
    }

    steps.push({
      stepNumber: steps.length,
      algorithm: 'welshPowell',
      type: 'done',
      line: 7,
      description: `Coloration Welsh-Powell terminée en ${currentColor} couleurs !`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: N, totalCount: N }
    });

    return steps;
  }

  /**
   * 5. ALGORITHME DSATUR
   */
  static runDSATUR(graph) {
    const N = graph.length;
    const steps = [];
    const colors = new Array(N).fill(null);

    steps.push({
      stepNumber: 0,
      algorithm: 'dsatur',
      type: 'init',
      line: 1,
      description: `Initialisation de DSATUR : degré de saturation DSAT = 0 pour tous les sommets.`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: 0, totalCount: N }
    });

    for (let step = 0; step < N; step++) {
      // Trouver sommet non coloré avec max DSAT, puis max deg
      let bestNode = -1, maxSat = -1, maxDeg = -1;
      for (let i = 0; i < N; i++) {
        if (colors[i] === null) {
          const satColors = new Set();
          for (const nb of graph[i]) {
            if (colors[nb] !== null) satColors.add(colors[nb]);
          }
          const sat = satColors.size;
          let deg = 0;
          for (const nb of graph[i]) if (colors[nb] === null) deg++;
          if (sat > maxSat || (sat === maxSat && deg > maxDeg)) {
            maxSat = sat;
            maxDeg = deg;
            bestNode = i;
          }
        }
      }

      // Première couleur libre pour bestNode
      const usedColors = new Set();
      for (const nb of graph[bestNode]) {
        if (colors[nb] !== null) usedColors.add(colors[nb]);
      }
      let c = 0;
      while (usedColors.has(c)) c++;

      colors[bestNode] = c;

      steps.push({
        stepNumber: steps.length,
        algorithm: 'dsatur',
        type: 'assign',
        line: 5,
        description: `Sommet ${bestNode} choisi (saturation maximale DSAT=${maxSat}, ${maxDeg} voisin${maxDeg > 1 ? 's' : ''} non colorié${maxDeg > 1 ? 's' : ''}) : attribution de la première couleur libre ${c}.`,
        activeRegion: bestNode,
        colors: [...colors],
        mergedBorders: [],
        stats: { coloredCount: step + 1, totalCount: N, activeColor: c }
      });
    }

    const totalColorsUsed = N > 0 ? Math.max(...colors) + 1 : 0;
    steps.push({
      stepNumber: steps.length,
      algorithm: 'dsatur',
      type: 'done',
      line: 7,
      description: `Coloration DSATUR terminée avec seulement ${totalColorsUsed} couleurs !`,
      activeRegion: null,
      colors: [...colors],
      mergedBorders: [],
      stats: { coloredCount: N, totalCount: N }
    });

    return steps;
  }
}

window.ColoringAlgorithms = ColoringAlgorithms;
