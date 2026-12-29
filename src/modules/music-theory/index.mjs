export {
  NOTE_NAMES,
  normalizeNoteName,
  parseKeyString,
  getScaleMidiClasses,
  midiToNoteName,
  noteNameToMidi,
  midiToHz,
  hzToMidi,
  snapMidiToScale,
  chordSymbolToMidi,
  getDefaultProgression,
} from './internal/scales.mjs';

export {
  generateDrums,
  generateHarmony,
  generateBassline,
  generateArpeggio,
  generateMelody,
} from './internal/generators.mjs';

export {
  quantizeHumEvents,
  generateDemoHumPhrase,
} from './internal/pitch.mjs';
