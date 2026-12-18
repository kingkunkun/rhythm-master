// Run with node tests/charts.cjs
const assert = require('node:assert/strict');
global.window = {};
require('../web/songs.js');
const { builtInSongs, buildChart } = window.RM;
const ids = new Set();
const melodies = new Set();
let count = 0;
for (const song of builtInSongs) {
  assert(!ids.has(song.id), song.id);
  ids.add(song.id);
  const melody = song.audioEvents.filter(e => e.inst === 'lead');
  assert.equal(melody.length, song.musicalCues.length);
  melodies.add(melody.map(e => e.midi).join(','));
  let last = 0;
  for (const e of song.audioEvents) {
    assert(e.t >= last && e.t < song.duration, song.id);
    last = e.t;
    for (const pitch of e.midis || (e.midi === undefined ? [] : [e.midi])) {
      assert(Number.isInteger(pitch) && pitch >= 0 && pitch < 128, song.id);
    }
  }
  const onsets = new Set(melody.map(e => e.t));
  for (const keys of [4, 5, 6]) {
    for (const difficulty of ['easy', 'normal', 'hard']) {
      const chart = buildChart(song, keys, difficulty);
      assert.deepEqual(chart, buildChart(song, keys, difficulty));
      assert(chart.totalNotes > 0);
      for (const note of chart.notes) {
        assert(onsets.has(note.time) && note.lane >= 0 && note.lane < keys);
        if (note.endTime) assert(note.time < note.endTime && note.endTime <= song.duration);
        for (const pt of note.points || []) assert(pt.lane >= 0 && pt.lane < keys);
      }
      count++;
    }
  }
}
assert.equal(ids.size, melodies.size);
assert(ids.size >= 28);
console.log(`${ids.size} songs, ${count} charts OK`);
