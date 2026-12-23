# TikLive Pulse — TikTok LIVE Interactive Studio (FR / AR)

Application web bureau moderne (Node.js + Express + Socket.IO + `tiktok-live-connector`) pour animer des lives **TikTok LIVE** en temps réel avec une interface **Française (LTR)** et **Arabe (RTL)**, des alertes personnalisables, des effets sonores, des jeux interactifs et un **overlay transparent pour TikTok LIVE Studio & OBS**.

---

## ✨ Fonctionnalités / المميزات

- **Événements TikTok LIVE en temps réel** : connexion facile par `@nom_utilisateur` avec reconnexion automatique.
- **Notifications de cadeaux** (avec gestion intelligente des combos / streaks) & seuil gros cadeau.
- **Compteurs Likes / Taps, Spectateurs, Diamants, Abonnés, Partages** + objectifs progressifs.
- **Alertes nouveaux abonnés** (dédupliquées) & paliers de likes.
- **Commentaires en direct** sur le tableau de bord et l’overlay.
- **Top Supporters Leaderboard** classé par diamants, cadeaux et likes.
- **Animations & sons personnalisables** : 5 styles d’animation (`neon`, `slide`, `bounce`, `zoom`, `flip`), confettis, sons Web Audio intégrés + **upload de fichiers audio personnalisés** (MP3 / WAV / OGG / M4A).
- **3 Jeux Interactifs** pilotés par les likes, cadeaux et commentaires :
  1. **Arène Rouge vs Bleu / معركة الأحمر ضد الأزرق** (`#red` / `#blue` / `#احمر` / `#ازرق`)
  2. **Roue des Cadeaux / عجلة الهدايا** (tour automatique déclenché par les cadeaux)
  3. **Combat de Boss / قتال الزعيم** (les likes et cadeaux font baisser les PV du Boss)
- **Overlay Transparent** prêt pour TikTok LIVE Studio & OBS (`/overlay`, `/overlay?mode=alerts`, `/overlay?mode=game`, etc.).
- **Mode Démo / Simulateur** intégré pour tout tester sans être en direct.
- **Interface moderne Arabe (RTL) & Français (LTR)** avec sauvegarde automatique des paramètres dans `data/settings.json`.

---

## 🪟 Installation & Lancement sur Windows 10

### 1. Installer Node.js (si pas encore installé)
Téléchargez **Node.js LTS** depuis https://nodejs.org/  
**OU** ouvrez PowerShell et lancez :
```powershell
winget install OpenJS.NodeJS.LTS
```
Puis fermez et rouvrez le terminal.

### 2. Installer les dépendances
Ouvrez PowerShell / Invite de commandes dans le dossier du projet et exécutez :
```powershell
npm install
```
> **Astuce PowerShell (Windows 10)** : si Windows affiche une erreur `npm.ps1` liée à la stratégie d’exécution, utilisez simplement `npm.cmd install` (ou double-cliquez sur **`start.bat`** qui le fait automatiquement).

### 3. Démarrer l’application
- **Méthode facile** : double-cliquez sur **`start.bat`** !  
  Il installe automatiquement les dépendances si nécessaire, démarre le serveur et ouvre le tableau de bord dans votre navigateur.
- **Méthode terminal** :
```powershell
npm start
```

### 4. Accéder aux pages
- **Tableau de bord** : `http://localhost:3000`
- **Overlay transparent complet** : `http://localhost:3000/overlay`
- **Alertes uniquement** : `http://localhost:3000/overlay?mode=alerts`
- **Compteurs & Objectifs** : `http://localhost:3000/overlay?mode=widgets`
- **Top Supporters** : `http://localhost:3000/overlay?mode=leaderboard`
- **Commentaires live** : `http://localhost:3000/overlay?mode=chat`
- **Jeu interactif seul** : `http://localhost:3000/overlay?mode=game`

---

## 🎥 Ajouter l’overlay transparent dans TikTok LIVE Studio

1. Ouvrez **TikTok LIVE Studio** et cliquez sur **Ajouter une source** (*Add source*).
2. Sélectionnez **Lien / Source Navigateur** (*Link / Browser Source*).
3. Collez l’URL : `http://localhost:3000/overlay`
4. Définissez la résolution sur **1920 × 1080** (ou **1080 × 1920** pour un live vertical).
5. Le fond est **automatiquement transparent** (aucun réglage chroma key nécessaire).
6. Activez l’audio de la source navigateur pour diffuser les effets sonores.

---

## العربية — التشغيل على Windows 10

1. ثبّت **Node.js LTS** من https://nodejs.org/ أو عبر PowerShell:
   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```
2. شغّل ملف **`start.bat`** بنقرة مزدوجة (أو نفّذ `npm install` ثم `npm start`).
3. افتح لوحة التحكم على `http://localhost:3000` وحوّل اللغة إلى **العربية** من الشريط الجانبي.
4. لإضافة الأوفرلاي الشفاف في **TikTok LIVE Studio**: اختر *Add source → Link / Browser Source* والصق الرابط `http://localhost:3000/overlay`.
5. إذا لم تكن في بث مباشر الآن، انتقل إلى تبويب **المحاكاة والتجربة** لتجربة الهدايا والأصوات والتنبيهات والألعاب فوراً!

---

## 📁 Structure du projet

```text
my projet/
├── server/
│   ├── index.js           # Serveur Express + Socket.IO + API REST + upload audio
│   ├── tiktokService.js   # Connexion TikTok LIVE & gestion des événements / classement
│   ├── gameEngine.js      # Moteur des 3 jeux interactifs (Battle, Wheel, Boss)
│   ├── demoSimulator.js   # Simulateur de stream pour tester sans être en live
│   └── settingsStore.js   # Sauvegarde persistante des réglages (data/settings.json)
├── public/
│   ├── index.html         # Tableau de bord de contrôle (FR / AR)
│   ├── overlay.html       # Overlay transparent pour TikTok LIVE Studio / OBS
│   ├── css/
│   │   ├── themes.css     # Thèmes de couleurs & animations d’alertes
│   │   ├── dashboard.css  # Styles du tableau de bord
│   │   └── overlay.css    # Styles de l’overlay transparent
│   ├── js/
│   │   ├── i18n.js        # Traductions complètes Français (LTR) & Arabe (RTL)
│   │   ├── audioEngine.js # Synthétiseur Web Audio + lecture de sons personnalisés
│   │   ├── dashboard.js   # Logique temps réel du tableau de bord
│   │   └── overlay.js     # Logique temps réel de l’overlay, confettis & jeux
│   └── uploads/           # Fichiers audio personnalisés importés
├── data/                  # Créé automatiquement pour settings.json
├── package.json
├── start.bat              # Lanceur Windows 10 en 1 clic
├── .env.example
└── README.md
```
