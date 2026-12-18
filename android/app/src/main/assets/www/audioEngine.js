/**
 * Rhythm Master HTML5 - Web Audio Engine
 * 高精度音频时钟 + 多轨电音合成器 + 经典打击音效 + 本地音频节拍分析
 */
(function (global) {
  'use strict';

  const RM = (global.RM = global.RM || {});

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;
      this.compressor = null;
      this.analyser = null;
      this.freqData = new Uint8Array(64);
      this.noiseBuffer = null;

      this.musicVolume = 0.8;
      this.sfxVolume = 0.75;
      this.sfxEnabled = true;

      // 播放状态
      this.isPlaying = false;
      this.isPaused = false;
      this.songStartCtxTime = 0;
      this.pausedAtSongTime = 0;
      this.activeTrack = null; // built-in synth track or custom buffer
      this.activeEvents = [];
      this.nextEventIndex = 0;
      this.schedulerTimer = null;
      this.bufferSource = null;

      // 试听状态
      this.previewTimer = null;
      this.isPreviewing = false;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        this.ctx = new AudioCtx();

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.004;
        this.compressor.release.value = 0.12;

        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 128;
        this.analyser.smoothingTimeConstant = 0.78;
        this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.92;

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicVolume;

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.sfxEnabled ? this.sfxVolume : 0;

        this.musicGain.connect(this.compressor);
        this.sfxGain.connect(this.compressor);
        this.compressor.connect(this.analyser);
        this.analyser.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.noiseBuffer = this._createNoiseBuffer(1.0);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return this.ctx;
    }

    _createNoiseBuffer(seconds) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = this.ctx.createBuffer(1, len, rate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buf;
    }

    setVolumes(musicVol, sfxVol, sfxEnabled) {
      this.musicVolume = Math.max(0, Math.min(1, musicVol));
      this.sfxVolume = Math.max(0, Math.min(1, sfxVol));
      this.sfxEnabled = !!sfxEnabled;
      if (this.musicGain && this.ctx) {
        this.musicGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.02);
      }
      if (this.sfxGain && this.ctx) {
        this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? this.sfxVolume : 0, this.ctx.currentTime, 0.02);
      }
    }

    getSpectrum() {
      if (!this.analyser) return this.freqData;
      this.analyser.getByteFrequencyData(this.freqData);
      return this.freqData;
    }

    // ==================== 播放控制（支持内置合成曲与本地音频） ====================

    startSong(song, leadInSeconds = 2.0) {
      this.stopPreview();
      this.stopSong();
      const ctx = this.ensureContext();

      this.activeTrack = song;
      this.isPlaying = true;
      this.isPaused = false;
      this.songStartCtxTime = ctx.currentTime + leadInSeconds;
      this.pausedAtSongTime = -leadInSeconds;

      if (song.customAudioBuffer) {
        this._startCustomBuffer(song.customAudioBuffer, 0, leadInSeconds);
      } else {
        this.activeEvents = song.audioEvents || [];
        this.nextEventIndex = 0;
        this._startSynthScheduler();
      }
    }

    _startCustomBuffer(audioBuffer, offsetSeconds, delaySeconds) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(this.musicGain);
      const when = ctx.currentTime + Math.max(0, delaySeconds);
      src.start(when, Math.max(0, offsetSeconds));
      this.bufferSource = src;
    }

    _startSynthScheduler() {
      if (this.schedulerTimer) clearInterval(this.schedulerTimer);
      const lookahead = 0.14; // 140ms 前瞻调度，确保零卡顿抖动
      const tick = () => {
        if (!this.isPlaying || this.isPaused) return;
        const nowSongTime = this.getSongTime();
        while (
          this.nextEventIndex < this.activeEvents.length &&
          this.activeEvents[this.nextEventIndex].t <= nowSongTime + lookahead
        ) {
          const ev = this.activeEvents[this.nextEventIndex++];
          const ctxTime = this.songStartCtxTime + ev.t;
          if (ctxTime >= this.ctx.currentTime - 0.04) {
            this._triggerSynthEvent(ev, Math.max(this.ctx.currentTime, ctxTime));
          }
        }
      };
      tick();
      this.schedulerTimer = setInterval(tick, 22);
    }

    getSongTime() {
      if (!this.ctx) return 0;
      if (this.isPaused) return this.pausedAtSongTime;
      if (!this.isPlaying) return 0;
      return this.ctx.currentTime - this.songStartCtxTime;
    }

    pauseSong() {
      if (!this.isPlaying || this.isPaused) return;
      this.pausedAtSongTime = this.getSongTime();
      this.isPaused = true;
      if (this.schedulerTimer) {
        clearInterval(this.schedulerTimer);
        this.schedulerTimer = null;
      }
      if (this.bufferSource) {
        try {
          this.bufferSource.stop();
        } catch (e) {}
        this.bufferSource = null;
      }
    }

    resumeSong() {
      if (!this.isPlaying || !this.isPaused) return;
      const ctx = this.ensureContext();
      this.isPaused = false;
      this.songStartCtxTime = ctx.currentTime - this.pausedAtSongTime;

      if (this.activeTrack && this.activeTrack.customAudioBuffer) {
        if (this.pausedAtSongTime < 0) {
          this._startCustomBuffer(this.activeTrack.customAudioBuffer, 0, -this.pausedAtSongTime);
        } else {
          this._startCustomBuffer(this.activeTrack.customAudioBuffer, this.pausedAtSongTime, 0);
        }
      } else {
        // 跳过已播放过的事件
        this.nextEventIndex = 0;
        while (
          this.nextEventIndex < this.activeEvents.length &&
          this.activeEvents[this.nextEventIndex].t < this.pausedAtSongTime - 0.01
        ) {
          this.nextEventIndex++;
        }
        this._startSynthScheduler();
      }
    }

    stopSong() {
      this.isPlaying = false;
      this.isPaused = false;
      if (this.schedulerTimer) {
        clearInterval(this.schedulerTimer);
        this.schedulerTimer = null;
      }
      if (this.bufferSource) {
        try {
          this.bufferSource.stop();
        } catch (e) {}
        this.bufferSource = null;
      }
      this.activeTrack = null;
      this.activeEvents = [];
      this.nextEventIndex = 0;
    }

    // ==================== 选歌界面试听 ====================

    previewSong(song, seconds = 12) {
      this.stopPreview();
      const ctx = this.ensureContext();
      this.isPreviewing = true;

      if (song.customAudioBuffer) {
        const startOffset = Math.min(10, Math.max(0, song.duration * 0.2));
        const src = ctx.createBufferSource();
        src.buffer = song.customAudioBuffer;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(1.0, ctx.currentTime + 0.35);
        g.gain.setValueAtTime(1.0, ctx.currentTime + seconds - 1.0);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + seconds);
        src.connect(g);
        g.connect(this.musicGain);
        this.previewOrigin = ctx.currentTime - startOffset;
        src.start(ctx.currentTime, startOffset, seconds);
        this.bufferSource = src;
        this.previewTimer = setTimeout(() => this.stopPreview(), seconds * 1000);
        return;
      }

      // 使用前瞻调度器试听内置曲，随时停止/切歌瞬间静音不串音
      const events = song.audioEvents || [];
      const previewStart = Math.min(song.previewStart || 0, Math.max(0, song.duration - seconds));
      const previewEnd = previewStart + seconds;
      const baseCtx = ctx.currentTime + 0.05;
      this.previewOrigin = baseCtx - previewStart;
      let idx = 0;
      while (idx < events.length && events[idx].t < previewStart) idx++;

      const tickPreview = () => {
        if (!this.isPreviewing) return;
        const elapsed = ctx.currentTime - baseCtx;
        const curT = previewStart + elapsed;
        if (curT >= previewEnd) {
          this.stopPreview();
          return;
        }
        while (idx < events.length && events[idx].t <= curT + 0.12 && events[idx].t < previewEnd) {
          const ev = events[idx++];
          const when = baseCtx + (ev.t - previewStart);
          if (when >= ctx.currentTime - 0.02) {
            this._triggerSynthEvent(ev, Math.max(ctx.currentTime, when));
          }
        }
      };
      tickPreview();
      this.previewTimer = setInterval(tickPreview, 25);
    }

    stopPreview() {
      this.isPreviewing = false;
      if (this.previewTimer) {
        clearInterval(this.previewTimer);
        clearTimeout(this.previewTimer);
        this.previewTimer = null;
      }
      if (!this.isPlaying && this.bufferSource) {
        try {
          this.bufferSource.stop();
        } catch (e) {}
        this.bufferSource = null;
      }
    }

    // ==================== 乐器音色合成 ====================

    _triggerSynthEvent(ev, time) {
      switch (ev.inst) {
        case 'kick':
          this._playKick(time, ev.vel || 0.9);
          break;
        case 'snare':
          this._playSnare(time, ev.vel || 0.72);
          break;
        case 'hat':
          this._playHat(time, ev.vel || 0.32, ev.open);
          break;
        case 'bass':
          this._playBass(time, ev.midi, ev.dur || 0.22, ev.vel || 0.55);
          break;
        case 'chord':
          this._playChord(time, ev.midis, ev.dur || 0.75, ev.vel || 0.28);
          break;
        case 'lead':
          this._playLead(time, ev.midi, ev.dur || 0.26, ev.vel || 0.45, ev.timbre || 'piano');
          break;
        case 'arp':
          this._playArp(time, ev.midi, ev.dur || 0.16, ev.vel || 0.28);
          break;
      }
    }

    _playKick(time, vel) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(148, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.85 * vel, time + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.26);

      osc.connect(gain);
      gain.connect(this.musicGain);
      osc.start(time);
      osc.stop(time + 0.28);
    }

    _playSnare(time, vel) {
      const ctx = this.ctx;
      // Noise burst
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800;
      filter.Q.value = 0.8;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.42 * vel, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.musicGain);
      noise.start(time);
      noise.stop(time + 0.18);

      // Body tone
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, time);
      osc.frequency.exponentialRampToValueAtTime(110, time + 0.09);
      oGain.gain.setValueAtTime(0.32 * vel, time);
      oGain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
      osc.connect(oGain);
      oGain.connect(this.musicGain);
      osc.start(time);
      osc.stop(time + 0.12);
    }

    _playHat(time, vel, open) {
      const ctx = this.ctx;
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 7200;

      const gain = ctx.createGain();
      const dur = open ? 0.19 : 0.055;
      gain.gain.setValueAtTime(0.24 * vel, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      noise.start(time);
      noise.stop(time + dur + 0.02);
    }

    _playBass(time, midi, dur, vel) {
      const ctx = this.ctx;
      const freq = midiToFreq(midi);
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(720, time);
      filter.frequency.exponentialRampToValueAtTime(190, time + Math.min(dur, 0.25));
      filter.Q.value = 2.4;

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.45 * vel, time + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.04);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(time);
      osc.stop(time + dur + 0.06);
    }

    _playChord(time, midis, dur, vel) {
      const ctx = this.ctx;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2200, time);
      filter.frequency.exponentialRampToValueAtTime(950, time + dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime((0.26 * vel) / Math.max(1, midis.length * 0.55), time + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.08);

      filter.connect(gain);
      gain.connect(this.musicGain);

      for (let i = 0; i < midis.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(midiToFreq(midis[i]), time);
        osc.detune.value = (i - 1) * 5;
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 0.1);
      }
    }

    _playLead(time, midi, dur, vel, timbre) {
      const ctx = this.ctx;
      const freq = midiToFreq(midi);

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      if (timbre === 'supersaw') {
        osc1.type = 'sawtooth';
        osc2.type = 'sawtooth';
        osc1.detune.value = -9;
        osc2.detune.value = 9;
        filter.frequency.setValueAtTime(4200, time);
        filter.frequency.exponentialRampToValueAtTime(1400, time + dur);
      } else if (timbre === 'bell') {
        osc1.type = 'sine';
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(freq * 2, time);
        filter.frequency.setValueAtTime(5200, time);
      } else if (timbre === 'pluck') {
        osc1.type = 'square';
        osc2.type = 'triangle';
        filter.frequency.setValueAtTime(3800, time);
        filter.frequency.exponentialRampToValueAtTime(520, time + Math.min(dur, 0.14));
      } else if (timbre === 'flute') {
        osc1.type = 'sine';
        osc2.type = 'triangle';
        osc2.detune.value = -5;
        filter.frequency.setValueAtTime(1800, time);
      } else {
        // 明亮电钢琴音色
        osc1.type = 'triangle';
        osc2.type = 'sawtooth';
        osc2.detune.value = 4;
        filter.frequency.setValueAtTime(3400, time);
        filter.frequency.exponentialRampToValueAtTime(1100, time + Math.min(dur, 0.35));
      }

      osc1.frequency.setValueAtTime(freq, time);
      if (timbre !== 'bell') {
        osc2.frequency.setValueAtTime(freq, time);
      }
      filter.type = 'lowpass';

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.36 * vel, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.09);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);

      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + dur + 0.11);
      osc2.stop(time + dur + 0.11);
    }

    _playArp(time, midi, dur, vel) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'square';
      osc.frequency.setValueAtTime(midiToFreq(midi), time);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, time);
      filter.frequency.exponentialRampToValueAtTime(600, time + dur);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.22 * vel, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.03);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(time);
      osc.stop(time + dur + 0.04);
    }

    // ==================== 经典节奏大师打击音效 ====================

    playHitSfx(type, judge) {
      if (!this.sfxEnabled || !this.ctx) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;

      if (judge === 'miss') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(70, now + 0.09);
        g.gain.setValueAtTime(0.16, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.11);
        return;
      }

      if (type === 'flick') {
        // 经典箭头滑键清脆“咻叮”音效
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(760, now);
        osc.frequency.exponentialRampToValueAtTime(1880, now + 0.085);
        g.gain.setValueAtTime(0.28, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.12);
        return;
      }

      if (type === 'tick') {
        // 长条 / 蛇形滑条连击轻脆点
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1320, now);
        osc.frequency.exponentialRampToValueAtTime(1640, now + 0.03);
        g.gain.setValueAtTime(0.11, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.045);
        return;
      }

      // 默认单键/长条起点清脆鼓点 + 晶莹泛音
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = judge === 'perfect' ? 1180 : 880;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, now + 0.045);

      g.gain.setValueAtTime(judge === 'perfect' ? 0.24 : 0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.06);

      // 短促点击瞬态
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3400;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.14, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + 0.02);
    }

    playMetronomeClick(accent) {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(accent ? 1200 : 840, now);
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.07);
    }

    // ==================== 导入本地音频解析节拍 ====================

    async decodeAndAnalyzeFile(file) {
      const ctx = this.ensureContext();
      const arrayBuf = await file.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));

      const sr = audioBuffer.sampleRate;
      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;

      // 每 ~23ms 计算一帧 RMS 能量
      const hop = Math.floor(sr * 0.023);
      const frames = Math.floor(ch0.length / hop);
      const energies = new Float32Array(frames);

      for (let f = 0; f < frames; f++) {
        let sum = 0;
        const start = f * hop;
        for (let i = 0; i < hop; i++) {
          const s = ch1 ? 0.5 * (ch0[start + i] + ch1[start + i]) : ch0[start + i];
          sum += s * s;
        }
        energies[f] = Math.sqrt(sum / hop);
      }

      // 计算能量跃升（onset strength）与局部均值峰值
      const onsets = [];
      const win = 16;
      let lastPeakTime = -1;
      for (let f = win; f < frames - 2; f++) {
        let avg = 0;
        for (let k = f - win; k < f; k++) avg += energies[k];
        avg /= win;

        const curr = energies[f];
        const prev = energies[f - 1];
        const next = energies[f + 1];
        const diff = curr - prev;

        if (curr > avg * 1.28 && curr > 0.045 && curr >= prev && curr >= next && diff > 0.012) {
          const t = (f * hop) / sr;
          if (t > 0.6 && t < audioBuffer.duration - 1.0 && t - lastPeakTime >= 0.14) {
            onsets.push({ t, strength: Math.min(2.5, curr / Math.max(0.01, avg)) });
            lastPeakTime = t;
          }
        }
      }

      // 通过相邻峰值间隔直方图粗略估计 BPM (90~180)
      const bpmBuckets = new Float32Array(181);
      for (let i = 1; i < onsets.length; i++) {
        const dt = onsets[i].t - onsets[i - 1].t;
        if (dt <= 0.15 || dt > 1.2) continue;
        let bpm = 60 / dt;
        while (bpm < 90) bpm *= 2;
        while (bpm > 180) bpm /= 2;
        const idx = Math.round(bpm);
        if (idx >= 90 && idx <= 180) bpmBuckets[idx] += onsets[i].strength;
      }

      let bestBpm = 128;
      let bestVal = 0;
      for (let b = 92; b <= 178; b++) {
        const smooth = bpmBuckets[b - 1] * 0.5 + bpmBuckets[b] + bpmBuckets[b + 1] * 0.5;
        if (smooth > bestVal) {
          bestVal = smooth;
          bestBpm = b;
        }
      }

      return {
        audioBuffer,
        duration: audioBuffer.duration,
        bpm: bestBpm,
        onsets,
      };
    }
  }

  RM.AudioEngine = AudioEngine;
})(window);
