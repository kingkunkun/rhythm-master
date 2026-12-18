/**
 * Rhythm Master HTML5 - Core Game Engine, 3D Highway Renderer & Multi-Touch Controller
 * 完整复刻节奏大师：3D透视轨道、多指触控、单键/长条/箭头滑键/蛇形滑条、FEVER、结算评级与本地存档
 */
(function (global) {
  'use strict';

  const RM = (global.RM = global.RM || {});

  // ==================== 判定与核心常量 ====================
  const JUDGE = {
    PERFECT: 0.062, // ±62ms（触屏友好且精准）
    GREAT: 0.118,   // ±118ms
    MISS: 0.165,    // 超过 165ms 判 MISS
    FLICK_WIN: 0.145,
  };

  const SPEED_APPROACH = {
    1: 1.62,
    2: 1.24,
    3: 0.94,
    4: 0.72,
    5: 0.56,
  };

  const KEY_MAPS = {
    4: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
    5: ['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK'],
    6: ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
  };

  const KEY_LABELS = {
    4: ['D', 'F', 'J', 'K'],
    5: ['D', 'F', 'SPC', 'J', 'K'],
    6: ['S', 'D', 'F', 'J', 'K', 'L'],
  };

  const DIFF_LABELS = {
    easy: '简单',
    normal: '一般',
    hard: '困难',
  };

  const STORAGE_SETTINGS_KEY = 'rm_html5_settings_v1';
  const STORAGE_RECORDS_KEY = 'rm_html5_records_v1';

  // ==================== 主应用控制器 ====================
  class RhythmMasterApp {
    constructor() {
      this.audio = new RM.AudioEngine();
      this.songs = [...RM.builtInSongs];
      this.collection = '';
      this.selectedSongId = this.songs[0].id;
      this.keyCount = 4;
      this.difficulty = 'normal';
      this.speed = 3;

      this.settings = this._loadSettings();
      this.records = this._loadRecords();

      // 游戏运行态
      this.state = 'lobby'; // lobby | countdown | playing | paused | result
      this.chart = null;
      this.currentSong = null;
      this.rafId = null;
      this.lastFrameTime = 0;

      // 游玩统计
      this.score = 0;
      this.displayScore = 0;
      this.combo = 0;
      this.maxCombo = 0;
      this.hp = 100;
      this.perfectCount = 0;
      this.greatCount = 0;
      this.missCount = 0;
      this.feverActive = false;

      // 输入状态（多指触控 + 鼠标 + 键盘）
      this.pointers = new Map(); // pointerId -> { x, y, startX, startY, lastX, lane, floatLane, usedFlickIds }
      this.pressedKeys = new Set(); // keyCode
      this.lanePressIntensity = []; // 每条轨道光柱亮度 0..1
      this.laneHitGlow = []; // 命中瞬时闪光 0..1

      // 视觉特效队列
      this.particles = [];
      this.rings = [];
      this.judgeBanner = null; // { text, type, age, scale }
      this.comboPop = 0;
      this.beatPulse = 0;
      this.lastBeatIndex = -1;
      this.screenShake = 0;
      this.touchTrails = []; // 手指滑动发光尾迹

      // 倒计时 / 校准器
      this.countdownTimer = null;
      this.calRunning = false;
      this.calTimer = null;
      this.calBeatTimes = [];
      this.calSamples = [];

      // Canvas
      this.canvas = document.getElementById('gameCanvas');
      this.ctx = this.canvas.getContext('2d');
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this._bindDOM();
      this._applySettingsToUI();
      this._renderSongList();
      this._updateSongDetail();
      this._animateLobby();
      this._resizeCanvas();
      window.addEventListener('resize', () => this._resizeCanvas());
    }

    // ==================== 本地存储 ====================

    _loadSettings() {
      const isTouchOrAndroid =
        typeof global.AndroidBridge !== 'undefined' ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
      const defaults = {
        offsetMs: 0,
        musicVol: 0.8,
        sfxVol: 0.75,
        hitSfx: true,
        autoPlay: false,
        noFail: false,
        showKeyHints: !isTouchOrAndroid,
        vibrate: true,
      };
      try {
        const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
        return raw ? Object.assign(defaults, JSON.parse(raw)) : defaults;
      } catch (e) {
        return defaults;
      }
    }

    _saveSettings() {
      try {
        localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(this.settings));
      } catch (e) {}
      this.audio.setVolumes(this.settings.musicVol, this.settings.sfxVol, this.settings.hitSfx);
    }

    _loadRecords() {
      try {
        const raw = localStorage.getItem(STORAGE_RECORDS_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (e) {
        return {};
      }
    }

    _saveRecords() {
      try {
        localStorage.setItem(STORAGE_RECORDS_KEY, JSON.stringify(this.records));
      } catch (e) {}
    }

    _recordKey(songId, keyCount, difficulty) {
      return `${songId}__${keyCount}k__${difficulty}`;
    }

    // ==================== DOM 绑定与交互 ====================

    _bindDOM() {
      const $ = (id) => document.getElementById(id);

      this.el = {
        lobbyScreen: $('lobbyScreen'),
        gameScreen: $('gameScreen'),
        songList: $('songList'),
        songCountBadge: $('songCountBadge'),
        collectionGroup: $('collectionGroup'),
        dancePreview: $('dancePreview'),
        detailBpm: $('detailBpm'),
        detailDuration: $('detailDuration'),
        detailStars: $('detailStars'),
        detailTitle: $('detailTitle'),
        detailSubtitle: $('detailSubtitle'),
        detailBestScore: $('detailBestScore'),
        detailBestRank: $('detailBestRank'),
        detailBestCombo: $('detailBestCombo'),

        keyModeGroup: $('keyModeGroup'),
        diffGroup: $('diffGroup'),
        speedGroup: $('speedGroup'),
        chkAutoPlay: $('chkAutoPlay'),
        chkNoFail: $('chkNoFail'),
        chkHitSfx: $('chkHitSfx'),

        btnPreviewSong: $('btnPreviewSong'),
        btnStartGame: $('btnStartGame'),
        audioFileInput: $('audioFileInput'),

        hudSongTitle: $('hudSongTitle'),
        hudModeBadge: $('hudModeBadge'),
        hudAutoBadge: $('hudAutoBadge'),
        hpBarFill: $('hpBarFill'),
        hpText: $('hpText'),
        hudScore: $('hudScore'),
        hudAcc: $('hudAcc'),
        hudFeverBadge: $('hudFeverBadge'),
        songProgressFill: $('songProgressFill'),
        btnPause: $('btnPause'),
        countdownOverlay: $('countdownOverlay'),
        countdownText: $('countdownText'),

        pauseModal: $('pauseModal'),
        pauseSongInfo: $('pauseSongInfo'),
        btnResume: $('btnResume'),
        btnRestart: $('btnRestart'),
        btnPauseSettings: $('btnPauseSettings'),
        btnQuitToLobby: $('btnQuitToLobby'),

        resultModal: $('resultModal'),
        resultStatusTag: $('resultStatusTag'),
        resultSongTitle: $('resultSongTitle'),
        resultModeInfo: $('resultModeInfo'),
        resultRankStamp: $('resultRankStamp'),
        resultBadges: $('resultBadges'),
        resultScore: $('resultScore'),
        resultMaxCombo: $('resultMaxCombo'),
        resultAccuracy: $('resultAccuracy'),
        resPerfect: $('resPerfect'),
        resGreat: $('resGreat'),
        resMiss: $('resMiss'),
        btnResultReplay: $('btnResultReplay'),
        btnResultLobby: $('btnResultLobby'),

        settingsModal: $('settingsModal'),
        btnOpenSettings: $('btnOpenSettings'),
        btnCloseSettings: $('btnCloseSettings'),
        btnSaveSettings: $('btnSaveSettings'),
        btnResetSettings: $('btnResetSettings'),
        rngOffset: $('rngOffset'),
        valOffset: $('valOffset'),
        rngMusicVol: $('rngMusicVol'),
        valMusicVol: $('valMusicVol'),
        rngSfxVol: $('rngSfxVol'),
        valSfxVol: $('valSfxVol'),
        chkShowKeyHints: $('chkShowKeyHints'),
        chkVibrate: $('chkVibrate'),
        btnCalToggle: $('btnCalToggle'),
        btnCalTap: $('btnCalTap'),
        calResult: $('calResult'),

        toast: $('toast'),
      };

      // 分段选择器
      this._bindSegmented(this.el.keyModeGroup, (val) => {
        this.keyCount = Number(val);
        this._updateSongDetail();
        this._renderSongList();
      });

      this._bindSegmented(this.el.diffGroup, (val) => {
        this.difficulty = val;
        this._updateSongDetail();
        this._renderSongList();
      });

      this._bindSegmented(this.el.speedGroup, (val) => {
        this.speed = Number(val);
      });

      // 大厅开关
      this.el.chkAutoPlay.addEventListener('change', (e) => {
        this.settings.autoPlay = e.target.checked;
        this._saveSettings();
      });
      this.el.chkNoFail.addEventListener('change', (e) => {
        this.settings.noFail = e.target.checked;
        this._saveSettings();
      });
      this.el.chkHitSfx.addEventListener('change', (e) => {
        this.settings.hitSfx = e.target.checked;
        this._saveSettings();
      });

      this._bindSegmented(this.el.collectionGroup, (name) => {
        this.collection = name;
        this.el.songList.scrollTop = 0;
        this._selectSong(this._visibleSongs()[0]);
      });

      this.el.btnPreviewSong.addEventListener('click', () => {
        const song = this.getSelectedSong();
        if (this.audio.isPreviewing) {
          this.audio.stopPreview();
          this.el.btnPreviewSong.textContent = '♫ 试听';
        } else {
          this.audio.previewSong(song, 12);
          this.el.btnPreviewSong.textContent = '■ 停止';
          setTimeout(() => {
            if (!this.audio.isPreviewing) {
              this.el.btnPreviewSong.textContent = '♫ 试听';
            }
          }, 12200);
        }
      });

      this.el.btnStartGame.addEventListener('click', () => {
        this.startGame(this.getSelectedSong());
      });

      this.el.audioFileInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        this.showToast(`正在解析「${file.name}」的节拍，请稍候...`);
        try {
          const analysis = await this.audio.decodeAndAnalyzeFile(file);
          const customSong = RM.createCustomSong(file.name, analysis);
          this.songs.unshift(customSong);
          this.el.collectionGroup.querySelector('button').click();
          this.showToast(`导入成功！识别速度 ${analysis.bpm} BPM，共 ${analysis.onsets.length} 个节拍点`);
        } catch (err) {
          console.error(err);
          this.showToast('音频解码失败，请确认文件为 MP3 / WAV / OGG 格式');
        }
        e.target.value = '';
      });

      // 游戏内控制
      this.el.btnPause.addEventListener('click', () => this.pauseGame());
      this.el.btnResume.addEventListener('click', () => this.resumeGame());
      this.el.btnRestart.addEventListener('click', () => this.startGame(this.currentSong));
      this.el.btnQuitToLobby.addEventListener('click', () => this.returnToLobby());
      this.el.btnPauseSettings.addEventListener('click', () => this.openSettings());

      this.el.btnResultReplay.addEventListener('click', () => this.startGame(this.currentSong));
      this.el.btnResultLobby.addEventListener('click', () => this.returnToLobby());

      // 设置弹窗
      this.el.btnOpenSettings.addEventListener('click', () => this.openSettings());
      this.el.btnCloseSettings.addEventListener('click', () => this.closeSettings());
      this.el.btnSaveSettings.addEventListener('click', () => this.closeSettings());
      this.el.btnResetSettings.addEventListener('click', () => {
        this.settings = Object.assign(this.settings, {
          offsetMs: 0,
          musicVol: 0.8,
          sfxVol: 0.75,
          showKeyHints: true,
          vibrate: true,
        });
        this._applySettingsToUI();
        this._saveSettings();
        this.showToast('已恢复默认设置');
      });

      this.el.rngOffset.addEventListener('input', (e) => {
        this.settings.offsetMs = Number(e.target.value);
        this.el.valOffset.textContent = `${this.settings.offsetMs > 0 ? '+' : ''}${this.settings.offsetMs} ms`;
        this._saveSettings();
      });
      this.el.rngMusicVol.addEventListener('input', (e) => {
        this.settings.musicVol = Number(e.target.value) / 100;
        this.el.valMusicVol.textContent = `${e.target.value}%`;
        this._saveSettings();
      });
      this.el.rngSfxVol.addEventListener('input', (e) => {
        this.settings.sfxVol = Number(e.target.value) / 100;
        this.el.valSfxVol.textContent = `${e.target.value}%`;
        this._saveSettings();
      });
      this.el.chkShowKeyHints.addEventListener('change', (e) => {
        this.settings.showKeyHints = e.target.checked;
        this._saveSettings();
      });
      this.el.chkVibrate.addEventListener('change', (e) => {
        this.settings.vibrate = e.target.checked;
        this._saveSettings();
      });

      // 节拍校准器
      this.el.btnCalToggle.addEventListener('click', () => this._toggleCalibration());
      this.el.btnCalTap.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this._recordCalibrationTap();
      });

      // ==================== 画布多指触控 + 鼠标拖拽 ====================
      this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
      this.canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
      this.canvas.addEventListener('pointercancel', (e) => this._onPointerUp(e));
      this.canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      this.canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      // ==================== 键盘输入 ====================
      window.addEventListener('keydown', (e) => this._onKeyDown(e));
      window.addEventListener('keyup', (e) => this._onKeyUp(e));
    }

    _bindSegmented(container, onChange) {
      container.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        container.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        onChange(btn.dataset.val);
      });
    }

    _applySettingsToUI() {
      this.el.chkAutoPlay.checked = this.settings.autoPlay;
      this.el.chkNoFail.checked = this.settings.noFail;
      this.el.chkHitSfx.checked = this.settings.hitSfx;
      this.el.rngOffset.value = this.settings.offsetMs;
      this.el.valOffset.textContent = `${this.settings.offsetMs > 0 ? '+' : ''}${this.settings.offsetMs} ms`;
      this.el.rngMusicVol.value = Math.round(this.settings.musicVol * 100);
      this.el.valMusicVol.textContent = `${Math.round(this.settings.musicVol * 100)}%`;
      this.el.rngSfxVol.value = Math.round(this.settings.sfxVol * 100);
      this.el.valSfxVol.textContent = `${Math.round(this.settings.sfxVol * 100)}%`;
      this.el.chkShowKeyHints.checked = this.settings.showKeyHints;
      this.el.chkVibrate.checked = this.settings.vibrate;
      this.audio.setVolumes(this.settings.musicVol, this.settings.sfxVol, this.settings.hitSfx);
    }

    showToast(msg) {
      this.el.toast.textContent = msg;
      this.el.toast.classList.remove('hidden');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => {
        this.el.toast.classList.add('hidden');
      }, 2800);
    }

    getSelectedSong() {
      return this.songs.find((s) => s.id === this.selectedSongId) || this.songs[0];
    }

    _visibleSongs() {
      return this.songs.filter(song => !this.collection ||
        (!song.isCustom && (song.collection || '精选') === this.collection));
    }

    _selectSong(song) {
      this.selectedSongId = song.id;
      this.audio.stopPreview();
      this.el.btnPreviewSong.textContent = '♫ 试听';
      this._renderSongList();
      this._updateSongDetail();
    }

    _renderSongList() {
      const songs = this._visibleSongs();
      const scroll = this.el.songList.scrollTop;
      this.el.songCountBadge.textContent = this.collection
        ? `${songs.length} / ${this.songs.length} 首` : `共 ${songs.length} 首`;
      this.el.songList.innerHTML = '';

      songs.forEach((song) => {
        const rec = this.records[this._recordKey(song.id, this.keyCount, this.difficulty)];
        const card = document.createElement('div');
        card.className = 'song-card' + (song.id === this.selectedSongId ? ' active' : '');
        const starNum = song.stars[this.difficulty] || 5;
        const rankText = rec ? rec.rank : '--';
        const rankClass = rec ? `rank-${rec.rank.toLowerCase()}` : '';

        card.innerHTML = `
          <div class="song-thumb" style="background:${song.gradient}">${song.glyph}</div>
          <div class="song-card-info">
            <div class="song-card-title"></div>
            <div class="song-card-meta">
              <span>${song.bpm} BPM</span>
              <span>·</span>
              <span>Lv.${starNum}</span>
              <span>·</span>
              <span>${RM.formatDuration(song.duration)}</span>
            </div>
          </div>
          <div class="song-card-rank ${rankClass}">${rankText}</div>
        `;
        card.querySelector('.song-card-title').textContent = song.title;
        card.addEventListener('click', () => this._selectSong(song));
        this.el.songList.appendChild(card);
      });
      this.el.songList.scrollTop = scroll;
    }

    _animateLobby() {
      const canvas = this.el.dancePreview;
      const ctx = canvas.getContext('2d');
      let last = -Infinity;
      const frame = (now) => {
        if (this.state !== 'lobby') return;
        if (now - last >= 1000 / 30) {
          const song = this.getSelectedSong();
          const time = this.audio.isPreviewing
            ? this.audio.ctx.currentTime - this.audio.previewOrigin : now / 1000;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          RM.drawDancer(ctx, canvas.width / 2, 0, canvas.height,
            (time - (song.isCustom ? 0 : 0.5)) * song.bpm / 60, false);
          last = now;
        }
        this.lobbyFrame = requestAnimationFrame(frame);
      };
      cancelAnimationFrame(this.lobbyFrame);
      this.lobbyFrame = requestAnimationFrame(frame);
    }

    _updateSongDetail() {
      const song = this.getSelectedSong();
      const stars = song.stars[this.difficulty] || 5;
      const starIcons = '★'.repeat(Math.min(5, Math.ceil(stars / 2))) + '☆'.repeat(Math.max(0, 5 - Math.ceil(stars / 2)));

      this.el.detailBpm.textContent = `${song.bpm} BPM`;
      this.el.detailDuration.textContent = RM.formatDuration(song.duration);
      this.el.detailStars.textContent = `Lv.${stars} ${starIcons}`;
      this.el.detailTitle.textContent = song.title;
      this.el.detailSubtitle.textContent = song.subtitle;

      const rec = this.records[this._recordKey(song.id, this.keyCount, this.difficulty)];
      this.el.detailBestScore.textContent = rec ? rec.score.toLocaleString() : '0';
      this.el.detailBestRank.textContent = rec ? rec.rank : '--';
      this.el.detailBestRank.className = 'rank-inline ' + (rec ? `rank-${rec.rank.toLowerCase()}` : '');
      this.el.detailBestCombo.textContent = rec ? rec.maxCombo : '0';
    }

    // ==================== 设置与延迟校准 ====================

    openSettings() {
      this.el.settingsModal.classList.remove('hidden');
    }

    closeSettings() {
      this._stopCalibration();
      this.el.settingsModal.classList.add('hidden');
    }

    _toggleCalibration() {
      if (this.calRunning) {
        this._stopCalibration();
        return;
      }
      this.audio.ensureContext();
      this.calRunning = true;
      this.calBeatTimes = [];
      this.calSamples = [];
      this.el.btnCalToggle.textContent = '⏹ 停止节拍器';
      this.el.btnCalTap.disabled = false;
      this.el.calResult.textContent = '请跟随节拍连续点击 6~8 次...';

      let beatIdx = 0;
      const fire = () => {
        if (!this.calRunning) return;
        const now = performance.now();
        this.calBeatTimes.push(now);
        if (this.calBeatTimes.length > 16) this.calBeatTimes.shift();
        this.audio.playMetronomeClick(beatIdx % 4 === 0);
        beatIdx++;
      };
      fire();
      this.calTimer = setInterval(fire, 500); // 120 BPM
    }

    _stopCalibration() {
      this.calRunning = false;
      if (this.calTimer) {
        clearInterval(this.calTimer);
        this.calTimer = null;
      }
      this.el.btnCalToggle.textContent = '▶ 开启节拍器';
      this.el.btnCalTap.disabled = true;
    }

    _recordCalibrationTap() {
      if (!this.calRunning || this.calBeatTimes.length === 0) return;
      const now = performance.now();
      let nearestDiff = 9999;
      for (let i = 0; i < this.calBeatTimes.length; i++) {
        const diff = now - this.calBeatTimes[i];
        if (Math.abs(diff) < Math.abs(nearestDiff)) nearestDiff = diff;
      }
      // 也考虑下一拍
      const nextBeat = this.calBeatTimes[this.calBeatTimes.length - 1] + 500;
      if (Math.abs(now - nextBeat) < Math.abs(nearestDiff)) {
        nearestDiff = now - nextBeat;
      }

      if (Math.abs(nearestDiff) <= 200) {
        this.calSamples.push(nearestDiff);
        if (this.calSamples.length > 10) this.calSamples.shift();
        const avg = Math.round(this.calSamples.reduce((a, b) => a + b, 0) / this.calSamples.length / 5) * 5;
        const clamped = Math.max(-150, Math.min(150, avg));
        this.settings.offsetMs = clamped;
        this.el.rngOffset.value = clamped;
        this.el.valOffset.textContent = `${clamped > 0 ? '+' : ''}${clamped} ms`;
        this._saveSettings();
        this.el.calResult.textContent = `已采集 ${this.calSamples.length} 次，建议偏移：${clamped > 0 ? '+' : ''}${clamped} ms（已自动应用）`;
      }
    }

    // ==================== 3D 透视轨道几何 ====================

    _resizeCanvas() {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    getTrackMetrics() {
      const w = this.width;
      const h = this.height;
      const isPortrait = h > w;

      const bottomWidth = isPortrait
        ? Math.min(w * 0.96, 560)
        : Math.min(w * 0.72, 660 + (this.keyCount - 4) * 55);
      const topWidth = bottomWidth * 0.31;

      const topY = isPortrait ? Math.max(94, h * 0.14) : h * 0.13;
      const judgeY = h * (isPortrait ? 0.83 : 0.85);
      const bottomY = h * 0.985;
      const centerX = w * 0.5;

      return {
        centerX,
        topY,
        judgeY,
        bottomY,
        topWidth,
        bottomWidth,
        laneBottomW: bottomWidth / this.keyCount,
      };
    }

    /**
     * 将音符相对判定线的时间差 dt（秒，dt > 0 表示尚未到达判定线，dt = 0 在判定线）
     * 映射为 3D 透视屏幕坐标：y 与深度缩放 scale (0..1+)
     */
    projectTime(dt, m) {
      const approach = SPEED_APPROACH[this.speed] || 0.94;
      const u = 1 - dt / approach; // 0 = 顶部消失点, 1 = 判定线
      const PERSP = 1.65;
      let p;
      if (u <= 1) {
        const z = 1 - u;
        p = (1 - z) / (1 + z * PERSP);
      } else {
        // 超过判定线后按判定线处斜率继续平滑落出底部
        const slope = 1 + PERSP;
        p = 1 + (u - 1) * slope * 0.65;
      }
      const y = m.topY + (m.judgeY - m.topY) * p;
      const widthAtY = m.topWidth + (m.bottomWidth - m.topWidth) * p;
      const leftX = m.centerX - widthAtY * 0.5;
      const laneW = widthAtY / this.keyCount;
      return { y, p, widthAtY, leftX, laneW, u };
    }

    xToFloatLane(clientX) {
      const m = this.getTrackMetrics();
      const left = m.centerX - m.bottomWidth * 0.5;
      const raw = (clientX - left) / m.laneBottomW;
      return Math.max(0, Math.min(this.keyCount - 0.001, raw));
    }

    // ==================== 游戏生命周期 ====================

    startGame(song) {
      this.audio.stopPreview();
      this.el.btnPreviewSong.textContent = '♫ 试听';
      this.currentSong = song;
      this.chart = RM.buildChart(song, this.keyCount, this.difficulty);

      // 重置游玩数据
      this.score = 0;
      this.displayScore = 0;
      this.combo = 0;
      this.maxCombo = 0;
      this.hp = 100;
      this.perfectCount = 0;
      this.greatCount = 0;
      this.missCount = 0;
      this.feverActive = false;

      this.pointers.clear();
      this.pressedKeys.clear();
      this.lanePressIntensity = new Array(this.keyCount).fill(0);
      this.laneHitGlow = new Array(this.keyCount).fill(0);
      this.particles = [];
      this.rings = [];
      this.touchTrails = [];
      this.judgeBanner = null;
      this.comboPop = 0;
      this.beatPulse = 0;
      this.lastBeatIndex = -1;
      this.screenShake = 0;

      // 切换界面 & 更新 HUD
      this.el.lobbyScreen.classList.remove('active');
      this.el.gameScreen.classList.add('active');
      this.el.pauseModal.classList.add('hidden');
      this.el.resultModal.classList.add('hidden');

      this.el.hudSongTitle.textContent = song.title;
      this.el.hudModeBadge.textContent = `${this.keyCount}K · ${DIFF_LABELS[this.difficulty]} · ${this.speed}x`;
      this.el.hudAutoBadge.classList.toggle('hidden', !this.settings.autoPlay);
      this.el.hudFeverBadge.classList.add('hidden');
      this._updateHUD(0);

      // 启动音频（预留 1.85 秒前导，确保第一批音符平稳从顶部滑入）
      this.state = 'playing';
      this.audio.startSong(song, 1.85);
      this._showQuickCountdown();

      this.lastFrameTime = performance.now();
      if (this.rafId) cancelAnimationFrame(this.rafId);
      const loop = (now) => {
        const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
        this.lastFrameTime = now;
        if (this.state === 'playing' || this.state === 'paused') {
          this._tick(dt);
          this._render();
          this.rafId = requestAnimationFrame(loop);
        }
      };
      this.rafId = requestAnimationFrame(loop);
    }

    _showQuickCountdown() {
      const overlay = this.el.countdownOverlay;
      const txt = this.el.countdownText;
      if (this.countdownTimer) clearTimeout(this.countdownTimer);
      const steps = ['3', '2', '1', 'GO!'];
      let idx = 0;
      overlay.classList.remove('hidden');
      const next = () => {
        if (this.state !== 'playing') {
          overlay.classList.add('hidden');
          return;
        }
        if (idx >= steps.length) {
          overlay.classList.add('hidden');
          return;
        }
        txt.textContent = steps[idx];
        txt.style.animation = 'none';
        void txt.offsetWidth;
        txt.style.animation = 'countPop 0.45s ease-out';
        idx++;
        this.countdownTimer = setTimeout(next, 420);
      };
      next();
    }

    pauseGame() {
      if (this.state !== 'playing') return;
      this.state = 'paused';
      this.audio.pauseSong();
      this.pointers.clear();
      this.pressedKeys.clear();
      this.el.pauseSongInfo.textContent = `${this.currentSong.title} · ${this.keyCount}键 ${DIFF_LABELS[this.difficulty]}`;
      this.el.pauseModal.classList.remove('hidden');
    }

    resumeGame() {
      if (this.state !== 'paused') return;
      this.el.pauseModal.classList.add('hidden');
      this.state = 'playing';
      this.audio.resumeSong();
      this.lastFrameTime = performance.now();
    }

    returnToLobby() {
      this.state = 'lobby';
      if (this.rafId) cancelAnimationFrame(this.rafId);
      this.audio.stopSong();
      this.pointers.clear();
      this.pressedKeys.clear();
      this.el.pauseModal.classList.add('hidden');
      this.el.resultModal.classList.add('hidden');
      this.el.countdownOverlay.classList.add('hidden');
      this.el.gameScreen.classList.remove('active');
      this.el.lobbyScreen.classList.add('active');
      this._animateLobby();
      this._renderSongList();
      this._updateSongDetail();
    }

    // ==================== 游戏时钟（含偏移补偿） ====================

    getAdjustedSongTime() {
      return this.audio.getSongTime() - this.settings.offsetMs / 1000;
    }

    // ==================== 多指触控与键盘输入处理 ====================

    _onPointerDown(e) {
      if (this.state !== 'playing' || this.settings.autoPlay) return;
      e.preventDefault();
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (err) {}

      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const floatLane = this.xToFloatLane(x);
      const lane = Math.floor(floatLane);

      const pState = {
        id: e.pointerId,
        x,
        y,
        startX: x,
        startY: y,
        lastX: x,
        lane,
        floatLane,
        usedFlickIds: new Set(),
      };
      this.pointers.set(e.pointerId, pState);
      this.lanePressIntensity[lane] = 1;
      this.touchTrails.push({ x, y, life: 1.0, color: '#22e6ff' });

      this._handleLaneDown(lane, floatLane, e.pointerId);
    }

    _onPointerMove(e) {
      if (this.state !== 'playing' || this.settings.autoPlay) return;
      const pState = this.pointers.get(e.pointerId);
      if (!pState) return;
      e.preventDefault();

      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const dx = x - pState.lastX;
      const totalDx = x - pState.startX;

      const prevLane = pState.lane;
      const floatLane = this.xToFloatLane(x);
      const lane = Math.floor(floatLane);

      pState.x = x;
      pState.y = y;
      pState.lastX = x;
      pState.floatLane = floatLane;
      pState.lane = lane;

      if (Math.abs(dx) > 2) {
        this.touchTrails.push({ x, y, life: 1.0, color: '#00f5a0' });
      }
      this.lanePressIntensity[lane] = 1;

      // 1. 检测方向箭头滑键 (Flick) —— 支持单指划过或按下即滑
      const m = this.getTrackMetrics();
      const flickThreshold = Math.max(15, m.laneBottomW * 0.2);
      if (Math.abs(dx) >= 6 || Math.abs(totalDx) >= flickThreshold) {
        const swipeDir = Math.abs(dx) >= 6 ? Math.sign(dx) : Math.sign(totalDx);
        this._tryHitFlick(pState, swipeDir, prevLane, lane);
      }

      // 2. 如果手指顺滑切入另一条轨道且恰好碰到正在靠近的蛇形滑条起点，允许无缝衔接
      if (lane !== prevLane) {
        this._tryCatchSnakeOnSlide(lane, floatLane, e.pointerId);
      }
    }

    _onPointerUp(e) {
      const pState = this.pointers.get(e.pointerId);
      if (!pState) return;
      this.pointers.delete(e.pointerId);
    }

    _onKeyDown(e) {
      if (e.code === 'Escape') {
        if (this.state === 'playing') this.pauseGame();
        else if (this.state === 'paused') this.resumeGame();
        return;
      }
      if (this.state !== 'playing' || this.settings.autoPlay || e.repeat) return;

      const map = KEY_MAPS[this.keyCount];
      const lane = map.indexOf(e.code);
      if (lane !== -1) {
        e.preventDefault();
        this.pressedKeys.add(e.code);
        this.lanePressIntensity[lane] = 1;
        this._handleLaneDown(lane, lane + 0.5, 'key-' + lane, true);
      }
    }

    _onKeyUp(e) {
      this.pressedKeys.delete(e.code);
    }

    _isLaneActiveByInput(lane) {
      // 检查是否被任意手指或按键按住
      const map = KEY_MAPS[this.keyCount];
      if (this.pressedKeys.has(map[lane])) return true;
      for (const p of this.pointers.values()) {
        if (p.lane === lane) return true;
      }
      return false;
    }

    _isSnakeCoveredByInput(targetFloatLane) {
      // 蛇形滑条给足手指容错半径 (±0.95 轨道宽)，保证丝滑跟手不误断
      for (const p of this.pointers.values()) {
        if (Math.abs(p.floatLane - (targetFloatLane + 0.5)) <= 0.98) {
          return true;
        }
      }
      // 键盘模式：按住距离最近的两条相邻轨之一即可
      const map = KEY_MAPS[this.keyCount];
      const nearest = Math.round(targetFloatLane);
      const low = Math.max(0, Math.floor(targetFloatLane));
      const high = Math.min(this.keyCount - 1, Math.ceil(targetFloatLane));
      if (
        this.pressedKeys.has(map[nearest]) ||
        this.pressedKeys.has(map[low]) ||
        this.pressedKeys.has(map[high])
      ) {
        return true;
      }
      return false;
    }

    // ==================== 判定引擎（单键 / 长条 / 箭头滑键 / 蛇形滑条） ====================

    _handleLaneDown(lane, floatLane, pointerId, isKeyboard = false) {
      const now = this.getAdjustedSongTime();
      const notes = this.chart.notes;

      let bestNote = null;
      let bestAbsDiff = 999;

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.state !== 'pending') continue;
        const diff = now - n.time;
        if (diff < -JUDGE.MISS) break; // 后面更晚，提前终止
        if (diff > JUDGE.MISS) continue;

        const laneMatch =
          n.lane === lane ||
          (n.type === 'snake' && Math.abs(floatLane - (n.lane + 0.5)) <= 0.95);
        if (!laneMatch) continue;

        const absDiff = Math.abs(diff);
        if (absDiff < bestAbsDiff) {
          bestAbsDiff = absDiff;
          bestNote = n;
        }
      }

      if (!bestNote) return;

      // 键盘模式可以直接按轨道触发箭头滑键；触屏/鼠标模式优先等待滑动触发（或若极接近也可以起滑）
      if (bestNote.type === 'flick') {
        if (isKeyboard) {
          const judge = bestAbsDiff <= JUDGE.PERFECT ? 'perfect' : 'great';
          bestNote.state = 'done';
          this._registerHit(bestNote, judge, 'flick', bestNote.lane);
        } else {
          // 触屏记录预接触，稍微一划就会立刻完美触发！
          bestNote.touchedPointerId = pointerId;
        }
        return;
      }

      const judge = bestAbsDiff <= JUDGE.PERFECT ? 'perfect' : bestAbsDiff <= JUDGE.GREAT ? 'great' : 'miss';
      if (judge === 'miss') {
        bestNote.state = 'missed';
        this._registerMiss(bestNote);
        return;
      }

      if (bestNote.type === 'tap') {
        bestNote.state = 'done';
        this._registerHit(bestNote, judge, 'tap', bestNote.lane);
      } else if (bestNote.type === 'hold' || bestNote.type === 'snake') {
        bestNote.state = 'holding';
        bestNote.holdMissGrace = 0;
        this._registerHit(bestNote, judge, 'tap', bestNote.lane);
      }
    }

    _tryHitFlick(pState, swipeDir, prevLane, currLane) {
      const now = this.getAdjustedSongTime();
      const notes = this.chart.notes;

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.state !== 'pending' || n.type !== 'flick') continue;
        if (pState.usedFlickIds.has(n.id)) continue;

        const diff = now - n.time;
        if (diff < -JUDGE.FLICK_WIN) break;
        if (diff > JUDGE.FLICK_WIN) continue;

        // 方向匹配，且手指经过或起于该轨道附近
        const laneNear =
          n.lane === currLane ||
          n.lane === prevLane ||
          n.touchedPointerId === pState.id ||
          Math.abs(pState.floatLane - (n.lane + 0.5)) <= 1.15;

        if (laneNear && swipeDir === n.dir) {
          const absDiff = Math.abs(diff);
          const judge = absDiff <= JUDGE.PERFECT + 0.02 ? 'perfect' : 'great';
          n.state = 'done';
          pState.usedFlickIds.add(n.id);
          // 重置起始 x，方便连续左右折返滑键 (→ ← →)
          pState.startX = pState.x;
          this._registerHit(n, judge, 'flick', n.lane, n.dir);
          break;
        }
      }
    }

    _tryCatchSnakeOnSlide(lane, floatLane, pointerId) {
      const now = this.getAdjustedSongTime();
      const notes = this.chart.notes;
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.state !== 'pending' || n.type !== 'snake') continue;
        const diff = now - n.time;
        if (diff < -JUDGE.GREAT) break;
        if (Math.abs(diff) <= JUDGE.GREAT && Math.abs(floatLane - (n.lane + 0.5)) <= 0.9) {
          n.state = 'holding';
          n.holdMissGrace = 0;
          this._registerHit(n, Math.abs(diff) <= JUDGE.PERFECT ? 'perfect' : 'great', 'tap', n.lane);
          break;
        }
      }
    }

    _registerHit(note, judge, sfxType, lane, flickDir = 0) {
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.comboPop = 1.0;

      // 经典节奏大师 FEVER 机制：连击 >= 30 进入 FEVER 2倍加成
      this.feverActive = this.combo >= 30;
      this.el.hudFeverBadge.classList.toggle('hidden', !this.feverActive);

      const baseScore = judge === 'perfect' ? 300 : 180;
      const comboBonus = Math.min(200, Math.floor(this.combo / 10) * 20);
      const feverMult = this.feverActive ? 2 : 1;
      this.score += (baseScore + comboBonus) * feverMult;

      if (judge === 'perfect') {
        this.perfectCount++;
        this.hp = Math.min(100, this.hp + 1.4);
      } else {
        this.greatCount++;
        this.hp = Math.min(100, this.hp + 0.5);
      }

      this.audio.playHitSfx(sfxType, judge);
      this._vibrate(judge === 'perfect' ? 10 : 6);

      const safeLane = Math.max(0, Math.min(this.keyCount - 1, Math.round(lane)));
      this.laneHitGlow[safeLane] = 1.0;
      this._spawnHitEffects(lane, judge, sfxType, flickDir);

      this.judgeBanner = {
        text: judge === 'perfect' ? 'PERFECT' : 'GREAT',
        type: judge,
        age: 0,
      };
    }

    _registerTick(lane, color) {
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.comboPop = 0.72;
      this.feverActive = this.combo >= 30;
      this.el.hudFeverBadge.classList.toggle('hidden', !this.feverActive);

      const feverMult = this.feverActive ? 2 : 1;
      this.score += 120 * feverMult;
      this.perfectCount++;
      this.hp = Math.min(100, this.hp + 0.5);
      this.audio.playHitSfx('tick', 'perfect');

      const safeLane = Math.max(0, Math.min(this.keyCount - 1, Math.round(lane)));
      this.laneHitGlow[safeLane] = 0.85;
      this._spawnHitEffects(lane, 'perfect', 'tick', 0, color);
    }

    _registerMiss(note) {
      this.combo = 0;
      this.feverActive = false;
      this.el.hudFeverBadge.classList.add('hidden');
      this.missCount++;
      this.screenShake = 0.35;

      if (!this.settings.noFail && !this.settings.autoPlay) {
        this.hp = Math.max(0, this.hp - 8.5);
      }
      this.audio.playHitSfx('tap', 'miss');
      this.judgeBanner = {
        text: 'MISS',
        type: 'miss',
        age: 0,
      };

      if (this.hp <= 0 && !this.settings.noFail && !this.settings.autoPlay) {
        this._finishGame(true);
      }
    }

    handleAndroidBack() {
      if (!this.el.settingsModal.classList.contains('hidden')) {
        this.closeSettings();
        return true;
      }
      if (this.state === 'playing') {
        this.pauseGame();
        return true;
      }
      if (this.state === 'paused') {
        this.resumeGame();
        return true;
      }
      if (this.state === 'result') {
        this.returnToLobby();
        return true;
      }
      return false;
    }

    _vibrate(ms) {
      if (!this.settings.vibrate || this.settings.autoPlay) return;
      if (typeof global.AndroidBridge !== 'undefined') {
        try {
          global.AndroidBridge.vibrate(ms);
          return;
        } catch (e) {}
      }
      if (navigator.vibrate) {
        try {
          navigator.vibrate(ms);
        } catch (e) {}
      }
    }

    // ==================== 每帧逻辑更新 ====================

    _tick(dt) {
      if (this.state !== 'playing') return;

      const songTime = this.getAdjustedSongTime();
      const notes = this.chart.notes;

      // 节拍舞台脉动
      const beatDur = 60 / this.chart.bpm;
      if (songTime >= 0) {
        const beatIdx = Math.floor(songTime / beatDur);
        if (beatIdx !== this.lastBeatIndex) {
          this.lastBeatIndex = beatIdx;
          this.beatPulse = 1.0;
        }
      }
      this.beatPulse = Math.max(0, this.beatPulse - dt * 3.4);
      this.comboPop = Math.max(0, this.comboPop - dt * 5.2);
      this.screenShake = Math.max(0, this.screenShake - dt * 2.5);

      // 轨道光柱衰减
      for (let l = 0; l < this.keyCount; l++) {
        const active = this._isLaneActiveByInput(l);
        if (active) {
          this.lanePressIntensity[l] = 1;
        } else {
          this.lanePressIntensity[l] = Math.max(0, this.lanePressIntensity[l] - dt * 6.5);
        }
        this.laneHitGlow[l] = Math.max(0, this.laneHitGlow[l] - dt * 4.5);
      }

      // 遍历音符：自动演示 / 长条蛇形持续判定 / 超时 MISS
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.state === 'done' || n.state === 'missed') continue;

        // 1. AutoPlay 自动演示模式
        if (this.settings.autoPlay) {
          if (n.state === 'pending' && songTime >= n.time) {
            if (n.type === 'tap') {
              n.state = 'done';
              this.lanePressIntensity[n.lane] = 1;
              this._registerHit(n, 'perfect', 'tap', n.lane);
            } else if (n.type === 'flick') {
              n.state = 'done';
              this.lanePressIntensity[n.lane] = 1;
              this._registerHit(n, 'perfect', 'flick', n.lane, n.dir);
            } else {
              n.state = 'holding';
              this.lanePressIntensity[n.lane] = 1;
              this._registerHit(n, 'perfect', 'tap', n.lane);
            }
          }
          if (n.state === 'holding') {
            const curLane = n.type === 'snake' ? RM.getSnakeLaneAt(n, songTime) : n.lane;
            this.lanePressIntensity[Math.round(curLane)] = 1;
            while (n.ticksHit < n.tickTimes.length && songTime >= n.tickTimes[n.ticksHit]) {
              n.ticksHit++;
              this._registerTick(curLane, n.type === 'snake' ? '#ffd43b' : '#ff55cc');
            }
            if (songTime >= n.endTime) {
              n.state = 'done';
              this._spawnHitEffects(curLane, 'perfect', 'tap', 0);
            }
          }
          continue;
        }

        // 2. 正常玩家游玩：检测长条与蛇形滑条按住状态
        if (n.state === 'holding') {
          const curLane = n.type === 'snake' ? RM.getSnakeLaneAt(n, songTime) : n.lane;
          const covered =
            n.type === 'snake'
              ? this._isSnakeCoveredByInput(curLane)
              : this._isLaneActiveByInput(n.lane);

          if (covered) {
            n.holdMissGrace = 0;
            this.lanePressIntensity[Math.round(curLane)] = 1;
            // 触发连击刻度
            while (n.ticksHit < n.tickTimes.length && songTime >= n.tickTimes[n.ticksHit]) {
              n.ticksHit++;
              this._registerTick(curLane, n.type === 'snake' ? '#ffd43b' : '#ff55cc');
            }
            // 持续火花粒子
            if (Math.random() < 0.55) {
              this._spawnHoldSpark(curLane, n.type === 'snake' ? '#ffd43b' : '#ff66dd');
            }
          } else {
            // 给 140ms 宽限防止手指轻微抖动立刻断连
            n.holdMissGrace = (n.holdMissGrace || 0) + dt;
            if (n.holdMissGrace > 0.145 && songTime < n.endTime - 0.1) {
              n.state = 'missed';
              this._registerMiss(n);
              continue;
            }
          }

          if (songTime >= n.endTime) {
            n.state = 'done';
            this._spawnHitEffects(curLane, 'perfect', 'tap', 0);
          }
          continue;
        }

        // 3. 尚未击中的音符超时判 MISS
        const missLimit = n.type === 'flick' ? JUDGE.FLICK_WIN : JUDGE.MISS;
        if (n.state === 'pending' && songTime - n.time > missLimit) {
          n.state = 'missed';
          this._registerMiss(n);
        }
      }

      // 更新特效粒子
      this._updateEffects(dt);

      // 滚动数字与 HUD
      this.displayScore += (this.score - this.displayScore) * Math.min(1, dt * 14);
      this._updateHUD(songTime);

      // 歌曲结束 -> 结算界面
      if (songTime >= this.chart.duration + 0.35) {
        this._finishGame(false);
      }
    }

    _updateHUD(songTime) {
      const shownScore = Math.round(this.displayScore);
      this.el.hudScore.textContent = String(shownScore).padStart(7, '0');

      const totalJudged = this.perfectCount + this.greatCount + this.missCount;
      const acc =
        totalJudged === 0
          ? 100
          : ((this.perfectCount + this.greatCount * 0.65) / totalJudged) * 100;
      this.el.hudAcc.textContent = `${acc.toFixed(2)}%`;

      const hpPct = Math.round(this.hp);
      this.el.hpBarFill.style.width = `${hpPct}%`;
      this.el.hpText.textContent = `${hpPct}%`;
      this.el.hpBarFill.classList.toggle('hp-warn', hpPct <= 55 && hpPct > 25);
      this.el.hpBarFill.classList.toggle('hp-low', hpPct <= 25);

      const prog = Math.max(0, Math.min(100, (songTime / Math.max(1, this.chart.duration)) * 100));
      this.el.songProgressFill.style.width = `${prog}%`;
    }

    // ==================== 结算与评级 ====================

    _finishGame(failed) {
      if (this.state === 'result') return;
      this.state = 'result';
      this.audio.stopSong();
      this.pointers.clear();
      this.pressedKeys.clear();

      const totalJudged = this.perfectCount + this.greatCount + this.missCount;
      const acc =
        totalJudged === 0
          ? 0
          : ((this.perfectCount + this.greatCount * 0.65) / totalJudged) * 100;

      let rank = 'D';
      if (failed) rank = 'F';
      else if (acc >= 98 && this.missCount === 0) rank = 'SSS';
      else if (acc >= 95) rank = 'SS';
      else if (acc >= 90) rank = 'S';
      else if (acc >= 80) rank = 'A';
      else if (acc >= 70) rank = 'B';
      else if (acc >= 60) rank = 'C';

      const finalScore = Math.round(this.score);
      const isAllPerfect = !failed && this.missCount === 0 && this.greatCount === 0 && this.perfectCount > 0;
      const isFullCombo = !failed && this.missCount === 0 && totalJudged > 0;

      // 保存最佳记录（非自动演示才计入个人最高分）
      let isNewRecord = false;
      if (!failed && !this.settings.autoPlay) {
        const key = this._recordKey(this.currentSong.id, this.keyCount, this.difficulty);
        const prev = this.records[key];
        if (!prev || finalScore > prev.score) {
          isNewRecord = true;
          this.records[key] = {
            score: finalScore,
            rank,
            maxCombo: this.maxCombo,
            accuracy: Number(acc.toFixed(2)),
          };
          this._saveRecords();
        }
      }

      this.el.resultStatusTag.textContent = failed ? 'STAGE FAILED' : 'STAGE CLEAR';
      this.el.resultStatusTag.classList.toggle('failed', failed);
      this.el.resultSongTitle.textContent = this.currentSong.title;
      this.el.resultModeInfo.textContent = `${this.keyCount}键 · ${DIFF_LABELS[this.difficulty]} · ${this.speed}x${
        this.settings.autoPlay ? ' · AUTO演示' : ''
      }`;

      this.el.resultRankStamp.textContent = rank;
      this.el.resultRankStamp.className = `rank-stamp rank-${rank.toLowerCase()}`;

      const badges = [];
      if (isAllPerfect) badges.push('👑 ALL PERFECT');
      else if (isFullCombo) badges.push('🔥 FULL COMBO');
      if (isNewRecord) badges.push('✨ NEW RECORD');
      if (this.settings.autoPlay) badges.push('🤖 AUTO PLAY');
      this.el.resultBadges.innerHTML = badges.map((b) => `<span class="res-badge">${b}</span>`).join('');

      this.el.resultScore.textContent = finalScore.toLocaleString();
      this.el.resultMaxCombo.textContent = this.maxCombo;
      this.el.resultAccuracy.textContent = `${acc.toFixed(2)}%`;
      this.el.resPerfect.textContent = this.perfectCount;
      this.el.resGreat.textContent = this.greatCount;
      this.el.resMiss.textContent = this.missCount;

      this.el.resultModal.classList.remove('hidden');
    }

    // ==================== 粒子与击打特效 ====================

    _spawnHitEffects(lane, judge, type, flickDir, customColor) {
      const m = this.getTrackMetrics();
      const x = m.centerX - m.bottomWidth * 0.5 + (lane + 0.5) * m.laneBottomW;
      const y = m.judgeY;

      const color =
        customColor ||
        (type === 'flick'
          ? '#00f5a0'
          : judge === 'perfect'
          ? '#ffd43b'
          : '#22e6ff');

      // 扩散光环
      this.rings.push({
        x,
        y,
        r: m.laneBottomW * 0.18,
        maxR: m.laneBottomW * (type === 'tick' ? 0.55 : 0.95),
        alpha: 0.95,
        color,
      });

      // 火花粒子
      const count = type === 'tick' ? 6 : 16;
      for (let i = 0; i < count; i++) {
        const angle =
          type === 'flick' && flickDir
            ? (flickDir > 0 ? -0.35 : Math.PI + 0.35) + (Math.random() - 0.5) * 1.1
            : Math.random() * Math.PI * 2;
        const spd = (type === 'tick' ? 90 : 170) + Math.random() * 220;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 60,
          size: 2.5 + Math.random() * 3.5,
          life: 1.0,
          decay: 2.2 + Math.random() * 1.4,
          color,
        });
      }
    }

    _spawnHoldSpark(lane, color) {
      const m = this.getTrackMetrics();
      const x = m.centerX - m.bottomWidth * 0.5 + (lane + 0.5) * m.laneBottomW + (Math.random() - 0.5) * 20;
      const y = m.judgeY;
      this.particles.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 90,
        vy: -120 - Math.random() * 140,
        size: 2.2 + Math.random() * 2.5,
        life: 0.85,
        decay: 2.8,
        color,
      });
    }

    _updateEffects(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
        p.life -= p.decay * dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.r += (r.maxR - r.r) * Math.min(1, dt * 14);
        r.alpha -= dt * 3.6;
        if (r.alpha <= 0) this.rings.splice(i, 1);
      }

      for (let i = this.touchTrails.length - 1; i >= 0; i--) {
        const tr = this.touchTrails[i];
        tr.life -= dt * 4.5;
        if (tr.life <= 0) this.touchTrails.splice(i, 1);
      }

      if (this.judgeBanner) {
        this.judgeBanner.age += dt;
        if (this.judgeBanner.age > 0.62) this.judgeBanner = null;
      }
    }

    // ==================== 3D 透视舞台与音符渲染 ====================

    _render() {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      const m = this.getTrackMetrics();
      const songTime = this.getAdjustedSongTime();

      ctx.save();
      if (this.screenShake > 0) {
        const mag = this.screenShake * 6;
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }

      // 1. 深空舞台背景 + 音频频谱 + FEVER 霓虹氛围
      this._drawStageBackground(ctx, w, h, m);

      // Keep the dancer outside the playable lanes and behind notes and effects.
      const dancerHeight = Math.min(w * 0.32, h * 0.27);
      const beat = (this.audio.getSongTime() - (this.currentSong.isCustom ? 0 : 0.5))
        * this.currentSong.bpm / 60;
      RM.drawDancer(ctx, w * 0.862, Math.max(m.topY, 72), dancerHeight, beat, this.feverActive);

      // 2. 3D 透视轨道底座、小节线、轨道分隔光束
      this._drawHighwayBase(ctx, m, songTime);

      // 3. 轨道按压激光柱
      this._drawLaneBeams(ctx, m);

      // 4. 判定线与按键感应器
      this._drawJudgmentBar(ctx, m);

      // 5. 四种经典音符（先画长条与蛇形条，再画单键与滑键箭头，层次分明）
      this._drawNotes(ctx, m, songTime);

      // 6. 粒子、光环、手指滑动尾迹
      this._drawVFX(ctx);

      // 7. 画面中央经典 COMBO 与 PERFECT/GREAT/MISS 判定字
      this._drawCenterComboAndJudge(ctx, m);

      ctx.restore();
    }

    _drawStageBackground(ctx, w, h, m) {
      const grad = ctx.createRadialGradient(
        m.centerX,
        m.topY,
        20,
        m.centerX,
        h * 0.5,
        Math.max(w, h) * 0.85
      );
      if (this.feverActive) {
        grad.addColorStop(0, '#3a1466');
        grad.addColorStop(0.45, '#120e38');
        grad.addColorStop(1, '#040612');
      } else {
        grad.addColorStop(0, '#13275a');
        grad.addColorStop(0.5, '#08102b');
        grad.addColorStop(1, '#030612');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 节拍舞台脉冲光晕
      if (this.beatPulse > 0.02) {
        const pulseR = Math.max(w, h) * (0.35 + (1 - this.beatPulse) * 0.12);
        const pg = ctx.createRadialGradient(m.centerX, m.topY, 10, m.centerX, m.topY, pulseR);
        pg.addColorStop(
          0,
          this.feverActive
            ? `rgba(255, 60, 172, ${0.28 * this.beatPulse})`
            : `rgba(34, 230, 255, ${0.22 * this.beatPulse})`
        );
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pg;
        ctx.fillRect(0, 0, w, h);
      }

      // 实时音频 FFT 舞台频谱柱（对称分布于地平线左右）
      const spec = this.audio.getSpectrum();
      const bars = 24;
      const barGap = 4;
      const sideSpan = Math.min(w * 0.46, 440);
      const barW = Math.max(4, sideSpan / bars - barGap);
      ctx.save();
      for (let i = 0; i < bars; i++) {
        const val = (spec[i + 2] || 0) / 255;
        const barH = 6 + val * h * 0.24;
        const alpha = 0.18 + val * 0.5;
        ctx.fillStyle = this.feverActive
          ? `rgba(255, 80, 190, ${alpha})`
          : `rgba(34, 230, 255, ${alpha})`;

        const offsetX = m.topWidth * 0.48 + i * (barW + barGap);
        ctx.fillRect(m.centerX + offsetX, m.topY + 30 - barH, barW, barH);
        ctx.fillRect(m.centerX - offsetX - barW, m.topY + 30 - barH, barW, barH);
      }
      ctx.restore();
    }

    _drawHighwayBase(ctx, m, songTime) {
      const topLeft = m.centerX - m.topWidth * 0.5;
      const topRight = m.centerX + m.topWidth * 0.5;
      const botLeft = m.centerX - m.bottomWidth * 0.5;
      const botRight = m.centerX + m.bottomWidth * 0.5;

      // 延展到底部边缘的梯形顶点
      const extRatio = (m.bottomY - m.topY) / (m.judgeY - m.topY);
      const extW = m.topWidth + (m.bottomWidth - m.topWidth) * extRatio;
      const extLeft = m.centerX - extW * 0.5;
      const extRight = m.centerX + extW * 0.5;

      // 轨道深色半透明玻璃底板
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(topLeft, m.topY);
      ctx.lineTo(topRight, m.topY);
      ctx.lineTo(extRight, m.bottomY);
      ctx.lineTo(extLeft, m.bottomY);
      ctx.closePath();

      const trackGrad = ctx.createLinearGradient(0, m.topY, 0, m.bottomY);
      trackGrad.addColorStop(0, 'rgba(6, 14, 38, 0.55)');
      trackGrad.addColorStop(0.45, 'rgba(8, 18, 46, 0.84)');
      trackGrad.addColorStop(1, 'rgba(10, 22, 58, 0.94)');
      ctx.fillStyle = trackGrad;
      ctx.fill();

      // 奇偶轨道极轻微明暗区分
      for (let l = 0; l < this.keyCount; l++) {
        if (l % 2 === 1) {
          const tl = topLeft + (m.topWidth * l) / this.keyCount;
          const tr = topLeft + (m.topWidth * (l + 1)) / this.keyCount;
          const bl = extLeft + (extW * l) / this.keyCount;
          const br = extLeft + (extW * (l + 1)) / this.keyCount;
          ctx.beginPath();
          ctx.moveTo(tl, m.topY);
          ctx.lineTo(tr, m.topY);
          ctx.lineTo(br, m.bottomY);
          ctx.lineTo(bl, m.bottomY);
          ctx.closePath();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
          ctx.fill();
        }
      }

      // 动态下落的节拍横线（视觉速度感灵魂！）
      const beatDur = 60 / this.chart.bpm;
      const approach = SPEED_APPROACH[this.speed] || 0.94;
      const firstBeat = Math.floor(songTime / beatDur);
      for (let b = firstBeat; b <= firstBeat + Math.ceil(approach / beatDur) + 2; b++) {
        const dt = b * beatDur - songTime;
        if (dt < -0.05 || dt > approach) continue;
        const proj = this.projectTime(dt, m);
        const isBarLine = b % 4 === 0;
        ctx.strokeStyle = isBarLine
          ? `rgba(120, 230, 255, ${0.12 + proj.p * 0.35})`
          : `rgba(120, 200, 255, ${0.05 + proj.p * 0.14})`;
        ctx.lineWidth = isBarLine ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(proj.leftX, proj.y);
        ctx.lineTo(proj.leftX + proj.widthAtY, proj.y);
        ctx.stroke();
      }

      // 轨道分割线
      for (let l = 1; l < this.keyCount; l++) {
        const tx = topLeft + (m.topWidth * l) / this.keyCount;
        const bx = extLeft + (extW * l) / this.keyCount;
        ctx.strokeStyle = 'rgba(60, 210, 255, 0.28)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(tx, m.topY);
        ctx.lineTo(bx, m.bottomY);
        ctx.stroke();
      }

      // 左右霓虹护栏发光边框
      ctx.strokeStyle = this.feverActive ? '#ff47b8' : '#22e6ff';
      ctx.lineWidth = 3;
      ctx.shadowColor = this.feverActive ? '#ff47b8' : '#22e6ff';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(topLeft, m.topY);
      ctx.lineTo(extLeft, m.bottomY);
      ctx.moveTo(topRight, m.topY);
      ctx.lineTo(extRight, m.bottomY);
      ctx.stroke();

      // 顶部地平线光晕
      ctx.shadowBlur = 18;
      ctx.strokeStyle = 'rgba(130, 240, 255, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(topLeft, m.topY);
      ctx.lineTo(topRight, m.topY);
      ctx.stroke();

      ctx.restore();
    }

    _drawLaneBeams(ctx, m) {
      const topLeft = m.centerX - m.topWidth * 0.5;
      const botLeft = m.centerX - m.bottomWidth * 0.5;

      ctx.save();
      for (let l = 0; l < this.keyCount; l++) {
        const intensity = Math.max(this.lanePressIntensity[l], this.laneHitGlow[l] * 0.9);
        if (intensity <= 0.02) continue;

        const tl = topLeft + (m.topWidth * l) / this.keyCount;
        const tr = topLeft + (m.topWidth * (l + 1)) / this.keyCount;
        const bl = botLeft + (m.bottomWidth * l) / this.keyCount;
        const br = botLeft + (m.bottomWidth * (l + 1)) / this.keyCount;

        const g = ctx.createLinearGradient(0, m.judgeY, 0, m.topY);
        const isInner = l > 0 && l < this.keyCount - 1;
        const rgb = this.feverActive
          ? '255, 190, 60'
          : isInner
          ? '255, 70, 185'
          : '34, 230, 255';
        g.addColorStop(0, `rgba(${rgb}, ${0.48 * intensity})`);
        g.addColorStop(0.55, `rgba(${rgb}, ${0.18 * intensity})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(tl, m.topY);
        ctx.lineTo(tr, m.topY);
        ctx.lineTo(br, m.judgeY);
        ctx.lineTo(bl, m.judgeY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    _drawJudgmentBar(ctx, m) {
      const botLeft = m.centerX - m.bottomWidth * 0.5;
      const padH = Math.max(24, Math.min(34, m.laneBottomW * 0.34));
      const keyLabels = KEY_LABELS[this.keyCount];

      ctx.save();

      // 判定横光条
      ctx.strokeStyle = this.feverActive ? '#ffe066' : '#6ef3ff';
      ctx.lineWidth = 3.5;
      ctx.shadowColor = this.feverActive ? '#ff9900' : '#00d9ff';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(botLeft - 8, m.judgeY);
      ctx.lineTo(botLeft + m.bottomWidth + 8, m.judgeY);
      ctx.stroke();

      // 每个轨道的经典金属霓虹按键槽
      for (let l = 0; l < this.keyCount; l++) {
        const lx = botLeft + l * m.laneBottomW;
        const padX = lx + m.laneBottomW * 0.08;
        const padW = m.laneBottomW * 0.84;
        const padY = m.judgeY - padH * 0.5;
        const pressed = this.lanePressIntensity[l];
        const hit = this.laneHitGlow[l];

        ctx.shadowBlur = pressed > 0.1 ? 18 : 6;
        ctx.shadowColor = hit > 0.2 ? '#ffd43b' : '#22e6ff';

        const rGrad = ctx.createLinearGradient(0, padY, 0, padY + padH);
        if (pressed > 0.1 || hit > 0.1) {
          rGrad.addColorStop(0, 'rgba(180, 250, 255, 0.92)');
          rGrad.addColorStop(1, 'rgba(34, 180, 255, 0.72)');
        } else {
          rGrad.addColorStop(0, 'rgba(40, 82, 150, 0.55)');
          rGrad.addColorStop(1, 'rgba(12, 26, 62, 0.78)');
        }

        this._roundRect(ctx, padX, padY, padW, padH, 9);
        ctx.fillStyle = rGrad;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = pressed > 0.1 ? '#ffffff' : 'rgba(90, 220, 255, 0.72)';
        ctx.stroke();

        // 键盘提示字母（可在设置中关闭）
        if (this.settings.showKeyHints) {
          ctx.shadowBlur = 0;
          ctx.fillStyle = pressed > 0.2 ? '#03152a' : 'rgba(210, 240, 255, 0.78)';
          ctx.font = `800 ${Math.max(12, Math.min(16, m.laneBottomW * 0.2))}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(keyLabels[l], lx + m.laneBottomW * 0.5, m.judgeY + 1);
        }
      }

      ctx.restore();
    }

    _drawNotes(ctx, m, songTime) {
      const approach = SPEED_APPROACH[this.speed] || 0.94;
      const notes = this.chart.notes;

      // 收集可见音符
      const visibleLongs = [];
      const visibleHeads = [];
      const chordGroups = new Map();

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.state === 'done') continue;
        if (n.state === 'missed' && songTime - (n.endTime || n.time) > 0.22) continue;

        const dtStart = n.time - songTime;
        const dtEnd = (n.endTime || n.time) - songTime;

        if (dtStart > approach) break;
        if (dtEnd < -0.22) continue;

        if (n.type === 'hold' || n.type === 'snake') {
          visibleLongs.push(n);
        } else {
          visibleHeads.push(n);
          if (n.type === 'tap' && n.state === 'pending') {
            const key = Math.round(n.time * 1000);
            if (!chordGroups.has(key)) chordGroups.set(key, []);
            chordGroups.get(key).push(n);
          }
        }
      }

      // 1. 先画双押同步发光连接线（经典高级可读性辅助）
      ctx.save();
      for (const group of chordGroups.values()) {
        if (group.length < 2) continue;
        const dt = group[0].time - songTime;
        if (dt > approach || dt < -0.16) continue;
        const proj = this.projectTime(dt, m);
        const minL = Math.min(...group.map((g) => g.lane));
        const maxL = Math.max(...group.map((g) => g.lane));
        const x1 = proj.leftX + (minL + 0.5) * proj.laneW;
        const x2 = proj.leftX + (maxL + 0.5) * proj.laneW;
        ctx.strokeStyle = 'rgba(255, 240, 150, 0.72)';
        ctx.lineWidth = Math.max(2, 3.5 * proj.p);
        ctx.beginPath();
        ctx.moveTo(x1, proj.y);
        ctx.lineTo(x2, proj.y);
        ctx.stroke();
      }
      ctx.restore();

      // 2. 画长条与蛇形滑条主体
      for (let i = 0; i < visibleLongs.length; i++) {
        const n = visibleLongs[i];
        if (n.type === 'hold') {
          this._drawHoldNote(ctx, m, n, songTime, approach);
        } else {
          this._drawSnakeNote(ctx, m, n, songTime, approach);
        }
      }

      // 3. 画单键与方向箭头滑键（从远到近）
      for (let i = visibleHeads.length - 1; i >= 0; i--) {
        const n = visibleHeads[i];
        const dt = n.time - songTime;
        const proj = this.projectTime(dt, m);
        if (n.type === 'flick') {
          this._drawFlickNote(ctx, n, proj);
        } else {
          this._drawTapNote(ctx, n, proj);
        }
      }
    }

    _drawTapNote(ctx, n, proj) {
      const margin = proj.laneW * 0.08;
      const w = proj.laneW - margin * 2;
      const h = Math.max(8, (13 + proj.p * 17));
      const x = proj.leftX + n.lane * proj.laneW + margin;
      const y = proj.y - h * 0.5;

      const isInner = n.lane > 0 && n.lane < this.keyCount - 1;
      const alpha = n.state === 'missed' ? 0.35 : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = isInner ? '#ff3cac' : '#00dcff';
      ctx.shadowBlur = 10 + proj.p * 10;

      const g = ctx.createLinearGradient(x, y, x, y + h);
      if (isInner) {
        g.addColorStop(0, '#ffd1f2');
        g.addColorStop(0.35, '#ff48b8');
        g.addColorStop(1, '#9d14ff');
      } else {
        g.addColorStop(0, '#d8fbff');
        g.addColorStop(0.35, '#22e6ff');
        g.addColorStop(1, '#0066ff');
      }

      this._roundRect(ctx, x, y, w, h, Math.max(4, h * 0.35));
      ctx.fillStyle = g;
      ctx.fill();

      // 顶部高光晶体条（经典节奏大师质感）
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      this._roundRect(ctx, x + w * 0.1, y + h * 0.14, w * 0.8, Math.max(2, h * 0.24), 4);
      ctx.fill();
      ctx.restore();
    }

    _drawFlickNote(ctx, n, proj) {
      const margin = proj.laneW * 0.07;
      const w = proj.laneW - margin * 2;
      const h = Math.max(10, 15 + proj.p * 19);
      const x = proj.leftX + n.lane * proj.laneW + margin;
      const y = proj.y - h * 0.5;
      const cx = x + w * 0.5;
      const cy = proj.y;

      ctx.save();
      ctx.globalAlpha = n.state === 'missed' ? 0.35 : 1;
      ctx.shadowColor = '#00f5a0';
      ctx.shadowBlur = 14 + proj.p * 10;

      // 翠绿色滑键本体
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#c8ffea');
      g.addColorStop(0.4, '#00f5a0');
      g.addColorStop(1, '#009e68');

      this._roundRect(ctx, x, y, w, h, Math.max(5, h * 0.35));
      ctx.fillStyle = g;
      ctx.fill();

      // 醒目的经典方向箭头 (← 或 →) 悬浮于滑键上方与中央
      ctx.shadowBlur = 8;
      ctx.shadowColor = '#ffffff';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, 2.8 * (0.45 + proj.p * 0.65));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const dir = n.dir;
      const arrowSize = Math.max(5, h * 0.42);
      const pulseShift = Math.sin(performance.now() * 0.014) * 3 * proj.p * dir;

      // 绘制双层锐利箭头 >> 或 <<
      for (let k = -1; k <= 1; k += 2) {
        const ax = cx + k * arrowSize * 0.48 + pulseShift;
        ctx.beginPath();
        ctx.moveTo(ax - dir * arrowSize * 0.55, cy - arrowSize * 0.55);
        ctx.lineTo(ax + dir * arrowSize * 0.45, cy);
        ctx.lineTo(ax - dir * arrowSize * 0.55, cy + arrowSize * 0.55);
        ctx.stroke();
      }

      // 顶部悬浮指引大箭头，远距离就能一眼辨识滑动方向！
      const floatY = y - h * 0.55;
      ctx.strokeStyle = '#7affcf';
      ctx.beginPath();
      ctx.moveTo(cx - dir * arrowSize * 0.9, floatY);
      ctx.lineTo(cx + dir * arrowSize * 0.9, floatY);
      ctx.moveTo(cx + dir * arrowSize * 0.3, floatY - arrowSize * 0.45);
      ctx.lineTo(cx + dir * arrowSize * 0.9, floatY);
      ctx.lineTo(cx + dir * arrowSize * 0.3, floatY + arrowSize * 0.45);
      ctx.stroke();

      ctx.restore();
    }

    _drawHoldNote(ctx, m, n, songTime, approach) {
      const startT = n.state === 'holding' ? Math.max(songTime, n.time) : n.time;
      const endT = n.endTime;
      if (endT <= startT) return;

      const dtHead = Math.min(approach, startT - songTime);
      const dtTail = Math.min(approach, endT - songTime);
      if (dtTail < -0.15) return;

      const pHead = this.projectTime(dtHead, m);
      const pTail = this.projectTime(dtTail, m);

      const inset = 0.2;
      const hx1 = pHead.leftX + (n.lane + inset) * pHead.laneW;
      const hx2 = pHead.leftX + (n.lane + 1 - inset) * pHead.laneW;
      const tx1 = pTail.leftX + (n.lane + inset) * pTail.laneW;
      const tx2 = pTail.leftX + (n.lane + 1 - inset) * pTail.laneW;

      ctx.save();
      ctx.globalAlpha = n.state === 'missed' ? 0.3 : 1;

      // 长条主体发光柱
      const bodyGrad = ctx.createLinearGradient(0, pTail.y, 0, pHead.y);
      if (n.state === 'holding') {
        bodyGrad.addColorStop(0, 'rgba(255, 160, 245, 0.82)');
        bodyGrad.addColorStop(1, 'rgba(255, 240, 140, 0.95)');
      } else {
        bodyGrad.addColorStop(0, 'rgba(180, 70, 255, 0.55)');
        bodyGrad.addColorStop(1, 'rgba(255, 65, 185, 0.88)');
      }

      ctx.beginPath();
      ctx.moveTo(tx1, pTail.y);
      ctx.lineTo(tx2, pTail.y);
      ctx.lineTo(hx2, pHead.y);
      ctx.lineTo(hx1, pHead.y);
      ctx.closePath();
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // 中央亮丝核心
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = Math.max(2, 4 * pHead.p);
      ctx.beginPath();
      ctx.moveTo((tx1 + tx2) * 0.5, pTail.y);
      ctx.lineTo((hx1 + hx2) * 0.5, pHead.y);
      ctx.stroke();

      // 长条头部（待按或按住光球）
      if (n.state === 'holding') {
        const cx = (hx1 + hx2) * 0.5;
        ctx.shadowColor = '#ffd43b';
        ctx.shadowBlur = 22;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx, pHead.y, Math.max(8, pHead.laneW * 0.24), 0, Math.PI * 2);
        ctx.fill();
      } else {
        this._drawTapNote(ctx, n, pHead);
      }

      // 尾部收口光帽
      if (endT - songTime <= approach) {
        const capH = Math.max(5, 8 + pTail.p * 8);
        ctx.fillStyle = '#ffe6fa';
        this._roundRect(ctx, tx1, pTail.y - capH * 0.5, tx2 - tx1, capH, 4);
        ctx.fill();
      }

      ctx.restore();
    }

    _drawSnakeNote(ctx, m, n, songTime, approach) {
      const startT = n.state === 'holding' ? Math.max(songTime, n.time) : n.time;
      const endT = n.endTime;
      if (endT <= startT) return;

      const visStart = startT;
      const visEnd = Math.min(endT, songTime + approach);
      if (visEnd <= visStart) return;

      // 细分为光滑 3D 透视折线带（完美还原节奏大师蛇形滑条！）
      const slices = 22;
      const samples = [];
      for (let s = 0; s <= slices; s++) {
        const t = visStart + ((visEnd - visStart) * s) / slices;
        const lanePos = RM.getSnakeLaneAt(n, t);
        const proj = this.projectTime(t - songTime, m);
        const halfW = proj.laneW * 0.34;
        const cx = proj.leftX + (lanePos + 0.5) * proj.laneW;
        samples.push({ cx, y: proj.y, halfW, p: proj.p, lanePos });
      }

      ctx.save();
      ctx.globalAlpha = n.state === 'missed' ? 0.32 : 1;

      // 绘制丝带外发光轮廓
      ctx.beginPath();
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        if (i === 0) ctx.moveTo(s.cx - s.halfW, s.y);
        else ctx.lineTo(s.cx - s.halfW, s.y);
      }
      for (let i = samples.length - 1; i >= 0; i--) {
        const s = samples[i];
        ctx.lineTo(s.cx + s.halfW, s.y);
      }
      ctx.closePath();

      const head = samples[0];
      const tail = samples[samples.length - 1];
      const sg = ctx.createLinearGradient(0, tail.y, 0, head.y);
      if (n.state === 'holding') {
        sg.addColorStop(0, 'rgba(255, 196, 0, 0.85)');
        sg.addColorStop(1, 'rgba(255, 255, 180, 0.96)');
      } else {
        sg.addColorStop(0, 'rgba(255, 120, 0, 0.65)');
        sg.addColorStop(0.5, 'rgba(255, 200, 40, 0.88)');
        sg.addColorStop(1, 'rgba(255, 240, 120, 0.94)');
      }

      ctx.shadowColor = '#ffaa00';
      ctx.shadowBlur = 14;
      ctx.fillStyle = sg;
      ctx.fill();

      // 蛇形条双边缘霓虹描边
      ctx.strokeStyle = 'rgba(255, 252, 210, 0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 中轴引导虚线/亮芯（清晰引导手指滑行路径）
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = Math.max(2, 3.6 * head.p);
      ctx.beginPath();
      for (let i = 0; i < samples.length; i++) {
        if (i === 0) ctx.moveTo(samples[i].cx, samples[i].y);
        else ctx.lineTo(samples[i].cx, samples[i].y);
      }
      ctx.stroke();

      // 拐点发光钻石节点
      for (let k = 1; k < n.points.length; k++) {
        const pt = n.points[k];
        if (pt.t < visStart || pt.t > visEnd) continue;
        const proj = this.projectTime(pt.t - songTime, m);
        const px = proj.leftX + (pt.lane + 0.5) * proj.laneW;
        const r = Math.max(4, 7 * proj.p);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, proj.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 头部引导滑块 / 按住跟随光球
      const headR = Math.max(9, head.halfW * 0.95);
      ctx.shadowColor = '#ffe066';
      ctx.shadowBlur = n.state === 'holding' ? 24 : 14;
      ctx.fillStyle = n.state === 'holding' ? '#ffffff' : '#ffe259';
      ctx.beginPath();
      ctx.arc(head.cx, head.y, headR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff7b00';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.restore();
    }

    _drawVFX(ctx) {
      ctx.save();

      // 手指滑动发光尾迹
      for (let i = 0; i < this.touchTrails.length; i++) {
        const tr = this.touchTrails[i];
        ctx.globalAlpha = tr.life * 0.65;
        ctx.fillStyle = tr.color;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 12 * tr.life, 0, Math.PI * 2);
        ctx.fill();
      }

      // 命中冲击波圆环
      for (let i = 0; i < this.rings.length; i++) {
        const r = this.rings[i];
        ctx.globalAlpha = Math.max(0, r.alpha);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.ellipse(r.x, r.y, r.r, r.r * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 粒子火花
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    _drawCenterComboAndJudge(ctx, m) {
      ctx.save();
      const cx = m.centerX;

      // 经典节奏大师：屏幕中上方大号发光 COMBO
      if (this.combo >= 2) {
        const comboY = m.topY + (m.judgeY - m.topY) * 0.34;
        const popScale = 1 + this.comboPop * 0.24;

        ctx.save();
        ctx.translate(cx, comboY);
        ctx.scale(popScale, popScale);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const numFontSize = Math.min(68, Math.max(46, this.width * 0.08));
        ctx.font = `900 italic ${numFontSize}px "Segoe UI", sans-serif`;

        const cg = ctx.createLinearGradient(0, -numFontSize * 0.5, 0, numFontSize * 0.5);
        if (this.feverActive) {
          cg.addColorStop(0, '#fff7b0');
          cg.addColorStop(0.5, '#ffd43b');
          cg.addColorStop(1, '#ff4d94');
          ctx.shadowColor = 'rgba(255, 180, 40, 0.9)';
        } else {
          cg.addColorStop(0, '#ffffff');
          cg.addColorStop(0.6, '#7bf2ff');
          cg.addColorStop(1, '#2979ff');
          ctx.shadowColor = 'rgba(34, 230, 255, 0.85)';
        }

        ctx.shadowBlur = 22;
        ctx.fillStyle = cg;
        ctx.fillText(String(this.combo), 0, 0);

        ctx.shadowBlur = 10;
        ctx.font = '800 14px "Segoe UI", sans-serif';
        ctx.fillStyle = this.feverActive ? '#ffe066' : '#9eeeff';
        ctx.fillText(this.feverActive ? 'FEVER COMBO' : 'COMBO', 0, numFontSize * 0.55);
        ctx.restore();
      }

      // 经典判定字 (PERFECT / GREAT / MISS)
      if (this.judgeBanner) {
        const b = this.judgeBanner;
        const judgeY = m.topY + (m.judgeY - m.topY) * 0.56;
        const t = b.age;
        const scale = t < 0.09 ? 0.72 + (t / 0.09) * 0.42 : Math.max(1.0, 1.14 - (t - 0.09) * 0.9);
        const alpha = t > 0.36 ? Math.max(0, 1 - (t - 0.36) / 0.26) : 1;

        ctx.save();
        ctx.translate(cx, judgeY);
        ctx.scale(scale, scale);
        ctx.globalAlpha = alpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const fontSize = Math.min(40, Math.max(28, this.width * 0.05));
        ctx.font = `900 italic ${fontSize}px "Segoe UI", sans-serif`;

        if (b.type === 'perfect') {
          const pg = ctx.createLinearGradient(0, -20, 0, 20);
          pg.addColorStop(0, '#ffffff');
          pg.addColorStop(0.45, '#ffe066');
          pg.addColorStop(1, '#ff922b');
          ctx.fillStyle = pg;
          ctx.shadowColor = 'rgba(255, 212, 59, 0.95)';
        } else if (b.type === 'great') {
          const gg = ctx.createLinearGradient(0, -20, 0, 20);
          gg.addColorStop(0, '#e0fbff');
          gg.addColorStop(1, '#22e6ff');
          ctx.fillStyle = gg;
          ctx.shadowColor = 'rgba(34, 230, 255, 0.9)';
        } else {
          ctx.fillStyle = '#ff4d6d';
          ctx.shadowColor = 'rgba(255, 45, 85, 0.9)';
        }

        ctx.shadowBlur = 18;
        ctx.fillText(b.text, 0, 0);
        ctx.restore();
      }

      ctx.restore();
    }

    _roundRect(ctx, x, y, w, h, r) {
      const radius = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }
  }

  // 启动应用 & 暴露 Android 原生桥接钩子
  window.addEventListener('DOMContentLoaded', () => {
    RM.app = new RhythmMasterApp();
  });

  RM.handleAndroidBack = function () {
    return RM.app ? RM.app.handleAndroidBack() : false;
  };

  RM.onAndroidPause = function () {
    if (!RM.app) return;
    RM.app.audio.stopPreview();
    RM.app.el.btnPreviewSong.textContent = '♫ 试听';
    if (RM.app.state === 'playing') {
      RM.app.pauseGame();
    }
  };
})(window);
