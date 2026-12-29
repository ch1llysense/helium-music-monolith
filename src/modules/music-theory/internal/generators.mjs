import {
  chordSymbolToMidi,
  getDefaultProgression,
  getScaleMidiClasses,
  midiToHz,
  midiToNoteName,
  snapMidiToScale,
} from './scales.mjs';

function makeNote(id, midi, startBeat, duration, velocity = 0.82, extra = {}) {
  return {
    id,
    midi,
    note: midiToNoteName(midi),
    hz: midiToHz(midi),
    startBeat: Number(startBeat.toFixed(3)),
    duration: Number(duration.toFixed(3)),
    velocity: Number(velocity.toFixed(2)),
    ...extra,
  };
}

/**
 * Expands chord progression array into bar-indexed chord entries.
 */
function expandProgression(progression, barCount = 4) {
  const safe = Array.isArray(progression) && progression.length > 0
    ? progression
    : getDefaultProgression('C minor', 'disco');
  const bars = [];
  let cursor = 0;
  let idx = 0;
  while (cursor < barCount) {
    const entry = safe[idx % safe.length];
    const len = Math.max(1, Number(entry.bars || 1));
    for (let b = 0; b < len && cursor < barCount; b++) {
      bars.push({ chord: entry.chord, barIndex: cursor, rootMidi: chordSymbolToMidi(entry.chord, 2)[0] });
      cursor++;
    }
    idx++;
  }
  return bars;
}

export function generateDrums({ style = 'disco', barCount = 4, energy = 0.8 } = {}) {
  const notes = [];
  let seq = 1;
  // Standard GM drum mapping: 36 kick, 38 snare, 39 clap, 42 closed HH, 46 open HH, 70 shaker
  for (let bar = 0; bar < barCount; bar++) {
    const base = bar * 4;
    if (style === 'hiphop') {
      [0, 1.5, 2.5].forEach((b) => notes.push(makeNote(`dr-${seq++}`, 36, base + b, 0.25, 0.94)));
      [1, 3].forEach((b) => notes.push(makeNote(`dr-${seq++}`, 38, base + b, 0.2, 0.86)));
      for (let s = 0; s < 8; s++) {
        notes.push(makeNote(`dr-${seq++}`, 42, base + s * 0.5, 0.14, s % 2 === 0 ? 0.68 : 0.42));
      }
      continue;
    }

    if (style === 'ambient') {
      notes.push(makeNote(`dr-${seq++}`, 36, base, 0.35, 0.55));
      notes.push(makeNote(`dr-${seq++}`, 70, base + 2, 0.25, 0.32));
      continue;
    }

    // 4-on-the-floor disco / house / funk / synthwave
    for (let beat = 0; beat < 4; beat++) {
      notes.push(makeNote(`dr-${seq++}`, 36, base + beat, 0.25, 0.95));
      if (beat === 1 || beat === 3) {
        notes.push(makeNote(`dr-${seq++}`, 39, base + beat, 0.2, 0.82));
        if (style === 'disco' || style === 'funk') {
          notes.push(makeNote(`dr-${seq++}`, 38, base + beat, 0.18, 0.62));
        }
      }
      // Classic off-beat disco open hi-hat
      notes.push(makeNote(`dr-${seq++}`, 46, base + beat + 0.5, 0.28, 0.68 * Math.max(0.6, energy)));
      // Subtle 16th-note closed hats / shakers for bounce
      if (energy >= 0.6) {
        notes.push(makeNote(`dr-${seq++}`, 42, base + beat + 0.25, 0.12, 0.42));
        notes.push(makeNote(`dr-${seq++}`, 42, base + beat + 0.75, 0.12, 0.48));
      }
    }
    if (bar === barCount - 1) {
      // Classic disco turnaround fill
      notes.push(makeNote(`dr-${seq++}`, 38, base + 3.5, 0.16, 0.66));
      notes.push(makeNote(`dr-${seq++}`, 38, base + 3.75, 0.16, 0.78));
    }
  }
  return notes;
}

export function generateHarmony({ progression, key = 'C minor', style = 'disco', barCount = 4 } = {}) {
  const bars = expandProgression(progression || getDefaultProgression(key, style), barCount);
  const notes = [];
  let seq = 1;
  for (const bar of bars) {
    const base = bar.barIndex * 4;
    const voicing = chordSymbolToMidi(bar.chord, 4);
    if (style === 'disco' || style === 'funk') {
      // Classic syncopated disco stab comping
      const hits = [
        [0, 0.72, 0.78],
        [0.75, 0.45, 0.62],
        [1.5, 0.65, 0.74],
        [2.5, 0.7, 0.76],
        [3.5, 0.42, 0.66],
      ];
      for (const [offset, dur, vel] of hits) {
        for (const midi of voicing) {
          notes.push(makeNote(`ch-${seq++}`, midi, base + offset, dur, vel, { chord: bar.chord }));
        }
      }
    } else if (style === 'house') {
      const hits = [
        [0, 0.5, 0.78],
        [0.75, 0.5, 0.72],
        [1.5, 0.5, 0.75],
        [2.75, 0.45, 0.68],
      ];
      for (const [offset, dur, vel] of hits) {
        for (const midi of voicing) {
          notes.push(makeNote(`ch-${seq++}`, midi, base + offset, dur, vel, { chord: bar.chord }));
        }
      }
    } else {
      // Sustained lush chord pad / synthwave chords
      for (const midi of voicing) {
        notes.push(makeNote(`ch-${seq++}`, midi, base, 3.85, 0.72, { chord: bar.chord }));
      }
    }
  }
  return notes;
}

