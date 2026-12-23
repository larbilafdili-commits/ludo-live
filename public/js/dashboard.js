(function () {
  'use strict';

  const socket = io();
  const state = {
    lang: 'fr',
    settings: null,
    stream: null,
    game: null,
    demoGifts: [],
    eventFilter: 'all',
    wheelSlicesDraft: []
  };

  const $ = (id) => document.getElementById(id);
  const t = (key) => window.TikI18n.t(state.lang, key);

  function fmt(num) {
    return Number(num || 0).toLocaleString(state.lang === 'ar' ? 'ar-EG' : 'fr-FR');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function initials(name) {
    const clean = String(name || '?').trim();
    return clean ? clean.charAt(0).toUpperCase() : '?';
  }

  function renderAvatar(user) {
    if (user?.avatar) {
      return `<div class="avatar"><img src="${escapeHtml(user.avatar)}" alt="" loading="lazy" /></div>`;
    }
    return `<div class="avatar">${escapeHtml(initials(user?.nickname || user?.uniqueId))}</div>`;
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function showError(msg) {
    if (!msg) {
      $('errorBanner').classList.remove('visible');
      return;
    }
    $('errorText').textContent = msg;
    $('errorBanner').classList.add('visible');
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: options.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme || 'cyber');
    document.querySelectorAll('#themePicker .theme-card').forEach((card) => {
      card.classList.toggle('active', card.getAttribute('data-theme-opt') === theme);
    });
  }

  function applyLang(lang) {
    state.lang = window.TikI18n.applyLanguage(lang);
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-lang') === state.lang);
    });
    renderAudioRows();
    renderOverlayUrls();
    if (state.stream) renderStream();
    if (state.game) renderGame();
  }

  // ---- Navigation ----
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    });
  });

  // ---- Language Switch ----
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const lang = btn.getAttribute('data-lang');
      applyLang(lang);
      await saveSettings({ language: lang }, false);
    });
  });

  // ---- Settings Persistence ----
  async function saveSettings(patch, toast = true) {
    try {
      const updated = await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(patch)
      });
      state.settings = updated;
      window.TikAudio.engine.configure(updated.audio);
      if (toast) showToast(t('saved'));
      return updated;
    } catch (err) {
      showError(err.message);
      return null;
    }
  }

  function hydrateForms() {
    const s = state.settings;
    if (!s) return;

    applyTheme(s.theme);
    window.TikAudio.engine.configure(s.audio);

    if (s.tiktok?.lastUsername && !$('usernameInput').value) {
      $('usernameInput').value = s.tiktok.lastUsername;
    }

    // Games
    $('cfgBattleDuration').value = s.games.battle.durationSec;
    $('cfgBattleLikePts').value = s.games.battle.likePoints;
    $('cfgBattleDiamondMult').value = s.games.battle.diamondMultiplier;
    $('cfgBossBaseHp').value = s.games.boss.baseHp;
    $('cfgBossNameFr').value = s.games.boss.nameFr;
    $('cfgBossNameAr').value = s.games.boss.nameAr;
    $('cfgWheelAuto').checked = Boolean(s.games.wheel.autoSpinOnGift);
    $('cfgWheelMinDiamonds').value = s.games.wheel.minDiamondsToSpin;
    state.wheelSlicesDraft = JSON.parse(JSON.stringify(s.games.wheel.slices || []));
    renderWheelSlicesEditor();

    // Alerts
    $('cfgAlertsEnabled').checked = Boolean(s.alerts.enabled);
    $('cfgAlertGift').checked = Boolean(s.alerts.gift);
    $('cfgAlertFollow').checked = Boolean(s.alerts.follow);
    $('cfgAlertShare').checked = Boolean(s.alerts.share);
    $('cfgAlertMilestone').checked = Boolean(s.alerts.likeMilestone);
    $('cfgAlertConfetti').checked = Boolean(s.alerts.confetti);
    $('cfgAlertAvatar').checked = Boolean(s.alerts.showAvatar);
    $('cfgAlertAnimation').value = s.alerts.animation || 'neon';
    $('cfgAlertDuration').value = s.alerts.durationMs || 4500;
    $('cfgMilestoneStep').value = s.alerts.likeMilestoneStep || 500;
    $('cfgBigGiftThreshold').value = s.alerts.bigGiftThreshold || 100;

    // Audio
    $('cfgAudioEnabled').checked = Boolean(s.audio.enabled);
    const volPct = Math.round((s.audio.volume ?? 0.7) * 100);
    $('cfgAudioVolume').value = volPct;
    $('volumeVal').textContent = `${volPct}%`;
    renderAudioRows();

    // Overlay
    $('cfgOvAlerts').checked = Boolean(s.overlay.showAlerts);
    $('cfgOvStats').checked = Boolean(s.overlay.showStats);
    $('cfgOvGoals').checked = Boolean(s.overlay.showGoals);
    $('cfgOvLeaderboard').checked = Boolean(s.overlay.showLeaderboard);
    $('cfgOvChat').checked = Boolean(s.overlay.showChat);
    $('cfgOvGame').checked = Boolean(s.overlay.showGame);
    const scalePct = Math.round((s.overlay.scale ?? 1) * 100);
    $('cfgOvScale').value = scalePct;
    $('scaleVal').textContent = `${scalePct}%`;
    $('cfgOvMaxLb').value = s.overlay.maxLeaderboard || 5;
    $('cfgOvMaxChat').value = s.overlay.maxChat || 6;

    // General / Goals
    $('cfgAutoReconnect').checked = Boolean(s.tiktok.autoReconnect);
    $('cfgMinGiftDiamonds').value = s.tiktok.minGiftDiamonds || 1;
    $('cfgGoalLikes').value = s.goals.likesTarget || 5000;
    $('cfgGoalFollows').value = s.goals.followersTarget || 50;
    $('cfgGoalDiamonds').value = s.goals.diamondsTarget || 1000;
    if (s.tiktok.hasSessionId) {
      $('sessionIdStatus').textContent = t('sessionIdSaved');
    } else {
      $('sessionIdStatus').textContent = t('sessionIdHint');
    }
  }

  // ---- Connect / Disconnect ----
  $('connectForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('usernameInput').value.trim();
    if (!username) return;
    showError('');
    try {
      await api('/api/connect', {
        method: 'POST',
        body: JSON.stringify({ username })
      });
    } catch (err) {
      showError(`${err.message} — ${t('statusHintError')}`);
    }
  });

  $('disconnectBtn').addEventListener('click', async () => {
    await api('/api/disconnect', { method: 'POST' });
    showError('');
  });

  $('dismissErrorBtn').addEventListener('click', () => showError(''));

  $('copyOverlayBtn').addEventListener('click', () => {
    copyText(`${location.origin}/overlay`);
  });

  $('resetSessionBtn').addEventListener('click', async () => {
    if (!confirm(t('resetConfirm'))) return;
    await api('/api/reset', { method: 'POST' });
  });

  function copyText(text) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => showToast(t('copied')));
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(t('copied'));
    }
  }

  // ---- Render Stream State ----
  function renderStream() {
    const st = state.stream;
    if (!st) return;

    const pill = $('statusPill');
    const lbl = $('statusLabel');
    pill.className = 'status-pill';
    if (st.status === 'connected') {
      pill.classList.add('connected');
      lbl.textContent = `${t('connected')} @${st.username}`;
      $('connectBtn').style.display = 'none';
      $('disconnectBtn').style.display = 'inline-flex';
    } else if (st.status === 'connecting') {
      pill.classList.add('connecting');
      lbl.textContent = t('connecting');
      $('connectBtn').style.display = 'none';
      $('disconnectBtn').style.display = 'inline-flex';
    } else if (st.status === 'error') {
      pill.classList.add('error');
      lbl.textContent = t('error');
      $('connectBtn').style.display = 'inline-flex';
      $('disconnectBtn').style.display = 'none';
    } else {
      lbl.textContent = t('disconnected');
      $('connectBtn').style.display = 'inline-flex';
      $('disconnectBtn').style.display = 'none';
    }

    $('demoPill').style.display = st.demoMode ? 'inline-flex' : 'none';
    const demoBtn = $('toggleDemoBtn');
    demoBtn.textContent = st.demoMode ? t('demoStop') : t('demoStart');
    demoBtn.className = st.demoMode ? 'btn btn-danger' : 'btn btn-primary';

    // KPIs
    $('kpiViewers').textContent = fmt(st.stats.viewers);
    $('kpiPeak').textContent = fmt(st.stats.peakViewers);
    $('kpiLikes').textContent = fmt(st.stats.likes);
    $('kpiDiamonds').textContent = fmt(st.stats.diamonds);
    $('kpiGifts').textContent = fmt(st.stats.gifts);
    $('kpiFollows').textContent = fmt(st.stats.follows);
    $('kpiComments').textContent = fmt(st.stats.comments);
    $('kpiShares').textContent = fmt(st.stats.shares);

    // Goals
    if (state.settings?.goals) {
      const g = state.settings.goals;
      updateGoal('goalLikes', st.stats.likes, g.likesTarget);
      updateGoal('goalFollows', st.stats.follows, g.followersTarget);
      updateGoal('goalDiamonds', st.stats.diamonds, g.diamondsTarget);
    }

    // Comments
    const cList = $('commentsList');
    const comments = (st.recentComments || []).slice().reverse();
    if (!comments.length) {
      cList.innerHTML = `<div class="empty-state">${escapeHtml(t('noComments'))}</div>`;
    } else {
      cList.innerHTML = comments
        .map(
          (c) => `
        <div class="comment-item">
          ${renderAvatar(c.user)}
          <div class="item-body">
            <div class="item-name">${escapeHtml(c.user?.nickname || c.user?.uniqueId)}</div>
            <div class="item-text">${escapeHtml(c.comment)}</div>
          </div>
        </div>`
        )
        .join('');
    }

    // Leaderboard
    const lbList = $('leaderboardList');
    const lb = st.leaderboard || [];
    if (!lb.length) {
      lbList.innerHTML = `<div class="empty-state">${escapeHtml(t('noSupporters'))}</div>`;
    } else {
      lbList.innerHTML = lb
        .slice(0, 10)
        .map(
          (u, idx) => `
        <div class="leader-item">
          <div class="rank-badge ${idx < 3 ? `rank-${idx + 1}` : ''}">${idx + 1}</div>
          ${renderAvatar(u)}
          <div class="item-body">
            <div class="item-name">${escapeHtml(u.nickname)}</div>
            <div class="item-meta">💎 ${fmt(u.diamonds)} · 🎁 ${fmt(u.gifts)} · ❤️ ${fmt(u.likes)}</div>
          </div>
        </div>`
        )
        .join('');
    }

    // Events Feed
    const eList = $('eventsList');
    const rawEvents = (st.recentEvents || [])
      .filter((e) => e.type !== 'comment')
      .filter((e) => (state.eventFilter === 'all' ? true : e.type === state.eventFilter))
      .slice()
      .reverse();

    if (!rawEvents.length) {
      eList.innerHTML = `<div class="empty-state">${escapeHtml(t('noEvents'))}</div>`;
    } else {
      eList.innerHTML = rawEvents
        .map((e) => {
          const name = escapeHtml(e.user?.nickname || 'Viewer');
          if (e.type === 'gift') {
            return `
              <div class="event-item">
                ${renderAvatar(e.user)}
                <div class="item-body">
                  <div class="item-name">${name}</div>
                  <div class="item-text">${escapeHtml(t('sentGift'))} <strong>${escapeHtml(e.giftName)}</strong> ×${e.repeatCount}</div>
                </div>
                <span class="event-badge">💎 ${fmt(e.totalDiamonds)}</span>
              </div>`;
          }
          if (e.type === 'follow') {
            return `
              <div class="event-item">
                ${renderAvatar(e.user)}
                <div class="item-body">
                  <div class="item-name">${name}</div>
                  <div class="item-text">${escapeHtml(t('newFollower'))}</div>
                </div>
                <span class="event-badge follow">FOLLOW</span>
              </div>`;
          }
          if (e.type === 'share') {
            return `
              <div class="event-item">
                ${renderAvatar(e.user)}
                <div class="item-body">
                  <div class="item-name">${name}</div>
                  <div class="item-text">${escapeHtml(t('sharedLive'))}</div>
                </div>
                <span class="event-badge share">SHARE</span>
              </div>`;
          }
          return `
            <div class="event-item">
              <div class="avatar">🎉</div>
              <div class="item-body">
                <div class="item-text">${escapeHtml(t('reachedMilestone'))} <strong>${fmt(e.milestone)} ${escapeHtml(t('likesWord'))}</strong></div>
              </div>
              <span class="event-badge milestone">★</span>
            </div>`;
        })
        .join('');
    }
  }

  function updateGoal(prefix, current, target) {
    const safeTarget = Math.max(1, Number(target) || 1);
    const pct = Math.min(100, Math.round((current / safeTarget) * 100));
    $(`${prefix}Text`).textContent = `${fmt(current)} / ${fmt(safeTarget)}`;
    $(`${prefix}Bar`).style.width = `${pct}%`;
  }

  document.querySelectorAll('.seg-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.eventFilter = btn.getAttribute('data-filter');
      document.querySelectorAll('.seg-filter').forEach((b) => b.classList.toggle('active', b === btn));
      renderStream();
    });
  });

  // ---- Games Rendering & Controls ----
  function renderGame() {
    const g = state.game;
    if (!g) return;

    document.querySelectorAll('#activeGameBtns .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-game') === g.activeGame);
    });

    // Battle
    const b = g.battle;
    const isAr = state.lang === 'ar';
    $('bRedLabel').textContent = isAr ? b.redLabelAr : b.redLabelFr;
    $('bBlueLabel').textContent = isAr ? b.blueLabelAr : b.blueLabelFr;
    $('bRedScore').textContent = fmt(b.redScore);
    $('bBlueScore').textContent = fmt(b.blueScore);
    $('bRedBar').style.width = `${b.redPercent}%`;
    $('bRedBar').textContent = `${b.redPercent}%`;
    $('bBlueBar').style.width = `${b.bluePercent}%`;
    $('bBlueBar').textContent = `${b.bluePercent}%`;
    const mins = String(Math.floor(b.timeLeft / 60)).padStart(2, '0');
    const secs = String(b.timeLeft % 60).padStart(2, '0');
    $('bTimer').textContent = `${mins}:${secs}`;

    const statusKey =
      b.status === 'running'
        ? 'battleRunning'
        : b.status === 'paused'
          ? 'battlePaused'
          : b.status === 'finished'
            ? 'battleFinished'
            : 'battleIdle';
    $('battleStatusBadge').textContent = t(statusKey);

    if (b.status === 'finished' && b.winner) {
      const winText =
        b.winner === 'draw'
          ? t('battleDraw')
          : `${t('battleWinner')}: ${b.winner === 'red' ? (isAr ? b.redLabelAr : b.redLabelFr) : isAr ? b.blueLabelAr : b.blueLabelFr}`;
      $('battleWinnerLine').textContent = b.mvp ? `${winText} · MVP: ${b.mvp.nickname}` : winText;
    } else {
      $('battleWinnerLine').textContent = '';
    }

    // Boss
    const bo = g.boss;
    $('bossLvl').textContent = bo.level;
    $('bossNameDisplay').textContent = isAr ? bo.nameAr : bo.nameFr;
    $('bossHpText').textContent = bo.status === 'defeated' ? t('bossDefeated') : `${fmt(bo.hp)} / ${fmt(bo.maxHp)}`;
    $('bossHpBar').style.width = `${bo.hpPercent}%`;
    $('bossDefeatedCount').textContent = fmt(bo.defeatedCount);
    $('bossMvpText').textContent = bo.topAttacker ? `${bo.topAttacker.nickname} (${fmt(bo.topAttacker.damage)})` : '—';

    // Wheel
    const w = g.wheel;
    if (w.lastResult) {
      $('wheelLastWinText').textContent = isAr ? w.lastResult.labelAr : w.lastResult.labelFr;
    }
  }

  function renderWheelSlicesEditor() {
    const container = $('wheelSlicesEditor');
    container.innerHTML = state.wheelSlicesDraft
      .map(
        (sl, i) => `
      <div class="slice-row" data-idx="${i}">
        <input type="color" class="color-input sl-color" value="${escapeHtml(sl.color || '#fe2c55')}" />
        <input type="text" class="input sl-fr" placeholder="Français" value="${escapeHtml(sl.labelFr || '')}" />
        <input type="text" class="input sl-ar" dir="rtl" placeholder="العربية" value="${escapeHtml(sl.labelAr || '')}" />
        <button type="button" class="btn btn-danger btn-sm sl-del">✕</button>
      </div>`
      )
      .join('');

    container.querySelectorAll('.slice-row').forEach((row) => {
      const idx = Number(row.getAttribute('data-idx'));
      row.querySelector('.sl-color').addEventListener('input', (e) => (state.wheelSlicesDraft[idx].color = e.target.value));
      row.querySelector('.sl-fr').addEventListener('input', (e) => (state.wheelSlicesDraft[idx].labelFr = e.target.value));
      row.querySelector('.sl-ar').addEventListener('input', (e) => (state.wheelSlicesDraft[idx].labelAr = e.target.value));
      row.querySelector('.sl-del').addEventListener('click', () => {
        if (state.wheelSlicesDraft.length <= 2) return;
        state.wheelSlicesDraft.splice(idx, 1);
        renderWheelSlicesEditor();
      });
    });
  }

  $('addSliceBtn').addEventListener('click', () => {
    const palette = ['#fe2c55', '#00c4bd', '#8b5cf6', '#f59e0b', '#10b981', '#ec4899'];
    state.wheelSlicesDraft.push({
      id: `s_${Date.now()}`,
      labelFr: 'Nouveau prix',
      labelAr: 'جائزة جديدة',
      color: palette[state.wheelSlicesDraft.length % palette.length]
    });
    renderWheelSlicesEditor();
  });

  document.querySelectorAll('#activeGameBtns .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      api('/api/game/active', { method: 'POST', body: JSON.stringify({ game: btn.getAttribute('data-game') }) });
    });
  });

  $('battleStartBtn').addEventListener('click', () => api('/api/game/battle-start', { method: 'POST' }));
  $('battlePauseBtn').addEventListener('click', () => api('/api/game/battle-pause', { method: 'POST' }));
  $('battleFinishBtn').addEventListener('click', () => api('/api/game/battle-finish', { method: 'POST' }));
  $('battleResetBtn').addEventListener('click', () => api('/api/game/battle-reset', { method: 'POST' }));
  $('boostRedBtn').addEventListener('click', () =>
    api('/api/game/battle-boost', { method: 'POST', body: JSON.stringify({ team: 'red', points: 100 }) })
  );
  $('boostBlueBtn').addEventListener('click', () =>
    api('/api/game/battle-boost', { method: 'POST', body: JSON.stringify({ team: 'blue', points: 100 }) })
  );
  $('wheelSpinBtn').addEventListener('click', () => api('/api/game/wheel-spin', { method: 'POST' }));
  $('bossStrikeBtn').addEventListener('click', () =>
    api('/api/game/boss-damage', { method: 'POST', body: JSON.stringify({ damage: 250 }) })
  );
  $('bossNextBtn').addEventListener('click', () =>
    api('/api/game/boss-reset', { method: 'POST', body: JSON.stringify({ nextLevel: true }) })
  );
  $('bossResetBtn').addEventListener('click', () =>
    api('/api/game/boss-reset', { method: 'POST', body: JSON.stringify({ nextLevel: false }) })
  );

  $('saveGameSettingsBtn').addEventListener('click', () => {
    saveSettings({
      games: {
        battle: {
          durationSec: Math.max(15, Number($('cfgBattleDuration').value) || 120),
          likePoints: Math.max(1, Number($('cfgBattleLikePts').value) || 1),
          diamondMultiplier: Math.max(1, Number($('cfgBattleDiamondMult').value) || 15)
        },
        boss: {
          baseHp: Math.max(100, Number($('cfgBossBaseHp').value) || 2000),
          nameFr: $('cfgBossNameFr').value.trim() || 'Titan du Live',
          nameAr: $('cfgBossNameAr').value.trim() || 'عملاق البث'
        },
        wheel: {
          autoSpinOnGift: $('cfgWheelAuto').checked,
          minDiamondsToSpin: Math.max(1, Number($('cfgWheelMinDiamonds').value) || 10),
          slices: state.wheelSlicesDraft
        }
      }
    });
  });

  // ---- Audio Rows ----
  const AUDIO_EVENTS = [
    { key: 'gift', labelKey: 'soundGift' },
    { key: 'bigGift', labelKey: 'soundBigGift' },
    { key: 'follow', labelKey: 'soundFollow' },
    { key: 'share', labelKey: 'soundShare' },
    { key: 'likeMilestone', labelKey: 'soundMilestone' },
    { key: 'gameWin', labelKey: 'soundGameWin' }
  ];

  function renderAudioRows() {
    const container = $('audioRowsContainer');
    if (!container || !state.settings) return;
    const isAr = state.lang === 'ar';
    const presets = state.settings.audio?.presets || {};
    const custom = state.settings.audio?.customSounds || {};

    container.innerHTML = AUDIO_EVENTS.map((ev) => {
      const selected = presets[ev.key] || 'chime';
      const hasCustom = Boolean(custom[ev.key]);
      const options = window.TikAudio.presets
        .map(
          (p) =>
            `<option value="${p.value}" ${p.value === selected ? 'selected' : ''}>${escapeHtml(isAr ? p.labelAr : p.labelFr)}</option>`
        )
        .join('');
      return `
        <div class="audio-row" data-ev="${ev.key}">
          <div style="font-size:13px; font-weight:700;">
            ${escapeHtml(t(ev.labelKey))}
            ${hasCustom ? `<div style="font-size:10.5px; color:var(--accent-1);">● ${escapeHtml(t('customActive'))}</div>` : ''}
          </div>
          <select class="select audio-preset-sel">${options}</select>
          <button type="button" class="btn btn-sm audio-test-btn">▶ ${escapeHtml(t('testSound'))}</button>
          <div style="display:flex; gap:5px;">
            <label class="btn btn-sm" style="cursor:pointer;">
              📁
              <input type="file" class="audio-upload-inp" accept="audio/*" style="display:none;" />
            </label>
            ${hasCustom ? `<button type="button" class="btn btn-danger btn-sm audio-del-btn">✕</button>` : ''}
          </div>
        </div>`;
    }).join('');

    container.querySelectorAll('.audio-row').forEach((row) => {
      const key = row.getAttribute('data-ev');
      row.querySelector('.audio-preset-sel').addEventListener('change', (e) => {
        saveSettings({ audio: { presets: { [key]: e.target.value } } });
      });
      row.querySelector('.audio-test-btn').addEventListener('click', () => {
        window.TikAudio.engine.playEvent(key);
        socket.emit('audio:test', key);
      });
      row.querySelector('.audio-upload-inp').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const fd = new FormData();
        fd.append('sound', file);
        try {
          const data = await api(`/api/sounds/${key}`, { method: 'POST', body: fd });
          state.settings = data.settings;
          window.TikAudio.engine.configure(data.settings.audio);
          renderAudioRows();
          showToast(t('saved'));
        } catch (err) {
          showError(err.message);
        }
      });
      const delBtn = row.querySelector('.audio-del-btn');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          const data = await api(`/api/sounds/${key}`, { method: 'DELETE' });
          state.settings = data.settings;
          window.TikAudio.engine.configure(data.settings.audio);
          renderAudioRows();
        });
      }
    });
  }

  $('cfgAudioVolume').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    $('volumeVal').textContent = `${val}%`;
    window.TikAudio.engine.volume = val / 100;
  });

  $('saveAlertsBtn').addEventListener('click', () => {
    saveSettings({
      alerts: {
        enabled: $('cfgAlertsEnabled').checked,
        gift: $('cfgAlertGift').checked,
        follow: $('cfgAlertFollow').checked,
        share: $('cfgAlertShare').checked,
        likeMilestone: $('cfgAlertMilestone').checked,
        confetti: $('cfgAlertConfetti').checked,
        showAvatar: $('cfgAlertAvatar').checked,
        animation: $('cfgAlertAnimation').value,
        durationMs: Math.max(1500, Number($('cfgAlertDuration').value) || 4500),
        likeMilestoneStep: Math.max(50, Number($('cfgMilestoneStep').value) || 500),
        bigGiftThreshold: Math.max(10, Number($('cfgBigGiftThreshold').value) || 100)
      },
      audio: {
        enabled: $('cfgAudioEnabled').checked,
        volume: Number($('cfgAudioVolume').value) / 100
      }
    });
  });

  $('previewAlertBtn').addEventListener('click', async () => {
    await saveSettings(
      {
        alerts: {
          animation: $('cfgAlertAnimation').value,
          durationMs: Math.max(1500, Number($('cfgAlertDuration').value) || 4500),
          confetti: $('cfgAlertConfetti').checked
        }
      },
      false
    );
    await api('/api/simulate', { method: 'POST', body: JSON.stringify({ type: 'gift', giftName: 'Crown' }) });
    window.TikAudio.engine.playEvent('gift');
  });

  // ---- Overlay Studio ----
  document.querySelectorAll('.backdrop-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.backdrop-btn').forEach((b) => b.classList.toggle('active', b === btn));
      $('overlayPreviewWrap').className = `preview-frame-wrap ${btn.getAttribute('data-bg')}`;
    });
  });

  $('cfgOvScale').addEventListener('input', (e) => {
    $('scaleVal').textContent = `${e.target.value}%`;
  });

  document.querySelectorAll('#themePicker .theme-card').forEach((card) => {
    card.addEventListener('click', () => {
      const theme = card.getAttribute('data-theme-opt');
      applyTheme(theme);
      saveSettings({ theme });
    });
  });

  $('saveOverlayBtn').addEventListener('click', () => {
    saveSettings({
      overlay: {
        showAlerts: $('cfgOvAlerts').checked,
        showStats: $('cfgOvStats').checked,
        showGoals: $('cfgOvGoals').checked,
        showLeaderboard: $('cfgOvLeaderboard').checked,
        showChat: $('cfgOvChat').checked,
        showGame: $('cfgOvGame').checked,
        scale: Number($('cfgOvScale').value) / 100,
        maxLeaderboard: Math.max(3, Math.min(10, Number($('cfgOvMaxLb').value) || 5)),
        maxChat: Math.max(2, Math.min(12, Number($('cfgOvMaxChat').value) || 6))
      }
    });
  });

  function renderOverlayUrls() {
    const base = `${location.origin}/overlay`;
    const urls = [
      { key: 'urlAll', url: base },
      { key: 'urlAlerts', url: `${base}?mode=alerts` },
      { key: 'urlWidgets', url: `${base}?mode=widgets` },
      { key: 'urlLeaderboard', url: `${base}?mode=leaderboard` },
      { key: 'urlChat', url: `${base}?mode=chat` },
      { key: 'urlGame', url: `${base}?mode=game` }
    ];
    $('overlayUrlsList').innerHTML = urls
      .map(
        (u) => `
      <div class="url-item">
        <div>
          <div style="font-size:12px; font-weight:700; margin-bottom:2px;">${escapeHtml(t(u.key))}</div>
          <code>${escapeHtml(u.url)}</code>
        </div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="btn btn-sm copy-url-btn" data-url="${escapeHtml(u.url)}">${escapeHtml(t('copyUrl'))}</button>
          <a href="${escapeHtml(u.url)}" target="_blank" class="btn btn-sm">↗</a>
        </div>
      </div>`
      )
      .join('');
    $('overlayUrlsList').querySelectorAll('.copy-url-btn').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-url')));
    });
  }

  // ---- Demo Simulator ----
  function renderDemoGifts() {
    $('simGiftGrid').innerHTML = (state.demoGifts || [])
      .map(
        (g) => `
      <button type="button" class="gift-btn" data-gift="${escapeHtml(g.giftName)}">
        <span class="g-ico">${g.icon}</span>
        <span class="g-name">${escapeHtml(g.giftName)}</span>
        <span class="g-val">💎 ${fmt(g.diamondCount)}</span>
      </button>`
      )
      .join('');
    $('simGiftGrid').querySelectorAll('.gift-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        api('/api/simulate', {
          method: 'POST',
          body: JSON.stringify({ type: 'gift', giftName: btn.getAttribute('data-gift') })
        });
      });
    });
  }

  $('toggleDemoBtn').addEventListener('click', async () => {
    const running = Boolean(state.stream?.demoMode);
    await api('/api/demo/toggle', { method: 'POST', body: JSON.stringify({ enabled: !running }) });
  });
  $('simLikeBtn').addEventListener('click', () =>
    api('/api/simulate', { method: 'POST', body: JSON.stringify({ type: 'like', count: 50 }) })
  );
  $('simFollowBtn').addEventListener('click', () =>
    api('/api/simulate', { method: 'POST', body: JSON.stringify({ type: 'follow' }) })
  );
  $('simShareBtn').addEventListener('click', () =>
    api('/api/simulate', { method: 'POST', body: JSON.stringify({ type: 'share' }) })
  );
  $('simCommentBtn').addEventListener('click', () =>
    api('/api/simulate', { method: 'POST', body: JSON.stringify({ type: 'comment' }) })
  );
  $('simCustomCommentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('simCommentInput').value.trim();
    if (!text) return;
    await api('/api/simulate', { method: 'POST', body: JSON.stringify({ type: 'comment', comment: text }) });
    $('simCommentInput').value = '';
  });

  // ---- General Settings ----
  $('saveGeneralSettingsBtn').addEventListener('click', async () => {
    const sessionId = $('cfgSessionId').value.trim();
    const patch = {
      tiktok: {
        autoReconnect: $('cfgAutoReconnect').checked,
        minGiftDiamonds: Math.max(1, Number($('cfgMinGiftDiamonds').value) || 1),
        keepSessionId: sessionId === ''
      },
      goals: {
        likesTarget: Math.max(100, Number($('cfgGoalLikes').value) || 5000),
        followersTarget: Math.max(5, Number($('cfgGoalFollows').value) || 50),
        diamondsTarget: Math.max(50, Number($('cfgGoalDiamonds').value) || 1000)
      }
    };
    if (sessionId) patch.tiktok.sessionId = sessionId;
    await saveSettings(patch);
    $('cfgSessionId').value = '';
    hydrateForms();
    renderStream();
  });

  $('exportConfigBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.settings, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'tiklive-pulse-settings.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('importConfigInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await saveSettings(parsed);
      hydrateForms();
      applyLang(state.settings.language);
    } catch (err) {
      showError(err.message);
    }
    e.target.value = '';
  });

  $('factoryResetBtn').addEventListener('click', async () => {
    if (!confirm(t('resetConfirm'))) return;
    const data = await api('/api/settings/reset', { method: 'POST' });
    state.settings = data;
    hydrateForms();
    applyLang(data.language);
    showToast(t('saved'));
  });

  // ---- Socket Events ----
  socket.on('bootstrap', (payload) => {
    state.settings = payload.settings;
    state.stream = payload.stream;
    state.game = payload.game;
    state.demoGifts = payload.demoGifts || [];
    applyLang(state.settings.language || 'fr');
    hydrateForms();
    renderDemoGifts();
    renderStream();
    renderGame();
    renderOverlayUrls();
  });

  socket.on('settings:updated', (settings) => {
    state.settings = settings;
    applyTheme(settings.theme);
    window.TikAudio.engine.configure(settings.audio);
    if (settings.language && settings.language !== state.lang) {
      applyLang(settings.language);
    }
    renderStream();
  });

  socket.on('stream:state', (stream) => {
    state.stream = stream;
    renderStream();
  });

  socket.on('game:state', (game) => {
    state.game = game;
    renderGame();
  });
})();
