'use strict';

let connectorPkg = null;
try {
  connectorPkg = require('tiktok-live-connector');
} catch (err) {
  console.warn('[TikTokService] tiktok-live-connector not loaded yet:', err.message);
}

function sanitizeUsername(input) {
  if (!input || typeof input !== 'string') return '';
  let clean = input.trim();
  const urlMatch = clean.match(/tiktok\.com\/@([a-zA-Z0-9._-]+)/i);
  if (urlMatch) return urlMatch[1];
  clean = clean.replace(/^@+/, '').split('/')[0].split('?')[0].trim();
  return clean;
}

function normalizeUser(data) {
  const u = data?.user || data || {};
  const avatar =
    u.profilePictureUrl ||
    u.avatarThumb?.urlList?.[0] ||
    u.avatarThumb?.url?.[0] ||
    u.profilePicture?.urls?.[0] ||
    '';
  const uniqueId = u.uniqueId || data?.uniqueId || 'anonymous';
  const nickname = u.nickname || data?.nickname || uniqueId;
  const userId = String(u.userId || data?.userId || uniqueId);
  return { userId, uniqueId, nickname, avatar };
}

class TikTokService {
  constructor(settingsStore, emitFn, gameEngine) {
    this.settingsStore = settingsStore;
    this.emit = emitFn;
    this.gameEngine = gameEngine;

    this.connection = null;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'error'
    this.username = '';
    this.roomId = '';
    this.lastError = '';
    this.connectedAt = null;
    this.demoMode = false;

    this._manualDisconnect = false;
    this._reconnectTimer = null;
    this._reconnectAttempts = 0;

    // Session tracking
    this.stats = this._createEmptyStats();
    this.supporters = new Map(); // userId -> { userId, uniqueId, nickname, avatar, diamonds, gifts, likes }
    this.recentComments = [];
    this.recentEvents = [];
    this._followedSet = new Set();
    this._giftStreakCounts = new Map(); // streakKey -> last repeatCount processed
    this._lastMilestone = 0;
  }

  _createEmptyStats() {
    return {
      viewers: 0,
      peakViewers: 0,
      likes: 0,
      diamonds: 0,
      gifts: 0,
      follows: 0,
      shares: 0,
      comments: 0,
      joins: 0
    };
  }

  getState() {
    return {
      status: this.status,
      username: this.username,
      roomId: this.roomId,
      lastError: this.lastError,
      connectedAt: this.connectedAt,
      demoMode: this.demoMode,
      stats: { ...this.stats },
      leaderboard: this.getLeaderboard(20),
      recentComments: this.recentComments.slice(-40),
      recentEvents: this.recentEvents.slice(-40),
      connectorAvailable: Boolean(connectorPkg)
    };
  }

  getLeaderboard(limit = 10) {
    return Array.from(this.supporters.values())
      .sort((a, b) => {
        if (b.diamonds !== a.diamonds) return b.diamonds - a.diamonds;
        if (b.gifts !== a.gifts) return b.gifts - a.gifts;
        return b.likes - a.likes;
      })
      .slice(0, limit);
  }

  broadcastState() {
    this.emit('stream:state', this.getState());
  }

  resetSession() {
    this.stats = this._createEmptyStats();
    this.supporters.clear();
    this.recentComments = [];
    this.recentEvents = [];
    this._followedSet.clear();
    this._giftStreakCounts.clear();
    this._lastMilestone = 0;
    this.emit('session:reset', { at: Date.now() });
    this.broadcastState();
  }

  async _loadConnector() {
    if (connectorPkg) return connectorPkg;
    try {
      connectorPkg = require('tiktok-live-connector');
      return connectorPkg;
    } catch {
      connectorPkg = await import('tiktok-live-connector');
      return connectorPkg;
    }
  }

