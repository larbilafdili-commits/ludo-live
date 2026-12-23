(function () {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.volume = 0.7;
      this.presets = {};
      this.customSounds = {};
    }

    configure(audioCfg) {
      if (!audioCfg) return;
      this.enabled = audioCfg.enabled !== false;
      this.volume = Math.max(0, Math.min(1, Number(audioCfg.volume ?? 0.7)));
      this.presets = audioCfg.presets || {};
      this.customSounds = audioCfg.customSounds || {};
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    playEvent(eventKey) {
      if (!this.enabled || this.volume <= 0) return;

      const customUrl = this.customSounds[eventKey];
      if (customUrl) {
        const audio = new Audio(customUrl);
        audio.volume = this.volume;
        audio.play().catch(() => this.playPreset(this.presets[eventKey] || 'chime'));
        return;
      }

      const preset = this.presets[eventKey] || this.defaultPreset(eventKey);
      if (preset === 'none') return;
      this.playPreset(preset);
    }

    defaultPreset(key) {
      const map = {
        gift: 'chime',
        bigGift: 'fanfare',
        follow: 'pop',
        share: 'sparkle',
        likeMilestone: 'levelup',
        gameWin: 'victory',
        tick: 'tick',
        hit: 'hit'
      };
      return map[key] || 'chime';
    }

    playPreset(name) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const v = this.volume * 0.28;

      switch (name) {
        case 'chime':
          this._tone(ctx, 784, 0, 0.16, 'triangle', v);
          this._tone(ctx, 1046.5, 0.09, 0.28, 'sine', v * 0.9);
          break;
        case 'coin':
          this._tone(ctx, 987.77, 0, 0.08, 'square', v * 0.45);
          this._tone(ctx, 1318.5, 0.07, 0.22, 'square', v * 0.4);
          break;
        case 'pop':
          this._sweep(ctx, 320, 720, 0, 0.14, 'sine', v);
          this._tone(ctx, 900, 0.1, 0.14, 'triangle', v * 0.6);
          break;
        case 'sparkle':
          [880, 1174.66, 1396.91, 1760].forEach((f, i) => {
            this._tone(ctx, f, i * 0.055, 0.18, 'sine', v * 0.7);
          });
          break;
        case 'levelup':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
            this._tone(ctx, f, i * 0.08, 0.22, 'triangle', v * 0.85);
          });
          break;
        case 'fanfare':
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
            const start = i < 3 ? i * 0.09 : 0.3 + (i - 3) * 0.12;
            const dur = i === 4 ? 0.55 : 0.22;
            this._tone(ctx, f, start, dur, 'sawtooth', v * 0.45);
            this._tone(ctx, f / 2, start, dur, 'triangle', v * 0.4);
          });
          break;
        case 'victory':
          [440, 554.37, 659.25, 880].forEach((f, i) => {
            this._tone(ctx, f, i * 0.11, i === 3 ? 0.6 : 0.2, 'triangle', v * 0.9);
          });
          this._tone(ctx, 1108.73, 0.33, 0.55, 'sine', v * 0.6);
          break;
        case 'tick':
          this._tone(ctx, 1100, 0, 0.03, 'square', v * 0.22);
          break;
        case 'hit':
          this._sweep(ctx, 210, 65, 0, 0.11, 'sawtooth', v * 0.55);
          break;
        default:
          this._tone(ctx, 660, 0, 0.18, 'sine', v);
      }
      void now;
    }

    _tone(ctx, freq, delay, dur, type, peak) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), ctx.currentTime + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + dur + 0.02);
    }

    _sweep(ctx, startFreq, endFreq, delay, dur, type, peak) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, ctx.currentTime + delay);
      osc.frequency.exponentialRampToValueAtTime(endFreq, ctx.currentTime + delay + dur);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), ctx.currentTime + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + dur + 0.02);
    }
  }

  window.TikAudio = {
    engine: new SoundEngine(),
    presets: [
      { value: 'chime', labelFr: 'Carillon doux', labelAr: 'جرس ناعم' },
      { value: 'coin', labelFr: 'Pièce rétro', labelAr: 'عملة كلاسيكية' },
      { value: 'pop', labelFr: 'Pop moderne', labelAr: 'بوب عصري' },
      { value: 'sparkle', labelFr: 'Étincelle', labelAr: 'بريق لامع' },
      { value: 'levelup', labelFr: 'Level Up', labelAr: 'ترقية مستوى' },
      { value: 'fanfare', labelFr: 'Fanfare VIP', labelAr: 'موسيقى احتفالية' },
      { value: 'victory', labelFr: 'Victoire', labelAr: 'لحن النصر' },
      { value: 'none', labelFr: 'Silencieux', labelAr: 'صامت' }
    ]
  };
})();
