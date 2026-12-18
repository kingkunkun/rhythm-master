/**
 * Rhythm Master HTML5 - Songs & Chart Engine
 * 4 首原创/经典改编电音曲目 + 4K/5K/6K × 简单/一般/困难 精准对拍谱面生成器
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
      const chord = chords[bar % chords.length];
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

        if (drumStyle === 'fourOnFloor') {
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
        if (bassStyle === 'pulse' && s % 4 === 0 && section !== 'climax') continue;
        audioEvents.push({
          t,
          inst: 'bass',
          midi: root + octaveBoost,
          dur: step * 1.75,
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
      const barPattern = patternSet[bar % patternSet.length];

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
          timbre: section === 'climax' ? 'supersaw' : timbre,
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
  RM.builtInSongs = createBuiltInSongs();
  RM.createCustomSong = createCustomSong;
  RM.buildChart = buildChart;
  RM.getSnakeLaneAt = getSnakeLaneAt;
})(window);