  async connect(rawUsername) {
    const clean = sanitizeUsername(rawUsername);
    if (!clean) {
      throw new Error('Invalid TikTok username');
    }

    this._manualDisconnect = false;
    this._clearReconnect();
    await this._teardownConnection();

    this.username = clean;
    this.status = 'connecting';
    this.lastError = '';
    this.roomId = '';
    this.settingsStore.update({ tiktok: { lastUsername: clean, keepSessionId: true } });
    this.broadcastState();

    const pkg = await this._loadConnector();
    const settings = this.settingsStore.get();
    const ConnectionClass = pkg.TikTokLiveConnection || pkg.WebcastPushConnection;
    if (!ConnectionClass) {
      throw new Error('Unsupported tiktok-live-connector export.');
    }

    const options = {
      processInitialData: true,
      enableExtendedGiftInfo: true,
      enableWebsocketUpgrade: true,
      requestPollingIntervalMs: 2000
    };
    if (settings.tiktok.sessionId && settings.tiktok.sessionId.trim()) {
      options.sessionId = settings.tiktok.sessionId.trim();
    }

    const conn = new ConnectionClass(clean, options);
    this.connection = conn;

    const WebcastEvent = pkg.WebcastEvent || {
      CHAT: 'chat',
      GIFT: 'gift',
      LIKE: 'like',
      FOLLOW: 'follow',
      SHARE: 'share',
      SOCIAL: 'social',
      MEMBER: 'member',
      ROOM_USER: 'roomUser',
      STREAM_END: 'streamEnd'
    };
    const ControlEvent = pkg.ControlEvent || {
      CONNECTED: 'connected',
      DISCONNECTED: 'disconnected',
      ERROR: 'error'
    };

    conn.on(WebcastEvent.CHAT, (data) => {
      const user = normalizeUser(data);
      const comment = data?.comment || '';
      if (!comment) return;
      this.ingestComment({ user, comment, isDemo: false });
    });

    conn.on(WebcastEvent.GIFT, (data) => {
      const user = normalizeUser(data);
      const giftName =
        data?.giftName || data?.giftDetails?.giftName || data?.extendedGiftInfo?.name || 'Gift';
      const giftId = String(data?.giftId || data?.giftDetails?.giftId || giftName);
      const giftType = data?.giftType ?? data?.giftDetails?.giftType ?? 0;
      const diamondCount = Number(
        data?.diamondCount ?? data?.giftDetails?.diamondCount ?? data?.extendedGiftInfo?.diamond_count ?? 1
      );
      const repeatCount = Math.max(1, Number(data?.repeatCount) || 1);
      const repeatEnd = data?.repeatEnd !== undefined ? Boolean(data.repeatEnd) : true;
      const giftPictureUrl =
        data?.giftPictureUrl ||
        data?.giftDetails?.icon?.urlList?.[0] ||
        data?.extendedGiftInfo?.image?.url_list?.[0] ||
        '';
      const groupId = String(data?.groupId || `${user.userId}_${giftId}`);

      this.ingestGift({
        user,
        giftId,
        giftName,
        giftType,
        giftPictureUrl,
        diamondCount,
        repeatCount,
        repeatEnd,
        streakKey: groupId,
        isDemo: false
      });
    });

    conn.on(WebcastEvent.LIKE, (data) => {
      const user = normalizeUser(data);
      const likeCount = Math.max(1, Number(data?.likeCount) || 1);
      const totalLikeCount = Number(data?.totalLikeCount) || 0;
      this.ingestLike({ user, likeCount, totalLikeCount, isDemo: false });
    });

    if (WebcastEvent.FOLLOW) {
      conn.on(WebcastEvent.FOLLOW, (data) => {
        const user = normalizeUser(data);
        this.ingestFollow({ user, isDemo: false });
      });
    }

    if (WebcastEvent.SHARE) {
      conn.on(WebcastEvent.SHARE, (data) => {
        const user = normalizeUser(data);
        this.ingestShare({ user, isDemo: false });
      });
    }

    conn.on(WebcastEvent.SOCIAL, (data) => {
      const user = normalizeUser(data);
      const display = String(data?.displayType || data?.label || '').toLowerCase();
      const action = Number(data?.action) || 0;
      if (display.includes('follow') || action === 1) {
        this.ingestFollow({ user, isDemo: false });
      } else if (display.includes('share') || action === 3) {
        this.ingestShare({ user, isDemo: false });
      }
    });

    conn.on(WebcastEvent.MEMBER, (data) => {
      const user = normalizeUser(data);
      this.ingestJoin({ user, isDemo: false });
    });

    conn.on(WebcastEvent.ROOM_USER, (data) => {
      const viewers = Number(data?.viewerCount) || 0;
      this.ingestViewers(viewers);
    });

    conn.on(WebcastEvent.STREAM_END, () => {
      this._manualDisconnect = true;
      this.status = 'disconnected';
      this.lastError = 'Stream ended';
      this.broadcastState();
    });

    conn.on(ControlEvent.DISCONNECTED, () => {
      if (this.connection !== conn) return;
      this.status = 'disconnected';
      this.broadcastState();
      if (!this._manualDisconnect && this.settingsStore.get().tiktok.autoReconnect) {
        this._scheduleReconnect();
      }
    });

    conn.on(ControlEvent.ERROR, (err) => {
      console.warn('[TikTokService] Stream error:', err?.message || err);
      this.lastError = err?.message || String(err);
      this.broadcastState();
    });

    try {
      const state = await conn.connect();
      if (this.connection !== conn) return this.getState();
      this.status = 'connected';
      this.roomId = String(state?.roomId || '');
      this.connectedAt = Date.now();
      this._reconnectAttempts = 0;
      this.lastError = '';
      this.broadcastState();
      return this.getState();
    } catch (err) {
      const msg = err?.message || String(err);
      this.status = 'error';
      this.lastError = msg;
      this.connection = null;
      this.broadcastState();
      throw new Error(msg);
    }
  }

