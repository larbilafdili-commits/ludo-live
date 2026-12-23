'use strict';

const DEMO_USERS = [
  { userId: 'u1', uniqueId: 'amina_dz', nickname: 'أمينة | Amina', avatar: '' },
  { userId: 'u2', uniqueId: 'karim_pro', nickname: 'Karim ⚡', avatar: '' },
  { userId: 'u3', uniqueId: 'youssef_live', nickname: 'يوسف 🌟', avatar: '' },
  { userId: 'u4', uniqueId: 'sarah_paris', nickname: 'Sarah ✨', avatar: '' },
  { userId: 'u5', uniqueId: 'mehdi_gaming', nickname: 'مهدي 🎮', avatar: '' },
  { userId: 'u6', uniqueId: 'ines_vibes', nickname: 'Inès 💫', avatar: '' },
  { userId: 'u7', uniqueId: 'omar_king', nickname: 'عمر 👑', avatar: '' },
  { userId: 'u8', uniqueId: 'leila_fr', nickname: 'Leïla 🌸', avatar: '' }
];

const DEMO_COMMENTS = [
  'السلام عليكم! أحلى لايف اليوم 🔥',
  'Incroyable ce stream, bravo ! 👏',
  '#red هيا الفريق الأحمر 💪',
  '#blue On pousse la Team Bleue ! 🔵',
  'منورين جميعا يا جماعة ✨',
  'Merci pour l’ambiance, continue comme ça !',
  'يلا وصلوها 10K لايك ❤️❤️',
  'C’est trop stylé l’overlay sur TikTok Live Studio !',
  'تحدي رهيب، أنا مع الفريق الأحمر 🔴',
  'GG tout le monde ! 🚀'
];

const DEMO_GIFTS = [
  { giftId: '5655', giftName: 'Rose', diamondCount: 1, icon: '🌹' },
  { giftId: '7934', giftName: 'Heart Me', diamondCount: 1, icon: '💗' },
  { giftId: '6064', giftName: 'GG', diamondCount: 5, icon: '✨' },
  { giftId: '5879', giftName: 'Doughnut', diamondCount: 30, icon: '🍩' },
  { giftId: '5586', giftName: 'Rosa', diamondCount: 10, icon: '🌷' },
  { giftId: '6200', giftName: 'Crown', diamondCount: 99, icon: '👑' },
  { giftId: '6427', giftName: 'Galaxy', diamondCount: 1000, icon: '🌌' },
  { giftId: '6369', giftName: 'Lion', diamondCount: 29999, icon: '🦁' }
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

class DemoSimulator {
  constructor(tiktokService) {
    this.tiktokService = tiktokService;
    this.timer = null;
    this.running = false;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.tiktokService.demoMode = true;
    if (this.tiktokService.stats.viewers === 0) {
      this.tiktokService.ingestViewers(128 + Math.floor(Math.random() * 90));
    }
    this.tiktokService.broadcastState();

    this.timer = setInterval(() => {
      const r = Math.random();
      if (r < 0.32) {
        this.triggerComment();
      } else if (r < 0.62) {
        this.triggerLikeBurst(15 + Math.floor(Math.random() * 45));
      } else if (r < 0.80) {
        this.triggerGift();
      } else if (r < 0.91) {
        this.triggerFollow();
      } else {
        this.triggerShare();
      }
      const delta = Math.floor(Math.random() * 9) - 4;
      this.tiktokService.ingestViewers(Math.max(40, this.tiktokService.stats.viewers + delta));
    }, 1800);
  }

  stop() {
    this.running = false;
    this.tiktokService.demoMode = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.tiktokService.broadcastState();
  }

  triggerComment(customText) {
    const user = pick(DEMO_USERS);
    this.tiktokService.ingestComment({
      user,
      comment: customText || pick(DEMO_COMMENTS),
      isDemo: true
    });
  }

  triggerLikeBurst(count = 25) {
    const user = pick(DEMO_USERS);
    this.tiktokService.ingestLike({
      user,
      likeCount: Math.max(1, Number(count) || 25),
      isDemo: true
    });
  }

  triggerFollow() {
    const user = pick(DEMO_USERS);
    this.tiktokService.ingestFollow({ user, isDemo: true });
  }

  triggerShare() {
    const user = pick(DEMO_USERS);
    this.tiktokService.ingestShare({ user, isDemo: true });
  }

  triggerGift(presetName) {
    const user = pick(DEMO_USERS);
    let gift = null;
    if (presetName) {
      gift = DEMO_GIFTS.find((g) => g.giftName.toLowerCase() === presetName.toLowerCase());
    }
    if (!gift) {
      // Weighted toward small/medium gifts with occasional big gift
      const roll = Math.random();
      if (roll < 0.5) gift = DEMO_GIFTS[Math.floor(Math.random() * 3)];
      else if (roll < 0.85) gift = DEMO_GIFTS[3 + Math.floor(Math.random() * 3)];
      else gift = DEMO_GIFTS[6];
    }

    const repeatCount = gift.diamondCount <= 10 ? 1 + Math.floor(Math.random() * 5) : 1;
    this.tiktokService.ingestGift({
      user,
      giftId: gift.giftId,
      giftName: `${gift.icon} ${gift.giftName}`,
      giftType: 0,
      giftPictureUrl: '',
      diamondCount: gift.diamondCount,
      repeatCount,
      repeatEnd: true,
      isDemo: true
    });
  }
}

module.exports = { DemoSimulator, DEMO_GIFTS };
