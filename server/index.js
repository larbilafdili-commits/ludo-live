'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { Server } = require('socket.io');

const { SettingsStore } = require('./settingsStore');
const { GameEngine } = require('./gameEngine');
const { TikTokService } = require('./tiktokService');
const { DemoSimulator, DEMO_GIFTS } = require('./demoSimulator');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.json({ limit: '2mb' }));
app.use(express.static(PUBLIC_DIR));

// Audio upload handling (MP3 / WAV / OGG / M4A)
const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.mp3', '.wav', '.ogg', '.m4a', '.webm'].includes(ext) ? ext : '.mp3';
    const key = String(req.params.eventKey || 'sound').replace(/[^a-zA-Z0-9_-]/g, '');
    cb(null, `${key}-${Date.now()}${safeExt}`);
  }
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /^audio\//.test(file.mimetype) || /\.(mp3|wav|ogg|m4a|webm)$/i.test(file.originalname);
    cb(ok ? null : new Error('Audio files only (MP3, WAV, OGG, M4A).'), ok);
  }
});

// Core services
const settingsStore = new SettingsStore();
const broadcast = (event, payload) => io.emit(event, payload);
const gameEngine = new GameEngine(settingsStore, broadcast);
const tiktokService = new TikTokService(settingsStore, broadcast, gameEngine);
const simulator = new DemoSimulator(tiktokService);

// Friendly routes
app.get('/overlay', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'overlay.html'));
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptime: process.uptime(), port: PORT });
});

app.get('/api/state', (_req, res) => {
  res.json({
    stream: tiktokService.getState(),
    game: gameEngine.getState(),
    settings: settingsStore.getPublic(),
    demoGifts: DEMO_GIFTS
  });
});

app.get('/api/settings', (_req, res) => {
  res.json(settingsStore.getPublic());
});

app.put('/api/settings', (req, res) => {
  settingsStore.update(req.body || {});
  gameEngine.syncConfigDefaults();
  const pub = settingsStore.getPublic();
  broadcast('settings:updated', pub);
  gameEngine.broadcast();
  res.json(pub);
});

app.post('/api/settings/reset', (_req, res) => {
  settingsStore.reset();
  gameEngine.syncConfigDefaults();
  const pub = settingsStore.getPublic();
  broadcast('settings:updated', pub);
  gameEngine.broadcast();
  res.json(pub);
});

app.post('/api/sounds/:eventKey', upload.single('sound'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No audio file uploaded.' });
  }
  const eventKey = String(req.params.eventKey || 'gift').replace(/[^a-zA-Z0-9_-]/g, '');
  const url = `/uploads/${req.file.filename}`;
  settingsStore.update({ audio: { customSounds: { [eventKey]: url } } });
  const pub = settingsStore.getPublic();
  broadcast('settings:updated', pub);
  res.json({ ok: true, url, settings: pub });
});

app.delete('/api/sounds/:eventKey', (req, res) => {
  const eventKey = String(req.params.eventKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const current = settingsStore.get().audio.customSounds || {};
  const existingUrl = current[eventKey];
  if (existingUrl && existingUrl.startsWith('/uploads/')) {
    const filePath = path.join(UPLOADS_DIR, path.basename(existingUrl));
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
  delete current[eventKey];
  settingsStore.save();
  const pub = settingsStore.getPublic();
  broadcast('settings:updated', pub);
  res.json({ ok: true, settings: pub });
});

app.post('/api/connect', async (req, res) => {
  try {
    const username = req.body?.username;
    const state = await tiktokService.connect(username);
    res.json({ ok: true, stream: state });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/disconnect', async (_req, res) => {
  const state = await tiktokService.disconnect();
  res.json({ ok: true, stream: state });
});

app.post('/api/reset', (_req, res) => {
  tiktokService.resetSession();
  res.json({ ok: true, stream: tiktokService.getState() });
});

app.post('/api/demo/toggle', (req, res) => {
  const enable = req.body?.enabled ?? !simulator.running;
  if (enable) simulator.start();
  else simulator.stop();
  res.json({ ok: true, running: simulator.running });
});

app.post('/api/simulate', (req, res) => {
  const { type, giftName, count, comment } = req.body || {};
  switch (type) {
    case 'gift':
      simulator.triggerGift(giftName);
      break;
    case 'follow':
      simulator.triggerFollow();
      break;
    case 'share':
      simulator.triggerShare();
      break;
    case 'like':
      simulator.triggerLikeBurst(count || 35);
      break;
    case 'comment':
      simulator.triggerComment(comment);
      break;
    default:
      return res.status(400).json({ ok: false, error: 'Unknown simulation type.' });
  }
  res.json({ ok: true });
});

app.post('/api/game/:action', (req, res) => {
  const action = req.params.action;
  const body = req.body || {};
  switch (action) {
    case 'active':
      gameEngine.setActiveGame(body.game);
      break;
    case 'battle-start':
      gameEngine.startBattle();
      break;
    case 'battle-pause':
      gameEngine.pauseBattle();
      break;
    case 'battle-reset':
      gameEngine.resetBattle();
      break;
    case 'battle-finish':
      gameEngine.finishBattle();
      break;
    case 'battle-boost':
      gameEngine.boostTeam(body.team, body.points || 100, body.label || 'Host Boost');
      break;
    case 'wheel-spin':
      gameEngine.spinWheel({ nickname: body.nickname || 'Host' }, body.reason || 'Dashboard');
      break;
    case 'boss-reset':
      gameEngine.resetBoss(Boolean(body.nextLevel));
      break;
    case 'boss-damage':
      gameEngine.damageBossManual(body.damage || 250);
      break;
    default:
      return res.status(400).json({ ok: false, error: 'Unknown game action.' });
  }
  res.json({ ok: true, game: gameEngine.getState() });
});

// Socket.IO realtime channel
io.on('connection', (socket) => {
  socket.emit('bootstrap', {
    stream: tiktokService.getState(),
    game: gameEngine.getState(),
    settings: settingsStore.getPublic(),
    demoGifts: DEMO_GIFTS
  });

  socket.on('settings:update', (patch) => {
    settingsStore.update(patch || {});
    gameEngine.syncConfigDefaults();
    const pub = settingsStore.getPublic();
    broadcast('settings:updated', pub);
    gameEngine.broadcast();
  });

  socket.on('audio:test', (eventKey) => {
    broadcast('audio:play', { eventKey: eventKey || 'gift', isTest: true });
  });
});

// Graceful shutdown
function shutdown() {
  simulator.stop();
  gameEngine.destroy();
  tiktokService.destroy();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => {
  console.log('');
  console.log('====================================================');
  console.log('  TikLive Pulse - TikTok LIVE Interactive Studio');
  console.log(`  Dashboard : http://localhost:${PORT}`);
  console.log(`  Overlay   : http://localhost:${PORT}/overlay`);
  console.log('====================================================');
  console.log('');

  if (process.env.TIKTOK_USERNAME) {
    tiktokService.connect(process.env.TIKTOK_USERNAME).catch((err) => {
      console.warn('[AutoConnect] Failed:', err.message);
    });
  }
});
