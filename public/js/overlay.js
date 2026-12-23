(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const mode = (params.get('mode') || 'all').toLowerCase();
  const langOverride = params.get('lang');
  const isPreview = params.get('preview') === '1';

  if (mode !== 'all') {
    document.body.classList.add(`mode-${mode}`);
  }

  const socket = io();
  const state = {
    lang: 'fr',
    settings: null,
    stream: null,
    game: null,
    alertQueue: [],
    alertPlaying: false,
    lastSpinId: 0,
    lastBossHitAt: 0
  };

  const $ = (id) => document.getElementById(id);
  const t = (key) => window.TikI18n.t(state.lang, key);
  const fmt = (n) => Number(n || 0).toLocaleString(state.lang === 'ar' ? 'ar-EG' : 'fr-FR');

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function applySettings(s) {
    if (!s) return;
    state.settings = s;
    const lang = langOverride || s.language || 'fr';
    state.lang = lang === 'ar' ? 'ar' : 'fr';
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.setAttribute('data-theme', s.theme || 'cyber');
    window.TikAudio.engine.configure(s.audio);

    const root = $('overlayRoot');
    const scale = Math.max(0.7, Math.min(1.4, Number(s.overlay?.scale) || 1));
    root.style.transform = `scale(${scale})`;
    root.style.width = `${100 / scale}%`;
    root.style.height = `${100 / scale}%`;

    $('ovGoalLikesLbl').textContent = t('goalLikes');
    $('ovGoalFollowsLbl').textContent = t('goalFollows');
    $('ovLbTitle').textContent = t('topSupporters');
    $('ovWheelTitle').textContent = t('gameWheel');

    applyVisibility();
    if (state.stream) renderStream();
    if (state.game) renderGame();
  }

  function applyVisibility() {
    const ov = state.settings?.overlay || {};
    const showStats = (mode === 'all' || mode === 'widgets') && ov.showStats !== false;
    const showGoals = (mode === 'all' || mode === 'widgets') && ov.showGoals !== false;
    const showLb = (mode === 'all' || mode === 'leaderboard') && ov.showLeaderboard !== false;
    const showChat = (mode === 'all' || mode === 'chat') && ov.showChat !== false;
    const showGame = (mode === 'all' || mode === 'game') && ov.showGame !== false && state.game?.activeGame !== 'none';

    $('ovStats').classList.toggle('ov-hidden', !showStats);
    $('ovGoals').classList.toggle('ov-hidden', !showGoals);
    $('ovTop').classList.toggle('ov-hidden', !showStats && !showGoals);
    $('ovLeaderboard').classList.toggle('ov-hidden', !showLb);
    $('ovChat').classList.toggle('ov-hidden', !showChat);
    $('ovGame').classList.toggle('ov-hidden', !showGame);
  }

  function renderStream() {
    const st = state.stream;
    const s = state.settings;
    if (!st || !s) return;

    $('ovLivePill').textContent = st.demoMode ? t('demoActive') : 'LIVE';
    $('ovViewers').textContent = fmt(st.stats.viewers);
    $('ovLikes').textContent = fmt(st.stats.likes);
    $('ovDiamonds').textContent = fmt(st.stats.diamonds);
    $('ovFollows').textContent = fmt(st.stats.follows);

    const gLikes = Math.max(1, Number(s.goals?.likesTarget) || 5000);
    const gFollows = Math.max(1, Number(s.goals?.followersTarget) || 50);
    $('ovGoalLikesTxt').textContent = `${fmt(st.stats.likes)} / ${fmt(gLikes)}`;
    $('ovGoalLikesBar').style.width = `${Math.min(100, (st.stats.likes / gLikes) * 100)}%`;
    $('ovGoalFollowsTxt').textContent = `${fmt(st.stats.follows)} / ${fmt(gFollows)}`;
    $('ovGoalFollowsBar').style.width = `${Math.min(100, (st.stats.follows / gFollows) * 100)}%`;

    // Leaderboard
    const maxLb = Math.max(3, Math.min(10, Number(s.overlay?.maxLeaderboard) || 5));
    const lb = (st.leaderboard || []).slice(0, maxLb);
    $('ovLbList').innerHTML = lb.length
      ? lb
          .map(
            (u, i) => `
          <div class="ov-lb-row">
            <span class="ov-rank ${i < 3 ? `r${i + 1}` : ''}">${i + 1}</span>
            <span class="ov-lb-name">${escapeHtml(u.nickname)}</span>
            <span class="ov-lb-val mono">💎 ${fmt(u.diamonds)}</span>
          </div>`
          )
          .join('')
      : `<div style="font-size:12px; color:#94a3b8; text-align:center; padding:8px;">—</div>`;

    // Chat
    const maxChat = Math.max(2, Math.min(12, Number(s.overlay?.maxChat) || 6));
    const comments = (st.recentComments || []).slice(-maxChat);
    $('ovChat').innerHTML = comments
      .map((c) => {
        const av = c.user?.avatar
          ? `<div class="chat-avatar"><img src="${escapeHtml(c.user.avatar)}" alt="" /></div>`
          : `<div class="chat-avatar">${escapeHtml((c.user?.nickname || '?').charAt(0).toUpperCase())}</div>`;
        return `
          <div class="chat-bubble">
            ${av}
            <div class="chat-text"><strong>${escapeHtml(c.user?.nickname || 'Viewer')}</strong>${escapeHtml(c.comment)}</div>
          </div>`;
      })
      .join('');
  }

  // ---- Alerts & Confetti ----
  function enqueueAlert(payload) {
    const s = state.settings;
    if (!s || s.alerts?.enabled === false || s.overlay?.showAlerts === false) return;
    if (mode !== 'all' && mode !== 'alerts') return;
    state.alertQueue.push(payload);
    if (!state.alertPlaying) processAlertQueue();
  }

  function processAlertQueue() {
    if (!state.alertQueue.length) {
      state.alertPlaying = false;
      return;
    }
    state.alertPlaying = true;
    const item = state.alertQueue.shift();
    const s = state.settings;
    const durMs = Math.max(1500, Number(s.alerts?.durationMs) || 4500);
    const anim = s.alerts?.animation || 'neon';
    const stage = $('alertStage');

    const el = document.createElement('div');
    el.className = `alert-banner ${item.cssClass || ''} alert-anim-${anim}`;
    el.style.setProperty('--alert-dur', `${durMs}ms`);

    const showAv = s.alerts?.showAvatar !== false;
    const avatarHtml = showAv
      ? item.user?.avatar
        ? `<div class="alert-avatar"><img src="${escapeHtml(item.user.avatar)}" alt="" /></div>`
        : `<div class="alert-avatar">${escapeHtml(item.icon || (item.user?.nickname || '★').charAt(0).toUpperCase())}</div>`
      : '';

    el.innerHTML = `
      ${avatarHtml}
      <div class="alert-content">
        <div class="alert-tag">${escapeHtml(item.tag)}</div>
        <div class="alert-title">${escapeHtml(item.title)}</div>
        <div class="alert-sub">${escapeHtml(item.sub)}</div>
      </div>
      ${item.badge ? `<div class="alert-badge mono">${escapeHtml(item.badge)}</div>` : ''}
    `;

    stage.innerHTML = '';
    stage.appendChild(el);

    if (!isPreview && item.soundKey) {
      window.TikAudio.engine.playEvent(item.soundKey);
    }
    if (s.alerts?.confetti !== false && item.confetti) {
      launchConfetti(item.confettiCount || 70);
    }

    setTimeout(() => {
      el.remove();
      processAlertQueue();
    }, durMs + 100);
  }

  // ---- Interactive Games ----
  function renderGame() {
    const g = state.game;
    if (!g) return;
    applyVisibility();

    const active = g.activeGame;
    $('gameBattleBox').classList.toggle('ov-hidden', active !== 'battle');
    $('gameWheelBox').classList.toggle('ov-hidden', active !== 'wheel');
    $('gameBossBox').classList.toggle('ov-hidden', active !== 'boss');

    const isAr = state.lang === 'ar';

    if (active === 'battle') {
      const b = g.battle;
      $('ovRedLabel').textContent = isAr ? b.redLabelAr : b.redLabelFr;
      $('ovBlueLabel').textContent = isAr ? b.blueLabelAr : b.blueLabelFr;
      const mins = String(Math.floor(b.timeLeft / 60)).padStart(2, '0');
      const secs = String(b.timeLeft % 60).padStart(2, '0');
      $('ovBattleTimer').textContent = `${mins}:${secs}`;
      $('ovRedBar').style.width = `${Math.max(12, Math.min(88, b.redPercent))}%`;
      $('ovBlueBar').style.width = `${Math.max(12, Math.min(88, b.bluePercent))}%`;
      $('ovRedBar').textContent = fmt(b.redScore);
      $('ovBlueBar').textContent = fmt(b.blueScore);
      $('ovBattleHint').textContent = isAr ? '#احمر | #ازرق' : '#red | #blue';
      if (b.status === 'finished' && b.winner) {
        $('ovBattleMvp').textContent =
          b.winner === 'draw'
            ? t('battleDraw')
            : `🏆 ${b.winner === 'red' ? (isAr ? b.redLabelAr : b.redLabelFr) : isAr ? b.blueLabelAr : b.blueLabelFr}`;
      } else {
        $('ovBattleMvp').textContent = b.mvp ? `MVP: ${b.mvp.nickname}` : '';
      }
    }

    if (active === 'wheel') {
      const w = g.wheel;
      drawWheel(w.slices || []);
      const canvas = $('wheelCanvas');
      canvas.style.transform = `rotate(${w.targetAngle || 0}deg)`;
      if (w.spinId !== state.lastSpinId && w.spinId > 0) {
        state.lastSpinId = w.spinId;
        if (!isPreview) startWheelTicks();
      }
      if (w.lastResult && !w.isSpinning) {
        $('ovWheelResult').textContent = `🎉 ${isAr ? w.lastResult.labelAr : w.lastResult.labelFr}`;
      } else if (w.isSpinning) {
        $('ovWheelResult').textContent = isAr ? '...جارٍ التدوير' : 'Rotation...';
      } else {
        $('ovWheelResult').textContent = isAr ? `🎁 +${w.minDiamondsToSpin} 💎` : `🎁 +${w.minDiamondsToSpin} 💎`;
      }
    }

    if (active === 'boss') {
      const bo = g.boss;
      $('ovBossName').textContent = isAr ? bo.nameAr : bo.nameFr;
      $('ovBossLevel').textContent = `LVL ${bo.level}`;
      $('ovBossBar').style.width = `${bo.hpPercent}%`;
      $('ovBossHp').textContent = bo.status === 'defeated' ? t('bossDefeated') : `${fmt(bo.hp)} / ${fmt(bo.maxHp)}`;
      $('ovBossLastHit').textContent = bo.lastAttacker ? `⚔️ ${bo.lastAttacker.nickname} -${fmt(bo.lastAttacker.damage)}` : '';
      $('ovBossMvp').textContent = bo.topAttacker ? `MVP: ${bo.topAttacker.nickname}` : '';
      if (bo.lastAttacker && bo.lastAttacker.at > state.lastBossHitAt) {
        state.lastBossHitAt = bo.lastAttacker.at;
        const em = $('ovBossEmoji');
        em.classList.add('hit');
        setTimeout(() => em.classList.remove('hit'), 150);
      }
    }
  }

  function drawWheel(slices) {
    const canvas = $('wheelCanvas');
    if (!canvas || !slices.length) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const r = cx - 4;
    const step = (Math.PI * 2) / slices.length;
    const isAr = state.lang === 'ar';

    ctx.clearRect(0, 0, size, size);
    slices.forEach((sl, i) => {
      const start = i * step - Math.PI / 2;
      const end = start + step;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, end);
      ctx.closePath();
      ctx.fillStyle = sl.color || '#fe2c55';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + step / 2);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fff';
      ctx.font = `800 13px ${isAr ? 'Cairo' : 'Plus Jakarta Sans'}, sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 4;
      const label = (isAr ? sl.labelAr : sl.labelFr) || '';
      ctx.fillText(label.slice(0, 16), r - 14, 5);
      ctx.restore();
    });

    // Center cap
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  function startWheelTicks() {
    let count = 0;
    const timer = setInterval(() => {
      window.TikAudio.engine.playPreset('tick');
      count += 1;
      if (count >= 16) clearInterval(timer);
    }, 240);
  }

  // ---- Confetti Canvas ----
  const cCanvas = $('confettiCanvas');
  const cCtx = cCanvas.getContext('2d');
  let particles = [];
  let animFrame = null;

  function resizeCanvas() {
    cCanvas.width = window.innerWidth;
    cCanvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  function launchConfetti(count = 70) {
    const colors = ['#00f2ea', '#fe2c55', '#fbbf24', '#10b981', '#a78bfa', '#ffffff'];
    for (let i = 0; i < count; i++) {
      particles.push({
        x: cCanvas.width * (0.2 + Math.random() * 0.6),
        y: cCanvas.height * 0.25,
        vx: (Math.random() - 0.5) * 14,
        vy: -Math.random() * 11 - 3,
        size: 5 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        rot: Math.random() * 360,
        vrot: (Math.random() - 0.5) * 14,
        life: 1
      });
    }
    if (!animFrame) animateConfetti();
  }

  function animateConfetti() {
    cCtx.clearRect(0, 0, cCanvas.width, cCanvas.height);
    particles = particles.filter((p) => p.life > 0.02);
    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.32;
      p.rot += p.vrot;
      p.life -= 0.012;
      cCtx.save();
      cCtx.globalAlpha = Math.max(0, p.life);
      cCtx.translate(p.x, p.y);
      cCtx.rotate((p.rot * Math.PI) / 180);
      cCtx.fillStyle = p.color;
      cCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      cCtx.restore();
    });
    if (particles.length > 0) {
      animFrame = requestAnimationFrame(animateConfetti);
    } else {
      animFrame = null;
    }
  }

  // ---- Socket Listeners ----
  socket.on('bootstrap', (payload) => {
    state.stream = payload.stream;
    state.game = payload.game;
    applySettings(payload.settings);
  });

  socket.on('settings:updated', (settings) => applySettings(settings));

  socket.on('stream:state', (stream) => {
    state.stream = stream;
    renderStream();
  });

  socket.on('game:state', (game) => {
    state.game = game;
    renderGame();
  });

  socket.on('tiktok:gift', (evt) => {
    if (!state.settings?.alerts?.gift) return;
    enqueueAlert({
      tag: evt.isBigGift ? 'MEGA GIFT 🔥' : 'GIFT 🎁',
      title: evt.user?.nickname || 'Supporter',
      sub: `${t('sentGift')} ${evt.giftName} ×${evt.repeatCount}`,
      badge: `💎 ${fmt(evt.totalDiamonds)}`,
      user: evt.user,
      icon: '🎁',
      cssClass: evt.isBigGift ? 'big-gift' : '',
      soundKey: evt.isBigGift ? 'bigGift' : 'gift',
      confetti: true,
      confettiCount: evt.isBigGift ? 140 : 55
    });
  });

  socket.on('tiktok:follow', (evt) => {
    if (!state.settings?.alerts?.follow) return;
    enqueueAlert({
      tag: 'NEW FOLLOWER ✨',
      title: evt.user?.nickname || 'Follower',
      sub: t('newFollower'),
      user: evt.user,
      icon: '➕',
      cssClass: 'follow',
      soundKey: 'follow',
      confetti: true,
      confettiCount: 40
    });
  });

  socket.on('tiktok:share', (evt) => {
    if (!state.settings?.alerts?.share) return;
    enqueueAlert({
      tag: 'SHARE ↗️',
      title: evt.user?.nickname || 'Viewer',
      sub: t('sharedLive'),
      user: evt.user,
      icon: '↗️',
      soundKey: 'share',
      confetti: false
    });
  });

  socket.on('tiktok:milestone', (evt) => {
    if (!state.settings?.alerts?.likeMilestone) return;
    enqueueAlert({
      tag: 'MILESTONE 🎉',
      title: `${fmt(evt.milestone)} ${t('likesWord')}!`,
      sub: t('reachedMilestone') + ` ${fmt(evt.milestone)}`,
      icon: '❤️',
      cssClass: 'big-gift',
      soundKey: 'likeMilestone',
      confetti: true,
      confettiCount: 110
    });
  });

  socket.on('game:event', (evt) => {
    const isAr = state.lang === 'ar';
    if (evt.type === 'battle_finished') {
      const winLbl =
        evt.winner === 'draw'
          ? t('battleDraw')
          : evt.winner === 'red'
            ? isAr
              ? state.game?.battle?.redLabelAr
              : state.game?.battle?.redLabelFr
            : isAr
              ? state.game?.battle?.blueLabelAr
              : state.game?.battle?.blueLabelFr;
      enqueueAlert({
        tag: t('battleWinner'),
        title: winLbl || 'GG!',
        sub: evt.mvp ? `MVP: ${evt.mvp.nickname}` : '',
        icon: '🏆',
        cssClass: 'big-gift',
        soundKey: 'gameWin',
        confetti: true,
        confettiCount: 140
      });
    } else if (evt.type === 'wheel_result') {
      enqueueAlert({
        tag: t('gameWheel'),
        title: isAr ? evt.slice?.labelAr : evt.slice?.labelFr,
        sub: evt.triggeredBy?.nickname ? `@${evt.triggeredBy.nickname}` : '',
        icon: '🎡',
        cssClass: 'big-gift',
        soundKey: 'gameWin',
        confetti: true,
        confettiCount: 90
      });
    } else if (evt.type === 'boss_defeated') {
      enqueueAlert({
        tag: `${t('bossLevel')} ${evt.level}`,
        title: t('bossDefeated'),
        sub: evt.mvp ? `MVP: ${evt.mvp.nickname} (${fmt(evt.mvp.damage)})` : '',
        icon: '👑',
        cssClass: 'big-gift',
        soundKey: 'gameWin',
        confetti: true,
        confettiCount: 160
      });
    }
  });

  socket.on('audio:play', (payload) => {
    if (!isPreview) {
      window.TikAudio.engine.playEvent(payload?.eventKey || 'gift');
    }
  });
})();
