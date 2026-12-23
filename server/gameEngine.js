'use strict';

class GameEngine {
  constructor(settingsStore, emitFn) {
    this.settingsStore = settingsStore;
    this.emit = emitFn;

    this.battle = {
      status: 'idle', // 'idle' | 'running' | 'paused' | 'finished'
      redScore: 0,
      blueScore: 0,
      timeLeft: 120,
      winner: null, // 'red' | 'blue' | 'draw' | null
      lastHit: null,
      mvp: null,
      contributions: new Map(), // userId -> { userId, uniqueId, nickname, team, points }
      userTeams: new Map() // userId -> 'red' | 'blue'
    };

    this.wheel = {
      isSpinning: false,
      lastResult: null,
      lastTrigger: null,
      spinId: 0,
      targetAngle: 0,
      totalSpins: 0
    };

    this.boss = {
      level: 1,
      hp: 2000,
      maxHp: 2000,
      defeatedCount: 0,
      status: 'active', // 'active' | 'defeated'
      lastAttacker: null,
      topAttacker: null,
      attackers: new Map() // userId -> { userId, uniqueId, nickname, avatar, damage }
    };

    this._battleTimer = null;
    this._spinTimer = null;
    this._bossRespawnTimer = null;

    this.syncConfigDefaults();
  }

  syncConfigDefaults() {
    const cfg = this.settingsStore.get().games;
    if (this.battle.status === 'idle') {
      this.battle.timeLeft = cfg.battle.durationSec || 120;
    }
    if (this.boss.defeatedCount === 0 && this.boss.attackers.size === 0) {
      this.boss.maxHp = cfg.boss.baseHp || 2000;
      this.boss.hp = this.boss.maxHp;
    }
  }

  getState() {
    const cfg = this.settingsStore.get().games;
    const redPct =
      this.battle.redScore + this.battle.blueScore === 0
        ? 50
        : Math.round((this.battle.redScore / (this.battle.redScore + this.battle.blueScore)) * 100);

    return {
      activeGame: cfg.activeGame,
      battle: {
        status: this.battle.status,
        redScore: this.battle.redScore,
        blueScore: this.battle.blueScore,
        redPercent: redPct,
        bluePercent: 100 - redPct,
        timeLeft: this.battle.timeLeft,
        winner: this.battle.winner,
        lastHit: this.battle.lastHit,
        mvp: this.battle.mvp,
        redLabelFr: cfg.battle.redLabelFr,
        redLabelAr: cfg.battle.redLabelAr,
        blueLabelFr: cfg.battle.blueLabelFr,
        blueLabelAr: cfg.battle.blueLabelAr
      },
      wheel: {
        isSpinning: this.wheel.isSpinning,
        lastResult: this.wheel.lastResult,
        lastTrigger: this.wheel.lastTrigger,
        spinId: this.wheel.spinId,
        targetAngle: this.wheel.targetAngle,
        totalSpins: this.wheel.totalSpins,
        minDiamondsToSpin: cfg.wheel.minDiamondsToSpin,
        autoSpinOnGift: cfg.wheel.autoSpinOnGift,
        slices: cfg.wheel.slices
      },
      boss: {
        level: this.boss.level,
        hp: Math.max(0, this.boss.hp),
        maxHp: this.boss.maxHp,
        hpPercent: Math.max(0, Math.min(100, Math.round((this.boss.hp / this.boss.maxHp) * 100))),
        defeatedCount: this.boss.defeatedCount,
        status: this.boss.status,
        lastAttacker: this.boss.lastAttacker,
        topAttacker: this.boss.topAttacker,
        nameFr: cfg.boss.nameFr,
        nameAr: cfg.boss.nameAr
      }
    };
  }

  broadcast() {
    this.emit('game:state', this.getState());
  }

  setActiveGame(gameName) {
    const allowed = ['none', 'battle', 'wheel', 'boss'];
    if (!allowed.includes(gameName)) return;
    this.settingsStore.update({ games: { activeGame: gameName } });
    this.broadcast();
  }

