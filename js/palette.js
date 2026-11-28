/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Palette de couleurs dynamique
 * Gère le nombre de couleurs (12 par défaut), la génération aléatoire,
 * et la personnalisation de chaque couleur.
 */
class ColorPalette {
  constructor(defaultCount = 12) {
    this.count = defaultCount;
    this.colors = [];
    this.colorCounts = {}; // { colorIndex: count }
    this.activeColorIndex = null;
    this.selectedColor = 0; // Couleur active pour le mode manuel (index ou 'eraser')
    this.onChangeCallbacks = [];
    this.generateRandomPalette();
  }

  selectColor(index) {
    this.selectedColor = Math.max(0, Math.min(this.count - 1, parseInt(index, 10) || 0));
    this.notify();
  }

  selectEraser() {
    this.selectedColor = 'eraser';
    this.notify();
  }

  isEraserSelected() {
    return this.selectedColor === 'eraser';
  }

  setCount(newCount) {
    newCount = Math.max(2, Math.min(25, parseInt(newCount, 10) || 12));
    if (newCount === this.count) return;
    // On conserve les couleurs existantes et on complète (ou tronque) la palette
    if (newCount < this.colors.length) {
      this.colors = this.colors.slice(0, newCount);
    } else {
      const baseHue = this._baseHue ?? 0;
      for (let i = this.colors.length; i < newCount; i++) {
        this.colors.push(this._colorAt(baseHue, i));
      }
    }
    this.count = newCount;
    if (typeof this.selectedColor === 'number' && this.selectedColor >= newCount) {
      this.selectedColor = newCount - 1;
    }
    this.notify();
  }

  _colorAt(baseHue, i) {
    const hue = Math.round((baseHue + i * 137.508) % 360); // angle d'or : dispersion optimale
    const sat = 70 + (i % 3) * 10;           // 70%, 80%, 90%
    const light = 50 + ((i * 17) % 25);      // 50% - 74%
    return this.hslToHex(hue, sat, light);
  }

  /**
   * Génère une palette harmonieuse et bien distincte en utilisant la répartition de teinte (Golden Angle)
   */
  generateRandomPalette() {
    this._baseHue = Math.floor(Math.random() * 360);
    this.colors = [];
    for (let i = 0; i < this.count; i++) {
      this.colors.push(this._colorAt(this._baseHue, i));
    }
    this.notify();
  }

  setColor(index, hex) {
    if (index >= 0 && index < this.colors.length) {
      this.colors[index] = hex;
      this.notify();
    }
  }

  getColor(index) {
    if (index === null || index === undefined || index < 0) return '#ffffff';
    if (index < this.colors.length) return this.colors[index];
    // Couleur hors palette (algorithme ayant besoin de plus de couleurs que disponibles)
    return this._colorAt(this._baseHue ?? 0, index);
  }

  /** Couleur de texte lisible sur un fond donné */
  textColorFor(hex) {
    const { r, g, b } = this.hexToRgb(hex);
    return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#1e1b4b' : '#ffffff';
  }

  getRgb(index) {
    const hex = this.getColor(index);
    return this.hexToRgb(hex);
  }

  hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  hslToHex(h, s, l) {
    l /= 100;
    const a = s * Math.min(l, 1 - l) / 100;
    const f = n => {
      const k = (n + h / 30) % 12;
      const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  updateUsage(colorsArray) {
    this.colorCounts = {};
    for (let i = 0; i < this.count; i++) this.colorCounts[i] = 0;
    if (colorsArray) {
      for (const c of colorsArray) {
        if (c !== null && c !== undefined) {
          this.colorCounts[c] = (this.colorCounts[c] || 0) + 1;
        }
      }
    }
  }

  setActiveColor(index) {
    this.activeColorIndex = index;
  }

  onChange(cb) {
    this.onChangeCallbacks.push(cb);
  }

  notify() {
    for (const cb of this.onChangeCallbacks) cb(this);
  }
}

window.ColorPalette = ColorPalette;