export function generateBassline({ progression, key = 'C minor', style = 'disco', barCount = 4 } = {}) {
  const bars = expandProgression(progression || getDefaultProgression(key, style), barCount);
  const notes = [];
  let seq = 1;
  for (const bar of bars) {
    const base = bar.barIndex * 4;
    const root = bar.rootMidi; // octave 2 range
    const fifth = root + 7;
    const octave = root + 12;
    const seventh = snapMidiToScale(root + 10, key);

    if (style === 'disco') {
      // Iconic octave-jumping disco bassline!
      const pattern = [
        [0, root, 0.38, 0.92],
        [0.5, octave, 0.28, 0.78],
        [1.0, root, 0.38, 0.9],
        [1.5, octave, 0.28, 0.8],
        [2.0, root, 0.36, 0.92],
        [2.5, fifth, 0.25, 0.72],
        [2.75, seventh, 0.25, 0.75],
        [3.0, octave, 0.35, 0.86],
        [3.5, root, 0.35, 0.82],
      ];
      for (const [off, midi, dur, vel] of pattern) {
        notes.push(makeNote(`ba-${seq++}`, midi, base + off, dur, vel));
      }
    } else if (style === 'house' || style === 'funk') {
      const pattern = [
        [0, root, 0.42, 0.92],
        [0.75, root, 0.25, 0.78],
        [1.5, fifth, 0.32, 0.82],
        [2.0, root, 0.42, 0.9],
        [2.5, octave, 0.28, 0.8],
        [3.25, seventh, 0.28, 0.74],
        [3.75, root, 0.2, 0.7],
      ];
      for (const [off, midi, dur, vel] of pattern) {
        notes.push(makeNote(`ba-${seq++}`, midi, base + off, dur, vel));
      }
    } else if (style === 'synthwave') {
      // Driving 8th-note synthwave bass pulse
      for (let i = 0; i < 8; i++) {
        const pitch = i === 7 ? fifth : root;
        notes.push(makeNote(`ba-${seq++}`, pitch, base + i * 0.5, 0.38, i % 2 === 0 ? 0.88 : 0.7));
      }
    } else {
      notes.push(makeNote(`ba-${seq++}`, root, base, 1.8, 0.76));
      notes.push(makeNote(`ba-${seq++}`, fifth, base + 2, 1.8, 0.68));
    }
  }
  return notes;
}

export function generateArpeggio({ progression, key = 'C minor', style = 'disco', barCount = 4 } = {}) {
  const bars = expandProgression(progression || getDefaultProgression(key, style), barCount);
  const notes = [];
  let seq = 1;
  const order = [0, 1, 2, 3, 2, 1, 3, 4];
  for (const bar of bars) {
    const base = bar.barIndex * 4;
    const voicing = chordSymbolToMidi(bar.chord, 5);
    const expanded = [...voicing, voicing[0] + 12];
    const stepDur = style === 'ambient' ? 0.5 : 0.25;
    const totalSteps = Math.floor(4 / stepDur);
    for (let s = 0; s < totalSteps; s++) {
      // Add sparkling rests for groove
      if (style === 'disco' && s % 8 === 7) continue;
      const idx = order[s % order.length] % expanded.length;
      const vel = 0.42 + (s % 4 === 0 ? 0.22 : 0) + (idx === expanded.length - 1 ? 0.14 : 0);
      notes.push(makeNote(`ar-${seq++}`, expanded[idx], base + s * stepDur, stepDur * 0.82, Math.min(0.9, vel)));
    }
  }
  return notes;
}

export function generateMelody({ key = 'C minor', style = 'disco', barCount = 4 } = {}) {
  const classes = getScaleMidiClasses(key);
  const rootClass = classes[0];
  const base = 72 + rootClass; // Octave 5 lead sweet spot
  const deg = (i) => base + ((classes[((i % classes.length) + classes.length) % classes.length] - rootClass + 12) % 12) + Math.floor(i / classes.length) * 12;

  const motif =
    style === 'synthwave'
      ? [
          [0, 1, 0],
          [1, 0.5, 2],
          [1.5, 1.5, 4],
          [3, 1, 2],
        ]
      : [
          [0, 0.5, 4],
          [0.5, 0.25, 3],
          [0.75, 0.5, 2],
          [1.5, 0.5, 4],
          [2.0, 0.75, 7],
          [3.0, 0.5, 5],
          [3.5, 0.5, 4],
        ];

  const notes = [];
  let seq = 1;
  for (let bar = 0; bar < barCount; bar++) {
    const transpose = bar === 2 ? 2 : bar === 3 ? -1 : 0;
    for (const [off, dur, d] of motif) {
      notes.push(makeNote(`ld-${seq++}`, deg(d + transpose), bar * 4 + off, dur, 0.84));
    }
  }
  return notes;
}