  // ---- Event Hooks from TikTok LIVE / Simulator ----
  handleComment(evt) {
    const text = (evt.comment || '').toLowerCase();
    const userId = evt.user?.userId || evt.user?.uniqueId;
    if (!userId) return;

    if (
      text.includes('#red') ||
      text.includes('#rouge') ||
      text.includes('#أحمر') ||
      text.includes('#احمر') ||
      text.includes('🔴')
    ) {
      this.battle.userTeams.set(userId, 'red');
    } else if (
      text.includes('#blue') ||
      text.includes('#bleu') ||
      text.includes('#أزرق') ||
      text.includes('#ازرق') ||
      text.includes('🔵')
    ) {
      this.battle.userTeams.set(userId, 'blue');
    }
  }

  handleLike(evt) {
    const cfg = this.settingsStore.get().games;
    const count = Math.max(1, Number(evt.likeCount) || 1);
    const user = evt.user || { userId: 'anon', uniqueId: 'anon', nickname: 'Viewer' };

    if (cfg.activeGame === 'battle' && this.battle.status === 'running') {
      const team = this._assignTeam(user);
      const pts = count * Math.max(1, cfg.battle.likePoints || 1);
      this._addBattlePoints(team, pts, user, 'like');
    } else if (cfg.activeGame === 'boss' && this.boss.status === 'active') {
      const dmg = count * Math.max(1, cfg.boss.likeDamage || 1);
      this._damageBoss(dmg, user, 'like');
    }
  }

  handleGift(evt) {
    const cfg = this.settingsStore.get().games;
    const diamondsDelta = Math.max(0, Number(evt.diamondDelta ?? evt.diamondCount) || 0);
    if (diamondsDelta <= 0) return;

    const user = evt.user || { userId: 'anon', uniqueId: 'anon', nickname: 'Supporter' };

    if (cfg.activeGame === 'battle' && this.battle.status === 'running') {
      const team = this._pickTeamFromGift(evt, user);
      const pts = diamondsDelta * Math.max(1, cfg.battle.diamondMultiplier || 15);
      this._addBattlePoints(team, pts, user, 'gift', evt.giftName);
    } else if (cfg.activeGame === 'boss' && this.boss.status === 'active') {
      const dmg = diamondsDelta * Math.max(1, cfg.boss.diamondDamage || 20);
      this._damageBoss(dmg, user, 'gift', evt.giftName);
    } else if (cfg.activeGame === 'wheel') {
      if (
        cfg.wheel.autoSpinOnGift &&
        diamondsDelta >= (cfg.wheel.minDiamondsToSpin || 10) &&
        !this.wheel.isSpinning &&
        evt.isStreakFinal !== false
      ) {
        this.spinWheel(user, evt.giftName || 'Gift');
      }
    }
  }

  // ---- Battle Controls ----
  startBattle() {
    const cfg = this.settingsStore.get().games;
    this.clearBattleTimer();
    if (this.battle.status === 'idle' || this.battle.status === 'finished') {
      this.battle.redScore = 0;
      this.battle.blueScore = 0;
      this.battle.winner = null;
      this.battle.mvp = null;
      this.battle.lastHit = null;
      this.battle.contributions.clear();
      this.battle.timeLeft = cfg.battle.durationSec || 120;
    }
    this.battle.status = 'running';
    this.settingsStore.update({ games: { activeGame: 'battle' } });

    this._battleTimer = setInterval(() => {
      if (this.battle.status !== 'running') return;
      this.battle.timeLeft = Math.max(0, this.battle.timeLeft - 1);
      if (this.battle.timeLeft <= 0) {
        this.finishBattle();
      } else {
        this.broadcast();
      }
    }, 1000);

    this.broadcast();
  }

  pauseBattle() {
    if (this.battle.status === 'running') {
      this.battle.status = 'paused';
      this.clearBattleTimer();
      this.broadcast();
    }
  }

