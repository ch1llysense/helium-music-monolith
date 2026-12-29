export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const FLAT_TO_SHARP = {
  DB: 'C#',
  EB: 'D#',
  GB: 'F#',
  AB: 'G#',
  BB: 'A#',
};

export const SCALE_INTERVALS = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  pentatonic_minor: [0, 3, 5, 7, 10],
};

export function normalizeNoteName(raw) {
  const clean = String(raw || 'C').trim().toUpperCase().replace('♯', '#').replace('♭', 'B');
  if (FLAT_TO_SHARP[clean]) return FLAT_TO_SHARP[clean];
  return NOTE_NAMES.includes(clean) ? clean : 'C';
}

export function parseKeyString(keyStr = 'C minor') {
  const parts = String(keyStr).trim().split(/\s+/);
  const root = normalizeNoteName(parts[0] || 'C');
  const rawMode = (parts[1] || 'minor').toLowerCase();
  const modeMap = {
    min: 'minor',
    minor: 'minor',
    moll: 'minor',
    m: 'minor',
    maj: 'major',
    major: 'major',
    dur: 'major',
    dorian: 'dorian',
    dorycka: 'dorian',
    phrygian: 'phrygian',
    mixolydian: 'mixolydian',
  };
  const mode = modeMap[rawMode] || 'minor';
  return { root, mode, label: `${root} ${mode}` };
}

export function getScaleMidiClasses(keyStr) {
  const { root, mode } = parseKeyString(keyStr);
  const rootIdx = NOTE_NAMES.indexOf(root);
  const intervals = SCALE_INTERVALS[mode] || SCALE_INTERVALS.minor;
  return intervals.map((i) => (rootIdx + i) % 12);
}

export function midiToNoteName(midi) {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

export function noteNameToMidi(name) {
  const match = /^([A-Ga-g][#b♯♭]?)(-?\d)$/.exec(String(name || '').trim());
  if (!match) return 60;
  const pitch = normalizeNoteName(match[1]);
  const octave = Number(match[2]);
  return (octave + 1) * 12 + NOTE_NAMES.indexOf(pitch);
}

export function midiToHz(midi) {
  return Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(1));
}

export function hzToMidi(hz) {
  return 69 + 12 * Math.log2(hz / 440);
}

export function snapMidiToScale(midi, keyStr) {
  const rounded = Math.round(midi);
  const allowed = new Set(getScaleMidiClasses(keyStr));
  if (allowed.has(((rounded % 12) + 12) % 12)) return rounded;
  for (let delta = 1; delta <= 6; delta++) {
    if (allowed.has(((rounded + delta) % 12 + 12) % 12)) return rounded + delta;
    if (allowed.has(((rounded - delta) % 12 + 12) % 12)) return rounded - delta;
  }
  return rounded;
}

const CHORD_QUALITIES = {
  '': [0, 4, 7],
  maj: [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  dim: [0, 3, 6],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  min7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  '9': [0, 4, 7, 10, 14],
  '11': [0, 3, 7, 10, 14, 17],
  add9: [0, 4, 7, 14],
};

/**
 * Parses a chord symbol like "Cm9", "Abmaj7", "Fm7", "G7" into MIDI voicing near baseOctave.
 */
export function chordSymbolToMidi(symbol, baseOctave = 4) {
  const match = /^([A-Ga-g][#b♯♭]?)(.*)$/.exec(String(symbol || 'Cm7').trim());
  if (!match) return [60, 63, 67, 70];
  const root = normalizeNoteName(match[1]);
  const quality = match[2].trim();
  const rootIdx = NOTE_NAMES.indexOf(root);
  const intervals = CHORD_QUALITIES[quality] || CHORD_QUALITIES.m7;
  const base = (baseOctave + 1) * 12 + rootIdx;
  return intervals.map((i) => {
    const n = base + i;
    // Keep dense voicings compact in the sweet spot (C4..E5)
    return n > 77 ? n - 12 : n;
  });
}

export function getDefaultProgression(keyStr, style = 'disco') {
  const { root, mode } = parseKeyString(keyStr);
  const rootIdx = NOTE_NAMES.indexOf(root);
  const at = (semi) => NOTE_NAMES[(rootIdx + semi + 12) % 12];

  if (style === 'disco') {
    if (mode === 'major') {
      return [
        { chord: `${at(0)}maj9`, bars: 1 },
        { chord: `${at(9)}m7`, bars: 1 },
        { chord: `${at(2)}m7`, bars: 1 },
        { chord: `${at(7)}9`, bars: 1 },
      ];
    }
    return [
      { chord: `${at(0)}m9`, bars: 1 },
      { chord: `${at(5)}m7`, bars: 1 },
      { chord: `${at(8)}maj7`, bars: 1 },
      { chord: `${at(7)}7`, bars: 1 },
    ];
  }
  if (style === 'funk' || mode === 'dorian') {
    return [
      { chord: `${at(0)}m9`, bars: 1 },
      { chord: `${at(5)}9`, bars: 1 },
      { chord: `${at(0)}m7`, bars: 1 },
      { chord: `${at(3)}maj7`, bars: 1 },
    ];
  }
  if (style === 'house') {
    return [
      { chord: `${at(0)}m7`, bars: 1 },
      { chord: `${at(8)}maj7`, bars: 1 },
      { chord: `${at(5)}m9`, bars: 1 },
      { chord: `${at(10)}7`, bars: 1 },
    ];
  }
  if (style === 'synthwave') {
    return [
      { chord: `${at(0)}m`, bars: 1 },
      { chord: `${at(8)}maj7`, bars: 1 },
      { chord: `${at(3)}maj7`, bars: 1 },
      { chord: `${at(10)}sus4`, bars: 1 },
    ];
  }
  if (style === 'ambient') {
    return [
      { chord: `${at(0)}maj9`, bars: 1 },
      { chord: `${at(5)}maj7`, bars: 1 },
      { chord: `${at(9)}m9`, bars: 1 },
      { chord: `${at(7)}add9`, bars: 1 },
    ];
  }
  return [
    { chord: `${at(0)}m7`, bars: 1 },
    { chord: `${at(5)}m7`, bars: 1 },
    { chord: `${at(8)}maj7`, bars: 1 },
    { chord: `${at(7)}7`, bars: 1 },
  ];
}
