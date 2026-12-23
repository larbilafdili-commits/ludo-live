'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');

const DEFAULT_SETTINGS = {
  language: 'fr', // 'fr' | 'ar'
  theme: 'cyber', // 'cyber' | 'sunset' | 'emerald' | 'royal'
  tiktok: {
    lastUsername: '',
    autoReconnect: true,
    sessionId: '',
    minGiftDiamonds: 1
  },
  goals: {
    likesTarget: 5000,
    followersTarget: 50,
    diamondsTarget: 1000
  },
  alerts: {
    enabled: true,
    gift: true,
    follow: true,
    share: true,
    likeMilestone: true,
    likeMilestoneStep: 500,
    durationMs: 4500,
    animation: 'neon', // 'slide' | 'bounce' | 'zoom' | 'neon' | 'flip'
    confetti: true,
    showAvatar: true,
    bigGiftThreshold: 100
  },
  audio: {
    enabled: true,
    volume: 0.7,
    presets: {
      gift: 'chime',
      bigGift: 'fanfare',
      follow: 'pop',
      share: 'sparkle',
      likeMilestone: 'levelup',
      gameWin: 'victory'
    },
    customSounds: {}
  },
  overlay: {
    showAlerts: true,
    showStats: true,
    showGoals: true,
    showLeaderboard: true,
    showChat: true,
    showGame: true,
    maxLeaderboard: 5,
    maxChat: 6,
    scale: 1,
    position: 'standard', // 'standard' | 'compact' | 'minimal'
    transparent: true
  },
  games: {
    activeGame: 'battle', // 'none' | 'battle' | 'wheel' | 'boss'
    battle: {
      durationSec: 120,
      likePoints: 1,
      diamondMultiplier: 15,
      redLabelFr: 'Équipe Rouge',
      redLabelAr: 'الفريق الأحمر',
      blueLabelFr: 'Équipe Bleue',
      blueLabelAr: 'الفريق الأزرق'
    },
    wheel: {
      minDiamondsToSpin: 10,
      autoSpinOnGift: true,
      slices: [
        { id: 's1', labelFr: 'Dédicace VIP', labelAr: 'إهداء خاص VIP', color: '#fe2c55' },
        { id: 's2', labelFr: '500 Likes Boost', labelAr: 'دعم 500 لايك', color: '#00c4bd' },
        { id: 's3', labelFr: 'Follow Back', labelAr: 'متابعة بالمقابل', color: '#8b5cf6' },
        { id: 's4', labelFr: 'Défi Danse', labelAr: 'تحدي رقصة', color: '#f59e0b' },
        { id: 's5', labelFr: 'Choix Musique', labelAr: 'اختيار الأغنية', color: '#10b981' },
        { id: 's6', labelFr: 'Message Épinglé', labelAr: 'تثبيت تعليق', color: '#ec4899' }
      ]
    },
    boss: {
      baseHp: 2000,
      likeDamage: 1,
      diamondDamage: 20,
      nameFr: 'Titan du Live',
      nameAr: 'عملاق البث'
    }
  }
};

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function deepMerge(target, source) {
  const output = { ...target };
  if (!isPlainObject(source)) return output;
  for (const key of Object.keys(source)) {
    const srcVal = source[key];
    const tgtVal = output[key];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (Array.isArray(srcVal)) {
      output[key] = srcVal.map((item) => (isPlainObject(item) ? { ...item } : item));
    } else if (isPlainObject(srcVal) && isPlainObject(tgtVal)) {
      output[key] = deepMerge(tgtVal, srcVal);
    } else if (srcVal !== undefined) {
      output[key] = srcVal;
    }
  }
  return output;
}

class SettingsStore {
  constructor() {
    this.settings = this.load();
  }

  ensureDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  load() {
    try {
      this.ensureDir();
      if (fs.existsSync(SETTINGS_PATH)) {
        const raw = fs.readFileSync(SETTINGS_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        return deepMerge(DEFAULT_SETTINGS, parsed);
      }
    } catch (err) {
      console.warn('[SettingsStore] Could not read settings.json, using defaults:', err.message);
    }
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }

  save() {
    try {
      this.ensureDir();
      const tmpPath = `${SETTINGS_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.settings, null, 2), 'utf8');
      fs.renameSync(tmpPath, SETTINGS_PATH);
    } catch (err) {
      console.error('[SettingsStore] Failed to save settings:', err.message);
    }
  }

  get() {
    return this.settings;
  }

  getPublic() {
    const clone = JSON.parse(JSON.stringify(this.settings));
    if (clone.tiktok && clone.tiktok.sessionId) {
      clone.tiktok.hasSessionId = true;
      clone.tiktok.sessionId = '';
    } else if (clone.tiktok) {
      clone.tiktok.hasSessionId = false;
    }
    return clone;
  }

  update(patch) {
    const safePatch = JSON.parse(JSON.stringify(patch || {}));
    // Preserve existing sessionId if user leaves the field blank when updating other settings
    if (
      safePatch.tiktok &&
      safePatch.tiktok.sessionId === '' &&
      safePatch.tiktok.keepSessionId === true
    ) {
      delete safePatch.tiktok.sessionId;
    }
    if (safePatch.tiktok) {
      delete safePatch.tiktok.keepSessionId;
      delete safePatch.tiktok.hasSessionId;
    }
    this.settings = deepMerge(this.settings, safePatch);
    this.save();
    return this.settings;
  }

  reset() {
    this.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    this.save();
    return this.settings;
  }
}

module.exports = { SettingsStore, DEFAULT_SETTINGS };