  resetBattle() {
    const cfg = this.settingsStore.get().games;
    this.clearBattleTimer();
    this.battle = {
      status: 'idle',
      redScore: 0,
      blueScore: 0,
      timeLeft: cfg.battle.durationSec || 120,
      winner: null,
      lastHit: null,
      mvp: null,
      contributions: new Map(),
      userTeams: this.battle.userTeams
    };
    this.broadcast();
  }

  finishBattle() {
    this.clearBattleTimer();
    this.battle.status = 'finished';
    if (this.battle.redScore > this.battle.blueScore) {
      this.battle.winner = 'red';
    } else if (this.battle.blueScore > this.battle.redScore) {
      this.battle.winner = 'blue';
    } else {
      this.battle.winner = 'draw';
    }

    let best = null;
    for (const c of this.battle.contributions.values()) {
      if (!best || c.points > best.points) best = c;
    }
    this.battle.mvp = best;
    this.emit('game:event', {
      type: 'battle_finished',
      winner: this.battle.winner,
      redScore: this.battle.redScore,
      blueScore: this.battle.blueScore,
      mvp: best
    });
    this.broadcast();
  }

  boostTeam(team, points = 100, label = 'Dashboard Boost') {
    if (team !== 'red' && team !== 'blue') return;
    if (this.battle.status === 'idle' || this.battle.status === 'finished') {
      this.startBattle();
    }
    this._addBattlePoints(
      team,
      Math.max(1, Number(points) || 100),
      { userId: 'host', uniqueId: 'host', nickname: 'Host' },
      'boost',
      label
    );
  }

  _assignTeam(user) {
    const key = user.userId || user.uniqueId || 'anon';
    if (this.battle.userTeams.has(key)) {
      return this.battle.userTeams.get(key);
    }
    // Balance teams or deterministic hash
    const team = this.battle.redScore <= this.battle.blueScore ? 'red' : 'blue';
    this.battle.userTeams.set(key, team);
    return team;
  }

  _pickTeamFromGift(evt, user) {
    const name = (evt.giftName || '').toLowerCase();
    if (name.includes('rose') || name.includes('heart') || name.includes('fire') || name.includes('red')) {
      this.battle.userTeams.set(user.userId || user.uniqueId, 'red');
      return 'red';
    }
    if (name.includes('ice') || name.includes('diamond') || name.includes('blue') || name.includes('whale')) {
      this.battle.userTeams.set(user.userId || user.uniqueId, 'blue');
      return 'blue';
    }
    return this._assignTeam(user);
  }

  _addBattlePoints(team, points, user, source, label) {
    if (team === 'red') this.battle.redScore += points;
    else this.battle.blueScore += points;

    const key = user.userId || user.uniqueId || 'anon';
    const prev = this.battle.contributions.get(key) || {
      userId: key,
      uniqueId: user.uniqueId || key,
      nickname: user.nickname || 'Viewer',
      avatar: user.avatar || '',
      team,
      points: 0
    };
    prev.points += points;
    prev.team = team;
    this.battle.contributions.set(key, prev);

    let best = this.battle.mvp;
    if (!best || prev.points > best.points) {
      best = prev;
      this.battle.mvp = prev;
    }

    this.battle.lastHit = {
      team,
      points,
      nickname: user.nickname || 'Viewer',
      source,
      label: label || '',
      at: Date.now()
    };
    this.broadcast();
  }

