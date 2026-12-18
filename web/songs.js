/**
 * Rhythm Master HTML5 - Songs & Chart Engine
 * 原创/经典改编电音曲目 + 4K/5K/6K × 简单/一般/困难 精准对拍谱面生成器
 * 完整包含：单键 (tap)、长条 (hold)、箭头滑键 (flick)、蛇形滑条 (snake)
 */
(function (global) {
  'use strict';

  const RM = (global.RM = global.RM || {});

  // 确定性伪随机，保证同一首歌同一难度每次谱面完全一致（便于背谱冲 SSS！）
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  // ==================== 通用音乐合成构造器 ====================

  function buildSongEvents(config) {
    const {
      bpm,
      bars,
      chords,
      melodyPattern,
      climaxMelody,
      bassStyle,
      timbre,
      arpMode,
      drumStyle,
    } = config;

    const beat = 60 / bpm;
    const step = beat / 4; // 16分音符步长
    const audioEvents = [];
    const musicalCues = []; // 用于生成精准对拍谱面：{ t, midi, dur, accent, section, isPhraseEnd }

    const startOffset = 0.5; // 预留半秒起拍缓冲

    for (let bar = 0; bar < bars; bar++) {
      const barTime = startOffset + bar * 4 * beat;
      const cadence = bar === bars - 1 && config.cadence;
      const chord = cadence || chords[bar % chords.length];
      const section =
        bar < 4 ? 'intro' : bar < 12 ? 'verse' : bar < 24 ? 'chorus' : bar < 28 ? 'climax' : 'outro';

      // 1. 和弦垫音
      if (section !== 'intro' || bar >= 2) {
        audioEvents.push({
          t: barTime,
          inst: 'chord',
          midis: chord.notes,
          dur: beat * 3.6,
          vel: section === 'chorus' || section === 'climax' ? 0.34 : 0.24,
        });
      }

      // 2. 鼓组
      for (let s = 0; s < 16; s++) {
        const t = barTime + s * step;
        const isBeat = s % 4 === 0;
        const isOffbeat = s % 4 === 2;

        if (section === 'intro' && bar < 2) {
          if (isBeat) audioEvents.push({ t, inst: 'hat', vel: 0.22 });
          continue;
        }

        if (drumStyle === 'halfTime') {
          if (s === 0 || s === 10) audioEvents.push({ t, inst: 'kick', vel: 0.68 });
          if (s === 8) audioEvents.push({ t, inst: 'snare', vel: 0.48 });
          if (isOffbeat) audioEvents.push({ t, inst: 'hat', vel: 0.17 });
        } else if (drumStyle === 'fourOnFloor') {
          if (isBeat) audioEvents.push({ t, inst: 'kick', vel: section === 'climax' ? 1.0 : 0.88 });
          if (s === 4 || s === 12) audioEvents.push({ t, inst: 'snare', vel: 0.78 });
          if (isOffbeat) audioEvents.push({ t, inst: 'hat', vel: 0.35, open: s === 14 });
          else if (s % 2 === 1 && (section === 'chorus' || section === 'climax')) {
            audioEvents.push({ t, inst: 'hat', vel: 0.18 });
          }
        } else if (drumStyle === 'driving') {
          if (s === 0 || s === 4 || s === 8 || s === 12 || (section === 'climax' && s === 14)) {
            audioEvents.push({ t, inst: 'kick', vel: 0.94 });
          }
          if (s === 4 || s === 12 || (bar % 4 === 3 && (s === 14 || s === 15))) {
            audioEvents.push({ t, inst: 'snare', vel: 0.82 });
          }
          if (s % 2 === 0) audioEvents.push({ t, inst: 'hat', vel: 0.3, open: s === 6 || s === 14 });
        } else {
          // breakbeat / rock-edm
          if (s === 0 || s === 6 || s === 10 || (section === 'climax' && s === 12)) {
            audioEvents.push({ t, inst: 'kick', vel: 0.92 });
          }
          if (s === 4 || s === 12) audioEvents.push({ t, inst: 'snare', vel: 0.85 });
          if (s % 2 === 0) audioEvents.push({ t, inst: 'hat', vel: 0.28, open: s === 10 });
        }
      }

      // 3. 贝斯线
      const root = chord.bass;
      for (let s = 0; s < 16; s += 2) {
        if (section === 'intro' && bar < 2) break;
        const t = barTime + s * step;
        const octaveBoost = bassStyle === 'octave' && (s / 2) % 2 === 1 ? 12 : 0;
        if (bassStyle === 'sustain' && s % 8 !== 0) continue;
        if (bassStyle === 'pulse' && s % 4 === 0 && section !== 'climax') continue;
        audioEvents.push({
          t,
          inst: 'bass',
          midi: root + octaveBoost,
          dur: step * (bassStyle === 'sustain' ? 7 : 1.75),
          vel: section === 'chorus' || section === 'climax' ? 0.65 : 0.48,
        });
      }

      // 4. 琶音装饰音
      if (arpMode && (section === 'chorus' || section === 'climax' || (section === 'verse' && bar % 2 === 1))) {
        const arpNotes = chord.notes;
        for (let s = 0; s < 16; s += 2) {
          const t = barTime + s * step;
          const idx = (s / 2) % arpNotes.length;
          audioEvents.push({
            t,
            inst: 'arp',
            midi: arpNotes[idx] + 12,
            dur: step * 1.5,
            vel: section === 'climax' ? 0.34 : 0.24,
          });
        }
      }

      // 5. 主旋律 + 节奏锚点
      const patternSet =
        section === 'chorus' || section === 'climax' ? climaxMelody : melodyPattern;
      const barPattern = cadence
        ? [{ s: 0, m: cadence.lead, len: 12, acc: true }]
        : patternSet[bar % patternSet.length];

      for (let i = 0; i < barPattern.length; i++) {
        const note = barPattern[i];
        const t = barTime + note.s * step;
        const dur = (note.len || 2) * step;
        const midi = note.m;

        audioEvents.push({
          t,
          inst: 'lead',
          midi,
          dur: dur * 0.95,
          vel: note.acc ? 0.56 : 0.44,
          timbre: drumStyle !== 'halfTime' && section === 'climax' ? 'supersaw' : timbre,
        });

        musicalCues.push({
          t,
          midi,
          dur,
          beatLen: (note.len || 2) / 4,
          accent: !!note.acc || note.s === 0 || note.s === 8,
          section,
          bar,
          step: note.s,
          isPhraseEnd: i === barPattern.length - 1 && (note.len || 2) >= 4,
        });
      }
    }

    audioEvents.sort((a, b) => a.t - b.t);
    musicalCues.sort((a, b) => a.t - b.t);

    const duration = startOffset + bars * 4 * beat + 1.5;
    return { audioEvents, musicalCues, duration };
  }

  // ==================== 4 首内置曲目定义 ====================

  function createBuiltInSongs() {
    // 1. 卡农电音变奏 (D大调 经典卡农进行: D - A - Bm - F#m - G - D - G - A)
    const canonChords = [
      { bass: 38, notes: [62, 66, 69] }, // D
      { bass: 45, notes: [61, 64, 69] }, // A
      { bass: 47, notes: [62, 66, 71] }, // Bm
      { bass: 42, notes: [61, 66, 69] }, // F#m
      { bass: 43, notes: [62, 67, 71] }, // G
      { bass: 38, notes: [62, 66, 69] }, // D
      { bass: 43, notes: [62, 67, 71] }, // G
      { bass: 45, notes: [61, 64, 69] }, // A
    ];
    const canonVerse = [
      [{ s: 0, m: 78, len: 4, acc: 1 }, { s: 4, m: 76, len: 4 }, { s: 8, m: 74, len: 4 }, { s: 12, m: 73, len: 4 }],
      [{ s: 0, m: 73, len: 4, acc: 1 }, { s: 4, m: 76, len: 4 }, { s: 8, m: 81, len: 4 }, { s: 12, m: 76, len: 4 }],
      [{ s: 0, m: 74, len: 4, acc: 1 }, { s: 4, m: 71, len: 4 }, { s: 8, m: 74, len: 4 }, { s: 12, m: 78, len: 4 }],
      [{ s: 0, m: 73, len: 4, acc: 1 }, { s: 4, m: 69, len: 4 }, { s: 8, m: 73, len: 4 }, { s: 12, m: 76, len: 4 }],
      [{ s: 0, m: 71, len: 4, acc: 1 }, { s: 4, m: 74, len: 4 }, { s: 8, m: 79, len: 4 }, { s: 12, m: 78, len: 4 }],
      [{ s: 0, m: 74, len: 4, acc: 1 }, { s: 4, m: 78, len: 4 }, { s: 8, m: 81, len: 4 }, { s: 12, m: 78, len: 4 }],
      [{ s: 0, m: 79, len: 4, acc: 1 }, { s: 4, m: 78, len: 4 }, { s: 8, m: 74, len: 4 }, { s: 12, m: 71, len: 4 }],
      [{ s: 0, m: 73, len: 4, acc: 1 }, { s: 4, m: 76, len: 4 }, { s: 8, m: 81, len: 8, acc: 1 }],
    ];
    const canonChorus = [
      [{ s: 0, m: 78, len: 2, acc: 1 }, { s: 2, m: 74, len: 2 }, { s: 4, m: 78, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 78, len: 2 }, { s: 10, m: 76, len: 2 }, { s: 12, m: 74, len: 4, acc: 1 }],
      [{ s: 0, m: 76, len: 2, acc: 1 }, { s: 2, m: 73, len: 2 }, { s: 4, m: 76, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 79, len: 2 }, { s: 10, m: 76, len: 2 }, { s: 12, m: 73, len: 4 }],
      [{ s: 0, m: 74, len: 2, acc: 1 }, { s: 2, m: 71, len: 2 }, { s: 4, m: 74, len: 2 }, { s: 6, m: 78, len: 2 }, { s: 8, m: 83, len: 4, acc: 1 }, { s: 12, m: 78, len: 4 }],
      [{ s: 0, m: 81, len: 2, acc: 1 }, { s: 2, m: 78, len: 2 }, { s: 4, m: 73, len: 2 }, { s: 6, m: 76, len: 2 }, { s: 8, m: 78, len: 4 }, { s: 12, m: 73, len: 4 }],
      [{ s: 0, m: 79, len: 2, acc: 1 }, { s: 2, m: 78, len: 2 }, { s: 4, m: 74, len: 2 }, { s: 6, m: 79, len: 2 }, { s: 8, m: 83, len: 2, acc: 1 }, { s: 10, m: 81, len: 2 }, { s: 12, m: 79, len: 4 }],
      [{ s: 0, m: 78, len: 2, acc: 1 }, { s: 2, m: 74, len: 2 }, { s: 4, m: 78, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 86, len: 4, acc: 1 }, { s: 12, m: 81, len: 4 }],
      [{ s: 0, m: 83, len: 2, acc: 1 }, { s: 2, m: 79, len: 2 }, { s: 4, m: 83, len: 2 }, { s: 6, m: 86, len: 2 }, { s: 8, m: 83, len: 2 }, { s: 10, m: 81, len: 2 }, { s: 12, m: 79, len: 4 }],
      [{ s: 0, m: 81, len: 2, acc: 1 }, { s: 2, m: 76, len: 2 }, { s: 4, m: 81, len: 2 }, { s: 6, m: 85, len: 2 }, { s: 8, m: 86, len: 8, acc: 1 }],
    ];
    const canonBuilt = buildSongEvents({
      bpm: 128,
      bars: 28,
      chords: canonChords,
      melodyPattern: canonVerse,
      climaxMelody: canonChorus,
      bassStyle: 'octave',
      timbre: 'piano',
      arpMode: true,
      drumStyle: 'fourOnFloor',
    });

    // 2. 星光幻梦 (C大调 活力日系街机流行 142 BPM: F - G - Em - Am)
    const starChords = [
      { bass: 41, notes: [65, 69, 72] }, // F
      { bass: 43, notes: [67, 71, 74] }, // G
      { bass: 40, notes: [64, 67, 71] }, // Em
      { bass: 45, notes: [64, 69, 72] }, // Am
    ];
    const starVerse = [
      [{ s: 0, m: 72, len: 3, acc: 1 }, { s: 3, m: 74, len: 3 }, { s: 6, m: 76, len: 2 }, { s: 8, m: 79, len: 4, acc: 1 }, { s: 12, m: 76, len: 4 }],
      [{ s: 0, m: 74, len: 2, acc: 1 }, { s: 2, m: 76, len: 2 }, { s: 4, m: 79, len: 4 }, { s: 8, m: 83, len: 4, acc: 1 }, { s: 12, m: 79, len: 4 }],
      [{ s: 0, m: 76, len: 3, acc: 1 }, { s: 3, m: 79, len: 3 }, { s: 6, m: 83, len: 2 }, { s: 8, m: 81, len: 4 }, { s: 12, m: 79, len: 4 }],
      [{ s: 0, m: 76, len: 4, acc: 1 }, { s: 4, m: 72, len: 4 }, { s: 8, m: 74, len: 8, acc: 1 }],
    ];
    const starChorus = [
      [{ s: 0, m: 81, len: 2, acc: 1 }, { s: 2, m: 79, len: 2 }, { s: 4, m: 76, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 84, len: 4, acc: 1 }, { s: 12, m: 81, len: 2 }, { s: 14, m: 79, len: 2 }],
      [{ s: 0, m: 83, len: 2, acc: 1 }, { s: 2, m: 79, len: 2 }, { s: 4, m: 74, len: 2 }, { s: 6, m: 79, len: 2 }, { s: 8, m: 86, len: 4, acc: 1 }, { s: 12, m: 83, len: 4 }],
      [{ s: 0, m: 83, len: 2, acc: 1 }, { s: 2, m: 81, len: 2 }, { s: 4, m: 79, len: 2 }, { s: 6, m: 76, len: 2 }, { s: 8, m: 79, len: 2, acc: 1 }, { s: 10, m: 83, len: 2 }, { s: 12, m: 88, len: 4, acc: 1 }],
      [{ s: 0, m: 84, len: 2, acc: 1 }, { s: 2, m: 81, len: 2 }, { s: 4, m: 76, len: 2 }, { s: 6, m: 79, len: 2 }, { s: 8, m: 81, len: 8, acc: 1 }],
    ];
    const starBuilt = buildSongEvents({
      bpm: 142,
      bars: 28,
      chords: starChords,
      melodyPattern: starVerse,
      climaxMelody: starChorus,
      bassStyle: 'pulse',
      timbre: 'bell',
      arpMode: true,
      drumStyle: 'driving',
    });

    // 3. 月光奏鸣曲·疾风 (C#小调 古典电音摇滚 150 BPM，致敬节奏大师古典电音神曲)
    const moonChords = [
      { bass: 37, notes: [61, 64, 68] }, // C#m
      { bass: 35, notes: [59, 64, 68] }, // B/E
      { bass: 33, notes: [61, 64, 69] }, // A
      { bass: 32, notes: [60, 63, 68] }, // G#
    ];
    const moonVerse = [
      [{ s: 0, m: 68, len: 2, acc: 1 }, { s: 2, m: 73, len: 2 }, { s: 4, m: 76, len: 2 }, { s: 6, m: 73, len: 2 }, { s: 8, m: 68, len: 2, acc: 1 }, { s: 10, m: 73, len: 2 }, { s: 12, m: 76, len: 4 }],
      [{ s: 0, m: 71, len: 2, acc: 1 }, { s: 2, m: 76, len: 2 }, { s: 4, m: 80, len: 2 }, { s: 6, m: 76, len: 2 }, { s: 8, m: 71, len: 2, acc: 1 }, { s: 10, m: 76, len: 2 }, { s: 12, m: 80, len: 4 }],
      [{ s: 0, m: 69, len: 2, acc: 1 }, { s: 2, m: 73, len: 2 }, { s: 4, m: 76, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 80, len: 4, acc: 1 }, { s: 12, m: 76, len: 4 }],
      [{ s: 0, m: 75, len: 2, acc: 1 }, { s: 2, m: 72, len: 2 }, { s: 4, m: 75, len: 2 }, { s: 6, m: 80, len: 2 }, { s: 8, m: 80, len: 8, acc: 1 }],
    ];
    const moonChorus = [
      [{ s: 0, m: 80, len: 2, acc: 1 }, { s: 2, m: 76, len: 1 }, { s: 3, m: 73, len: 1 }, { s: 4, m: 80, len: 2 }, { s: 6, m: 85, len: 2, acc: 1 }, { s: 8, m: 83, len: 2 }, { s: 10, m: 80, len: 2 }, { s: 12, m: 76, len: 2 }, { s: 14, m: 80, len: 2 }],
      [{ s: 0, m: 83, len: 2, acc: 1 }, { s: 2, m: 80, len: 1 }, { s: 3, m: 76, len: 1 }, { s: 4, m: 83, len: 2 }, { s: 6, m: 87, len: 2, acc: 1 }, { s: 8, m: 88, len: 4, acc: 1 }, { s: 12, m: 83, len: 4 }],
      [{ s: 0, m: 85, len: 2, acc: 1 }, { s: 2, m: 81, len: 2 }, { s: 4, m: 76, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 85, len: 2, acc: 1 }, { s: 10, m: 83, len: 2 }, { s: 12, m: 81, len: 2 }, { s: 14, m: 80, len: 2 }],
      [{ s: 0, m: 80, len: 2, acc: 1 }, { s: 2, m: 75, len: 2 }, { s: 4, m: 80, len: 2 }, { s: 6, m: 84, len: 2 }, { s: 8, m: 87, len: 4, acc: 1 }, { s: 12, m: 85, len: 4 }],
    ];
    const moonBuilt = buildSongEvents({
      bpm: 150,
      bars: 28,
      chords: moonChords,
      melodyPattern: moonVerse,
      climaxMelody: moonChorus,
      bassStyle: 'octave',
      timbre: 'piano',
      arpMode: true,
      drumStyle: 'breakbeat',
    });

    // 4. 极速霓虹 Overdrive (A小调 高速硬核电音 165 BPM，魔王曲体验)
    const neonChords = [
      { bass: 45, notes: [69, 72, 76] }, // Am
      { bass: 41, notes: [65, 69, 72] }, // F
      { bass: 43, notes: [67, 71, 74] }, // G
      { bass: 40, notes: [64, 68, 71] }, // E
    ];
    const neonVerse = [
      [{ s: 0, m: 81, len: 2, acc: 1 }, { s: 2, m: 76, len: 2 }, { s: 4, m: 79, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 84, len: 2, acc: 1 }, { s: 10, m: 81, len: 2 }, { s: 12, m: 79, len: 2 }, { s: 14, m: 76, len: 2 }],
      [{ s: 0, m: 77, len: 2, acc: 1 }, { s: 2, m: 81, len: 2 }, { s: 4, m: 84, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 86, len: 4, acc: 1 }, { s: 12, m: 84, len: 4 }],
      [{ s: 0, m: 79, len: 2, acc: 1 }, { s: 2, m: 83, len: 2 }, { s: 4, m: 86, len: 2 }, { s: 6, m: 83, len: 2 }, { s: 8, m: 88, len: 2, acc: 1 }, { s: 10, m: 86, len: 2 }, { s: 12, m: 83, len: 4 }],
      [{ s: 0, m: 83, len: 2, acc: 1 }, { s: 2, m: 80, len: 2 }, { s: 4, m: 76, len: 2 }, { s: 6, m: 80, len: 2 }, { s: 8, m: 83, len: 4, acc: 1 }, { s: 12, m: 88, len: 4 }],
    ];
    const neonChorus = [
      [{ s: 0, m: 81, len: 2, acc: 1 }, { s: 2, m: 84, len: 1 }, { s: 3, m: 88, len: 1 }, { s: 4, m: 84, len: 2 }, { s: 6, m: 81, len: 2 }, { s: 8, m: 88, len: 2, acc: 1 }, { s: 10, m: 86, len: 1 }, { s: 11, m: 84, len: 1 }, { s: 12, m: 81, len: 2 }, { s: 14, m: 79, len: 2 }],
      [{ s: 0, m: 81, len: 2, acc: 1 }, { s: 2, m: 86, len: 2 }, { s: 4, m: 89, len: 2, acc: 1 }, { s: 6, m: 86, len: 2 }, { s: 8, m: 84, len: 2 }, { s: 10, m: 81, len: 2 }, { s: 12, m: 84, len: 4, acc: 1 }],
      [{ s: 0, m: 83, len: 2, acc: 1 }, { s: 2, m: 86, len: 1 }, { s: 3, m: 91, len: 1 }, { s: 4, m: 86, len: 2 }, { s: 6, m: 83, len: 2 }, { s: 8, m: 91, len: 2, acc: 1 }, { s: 10, m: 88, len: 2 }, { s: 12, m: 86, len: 2 }, { s: 14, m: 83, len: 2 }],
      [{ s: 0, m: 88, len: 2, acc: 1 }, { s: 2, m: 83, len: 1 }, { s: 3, m: 80, len: 1 }, { s: 4, m: 83, len: 2 }, { s: 6, m: 88, len: 2, acc: 1 }, { s: 8, m: 92, len: 4, acc: 1 }, { s: 12, m: 93, len: 4, acc: 1 }],
    ];
    const neonBuilt = buildSongEvents({
      bpm: 165,
      bars: 32,
      chords: neonChords,
      melodyPattern: neonVerse,
      climaxMelody: neonChorus,
      bassStyle: 'octave',
      timbre: 'supersaw',
      arpMode: true,
      drumStyle: 'driving',
    });

    return [
      {
        id: 'canon-electro',
        title: '卡农电音变奏',
        subtitle: 'Canon Electro Remix · 经典节奏入门神曲',
        bpm: 128,
        duration: canonBuilt.duration,
        previewStart: 12,
        glyph: '🎹',
        gradient: 'linear-gradient(135deg, #00d2ff, #3a7bd5)',
        stars: { easy: 3, normal: 5, hard: 8 },
        seed: 1024,
        audioEvents: canonBuilt.audioEvents,
        musicalCues: canonBuilt.musicalCues,
      },
      {
        id: 'starlight-fantasy',
        title: '星光幻梦',
        subtitle: 'Starlight Fantasy · 霓虹跃动滑键主打',
        bpm: 142,
        duration: starBuilt.duration,
        previewStart: 10,
        glyph: '✦',
        gradient: 'linear-gradient(135deg, #ff3cac, #784ba0)',
        stars: { easy: 4, normal: 6, hard: 8 },
        seed: 2048,
        audioEvents: starBuilt.audioEvents,
        musicalCues: starBuilt.musicalCues,
      },
      {
        id: 'moonlight-storm',
        title: '月光奏鸣曲·疾风',
        subtitle: 'Moonlight Storm · 古典钢琴电音狂想',
        bpm: 150,
        duration: moonBuilt.duration,
        previewStart: 10,
        glyph: '🌙',
        gradient: 'linear-gradient(135deg, #6a11cb, #2575fc)',
        stars: { easy: 4, normal: 7, hard: 9 },
        seed: 3072,
        audioEvents: moonBuilt.audioEvents,
        musicalCues: moonBuilt.musicalCues,
      },
      {
        id: 'neon-overdrive',
        title: '极速霓虹 Overdrive',
        subtitle: 'Neon Overdrive · 165BPM 高能魔王挑战',
        bpm: 165,
        duration: neonBuilt.duration,
        previewStart: 10,
        glyph: '⚡',
        gradient: 'linear-gradient(135deg, #ff7b00, #ff006a)',
        stars: { easy: 5, normal: 8, hard: 10 },
        seed: 4096,
        audioEvents: neonBuilt.audioEvents,
        musicalCues: neonBuilt.musicalCues,
      },
    ];
  }

  // 三组新曲。每小节八格，1~9 为调内音级，a、b 为高音 3、4，- 为延音，. 为休止。
  // 曲目标识、标题、速度、主音 MIDI、调式、和弦级数、主歌、副歌。
  const tracks = [
    ['lagoon', '浅海来信', 82, 65, 'major', '1645',
      '3-5-68-- 6-53-21- 4-6-54-- 2--3-5--', '8-985-3- 6-8532-- 4-6-89a- 9-75-2--'],
    ['glass', '玻璃风铃', 88, 67, 'major', '4156',
      '6--54-3- 5-321--- 2-57-52- 3--21---', '4-68-6a- 8-53-58- 75-29-7- 68-53---'],
    ['lantern', '灯下独白', 92, 69, 'minor', '1671',
      '3-21-3-- 4--36--- 2-42-75- 53-21---', '5-85-39- 8-6-4-3- 7--92-4- 32-15---'],
    ['saturn', '土星慢车', 96, 64, 'minor', '3415',
      '5--7-5-- 6-4-3-2- 1--3-58- 7-5-2---', 'a--9875- 6-8-4-64 5--83-5- 2-5-79--'],
    ['tea', '茉莉气泡', 100, 66, 'major', '2511',
      '2-46-4-- 5--2-32- 3-58-65- 3---2-1-', '6-46-89- 75-2-57- 8a-9-85- 3-2-1---'],
    ['postcard', '夏日明信片', 104, 65, 'major', '1564',
      '13-5-32- 2--5-7-- 68-5-3-- 4-6-54--', '58-8-9a- 9--7-5-2 36-8-a8- 6-5-4---'],
    ['snow', '初雪回声', 108, 67, 'minor', '6415',
      '6-8-65-3 4-64-32- 3-5-38-- 2--579--', '8-6-a-98 6-4-868- 53-1-35- 7-2-5---'],
    ['ferry', '月亮渡口', 112, 63, 'major', '4536',
      '4-6-8--6 5-7-9--5 35-7-53- 6-3-2---', '68-a-8b- 97-5-79- a7-5-a97 86-3-6--'],

    ['candy', '跳跳糖', 116, 65, 'major', '1465',
      '3-3-5.65 4-68-6-- 3-3-6.85 72-5-2--', '8.8-53-5 6.8-a86- 3.6-89a- 95-7-5--'],
    ['metro', '末班地铁', 119, 68, 'minor', '1765',
      '1-35-8-5 4-2-7.42 3-68-6-4 5-2-5---', '8-35.58- 7-24.97- 6-46.86- 5.7-952-'],
    ['soda', '橘子汽水', 121, 67, 'major', '4516',
      '6.45-68- 7.52-57- 8.35-32- 3-6-8---', '4-68a-68 9-75-2-5 8-539-85 6-3-1---'],
    ['radio', '午夜电台', 124, 66, 'minor', '4167',
      '4--6-86- 5-3.15-- 6--8-a8- 7-4.27--', '864-6-4- 853-5-3- a86-8-6- 9-7-4-2-'],
    ['sunset', '落日公路', 126, 64, 'major', '1354',
      '5-13-5-6 7-35-7-8 9-75-42- 6-54-6--', '8a-5-35- 7a-5-37- 95-7-2-5 46-8-64-'],
    ['prism', '棱镜派对', 130, 69, 'minor', '1367',
      '15-3-1.3 37-5-3.5 48-6-4.6 7-42-7--', '5-3-8589 7-5-9757 6-4-8686 7-9-4---'],
    ['pixel', '像素心跳', 134, 65, 'major', '6251',
      '6.6-38-6 42-6-4-2 5.5-27-5 31-5-3--', '368-6863 246-4642 257-9752 358-3---'],
    ['orbit', '环形舞池', 138, 67, 'minor', '1673',
      '3-51-3-5 6.48-64- 7-42-7-9 5.37-53-', '858-3.58 a86-4.68 979-4.79 a75-3---'],

    ['jet', '逆风起飞', 143, 64, 'minor', '1647',
      '135-53-1 468-86-4 468-64-6 724-75--', '858a9853 686a8654 468b8648 975-7-9-'],
    ['comet', '彗星尾迹', 146, 66, 'major', '4536',
      '4864-68- 5975-79- 3753-57- 6386-3--', 'a-86b-86 9-759-75 a-75a-75 8685-3--'],
    ['vector', '矢量穿梭', 149, 67, 'minor', '1514',
      '1-535-31 2-757-52 3-858-53 4-686-4-', '13585358 25797579 1358a853 46-86-4-'],
    ['tide', '潮汐引擎', 152, 65, 'minor', '6175',
      '6-48-648 5-38-538 7-49-749 5-27-5--', 'a86-4868 853-1353 974-2797 752-5-7-'],
    ['flare', '红莲焰火', 156, 69, 'minor', '1437',
      '53-15-35 64-26-46 75-37-57 97-49-7-', '8-535853 6-424864 7-535975 9-747-2-'],
    ['pulse', '脉冲矩阵', 162, 64, 'major', '6451',
      '36368-63 46468-64 57579-75 53538-5-', 'a8686863 b8686864 97575752 85353-1-'],
    ['warp', '光速折返', 171, 66, 'minor', '1764',
      '15-815-8 27-927-9 36-836-8 46-84-6-', '85135853 97247974 86346864 8646-4--'],
    ['zenith', '天顶风暴', 180, 67, 'minor', '1345',
      '1358-531 3579-753 4689-864 5797-52-', '8a859853 79a79573 68b68642 57975-2-'],
  ];

  const collections = [
    { name: '舒缓', color: '#00bcae', shade: '#2351ad', drum: 'halfTime', bass: 'sustain' },
    { name: '律动', color: '#ff6597', shade: '#8130da', drum: 'fourOnFloor', bass: 'pulse' },
    { name: '疾速', color: '#ff9c42', shade: '#d92059', drum: 'driving', bass: 'octave' },
  ];

  function arrangeTrack([id, title, bpm, root, mode, changes, verse, chorus], index) {
    const band = Math.floor(index / 8);
    const style = collections[band];
    const scale = mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
    const pitch = degree => root + scale[(degree - 1) % 7] + 12 * Math.floor((degree - 1) / 7);
    const chords = Array.from(changes, digit => {
      const d = Number(digit);
      return { bass: pitch(d) - 24, notes: [d, d + 2, d + 4].map(n => pitch(n) - 12) };
    });
    function phrase(score) {
      return score.split(' ').map(bar => {
        const notes = [];
        for (let i = 0; i < bar.length; i++) {
          if (bar[i] === '-') notes[notes.length - 1].len += 2;
          else if (bar[i] !== '.') {
            notes.push({ s: i * 2, m: pitch(parseInt(bar[i], 12)), len: 2, acc: i % 4 === 0 });
          }
        }
        return notes;
      });
    }
    const melodyPattern = phrase(verse);
    const climaxMelody = phrase(chorus);
    const timbre = ['bell', 'piano', 'pluck', 'flute'][index % 4];
    const level = 3 + 2 * band + (index % 8 >= 4 ? 1 : 0);
    // 最后四小节回到主歌，末小节落回主和弦。
    const built = buildSongEvents({
      bpm, bars: 32, chords, melodyPattern, climaxMelody,
      bassStyle: style.bass, timbre, arpMode: band > 0 || index % 2 === 1,
      drumStyle: band && index % 3 === 1 ? 'breakbeat' : style.drum,
      cadence: { bass: root - 24, notes: [1, 3, 5].map(n => pitch(n) - 12), lead: pitch(8) },
    });
    return {
      ...built, id, title, bpm, collection: style.name, previewStart: 0.5 + 48 * 60 / bpm,
      subtitle: style.name + ' · ' + { bell: '水晶钟琴', piano: '电钢琴', pluck: '弹拨合成器', flute: '电子长笛' }[timbre],
      glyph: ['✧', '◈', '❖', '✦', '✿', '◐', '❄', '♫'][index % 8],
      gradient: `linear-gradient(${105 + index % 8 * 20}deg, ${style.color}, ${style.shade})`,
      stars: { easy: level - 2, normal: level, hard: level + 2 },
      seed: 5000 + index * 117,
    };
  }

  // 从本地音频解析结果构造曲目
  function createCustomSong(fileName, analysis) {
    const cleanTitle = fileName.replace(/\.[^/.]+$/, '');
    const beat = 60 / analysis.bpm;
    const cues = analysis.onsets.map((o, i) => ({
      t: o.t,
      midi: 68 + ((i * 3) % 16),
      dur: beat * (o.strength > 1.75 ? 1.0 : 0.45),
      beatLen: o.strength > 1.75 ? 1.0 : 0.5,
      accent: o.strength > 1.45,
      section: o.t > analysis.duration * 0.25 && o.t < analysis.duration * 0.85 ? 'chorus' : 'verse',
      bar: Math.floor(o.t / (beat * 4)),
      step: Math.round((o.t / (beat / 4)) % 16),
      isPhraseEnd: o.strength > 1.85,
    }));

    return {
      id: 'custom-' + Date.now(),
      title: cleanTitle,
      subtitle: `本地导入音频 · 自动识别 ${analysis.bpm} BPM`,
      bpm: analysis.bpm,
      duration: analysis.duration,
      previewStart: Math.min(12, analysis.duration * 0.2),
      glyph: '💿',
      gradient: 'linear-gradient(135deg, #00f5a0, #00a8ff)',
      stars: { easy: 4, normal: 6, hard: 9 },
      seed: Math.floor(analysis.duration * 100) + analysis.bpm,
      customAudioBuffer: analysis.audioBuffer,
      musicalCues: cues,
      isCustom: true,
    };
  }

  // ==================== 经典节奏大师谱面生成器 ====================
  // 根据键数 (4/5/6) 与难度 (easy/normal/hard) 生成兼具手感和观赏性的四种音符

  function buildChart(song, keyCount, difficulty) {
    const rng = mulberry32(song.seed + keyCount * 97 + (difficulty === 'easy' ? 11 : difficulty === 'normal' ? 29 : 53));
    const beat = 60 / song.bpm;
    const cues = song.musicalCues || [];

    const cfg = {
      easy: {
        minGap: beat * 0.72,
        chordProb: 0.08,
        flickProb: 0.14,
        snakeProb: 0.24,
        holdProb: 0.24,
      },
      normal: {
        minGap: beat * 0.42,
        chordProb: 0.18,
        flickProb: 0.19,
        snakeProb: 0.28,
        holdProb: 0.24,
      },
      hard: {
        minGap: beat * 0.2,
        chordProb: 0.3,
        flickProb: 0.24,
        snakeProb: 0.3,
        holdProb: 0.22,
      },
    }[difficulty];

    const notes = [];
    const laneBusyUntil = new Array(keyCount).fill(-1);
    let nextId = 1;
    let lastNoteTime = -1;
    let lastLane = Math.floor(keyCount / 2);

    function midiToLane(midi) {
      // 把音高自然映射到轨道，形成“音高走位”手感
      const normalized = (midi - 68) / 22;
      const clamped = Math.max(0, Math.min(0.999, normalized));
      return Math.floor(clamped * keyCount);
    }

    function pickFreeLane(preferred, t, avoidLane = -1) {
      if (preferred !== avoidLane && laneBusyUntil[preferred] <= t) return preferred;
      // 向附近轨道寻找空闲轨道
      for (let d = 1; d < keyCount; d++) {
        const right = preferred + d;
        const left = preferred - d;
        if (right < keyCount && right !== avoidLane && laneBusyUntil[right] <= t) return right;
        if (left >= 0 && left !== avoidLane && laneBusyUntil[left] <= t) return left;
      }
      return -1;
    }

    function generateTickTimes(startT, endT) {
      const ticks = [];
      const interval = Math.max(0.13, beat * 0.5);
      for (let tt = startT + interval; tt < endT - 0.04; tt += interval) {
        ticks.push(tt);
      }
      return ticks;
    }

    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      const t = cue.t;
      if (t < 0.45 || t > song.duration - 1.0) continue;

      // 简单/一般过滤掉过密的十六分音符
      if (t - lastNoteTime < cfg.minGap - 0.005) {
        continue;
      }

      let preferred = midiToLane(cue.midi);
      // 避免无聊地连续死按同一轨
      if (preferred === lastLane && rng() < 0.55) {
        preferred = (preferred + (rng() < 0.5 ? 1 : -1) + keyCount) % keyCount;
      }

      const lane = pickFreeLane(preferred, t);
      if (lane === -1) continue;

      const nextCueTime = i + 1 < cues.length ? cues[i + 1].t : song.duration - 1.0;
      const availableSpan = nextCueTime - t;

      // 1. 蛇形滑条 (Snake Slide) —— 节奏大师最经典招牌！
      const canSnake =
        (cue.isPhraseEnd || cue.beatLen >= 0.9 || availableSpan >= beat * 0.95) &&
        availableSpan >= beat * 0.85 &&
        rng() < cfg.snakeProb;

      if (canSnake) {
        const snakeDur = Math.min(Math.max(beat * 0.95, Math.min(cue.dur, beat * 2.0)), availableSpan - 0.08);
        if (snakeDur >= beat * 0.78) {
          const segments = difficulty === 'hard' && snakeDur >= beat * 1.45 ? 3 : 2;
          const pts = [{ t, lane }];
          let curLane = lane;
          let dir = curLane === 0 ? 1 : curLane === keyCount - 1 ? -1 : rng() < 0.5 ? 1 : -1;

          for (let seg = 1; seg <= segments; seg++) {
            const nextL = curLane + dir;
            if (nextL < 0 || nextL >= keyCount) {
              dir = -dir;
            }
            curLane = Math.max(0, Math.min(keyCount - 1, curLane + dir));
            pts.push({ t: t + (snakeDur * seg) / segments, lane: curLane });
            // 折线拐弯效果
            if (seg < segments && (curLane === 0 || curLane === keyCount - 1 || rng() < 0.65)) {
              dir = -dir;
            }
          }

          const endTime = t + snakeDur;
          // 蛇形条涉及的轨道全部标记占用，确保视觉清爽不打架
          const minL = Math.min(...pts.map((p) => p.lane));
          const maxL = Math.max(...pts.map((p) => p.lane));
          let conflict = false;
          for (let l = minL; l <= maxL; l++) {
            if (laneBusyUntil[l] > t) conflict = true;
          }
          if (!conflict) {
            for (let l = minL; l <= maxL; l++) {
              laneBusyUntil[l] = endTime + beat * 0.35;
            }
            notes.push({
              id: nextId++,
              type: 'snake',
              lane,
              time: t,
              endTime,
              points: pts,
              tickTimes: generateTickTimes(t, endTime),
              ticksHit: 0,
              state: 'pending', // pending | holding | done | missed
            });
            lastNoteTime = endTime - beat * 0.25;
            lastLane = curLane;
            continue;
          }
        }
      }

      // 2. 普通长条 (Long Hold)
      const canHold =
        (cue.beatLen >= 0.75 || cue.isPhraseEnd) &&
        availableSpan >= beat * 0.65 &&
        rng() < cfg.holdProb;

      if (canHold) {
        const holdDur = Math.min(Math.max(beat * 0.55, cue.dur * 0.85), Math.min(beat * 1.8, availableSpan - 0.07));
        if (holdDur >= beat * 0.45) {
          const endTime = t + holdDur;
          laneBusyUntil[lane] = endTime + beat * 0.28;
          notes.push({
            id: nextId++,
            type: 'hold',
            lane,
            time: t,
            endTime,
            tickTimes: generateTickTimes(t, endTime),
            ticksHit: 0,
            state: 'pending',
          });
          lastNoteTime = t;
          lastLane = lane;
          continue;
        }
      }

      // 3. 方向箭头滑键 (Flick Arrow) —— 重拍/高潮段爽快滑动！
      const canFlick =
        (cue.accent || cue.section === 'chorus' || cue.section === 'climax') &&
        t - lastNoteTime >= beat * 0.38 &&
        rng() < cfg.flickProb;

      if (canFlick) {
        // 边缘轨向内滑，中间轨随机左右滑
        let dir = rng() < 0.5 ? -1 : 1;
        if (lane === 0) dir = 1;
        else if (lane === keyCount - 1) dir = -1;

        laneBusyUntil[lane] = t + beat * 0.28;
        notes.push({
          id: nextId++,
          type: 'flick',
          lane,
          time: t,
          dir, // -1 左滑, +1 右滑
          state: 'pending',
        });
        lastNoteTime = t;
        lastLane = lane;
        continue;
      }

      // 4. 经典单键 (Tap) + 适度双押 (Chord)
      laneBusyUntil[lane] = t + beat * 0.22;
      notes.push({
        id: nextId++,
        type: 'tap',
        lane,
        time: t,
        state: 'pending',
      });

      // 重拍双押（确保最多 2 指同时按，符合手机双拇指/双食指人体工学）
      const activeHolds = laneBusyUntil.filter((u) => u > t + 0.02).length;
      if (cue.accent && activeHolds <= 1 && rng() < cfg.chordProb) {
        // 选择与主轨对称或跨手舒适的第二轨
        const symLane = keyCount - 1 - lane;
        const secondPref = symLane !== lane ? symLane : (lane + 2) % keyCount;
        const lane2 = pickFreeLane(secondPref, t, lane);
        if (lane2 !== -1) {
          laneBusyUntil[lane2] = t + beat * 0.22;
          notes.push({
            id: nextId++,
            type: 'tap',
            lane: lane2,
            time: t,
            isChord: true,
            state: 'pending',
          });
        }
      }

      lastNoteTime = t;
      lastLane = lane;
    }

    notes.sort((a, b) => a.time - b.time || a.lane - b.lane);

    // 统计最大可能连击数（包含长条与蛇形条的连击刻度）
    let maxPossibleCombo = 0;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      maxPossibleCombo += 1;
      if (n.tickTimes) maxPossibleCombo += n.tickTimes.length;
    }

    return {
      notes,
      totalNotes: notes.length,
      maxPossibleCombo,
      bpm: song.bpm,
      duration: song.duration,
      keyCount,
      difficulty,
    };
  }

  // 计算蛇形滑条在任意时刻 t 所处的连续轨道浮点坐标 (例如 1.35)
  function getSnakeLaneAt(note, t) {
    const pts = note.points;
    if (!pts || pts.length === 0) return note.lane;
    if (t <= pts[0].t) return pts[0].lane;
    if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].lane;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      if (t >= p0.t && t <= p1.t) {
        const span = Math.max(0.0001, p1.t - p0.t);
        const ratio = (t - p0.t) / span;
        return p0.lane + (p1.lane - p0.lane) * ratio;
      }
    }
    return pts[pts.length - 1].lane;
  }

  RM.formatDuration = formatDuration;
  RM.builtInSongs = createBuiltInSongs().concat(tracks.map(arrangeTrack));
  RM.createCustomSong = createCustomSong;
  RM.buildChart = buildChart;
  RM.getSnakeLaneAt = getSnakeLaneAt;
})(window);