  async disconnect() {
    this._manualDisconnect = true;
    this._clearReconnect();
    await this._teardownConnection();
    this.status = 'disconnected';
    this.roomId = '';
    this.connectedAt = null;
    this.broadcastState();
    return this.getState();
  }

  async _teardownConnection() {
    if (!this.connection) return;
    const old = this.connection;
    this.connection = null;
    try {
      old.removeAllListeners?.();
      await old.disconnect?.();
    } catch {
      // Ignore teardown errors
    }
  }

  _scheduleReconnect() {
    this._clearReconnect();
    this._reconnectAttempts += 1;
    const delay = Math.min(30000, 3000 * Math.pow(1.5, Math.min(this._reconnectAttempts, 6)));
    this._reconnectTimer = setTimeout(() => {
      if (!this._manualDisconnect && this.username) {
        this.connect(this.username).catch(() => {});
      }
    }, delay);
  }

  _clearReconnect() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  // ---- Unified Event Ingestion (Live + Demo) ----
  _touchSupporter(user) {
    const key = user.userId || user.uniqueId || 'anonymous';
    let s = this.supporters.get(key);
    if (!s) {
      s = {
        userId: key,
        uniqueId: user.uniqueId || key,
        nickname: user.nickname || 'Viewer',
        avatar: user.avatar || '',
        diamonds: 0,
        gifts: 0,
        likes: 0
      };
      this.supporters.set(key, s);
    } else {
      if (user.nickname) s.nickname = user.nickname;
      if (user.avatar) s.avatar = user.avatar;
    }
    return s;
  }

  _pushEvent(evt) {
    this.recentEvents.push(evt);
    if (this.recentEvents.length > 80) this.recentEvents.shift();
  }

  ingestComment({ user, comment, isDemo = false }) {
    this.stats.comments += 1;
    const evt = {
      id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'comment',
      user,
      comment,
      isDemo,
      timestamp: Date.now()
    };
    this.recentComments.push(evt);
    if (this.recentComments.length > 80) this.recentComments.shift();
    this._pushEvent(evt);
    this.gameEngine.handleComment(evt);
    this.emit('tiktok:comment', evt);
    this.broadcastState();
  }