  // ---- Wheel Controls ----
  spinWheel(triggeredBy = null, reason = 'Manual') {
    const cfg = this.settingsStore.get().games.wheel;
    const slices = Array.isArray(cfg.slices) && cfg.slices.length > 0 ? cfg.slices : [];
    if (slices.length === 0 || this.wheel.isSpinning) return null;

    const winIndex = Math.floor(Math.random() * slices.length);
    const sliceAngle = 360 / slices.length;
    // Wheel spins clockwise so the top pointer lands on winIndex slice center
    const sliceCenter = winIndex * sliceAngle + sliceAngle / 2;
    const fullTurns = (5 + Math.floor(Math.random() * 3)) * 360;
    const normalizedCurrent = this.wheel.targetAngle % 360;
    const deltaToTarget = (360 - sliceCenter - normalizedCurrent + 360) % 360;
    const nextAngle = this.wheel.targetAngle + fullTurns + deltaToTarget;

    this.wheel.isSpinning = true;
    this.wheel.spinId += 1;
    this.wheel.targetAngle = nextAngle;
    this.wheel.lastTrigger = {
      nickname: triggeredBy?.nickname || 'Host',
      avatar: triggeredBy?.avatar || '',
      reason
    };

    const resultSlice = slices[winIndex];
    this.broadcast();

    if (this._spinTimer) clearTimeout(this._spinTimer);
    this._spinTimer = setTimeout(() => {
      this.wheel.isSpinning = false;
      this.wheel.lastResult = resultSlice;
      this.wheel.totalSpins += 1;
      this.emit('game:event', {
        type: 'wheel_result',
        slice: resultSlice,
        triggeredBy: this.wheel.lastTrigger
      });
      this.broadcast();
    }, 4600);

    return { spinId: this.wheel.spinId, targetSlice: resultSlice };
  }

  // ---- Boss Fight Controls ----
  resetBoss(nextLevel = false) {
    const cfg = this.settingsStore.get().games.boss;
    if (this._bossRespawnTimer) {
      clearTimeout(this._bossRespawnTimer);
      this._bossRespawnTimer = null;
    }
    if (nextLevel) {
      this.boss.level += 1;
    } else {
      this.boss.level = 1;
      this.boss.defeatedCount = 0;
    }
    const base = Math.max(100, Number(cfg.baseHp) || 2000);
    this.boss.maxHp = Math.round(base * Math.pow(1.35, this.boss.level - 1));
    this.boss.hp = this.boss.maxHp;
    this.boss.status = 'active';
    this.boss.lastAttacker = null;
    this.boss.topAttacker = null;
    this.boss.attackers.clear();
    this.broadcast();
  }

  damageBossManual(amount = 250) {
    this._damageBoss(
      Math.max(1, Number(amount) || 250),
      { userId: 'host', uniqueId: 'host', nickname: 'Host Strike' },
      'gift',
      'Strike'
    );
  }

  _damageBoss(dmg, user, source, giftName = '') {
    if (this.boss.status !== 'active') return;
    this.boss.hp = Math.max(0, this.boss.hp - dmg);

    const key = user.userId || user.uniqueId || 'anon';
    const prev = this.boss.attackers.get(key) || {
      userId: key,
      uniqueId: user.uniqueId || key,
      nickname: user.nickname || 'Viewer',
      avatar: user.avatar || '',
      damage: 0
    };
    prev.damage += dmg;
    this.boss.attackers.set(key, prev);

    if (!this.boss.topAttacker || prev.damage > this.boss.topAttacker.damage) {
      this.boss.topAttacker = prev;
    }

    this.boss.lastAttacker = {
      nickname: user.nickname || 'Viewer',
      avatar: user.avatar || '',
      damage: dmg,
      source,
      giftName,
      at: Date.now()
    };

    if (this.boss.hp <= 0) {
      this.boss.status = 'defeated';
      this.boss.defeatedCount += 1;
      this.emit('game:event', {
        type: 'boss_defeated',
        level: this.boss.level,
        mvp: this.boss.topAttacker
      });
      this._bossRespawnTimer = setTimeout(() => {
        this.resetBoss(true);
      }, 6000);
    }

    this.broadcast();
  }

  clearBattleTimer() {
    if (this._battleTimer) {
      clearInterval(this._battleTimer);
      this._battleTimer = null;
    }
  }

  destroy() {
    this.clearBattleTimer();
    if (this._spinTimer) clearTimeout(this._spinTimer);
    if (this._bossRespawnTimer) clearTimeout(this._bossRespawnTimer);
  }
}

module.exports = { GameEngine };
