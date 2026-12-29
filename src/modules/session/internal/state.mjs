export const TRACK_IDS = ['drums', 'chords', 'bass', 'arp', 'topLine', 'vocals'];

export const PATCH_OPTIONS = {
  drums: ['disco_909', 'vintage_707', 'club_808'],
  chords: ['phaser_organ', 'disco_piano', 'warm_pad', 'epiano'],
  bass: ['disco_octave', 'acid_bass', 'synth_bass', 'upright_bass'],
  arp: ['sparkle_arp', 'pluck_arp', 'synth_arp'],
  topLine: ['lead_synth', 'disco_strings', 'flute_lead'],
  vocals: ['dry', 'tune', 'harmony', 'vocoder'],
};

export const SONG_SECTIONS = ['intro', 'build', 'breakdown', 'drop', 'outro'];

export function createEmptySession({
  id = 'default',
  name = 'Helium Disco Session',
  key = 'C minor',
  bpm = 122,
  style = 'disco',
  barCount = 4,
} = {}) {
  return {
    id,
    name,
    version: 1,
    key,
    bpm,
    style,
    barCount,
    swing: 0.08,
    playing: false,
    songMode: false,
    activeSection: 'loop',
    sidechain: false,
    masterGain: 0.85,
    vocalFx: 'dry',
    humTimingMode: 'on_beat',
    progression: [],
    tracks: {
      drums: {
        id: 'drums',
        name: 'Drums',
        channel: 10,
        patch: 'disco_909',
        color: '#f59e0b',
        volume: 0.86,
        pan: 0,
        mute: false,
        solo: false,
        reverb: 0.12,
        delay: 0.04,
        phaser: 0,
        filter: 1,
        notes: [],
      },
      chords: {
        id: 'chords',
        name: 'Chords / Organ',
        channel: 1,
        patch: 'phaser_organ',
        color: '#38bdf8',
        volume: 0.72,
        pan: -0.18,
        mute: false,
        solo: false,
        reverb: 0.3,
        delay: 0.14,
        phaser: 0.62,
        filter: 0.78,
        notes: [],
      },
      bass: {
        id: 'bass',
        name: 'Bassline',
        channel: 2,
        patch: 'disco_octave',
        color: '#22d3ee',
        volume: 0.84,
        pan: 0,
        mute: false,
        solo: false,
        reverb: 0.04,
        delay: 0,
        phaser: 0,
        filter: 0.72,
        notes: [],
      },
      arp: {
        id: 'arp',
        name: 'Sparkle Arp',
        channel: 3,
        patch: 'sparkle_arp',
        color: '#f472b6',
        volume: 0.54,
        pan: 0.28,
        mute: false,
        solo: false,
        reverb: 0.42,
        delay: 0.38,
        phaser: 0.18,
        filter: 0.9,
        notes: [],
      },
      topLine: {
        id: 'topLine',
        name: 'Top Line (Hum)',
        channel: 4,
        patch: 'lead_synth',
        color: '#34d399',
        volume: 0.74,
        pan: 0.08,
        mute: false,
        solo: false,
        reverb: 0.34,
        delay: 0.28,
        phaser: 0.1,
        filter: 0.88,
        notes: [],
      },
      vocals: {
        id: 'vocals',
        name: 'Vocals',
        channel: 5,
        patch: 'dry',
        color: '#e2e8f0',
        volume: 0.8,
        pan: 0,
        mute: false,
        solo: false,
        reverb: 0.25,
        delay: 0.16,
        phaser: 0,
        filter: 0.95,
        notes: [],
      },
    },
    takes: [],
    updatedAt: new Date().toISOString(),
  };
}

export function cloneValue(val) {
  return structuredClone(val);
}

export class SessionStore {
  constructor(initialState) {
    this.state = cloneValue(initialState ?? createEmptySession());
    this.undoStack = [];
    this.redoStack = [];
    this.maxHistory = 40;
    this.actionLog = [];
  }

  getSnapshot() {
    return {
      ...cloneValue(this.state),
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      historyDepth: this.undoStack.length,
      recentActions: this.actionLog.slice(-12),
    };
  }

  cloneState() {
    return cloneValue(this.state);
  }

  commitTransaction(nextState, { label = 'edit', origin = 'ui', skipUndo = false } = {}) {
    if (!skipUndo) {
      this.undoStack.push(cloneValue(this.state));
      if (this.undoStack.length > this.maxHistory) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }

    nextState.version = (this.state.version || 0) + 1;
    nextState.updatedAt = new Date().toISOString();
    this.state = cloneValue(nextState);

    this.actionLog.push({
      version: this.state.version,
      label,
      origin,
      ts: this.state.updatedAt,
    });
    if (this.actionLog.length > 60) this.actionLog.shift();

    return this.getSnapshot();
  }

  undo() {
    if (this.undoStack.length === 0) return null;
    this.redoStack.push(cloneValue(this.state));
    this.state = this.undoStack.pop();
    this.state.version += 1;
    this.state.updatedAt = new Date().toISOString();
    return this.getSnapshot();
  }

  redo() {
    if (this.redoStack.length === 0) return null;
    this.undoStack.push(cloneValue(this.state));
    this.state = this.redoStack.pop();
    this.state.version += 1;
    this.state.updatedAt = new Date().toISOString();
    return this.getSnapshot();
  }

  saveTake(label = 'Take') {
    const take = {
      id: `take-${Date.now()}`,
      label,
      savedAt: new Date().toISOString(),
      bpm: this.state.bpm,
      key: this.state.key,
      topLineCount: this.state.tracks.topLine?.notes?.length ?? 0,
      snapshot: cloneValue(this.state),
    };
    this.state.takes.unshift(take);
    this.state.takes = this.state.takes.slice(0, 8);
    return take;
  }

  loadState(rawState) {
    this.undoStack.push(cloneValue(this.state));
    this.redoStack = [];
    this.state = cloneValue(rawState);
    this.state.version = (this.state.version || 0) + 1;
    this.state.updatedAt = new Date().toISOString();
    return this.getSnapshot();
  }
}
