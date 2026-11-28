/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Application principale de Coloration Dynamique de Cartes
 * Relie les composants : MapEngine, GraphView, StepPlayer, ColorPalette, Algorithms et Interface.
 */
document.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);

  // -------------------------------------------------------------
  // COMPOSANTS
  // -------------------------------------------------------------
  const palette = new ColorPalette(12); // 12 couleurs par défaut
  const player = new StepPlayer();
  const mapEngine = new MapEngine($('mapCanvas'), $('overlayCanvas'), {
    showNumbers: true,
    showDualGraph: false,
    highlightMerged: true
  });
  mapEngine.setPalette(palette);
  const graphView = new GraphView($('graphContainer'), palette);

  // Éléments du DOM
  const mapSelect = $('mapSelect');
  const algoSelect = $('algoSelect');
  const imageUpload = $('imageUpload');
  const btnRun = $('btnRun');
  const btnRunLabel = $('btnRunLabel');
  const btnReset = $('btnReset');
  const canvasWrapper = $('canvasWrapper');
  const graphContainer = $('graphContainer');
  const mapToast = $('mapToast');
  const badgeStatus = $('badgeStatus');

  const chkShowNumbers = $('chkShowNumbers');
  const chkShowDualGraph = $('chkShowDualGraph');
  const chkGraphOnly = $('chkGraphOnly');
  const chkPhysics = $('chkPhysics');
  const btnGeoLayout = $('btnGeoLayout');
  const btnPlanar = $('btnPlanar');
  const chkCrossings = $('chkCrossings');
  const graphBadge = $('graphBadge');
  const chkHighlightMerged = $('chkHighlightMerged');

  const btnFirst = $('btnFirst');
  const btnPrev = $('btnPrev');
  const btnPlay = $('btnPlay');
  const btnNext = $('btnNext');
  const btnLast = $('btnLast');
  const timelineSlider = $('timelineSlider');
  const stepCounter = $('stepCounter');
  const speedSlider = $('speedSlider');
  const statusText = $('statusText');

  const colorCountInput = $('colorCountInput');
  const btnRandomPalette = $('btnRandomPalette');
  const btnUndo = $('btnUndo');
  const paletteGrid = $('paletteGrid');
  const paletteHint = $('paletteHint');
  const pseudoTitle = $('pseudoTitle');
  const pseudocodeList = $('pseudocodeList');
  const stepExplanation = $('stepExplanation');
  const logList = $('logList');

  const helpDialog = $('helpDialog');

  let manualMode = false;
  let undoStack = [];      // [{ region, old }]
  let lastLoggedIndex = -1;
  let flashTimer = null;
  let toastTimer = null;

  const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
  const isColored = (c) => c !== null && c !== undefined;

  // -------------------------------------------------------------
  // VUES : carte (canvas) et graphe seul (vis-network)
  // -------------------------------------------------------------
  const graphViewActive = () => chkGraphOnly.checked && GraphView.available;

  function syncGraphView() {
    if (!graphViewActive() || !graphView.isBuilt) return;
    graphView.update({
      colors: mapEngine.currentColors,
      mergedBorders: mapEngine.mergedBorders,
      activeRegion: mapEngine.activeRegion,
      kempeChain: mapEngine.kempeChain,
      conflicts: mapEngine.conflictRegions,
      showNumbers: mapEngine.showNumbers,
      highlightMerged: mapEngine.highlightMerged
    });
  }
  mapEngine.onAfterRender = syncGraphView;

  function applyViewMode() {
    const dual = chkShowDualGraph.checked;
    if (!dual) chkGraphOnly.checked = false;
    chkGraphOnly.disabled = !dual;

    const useVis = graphViewActive();
    chkPhysics.disabled = !useVis;
    btnGeoLayout.disabled = !useVis;
    btnPlanar.disabled = !useVis;
    chkCrossings.disabled = !useVis;
    graphBadge.hidden = true;
    if (chkGraphOnly.checked && !GraphView.available) {
      chkPhysics.parentElement.title = 'vis-network n\'a pas pu être chargé : affichage statique du graphe.';
    }

    mapEngine.showDualGraph = dual;
    mapEngine.graphOnly = chkGraphOnly.checked && !useVis; // repli canvas si vis-network absent
    canvasWrapper.classList.toggle('graph-mode', useVis);
    graphContainer.hidden = !useVis;

    if (useVis) {
      if (graphView.regions !== mapEngine.regions || !graphView.isBuilt) {
        graphView.physics = chkPhysics.checked;
        graphView.build(mapEngine.regions, mapEngine.graph);
      }
    } else if (graphView.isBuilt) {
      graphView.destroy();
    }
    mapEngine.render();
  }

  chkShowDualGraph.addEventListener('change', applyViewMode);
  chkGraphOnly.addEventListener('change', applyViewMode);
  chkPhysics.addEventListener('change', () => graphView.setPhysics(chkPhysics.checked));
  btnGeoLayout.addEventListener('click', () => {
    chkPhysics.checked = false;
    graphView.resetGeographic();
  });

  // Dessin planaire : plongement + Tutte + affinage (sans croisement)
  btnPlanar.addEventListener('click', () => {
    if (!graphViewActive()) return;
    chkPhysics.checked = false;
    const label = btnPlanar.textContent;
    btnPlanar.disabled = true;
    const ok = graphView.planarLayout(
      (progress) => { btnPlanar.textContent = `✨ Affinage… ${Math.round(progress * 100)} %`; },
      () => { btnPlanar.textContent = label; btnPlanar.disabled = !graphViewActive(); }
    );
    if (!ok) {
      btnPlanar.textContent = label;
      btnPlanar.disabled = false;
      showToast('Ce graphe n\'est pas planaire : aucun dessin sans croisement n\'existe.');
    }
  });

  chkCrossings.addEventListener('change', () => {
    graphView.showCrossings = chkCrossings.checked;
    if (graphView.network) graphView.network.redraw();
  });

  graphView.onCrossings = (count) => {
    graphBadge.hidden = !graphViewActive();
    graphBadge.classList.toggle('planar', count === 0);
    graphBadge.textContent = count === 0
      ? '✓ Aucun croisement : dessin planaire'
      : `✕ ${plural(count, 'croisement')} d'arêtes`;
  };

  graphView.onNodeClick = (node) => {
    if (manualMode) handleManualClick(node);
  };

  // -------------------------------------------------------------
  // PALETTE DE COULEURS
  // -------------------------------------------------------------
  function renderPalette() {
    paletteGrid.innerHTML = '';

    palette.colors.forEach((hex, idx) => {
      const chip = document.createElement('div');
      chip.className = 'color-chip';
      chip.id = `colorChip_${idx}`;
      chip.setAttribute('role', 'button');
      chip.tabIndex = 0;

      const swatch = document.createElement('div');
      swatch.className = 'color-swatch';
      swatch.style.backgroundColor = hex;
      swatch.style.color = palette.textColorFor(hex);
      swatch.textContent = idx;

      const meta = document.createElement('div');
      meta.className = 'color-chip-meta';
      meta.id = `chipCount_${idx}`;
      meta.textContent = `${palette.colorCounts[idx] || 0} rég.`;

      chip.append(swatch, meta);

      if (manualMode) {
        chip.title = `Couleur ${idx}${idx < 10 ? ` (touche ${idx})` : ''} : cliquer pour sélectionner`;
        if (palette.selectedColor === idx) chip.classList.add('selected');
        chip.setAttribute('aria-pressed', palette.selectedColor === idx);
        chip.addEventListener('click', () => selectTool(idx));
      } else {
        // Mode algorithme : cliquer ouvre le sélecteur de couleur natif
        chip.title = `Couleur ${idx} (${hex}) : cliquer pour modifier`;
        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.value = hex;
        colorInput.tabIndex = -1;
        colorInput.style.cssText = 'position:absolute;opacity:0;pointer-events:none;width:0;height:0;';
        chip.appendChild(colorInput);
        chip.addEventListener('click', () => colorInput.click());
        colorInput.addEventListener('input', (e) => {
          palette.colors[idx] = e.target.value;  // pas de notify : on évite de reconstruire la grille pendant le choix
          swatch.style.backgroundColor = e.target.value;
          swatch.style.color = palette.textColorFor(e.target.value);
          mapEngine.render();
        });
      }
      chip.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chip.click(); }
      });

      paletteGrid.appendChild(chip);
    });

    if (manualMode) {
      const eraserChip = document.createElement('div');
      eraserChip.className = 'eraser-chip';
      eraserChip.id = 'eraserChip';
      eraserChip.title = 'Gomme (touche E) : remettre une région en blanc';
      eraserChip.setAttribute('role', 'button');
      eraserChip.tabIndex = 0;
      if (palette.isEraserSelected()) eraserChip.classList.add('selected');

      const eraserSwatch = document.createElement('div');
      eraserSwatch.className = 'eraser-swatch';
      eraserSwatch.textContent = '🧽';
      const eraserMeta = document.createElement('div');
      eraserMeta.className = 'color-chip-meta';
      eraserMeta.textContent = 'Gomme';
      eraserChip.append(eraserSwatch, eraserMeta);

      eraserChip.addEventListener('click', () => selectTool('eraser'));
      eraserChip.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectTool('eraser'); }
      });
      paletteGrid.appendChild(eraserChip);
    }

    paletteHint.textContent = manualMode
      ? 'Choisissez une couleur (touches 0–9) ou la gomme (E), puis cliquez sur une région.'
      : 'Cliquez sur une pastille pour modifier sa couleur.';
  }

  function refreshChipCounts() {
    for (let c = 0; c < palette.count; c++) {
      const el = $(`chipCount_${c}`);
      if (el) el.textContent = `${palette.colorCounts[c] || 0} rég.`;
    }
  }

  palette.onChange(() => {
    renderPalette();
    mapEngine.render();
  });

  colorCountInput.addEventListener('change', (e) => {
    palette.setCount(e.target.value);
    colorCountInput.value = palette.count;
    if (manualMode) refreshManualState();
  });

  btnRandomPalette.addEventListener('click', () => palette.generateRandomPalette());

  // -------------------------------------------------------------
  // PSEUDO-CODE
  // -------------------------------------------------------------
  function renderPseudocode(algoId) {
    const algoData = ALGORITHMS_PSEUDOCODE[algoId];
    if (!algoData) return;
    pseudoTitle.textContent = algoData.name;
    pseudocodeList.innerHTML = '';
    algoData.lines.forEach((line) => {
      const li = document.createElement('li');
      li.className = 'pseudocode-line';
      li.id = `pseudoLine_${line.num}`;
      li.textContent = `${line.num}. ${line.text}`;
      li.title = line.tip;
      pseudocodeList.appendChild(li);
    });
    stepExplanation.innerHTML = `<strong>${algoData.name} :</strong> ${algoData.description}`;
  }

  function highlightPseudoLine(lineNum, tip) {
    pseudocodeList.querySelectorAll('.pseudocode-line.active').forEach(l => l.classList.remove('active'));
    if (!lineNum) return;
    const activeEl = $(`pseudoLine_${lineNum}`);
    if (!activeEl) return;
    activeEl.classList.add('active');
    // Défilement interne sans perturber le reste de la page
    const itemTop = activeEl.offsetTop - pseudocodeList.offsetTop;
    if (itemTop < pseudocodeList.scrollTop || itemTop > pseudocodeList.scrollTop + pseudocodeList.clientHeight - 40) {
      pseudocodeList.scrollTop = Math.max(0, itemTop - 20);
    }
    if (tip) {
      stepExplanation.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = `Étape (ligne ${lineNum}) : `;
      stepExplanation.append(strong, document.createTextNode(tip));
    }
  }

  // -------------------------------------------------------------
  // CHARGEMENT DE CARTE & STATISTIQUES
  // -------------------------------------------------------------
  function updateStats() {
    const g = mapEngine.graph;
    const N = mapEngine.regions.length;
    let E = 0, maxDeg = 0, minDeg = Infinity;
    for (const nb of g) {
      E += nb.length;
      maxDeg = Math.max(maxDeg, nb.length);
      minDeg = Math.min(minDeg, nb.length);
    }
    $('statRegions').textContent = N;
    $('statEdges').textContent = E / 2;
    $('statMaxDeg').textContent = maxDeg;
    $('statMinDeg').textContent = N ? minDeg : 0;
    $('mapDimHint').textContent = `${mapEngine.width}×${mapEngine.height}`;
  }

  function onMapLoaded(statusLabel) {
    updateStats();
    resetRun();
    applyViewMode();
    badgeStatus.textContent = statusLabel;
    if (manualMode) enterManualMode();
    else statusText.textContent = `Carte chargée (${plural(mapEngine.regions.length, 'région')}). Choisissez un algorithme et cliquez sur « Lancer la coloration ».`;
  }

  async function loadSelectedMap(mapId) {
    const mapData = BUILTIN_MAPS[mapId];
    if (!mapData) return;
    badgeStatus.textContent = 'Chargement...';
    player.setSteps([]);
    try {
      await mapEngine.loadMap(mapData);
      onMapLoaded(manualMode ? 'Mode Manuel' : 'Prêt');
    } catch (err) {
      console.error(err);
      badgeStatus.textContent = 'Erreur de chargement';
    }
  }

  mapSelect.addEventListener('change', (e) => {
    if (BUILTIN_MAPS[e.target.value]) loadSelectedMap(e.target.value);
  });

  // Image personnalisée (dessin noir sur fond blanc)
  imageUpload.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    badgeStatus.textContent = 'Segmentation...';
    player.setSteps([]);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        await mapEngine.loadMap({ id: 'custom', name: file.name, dataUrl: event.target.result });
        let opt = mapSelect.querySelector('option[value="custom"]');
        if (!opt) {
          opt = document.createElement('option');
          opt.value = 'custom';
          mapSelect.appendChild(opt);
        }
        opt.textContent = `Image : ${file.name} (${plural(mapEngine.regions.length, 'région')})`;
        mapSelect.value = 'custom';
        onMapLoaded('Image personnalisée prête');
        if (mapEngine.regions.length > 1 && mapEngine.graph.every(nb => nb.length === 0)) {
          statusText.textContent = 'Aucune frontière détectée entre les régions : les traits doivent être noirs et fins (1 pixel), sur fond blanc.';
        }
      } catch (err) {
        console.error(err);
        badgeStatus.textContent = 'Image illisible';
      }
      imageUpload.value = ''; // permet de recharger le même fichier
    };
    reader.readAsDataURL(file);
  });

  // -------------------------------------------------------------
  // CHOIX DE L'ALGORITHME
  // -------------------------------------------------------------
  algoSelect.addEventListener('change', () => {
    const algo = algoSelect.value;
    renderPseudocode(algo);
    resetRun();
    clearMapColors();
    if (algo === 'manual') {
      enterManualMode();
    } else {
      exitManualMode();
      statusText.textContent = 'Cliquez sur « Lancer la coloration ».';
      badgeStatus.textContent = 'Prêt';
    }
  });

  function clearMapColors() {
    mapEngine.currentColors = new Array(mapEngine.regions.length).fill(null);
    mapEngine.mergedBorders.clear();
    mapEngine.activeRegion = null;
    mapEngine.kempeChain = null;
    mapEngine.conflictRegions = new Set();
    palette.updateUsage([]);
    refreshChipCounts();
    mapEngine.render();
  }

  // -------------------------------------------------------------
  // MODE MANUEL
  // -------------------------------------------------------------
  function enterManualMode() {
    manualMode = true;
    mapEngine.manualMode = true;
    mapEngine.onRegionClick = handleManualClick;
    canvasWrapper.classList.add('manual-mode');
    btnUndo.hidden = false;
    btnRunLabel.textContent = 'Tout effacer et recommencer';

    undoStack = [];
    updateUndoButton();
    clearMapColors();
    if (palette.isEraserSelected() || typeof palette.selectedColor !== 'number') palette.selectedColor = 0;

    enablePlayerControls(false);
    badgeStatus.textContent = 'Mode Manuel';
    statusText.textContent = 'Sélectionnez une couleur dans la palette puis cliquez sur une région.';
    logList.innerHTML = '<div class="log-entry active">Mode manuel activé. Choisissez une couleur puis cliquez sur les régions.</div>';
    highlightPseudoLine(1);
    renderPalette();
  }

  function exitManualMode() {
    if (!manualMode) return;
    manualMode = false;
    mapEngine.manualMode = false;
    mapEngine.onRegionClick = null;
    mapEngine.conflictRegions = new Set();
    canvasWrapper.classList.remove('manual-mode');
    btnUndo.hidden = true;
    btnRunLabel.textContent = 'Lancer la coloration';
    hideToast();
    renderPalette();
    mapEngine.render();
  }

  function selectTool(tool) {
    if (tool === 'eraser') {
      palette.selectEraser();
      highlightPseudoLine(4);
    } else {
      palette.selectColor(tool);
      highlightPseudoLine(1);
    }
  }

  function updateUndoButton() {
    btnUndo.disabled = undoStack.length === 0;
  }

  function showToast(message, kind = 'error') {
    mapToast.textContent = message;
    mapToast.classList.toggle('success', kind === 'success');
    mapToast.hidden = false;
    // Relance l'animation d'apparition
    mapToast.style.animation = 'none';
    void mapToast.offsetWidth;
    mapToast.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, kind === 'success' ? 3500 : 3000);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    mapToast.hidden = true;
  }

  /** Recalcule conflits, compteurs et message d'état. Renvoie le nombre de conflits. */
  function refreshManualState() {
    const colors = mapEngine.currentColors;
    const conflicts = new Set();
    const pairs = [];
    for (let u = 0; u < mapEngine.graph.length; u++) {
      if (!isColored(colors[u])) continue;
      for (const v of mapEngine.graph[u]) {
        if (v > u && colors[v] === colors[u]) {
          conflicts.add(u + '_' + v);
          pairs.push(`${u}–${v}`);
        }
      }
    }
    mapEngine.conflictRegions = conflicts;

    palette.updateUsage(colors);
    refreshChipCounts();

    const coloredCount = colors.filter(isColored).length;
    const total = mapEngine.regions.length;
    const used = new Set(colors.filter(isColored)).size;

    if (conflicts.size > 0) {
      statusText.innerHTML = '';
      const badge = document.createElement('span');
      badge.className = 'conflict-badge';
      badge.textContent = `⚠️ ${plural(conflicts.size, 'conflit')} : régions voisines de même couleur ${pairs.slice(0, 4).join(', ')}${pairs.length > 4 ? '…' : ''}`;
      statusText.appendChild(badge);
    } else if (coloredCount === total && total > 0) {
      statusText.innerHTML = `<span class="success-badge">✅ Carte entièrement coloriée avec ${plural(used, 'couleur')}, sans aucun conflit !</span>`;
    } else {
      statusText.textContent = `${coloredCount}/${total} régions coloriées (${plural(used, 'couleur')} utilisée${used > 1 ? 's' : ''}) — aucun conflit.`;
    }
    return { conflicts: conflicts.size, coloredCount, total, used };
  }

  function setRegionColor(region, color) {
    mapEngine.currentColors[region] = color;
  }

  function handleManualClick(region) {
    if (!manualMode) return;
    const newColor = palette.isEraserSelected() ? null : palette.selectedColor;
    const old = mapEngine.currentColors[region];
    if (old === newColor || (!isColored(old) && newColor === null)) {
      flashRegion(region);
      return;
    }

    undoStack.push({ region, old });
    updateUndoButton();
    setRegionColor(region, newColor);

    if (newColor === null) {
      addLogEntry('🧽', `Région ${region} effacée (remise en blanc).`);
      highlightPseudoLine(4);
    } else {
      addLogEntry('🎨', `Région ${region} → couleur ${newColor}.`);
      highlightPseudoLine(2);
    }

    const state = refreshManualState();

    // Message d'erreur si le coloriage crée un conflit avec une voisine
    const clash = newColor === null ? [] : mapEngine.graph[region].filter(v => mapEngine.currentColors[v] === newColor);
    if (clash.length > 0) {
      showToast(`⚠️ Erreur : la région ${region} a la même couleur que sa voisine${clash.length > 1 ? 's' : ''} ${clash.join(', ')} !`);
      addLogEntry('⚠️', `Conflit : ${region} et ${clash.join(', ')} ont la couleur ${newColor}.`);
      highlightPseudoLine(3);
    } else if (state.conflicts === 0 && state.coloredCount === state.total) {
      showToast(`🎉 Bravo ! Carte coloriée avec ${plural(state.used, 'couleur')}, sans conflit.`, 'success');
    } else if (state.conflicts === 0) {
      hideToast();
    }

    flashRegion(region);
  }

  function undoManual() {
    if (!manualMode || undoStack.length === 0) return;
    const { region, old } = undoStack.pop();
    updateUndoButton();
    setRegionColor(region, old);
    addLogEntry('↶', `Annulation : région ${region} ${isColored(old) ? `remise en couleur ${old}` : 'remise en blanc'}.`);
    const state = refreshManualState();
    if (state.conflicts === 0) hideToast();
    flashRegion(region);
  }

  btnUndo.addEventListener('click', undoManual);

  /** Mise en valeur brève de la région cliquée */
  function flashRegion(region) {
    mapEngine.activeRegion = region;
    mapEngine.render();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      if (manualMode) {
        mapEngine.activeRegion = null;
        mapEngine.render();
      }
    }, 400);
  }

  // -------------------------------------------------------------
  // LANCEMENT DE LA COLORATION
  // -------------------------------------------------------------
  function runAlgorithm() {
    const algo = algoSelect.value;

    if (algo === 'manual') { // « Tout effacer et recommencer »
      enterManualMode();
      return;
    }

    const graph = mapEngine.graph;
    if (!graph || graph.length === 0) {
      statusText.textContent = 'Aucune région détectée sur cette carte.';
      return;
    }

    badgeStatus.textContent = 'Calcul...';
    const k = palette.count;
    let steps = [];
    switch (algo) {
      case 'euler': steps = ColoringAlgorithms.runEuler(graph); break;
      case 'kempe': steps = ColoringAlgorithms.runKempe(graph); break;
      case 'backtrack': steps = ColoringAlgorithms.runBacktrack(graph, k); break;
      case 'welshPowell': steps = ColoringAlgorithms.runWelshPowell(graph); break;
      case 'dsatur': steps = ColoringAlgorithms.runDSATUR(graph); break;
    }
    if (steps.length === 0) return;

    logList.innerHTML = '';
    lastLoggedIndex = -1;

    // Avertissement si l'algorithme utilise plus de couleurs que la palette n'en contient
    const finalColors = steps[steps.length - 1].colors.filter(isColored);
    const needed = finalColors.length ? Math.max(...finalColors) + 1 : 0;
    if (needed > k) {
      const note = document.createElement('div');
      note.className = 'log-entry';
      note.textContent = `⚠️ Cet algorithme utilise ${needed} couleurs alors que la palette n'en contient que ${k} : des couleurs supplémentaires sont ajoutées automatiquement.`;
      logList.appendChild(note);
    }

    player.setSteps(steps);
    enablePlayerControls(true);
    timelineSlider.max = steps.length - 1;
    badgeStatus.textContent = `${steps.length} étapes générées`;
    player.play();
  }

  btnRun.addEventListener('click', runAlgorithm);

  btnReset.addEventListener('click', () => {
    player.setSteps([]);
    resetRun();
    if (manualMode) {
      enterManualMode();
      statusText.textContent = 'Carte réinitialisée.';
      return;
    }
    clearMapColors();
    statusText.textContent = 'Carte réinitialisée.';
    badgeStatus.textContent = 'Prêt';
  });

  // -------------------------------------------------------------
  // SYNCHRONISATION DU PLAYER & UI
  // -------------------------------------------------------------
  player.onStepChange(({ step, index, total, isPlaying }) => {
    if (!step) return;

    mapEngine.updateState(step);

    palette.updateUsage(step.colors);
    for (let c = 0; c < palette.count; c++) {
      const countEl = $(`chipCount_${c}`);
      if (countEl) countEl.textContent = `${palette.colorCounts[c] || 0} rég.`;
      const chipEl = $(`colorChip_${c}`);
      if (chipEl) chipEl.classList.toggle('active', !!step.stats && step.stats.activeColor === c);
    }

    const curAlgo = ALGORITHMS_PSEUDOCODE[step.algorithm || algoSelect.value];
    const lineObj = curAlgo ? curAlgo.lines.find(l => l.num === step.line) : null;
    highlightPseudoLine(step.line, lineObj ? `${lineObj.tip} — ${step.description}` : step.description);

    statusText.textContent = step.description;
    stepCounter.textContent = `Étape ${index + 1} / ${total}`;
    timelineSlider.value = index;

    btnPlay.textContent = isPlaying ? '❚❚' : '▶';
    btnPlay.title = isPlaying ? 'Pause' : 'Lecture';

    syncLog(index);

    btnFirst.disabled = index === 0;
    btnPrev.disabled = index === 0;
    btnNext.disabled = index >= total - 1;
    btnLast.disabled = index >= total - 1;
  });

  /** Journal cohérent avec la position du lecteur (y compris retour arrière) */
  function syncLog(index) {
    if (index === lastLoggedIndex) return;
    if (index === lastLoggedIndex + 1) {
      addLogEntry(index + 1, player.steps[index].description);
    } else {
      logList.querySelectorAll('.log-entry.step').forEach(e => e.remove());
      for (let i = Math.max(0, index - 150); i <= index; i++) {
        addLogEntry(i + 1, player.steps[i].description);
      }
    }
    lastLoggedIndex = index;
  }

  function addLogEntry(stepNum, text) {
    const prev = logList.querySelector('.log-entry.active');
    if (prev) prev.classList.remove('active');
    const entry = document.createElement('div');
    entry.className = 'log-entry step active';
    entry.textContent = `[${stepNum}] ${text}`;
    logList.appendChild(entry);
    while (logList.children.length > 400) logList.firstChild.remove();
    logList.scrollTop = logList.scrollHeight;
  }

  function resetRun() {
    player.setSteps([]);
    lastLoggedIndex = -1;
    timelineSlider.value = 0;
    timelineSlider.max = 0;
    stepCounter.textContent = 'Étape 0 / 0';
    btnPlay.textContent = '▶';
    enablePlayerControls(false);
    document.querySelectorAll('.color-chip.active').forEach(c => c.classList.remove('active'));
  }

  function enablePlayerControls(enabled) {
    [btnFirst, btnPrev, btnPlay, btnNext, btnLast, timelineSlider].forEach(b => { b.disabled = !enabled; });
  }

  btnFirst.addEventListener('click', () => player.first());
  btnPrev.addEventListener('click', () => player.prev());
  btnPlay.addEventListener('click', () => player.togglePlay());
  btnNext.addEventListener('click', () => player.next());
  btnLast.addEventListener('click', () => player.last());
  timelineSlider.addEventListener('input', (e) => player.seek(e.target.value));
  speedSlider.addEventListener('input', (e) => player.setSpeed(e.target.value));

  // -------------------------------------------------------------
  // OPTIONS D'AFFICHAGE & NAVIGATION
  // -------------------------------------------------------------
  chkShowNumbers.addEventListener('change', (e) => {
    mapEngine.showNumbers = e.target.checked;
    mapEngine.render();
  });
  chkHighlightMerged.addEventListener('change', (e) => {
    mapEngine.highlightMerged = e.target.checked;
    mapEngine.render();
  });

  $('btnZoomIn').addEventListener('click', () => graphViewActive() ? graphView.zoomBy(1.25) : mapEngine.zoomIn());
  $('btnZoomOut').addEventListener('click', () => graphViewActive() ? graphView.zoomBy(0.8) : mapEngine.zoomOut());
  $('btnFit').addEventListener('click', () => graphViewActive() ? graphView.fit() : mapEngine.fitToView());

  // Raccourcis clavier
  window.addEventListener('keydown', (e) => {
    if (helpDialog.open) return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (manualMode) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoManual();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (/^[0-9]$/.test(e.key) && Number(e.key) < palette.count) { selectTool(Number(e.key)); return; }
        if (e.key.toLowerCase() === 'e') { selectTool('eraser'); return; }
      }
    }

    if (e.code === 'Space') {
      if (tag === 'BUTTON' || e.target.getAttribute('role') === 'button') return; // activation native
      e.preventDefault();
      if (!btnPlay.disabled) player.togglePlay();
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      if (!btnNext.disabled) player.next();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      if (!btnPrev.disabled) player.prev();
    }
  });

  // Redimensionnement de la zone d'affichage
  let resizeTimeout = null;
  new ResizeObserver(() => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => mapEngine.draw(), 60);
  }).observe(canvasWrapper);

  // Aide
  $('btnHelp').addEventListener('click', () => helpDialog.showModal());
  $('btnHelpClose').addEventListener('click', () => helpDialog.close());
  helpDialog.addEventListener('click', (e) => {
    if (e.target === helpDialog) helpDialog.close();
  });

  // -------------------------------------------------------------
  // DÉMARRAGE
  // -------------------------------------------------------------
  if (!GraphView.available) {
    chkPhysics.parentElement.title = 'vis-network n\'a pas pu être chargé (js/vendor/vis-network.min.js manquant).';
  }
  colorCountInput.value = palette.count;
  renderPalette();
  renderPseudocode(algoSelect.value);
  if (algoSelect.value === 'manual') manualMode = true; // le navigateur peut restaurer la sélection
  mapSelect.value = BUILTIN_MAPS[mapSelect.value] ? mapSelect.value : 'carte';
  await loadSelectedMap(mapSelect.value);
});