  ingestGift({
    user,
    giftId = 'gift',
    giftName = 'Rose',
    giftType = 0,
    giftPictureUrl = '',
    diamondCount = 1,
    repeatCount = 1,
    repeatEnd = true,
    streakKey,
    isDemo = false
  }) {
    const settings = this.settingsStore.get();
    const minDiamonds = Number(settings.tiktok.minGiftDiamonds) || 1;
    const key = streakKey || `${user.userId}_${giftId}`;

    let prevCount = 0;
    if (giftType === 1) {
      prevCount = this._giftStreakCounts.get(key) || 0;
      if (repeatCount < prevCount && !repeatEnd) {
        return;
      }
      if (repeatEnd) {
        this._giftStreakCounts.delete(key);
      } else {
        this._giftStreakCounts.set(key, repeatCount);
      }
    }

    const deltaCount = Math.max(0, repeatCount - prevCount);
    const effectiveDelta = giftType === 1 ? deltaCount : repeatCount;
    const diamondDelta = effectiveDelta * diamondCount;
    const totalDiamonds = repeatCount * diamondCount;

    if (diamondDelta > 0 || (giftType === 1 && repeatEnd)) {
      if (diamondDelta > 0) {
        this.stats.diamonds += diamondDelta;
        this.stats.gifts += effectiveDelta;
        const sup = this._touchSupporter(user);
        sup.diamonds += diamondDelta;
        sup.gifts += effectiveDelta;
      }
    }

    const evt = {
      id: `gift_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'gift',
      user,
      giftId,
      giftName,
      giftType,
      giftPictureUrl,
      diamondCount,
      repeatCount,
      diamondDelta,
      totalDiamonds,
      isBigGift: totalDiamonds >= (settings.alerts.bigGiftThreshold || 100),
      isStreakFinal: repeatEnd,
      isDemo,
      timestamp: Date.now()
    };

    if (diamondDelta > 0) {
      this.gameEngine.handleGift(evt);
    }

    if (totalDiamonds >= minDiamonds && (giftType !== 1 || repeatEnd || deltaCount > 0)) {
      this._pushEvent(evt);
      this.emit('tiktok:gift', evt);
    }

    this.broadcastState();
  }

  ingestLike({ user, likeCount = 1, totalLikeCount = 0, isDemo = false }) {
    const count = Math.max(1, Number(likeCount) || 1);
    if (totalLikeCount > this.stats.likes && !isDemo) {
      this.stats.likes = totalLikeCount;
    } else {
      this.stats.likes += count;
    }
    const sup = this._touchSupporter(user);
    sup.likes += count;

    const evt = {
      id: `like_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'like',
      user,
      likeCount: count,
      totalLikes: this.stats.likes,
      isDemo,
      timestamp: Date.now()
    };
    this.gameEngine.handleLike(evt);
    this.emit('tiktok:like', evt);

    // Check like milestone alert
    const step = Math.max(50, Number(this.settingsStore.get().alerts.likeMilestoneStep) || 500);
    const currentMilestone = Math.floor(this.stats.likes / step) * step;
    if (currentMilestone > this._lastMilestone && currentMilestone > 0) {
      this._lastMilestone = currentMilestone;
      const msEvt = {
        id: `ms_${Date.now()}`,
        type: 'likeMilestone',
        milestone: currentMilestone,
        user,
        isDemo,
        timestamp: Date.now()
      };
      this._pushEvent(msEvt);
      this.emit('tiktok:milestone', msEvt);
    }

    this.broadcastState();
  }

  ingestFollow({ user, isDemo = false }) {
    if (!isDemo && this._followedSet.has(user.userId)) return;
    this._followedSet.add(user.userId);
    this.stats.follows += 1;

    const evt = {
      id: `flw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'follow',
      user,
      isDemo,
      timestamp: Date.now()
    };
    this._pushEvent(evt);
    this.emit('tiktok:follow', evt);
    this.broadcastState();
  }

  ingestShare({ user, isDemo = false }) {
    this.stats.shares += 1;
    const evt = {
      id: `shr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'share',
      user,
      isDemo,
      timestamp: Date.now()
    };
    this._pushEvent(evt);
    this.emit('tiktok:share', evt);
    this.broadcastState();
  }

  ingestJoin({ user, isDemo = false }) {
    this.stats.joins += 1;
    const evt = {
      id: `join_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'join',
      user,
      isDemo,
      timestamp: Date.now()
    };
    this.emit('tiktok:join', evt);
  }

  ingestViewers(viewers) {
    this.stats.viewers = Math.max(0, Number(viewers) || 0);
    if (this.stats.viewers > this.stats.peakViewers) {
      this.stats.peakViewers = this.stats.viewers;
    }
    this.broadcastState();
  }

  destroy() {
    this._clearReconnect();
    this._teardownConnection();
  }
}

module.exports = { TikTokService, sanitizeUsername };
