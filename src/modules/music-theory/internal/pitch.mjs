import { hzToMidi, midiToHz, midiToNoteName, snapMidiToScale } from './scales.mjs';

/**
 * Cleans and quantizes a hummed pitch contour into grid-locked MIDI notes.
 * Tolerates brief dropouts and octave glitches, mirroring the Helium demo's
 * vocal-to-topLine transcription pipeline.
 */
export function quantizeHumEvents(rawNotes = [], options = {}) {
  const key = options.key || 'C minor';
  const barCount = options.barCount || 4;
  const maxBeats = barCount * 4;
  const grid = options.grid === '1/8' ? 0.5 : options.grid === '1/4' ? 1 : 0.25;
  const mode = options.timingMode === 'as_sung' ? 'as_sung' : 'on_beat';

  const normalized = rawNotes
    .map((n) => {
      let midi = Number.isFinite(n.midi) ? n.midi : null;
      if (midi === null && Number.isFinite(n.hz) && n.hz > 55 && n.hz < 1400) {
        midi = hzToMidi(n.hz);
      }
      if (midi === null) return null;

      // Clamp comfortable melodic vocal range (C3..C6)
      while (midi < 48) midi += 12;
      while (midi > 84) midi -= 12;

      const startBeat = Math.max(0, Number(n.startBeat ?? n.beat ?? 0));
      const duration = Math.max(0.18, Number(n.duration ?? 0.5));
      const velocity = Math.min(1, Math.max(0.35, Number(n.velocity ?? 0.82)));
      return { rawMidi: midi, startBeat, duration, velocity };
    })
    .filter(Boolean)
    .sort((a, b) => a.startBeat - b.startBeat);

  if (normalized.length === 0) return [];

  // Octave-jump repair relative to previous stable note
  for (let i = 1; i < normalized.length; i++) {
    const prev = normalized[i - 1].rawMidi;
    let cur = normalized[i].rawMidi;
    while (cur - prev > 11) cur -= 12;
    while (prev - cur > 11) cur += 12;
    normalized[i].rawMidi = cur;
  }

  // Shift so first note aligns with beat 0 if "on_beat" and offset specified
  const offsetShift =
    mode === 'on_beat' && options.alignStart !== false ? normalized[0].startBeat : 0;

  return normalized
    .map((n, idx) => {
      const snappedMidi = snapMidiToScale(n.rawMidi, key);
      const shiftedStart = Math.max(0, n.startBeat - offsetShift);
      const beat =
        mode === 'on_beat'
          ? Math.round(shiftedStart / grid) * grid
          : Number(shiftedStart.toFixed(3));
      const dur =
        mode === 'on_beat'
          ? Math.max(grid, Math.round(n.duration / grid) * grid)
          : Number(n.duration.toFixed(3));

      const safeBeat = beat % maxBeats;
      const quantLabel = dur <= 0.25 ? '1/16' : dur <= 0.5 ? '1/8' : dur <= 1 ? '1/4' : '1/2';

      return {
        id: `hum-${idx + 1}`,
        midi: snappedMidi,
        note: midiToNoteName(snappedMidi),
        hz: midiToHz(snappedMidi),
        startBeat: Number(safeBeat.toFixed(3)),
        duration: Number(Math.min(dur, maxBeats - safeBeat).toFixed(3)),
        beatLabel: quantLabel,
        velocity: Number(n.velocity.toFixed(2)),
        asSungStartBeat: Number((n.startBeat % maxBeats).toFixed(3)),
        asSungDuration: Number(n.duration.toFixed(3)),
      };
    })
    .filter((n) => n.duration > 0.05);
}

/**
 * Generates a catchy demo hummed disco melody phrase in the active key
 * (used when the user triggers "Demo hum" without a physical microphone).
 */
export function generateDemoHumPhrase(keyStr = 'C minor') {
  const { root, mode } = { root: keyStr.split(' ')[0] || 'C', mode: keyStr.split(' ')[1] || 'minor' };
  const baseMap = { C: 60, 'C#': 61, D: 62, 'D#': 63, E: 64, F: 65, 'F#': 66, G: 67, 'G#': 68, A: 69, 'A#': 70, B: 71 };
  const base = baseMap[root.toUpperCase()] ?? 60;
  const third = mode === 'major' ? 4 : 3;
  const sixth = mode === 'major' || mode === 'dorian' ? 9 : 8;
  const pattern = [
    [0.02, 0.48, 0],
    [0.53, 0.24, third],
    [0.77, 0.45, 7],
    [1.51, 0.47, 10],
    [2.02, 0.72, 7],
    [3.04, 0.44, third],
    [3.52, 0.46, 0],
    [4.05, 0.47, 7],
    [4.52, 0.48, 12],
    [5.01, 0.24, 10],
    [5.26, 0.48, 7],
    [6.02, 0.48, sixth],
    [6.54, 0.48, 7],
    [7.03, 0.92, 12],
  ];
  return pattern.map(([startBeat, duration, interval], i) => ({
    midi: base + interval + (i % 3 === 0 ? 0.14 : -0.11), // slight realistic vocal drift
    startBeat,
    duration,
    velocity: 0.8 + (i % 4 === 0 ? 0.12 : 0),
  }));
}
