/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Contrôleur de lecture pas à pas (Player)
 * Gère l'animation, la pause, le retour arrière, la vitesse et la barre de progression.
 */
class StepPlayer {
  constructor() {
    this.steps = [];
    this.currentIndex = 0;
    this.isPlaying = false;
    this.timer = null;
    this.speed = 5; // Échelle de 1 à 10
    this.listeners = [];
  }

  setSteps(steps) {
    this.pause();
    this.steps = steps || [];
    this.currentIndex = 0;
    this.notify();
  }

  get currentStep() {
    if (!this.steps || this.steps.length === 0) return null;
    return this.steps[this.currentIndex];
  }

  get totalSteps() {
    return this.steps.length;
  }

  get progress() {
    if (this.totalSteps <= 1) return 0;
    return this.currentIndex / (this.totalSteps - 1);
  }

  setSpeed(speedVal) {
    this.speed = Math.max(1, Math.min(10, parseInt(speedVal, 10) || 5));
    if (this.isPlaying) {
      this.pause();
      this.play();
    }
  }

  /**
   * Intervalle en millisecondes selon la vitesse
   */
  getIntervalMs() {
    // 1 -> 1200ms (très lent), 5 -> 350ms, 10 -> 40ms (très rapide)
    const base = [1200, 900, 650, 480, 350, 240, 160, 100, 60, 30];
    return base[this.speed - 1] || 350;
  }

  play() {
    if (this.isPlaying) return;
    if (this.currentIndex >= this.totalSteps - 1) {
      this.currentIndex = 0;
    }
    this.isPlaying = true;
    this.notify();

    const loop = () => {
      if (!this.isPlaying) return;
      if (this.currentIndex < this.totalSteps - 1) {
        this.next();
        this.timer = setTimeout(loop, this.getIntervalMs());
      } else {
        this.pause();
      }
    };
    this.timer = setTimeout(loop, this.getIntervalMs());
  }

  pause() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.notify();
  }

  togglePlay() {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  first() {
    this.pause();
    this.currentIndex = 0;
    this.notify();
  }

  prev() {
    this.pause();
    if (this.currentIndex > 0) {
      this.currentIndex--;
      this.notify();
    }
  }

  next() {
    if (this.currentIndex < this.totalSteps - 1) {
      this.currentIndex++;
      this.notify();
    } else {
      this.pause();
    }
  }

  last() {
    this.pause();
    if (this.totalSteps > 0) {
      this.currentIndex = this.totalSteps - 1;
      this.notify();
    }
  }

  seek(index) {
    this.pause();
    const target = Math.max(0, Math.min(this.totalSteps - 1, parseInt(index, 10) || 0));
    if (target !== this.currentIndex) {
      this.currentIndex = target;
      this.notify();
    }
  }

  onStepChange(cb) {
    this.listeners.push(cb);
  }

  notify() {
    for (const cb of this.listeners) {
      cb({
        step: this.currentStep,
        index: this.currentIndex,
        total: this.totalSteps,
        isPlaying: this.isPlaying
      });
    }
  }
}

window.StepPlayer = StepPlayer;
