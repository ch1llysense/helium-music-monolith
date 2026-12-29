import { ValidationError } from '../../../core/index.mjs';
import {
  generateArpeggio,
  generateBassline,
  generateDemoHumPhrase,
  generateDrums,
  generateHarmony,
  generateMelody,
  getDefaultProgression,
  parseKeyString,
  quantizeHumEvents,
} from '../../music-theory/index.mjs';
import { PATCH_OPTIONS, TRACK_IDS } from '../../session/index.mjs';
import { buildPresetSession, PRESET_DEFINITIONS } from '../../presets/index.mjs';

function assertTrack(trackId) {
  if (!TRACK_IDS.includes(trackId)) {
    throw new ValidationError(`Unknown track "${trackId}"`, { allowed: TRACK_IDS });
  }
  return trackId;
}

/**
 * The 18 unified Studio Tools.
 * Voice commands, text prompts, UI sliders, piano-roll edits, MCP clients,
 * and Gemini Helium function calls ALL execute through this exact registry.
 */
export function createToolRegistry() {
  const tools = [
    {
      name: 'set_tempo',
      description: 'Set session tempo in BPM (50 to 200).',
      parameters: {
        type: 'object',
        properties: {
          bpm: { type: 'number', description: 'Tempo in BPM (50-200).' },
          delta: { type: 'number', description: 'Relative BPM adjustment.' },
        },
      },
      execute(state, args) {
        const next = Number.isFinite(args.bpm)
          ? Number(args.bpm)
          : state.bpm + Number(args.delta || 0);
        const bpm = Math.max(50, Math.min(200, Math.round(next)));
        state.bpm = bpm;
        return {
          summary: { bpm },
          event: { type: 'transport.set_tempo', source: 'studio-tools', payload: { bpm } },
        };
      },
    },
    {
      name: 'set_key',
      description: 'Set musical key/scale (e.g. "C minor", "F minor", "D dorian").',
      parameters: {
        type: 'object',
        properties: { key: { type: 'string' } },
        required: ['key'],
      },
      execute(state, args) {
        const parsed = parseKeyString(args.key);
        state.key = parsed.label;
        state.progression = getDefaultProgression(state.key, state.style);
        return {
          summary: { key: state.key, progression: state.progression },
          event: { type: 'compose.set_key', source: 'studio-tools', payload: { key: state.key } },
        };
      },
    },
    {
      name: 'set_style',
      description: 'Change groove/arrangement style (disco, house, funk, synthwave, hiphop, ambient).',
      parameters: {
        type: 'object',
        properties: {
          style: { type: 'string', enum: ['disco', 'house', 'funk', 'synthwave', 'hiphop', 'ambient'] },
          regenerate: { type: 'boolean' },
        },
        required: ['style'],
      },
      execute(state, args) {
        const allowed = ['disco', 'house', 'funk', 'synthwave', 'hiphop', 'ambient'];
        const style = allowed.includes(args.style) ? args.style : 'disco';
        state.style = style;
        state.progression = getDefaultProgression(state.key, style);
        if (args.regenerate !== false) {
          state.tracks.drums.notes = generateDrums({ style, barCount: state.barCount });
          state.tracks.chords.notes = generateHarmony({
            progression: state.progression,
            key: state.key,
            style,
            barCount: state.barCount,
          });
          state.tracks.bass.notes = generateBassline({
            progression: state.progression,
            key: state.key,
            style,
            barCount: state.barCount,
          });
          if (state.tracks.arp.notes.length > 0) {
            state.tracks.arp.notes = generateArpeggio({
              progression: state.progression,
              key: state.key,
              style,
              barCount: state.barCount,
            });
          }
        }
        return {
          summary: { style, progression: state.progression },
          event: { type: 'compose.set_style', source: 'studio-tools', payload: { style } },
        };
      },
    },
    {
      name: 'set_chord_progression',
      description: 'Set chord progression array and regenerate harmony/bass.',
      parameters: {
        type: 'object',
        properties: {
          chords: {
            type: 'array',
            items: {
              type: 'object',
              properties: { chord: { type: 'string' }, bars: { type: 'number' } },
              required: ['chord'],
            },
          },
        },
        required: ['chords'],
      },
      execute(state, args) {
        const chords = Array.isArray(args.chords) && args.chords.length > 0
          ? args.chords.map((c) => (typeof c === 'string' ? { chord: c, bars: 1 } : { chord: c.chord, bars: c.bars || 1 }))
          : getDefaultProgression(state.key, state.style);
        state.progression = chords;
        state.tracks.chords.notes = generateHarmony({
          progression: chords,
          key: state.key,
          style: state.style,
          barCount: state.barCount,
        });
        return {
          summary: { progression: chords, chordNotes: state.tracks.chords.notes.length },
          event: { type: 'compose.set_chord_progression', source: 'studio-tools', payload: { chords } },
        };
      },
    },
    {
      name: 'generate_harmony',
      description: 'Generate chord progression and rhythm harmony part on chords track.',
      parameters: {
        type: 'object',
        properties: {
          patch: { type: 'string' },
          style: { type: 'string' },
        },
      },
      execute(state, args) {
        const style = args.style || state.style;
        if (!state.progression || state.progression.length === 0) {
          state.progression = getDefaultProgression(state.key, style);
        }
        if (args.patch && PATCH_OPTIONS.chords.includes(args.patch)) {
          state.tracks.chords.patch = args.patch;
        }
        state.tracks.chords.mute = false;
        state.tracks.chords.notes = generateHarmony({
          progression: state.progression,
          key: state.key,
          style,
          barCount: state.barCount,
        });
        return {
          summary: { track: 'chords', patch: state.tracks.chords.patch, count: state.tracks.chords.notes.length },
          event: {
            type: 'compose.generate_harmony',
            source: 'studio-tools',
            payload: { instrument: state.tracks.chords.patch, chords: state.progression.map((c) => c.chord) },
          },
        };
      },
    },
    {
      name: 'generate_drums',
      description: 'Generate drum groove on drums track.',
      parameters: {
        type: 'object',
        properties: {
          style: { type: 'string' },
          energy: { type: 'number' },
          patch: { type: 'string' },
        },
      },
      execute(state, args) {
        const style = args.style || state.style;
        if (args.patch && PATCH_OPTIONS.drums.includes(args.patch)) {
          state.tracks.drums.patch = args.patch;
        }
        state.tracks.drums.mute = false;
        state.tracks.drums.notes = generateDrums({
          style,
          barCount: state.barCount,
          energy: Number.isFinite(args.energy) ? args.energy : 0.85,
        });
        return {
          summary: { track: 'drums', style, count: state.tracks.drums.notes.length },
          event: {
            type: 'compose.generate_drums',
            source: 'studio-tools',
            payload: { style, kit: state.tracks.drums.patch, hits: state.tracks.drums.notes.length },
          },
        };
      },
    },
    {
      name: 'generate_bassline',
      description: 'Generate bassline groove locked to the chord progression.',
      parameters: {
        type: 'object',
        properties: {
          style: { type: 'string' },
          patch: { type: 'string' },
        },
      },
      execute(state, args) {
        const style = args.style || state.style;
        if (!state.progression || state.progression.length === 0) {
          state.progression = getDefaultProgression(state.key, style);
        }
        if (args.patch && PATCH_OPTIONS.bass.includes(args.patch)) {
          state.tracks.bass.patch = args.patch;
        }
        state.tracks.bass.mute = false;
        state.tracks.bass.notes = generateBassline({
          progression: state.progression,
          key: state.key,
          style,
          barCount: state.barCount,
        });
        return {
          summary: { track: 'bass', patch: state.tracks.bass.patch, count: state.tracks.bass.notes.length },
          event: {
            type: 'compose.generate_bassline',
            source: 'studio-tools',
            payload: { style, patch: state.tracks.bass.patch, bars: state.barCount },
          },
        };
      },
    },
    {
      name: 'generate_arpeggio',
      description: 'Generate sparkling arpeggiator pattern on arp track.',
      parameters: {
        type: 'object',
        properties: {
          patch: { type: 'string' },
          style: { type: 'string' },
        },
      },
      execute(state, args) {
        const style = args.style || state.style;
        if (!state.progression || state.progression.length === 0) {
          state.progression = getDefaultProgression(state.key, style);
        }
        if (args.patch && PATCH_OPTIONS.arp.includes(args.patch)) {
          state.tracks.arp.patch = args.patch;
        }
        state.tracks.arp.mute = false;
        state.tracks.arp.notes = generateArpeggio({
          progression: state.progression,
          key: state.key,
          style,
          barCount: state.barCount,
        });
        return {
          summary: { track: 'arp', patch: state.tracks.arp.patch, count: state.tracks.arp.notes.length },
          event: {
            type: 'compose.generate_arpeggio',
            source: 'studio-tools',
            payload: { patch: state.tracks.arp.patch, notes: state.tracks.arp.notes.length },
          },
        };
      },
    },
    {
      name: 'generate_melody',
      description: 'Generate melodic lead hook on topLine track.',
      parameters: {
        type: 'object',
        properties: {
          patch: { type: 'string' },
        },
      },
      execute(state, args) {
        if (args.patch && PATCH_OPTIONS.topLine.includes(args.patch)) {
          state.tracks.topLine.patch = args.patch;
        }
        state.tracks.topLine.mute = false;
        state.tracks.topLine.notes = generateMelody({
          key: state.key,
          style: state.style,
          barCount: state.barCount,
        });
        return {
          summary: { track: 'topLine', count: state.tracks.topLine.notes.length },
          event: {
            type: 'compose.generate_melody',
            source: 'studio-tools',
            payload: { track: 'topLine', patch: state.tracks.topLine.patch },
          },
        };
      },
    },
    {
      name: 'change_patch',
      description: 'Change instrument synth patch or enable phaser/effects on a track.',
      parameters: {
        type: 'object',
        properties: {
          trackId: { type: 'string', enum: TRACK_IDS },
          patch: { type: 'string' },
          phaser: { type: 'number' },
          reverb: { type: 'number' },
          delay: { type: 'number' },
          filter: { type: 'number' },
        },
        required: ['trackId'],
      },
      execute(state, args) {
        const trackId = assertTrack(args.trackId);
        const track = state.tracks[trackId];
        if (args.patch && PATCH_OPTIONS[trackId]?.includes(args.patch)) {
          track.patch = args.patch;
        }
        if (Number.isFinite(args.phaser)) track.phaser = Math.max(0, Math.min(1, args.phaser));
        if (Number.isFinite(args.reverb)) track.reverb = Math.max(0, Math.min(1, args.reverb));
        if (Number.isFinite(args.delay)) track.delay = Math.max(0, Math.min(1, args.delay));
        if (Number.isFinite(args.filter)) track.filter = Math.max(0.1, Math.min(1, args.filter));
        return {
          summary: { trackId, patch: track.patch, phaser: track.phaser },
          event: {
            type: 'patch.change',
            source: 'studio-tools',
            payload: { track: trackId, patch: track.patch, phaser: track.phaser },
          },
        };
      },
    },
    {
      name: 'transcribe_notes',
      description: 'Place quantized hummed/sung melody notes onto the topLine track.',
      parameters: {
        type: 'object',
        properties: {
          notes: { type: 'array', description: 'Array of { midi|hz, startBeat, duration, velocity }' },
          demo: { type: 'boolean', description: 'If true, synthesize a realistic hummed disco melody.' },
          timingMode: { type: 'string', enum: ['on_beat', 'as_sung'] },
          grid: { type: 'string', enum: ['1/16', '1/8', '1/4'] },
        },
      },
      execute(state, args) {
        const raw = args.demo
          ? generateDemoHumPhrase(state.key)
          : Array.isArray(args.notes)
            ? args.notes
            : [];
        const mode = args.timingMode || state.humTimingMode || 'on_beat';
        const quantized = quantizeHumEvents(raw, {
          key: state.key,
          barCount: state.barCount,
          grid: args.grid || '1/16',
          timingMode: mode,
        });
        state.humTimingMode = mode;
        state.tracks.topLine.mute = false;
        state.tracks.topLine.notes = quantized;
        return {
          summary: { track: 'topLine', count: quantized.length, mode, sample: quantized.slice(0, 4) },
          event: {
            type: 'transcribe.notes',
            source: 'voice-hum',
            payload: {
              track: 'topLine',
              instrument: state.tracks.topLine.patch,
              timingMode: mode,
              count: quantized.length,
              notes: quantized.slice(0, 6).map((n) => ({
                note: n.note,
                hz: n.hz,
                beat: n.beatLabel,
                start: n.startBeat,
              })),
            },
          },
        };
      },
    },
    {
      name: 'edit_track_mix',
      description: 'Adjust track volume, pan, mute, solo, or replace notes directly (piano roll).',
      parameters: {
        type: 'object',
        properties: {
          trackId: { type: 'string', enum: TRACK_IDS },
          volume: { type: 'number' },
          pan: { type: 'number' },
          mute: { type: 'boolean' },
          solo: { type: 'boolean' },
          reverb: { type: 'number' },
          delay: { type: 'number' },
          phaser: { type: 'number' },
          filter: { type: 'number' },
          notes: { type: 'array' },
          toggleNote: { type: 'object' },
        },
        required: ['trackId'],
      },
      execute(state, args) {
        const trackId = assertTrack(args.trackId);
        const track = state.tracks[trackId];
        if (Number.isFinite(args.volume)) track.volume = Math.max(0, Math.min(1, Number(args.volume)));
        if (Number.isFinite(args.pan)) track.pan = Math.max(-1, Math.min(1, Number(args.pan)));
        if (typeof args.mute === 'boolean') track.mute = args.mute;
        if (typeof args.solo === 'boolean') track.solo = args.solo;
        if (Number.isFinite(args.reverb)) track.reverb = Math.max(0, Math.min(1, Number(args.reverb)));
        if (Number.isFinite(args.delay)) track.delay = Math.max(0, Math.min(1, Number(args.delay)));
        if (Number.isFinite(args.phaser)) track.phaser = Math.max(0, Math.min(1, Number(args.phaser)));
        if (Number.isFinite(args.filter)) track.filter = Math.max(0.08, Math.min(1, Number(args.filter)));
        if (Array.isArray(args.notes)) track.notes = args.notes;
        if (args.toggleNote) {
          const { midi, startBeat, duration = 0.25, velocity = 0.85, note = '' } = args.toggleNote;
          const idx = track.notes.findIndex(
            (n) => Math.abs(n.startBeat - startBeat) < 0.08 && n.midi === midi
          );
          if (idx >= 0) {
            track.notes.splice(idx, 1);
          } else {
            track.notes.push({
              id: `ed-${Date.now()}-${Math.floor(Math.random() * 999)}`,
              midi,
              note,
              hz: Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(1)),
              startBeat,
              duration,
              velocity,
            });
          }
        }
        return {
          summary: { trackId, volume: track.volume, mute: track.mute, solo: track.solo },
          event: {
            type: 'mix.update',
            source: 'studio-tools',
            payload: { track: trackId, volume: track.volume, mute: track.mute, solo: track.solo },
          },
        };
      },
    },
    {
      name: 'clean_mix',
      description: 'Auto-balance tracks, center bass, widen upper parts, and enable kick sidechain ducking.',
      parameters: { type: 'object', properties: {} },
      execute(state) {
        state.sidechain = true;
        state.tracks.drums.volume = 0.88;
        state.tracks.drums.pan = 0;
        state.tracks.bass.volume = 0.84;
        state.tracks.bass.pan = 0;
        state.tracks.bass.reverb = 0.03;
        state.tracks.chords.volume = 0.68;
        state.tracks.chords.pan = -0.22;
        state.tracks.chords.reverb = 0.3;
        state.tracks.arp.volume = 0.5;
        state.tracks.arp.pan = 0.32;
        state.tracks.arp.delay = 0.4;
        state.tracks.topLine.volume = 0.78;
        state.tracks.topLine.pan = 0.06;
        state.tracks.topLine.reverb = 0.32;
        return {
          summary: { sidechain: true, balanced: true },
          event: { type: 'mix.clean_mix', source: 'studio-tools', payload: { sidechain: true, centeredBass: true } },
        };
      },
    },
    {
      name: 'set_song_mode',
      description: 'Toggle 5-section arrangement mode (Intro / Build / Breakdown / Drop / Outro) or Loop mode.',
      parameters: {
        type: 'object',
        properties: {
          songMode: { type: 'boolean' },
          activeSection: { type: 'string', enum: ['loop', 'intro', 'build', 'breakdown', 'drop', 'outro'] },
        },
      },
      execute(state, args) {
        if (typeof args.songMode === 'boolean') {
          state.songMode = args.songMode;
          state.activeSection = args.songMode ? 'intro' : 'loop';
        }
        if (args.activeSection) {
          state.activeSection = args.activeSection;
          state.songMode = args.activeSection !== 'loop';
        }
        return {
          summary: { songMode: state.songMode, activeSection: state.activeSection },
          event: {
            type: 'song.section',
            source: 'studio-tools',
            payload: { songMode: state.songMode, section: state.activeSection },
          },
        };
      },
    },
    {
      name: 'clear_track',
      description: 'Clear notes from one track or all tracks.',
      parameters: {
        type: 'object',
        properties: {
          trackId: { type: 'string', description: 'Track id or "all".' },
        },
        required: ['trackId'],
      },
      execute(state, args) {
        if (args.trackId === 'all') {
          for (const id of TRACK_IDS) state.tracks[id].notes = [];
          return {
            summary: { cleared: 'all' },
            event: { type: 'session.clear', source: 'studio-tools', payload: { track: 'all' } },
          };
        }
        const trackId = assertTrack(args.trackId);
        state.tracks[trackId].notes = [];
        return {
          summary: { cleared: trackId },
          event: { type: 'session.clear', source: 'studio-tools', payload: { track: trackId } },
        };
      },
    },
    {
      name: 'load_preset',
      description: 'Load a curated studio preset session.',
      parameters: {
        type: 'object',
        properties: {
          presetId: { type: 'string', enum: PRESET_DEFINITIONS.map((p) => p.id) },
        },
        required: ['presetId'],
      },
      execute(state, args) {
        const next = buildPresetSession(args.presetId);
        const wasPlaying = state.playing;
        Object.assign(state, next, { playing: wasPlaying });
        return {
          summary: { presetId: next.id, name: next.name, bpm: next.bpm, key: next.key },
          event: { type: 'preset.loaded', source: 'presets', payload: { id: next.id, name: next.name } },
        };
      },
    },
    {
      name: 'set_vocal_fx',
      description: 'Set vocal processing mode (dry, tune, harmony, vocoder).',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['dry', 'tune', 'harmony', 'vocoder'] },
        },
        required: ['mode'],
      },
      execute(state, args) {
        const allowed = ['dry', 'tune', 'harmony', 'vocoder'];
        const mode = allowed.includes(args.mode) ? args.mode : 'dry';
        state.vocalFx = mode;
        state.tracks.vocals.patch = mode;
        return {
          summary: { vocalFx: mode },
          event: { type: 'vocals.fx', source: 'studio-tools', payload: { mode } },
        };
      },
    },
    {
      name: 'set_transport',
      description: 'Control playback transport (play, stop, toggle).',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['play', 'stop', 'toggle'] },
        },
        required: ['action'],
      },
      execute(state, args) {
        if (args.action === 'play') state.playing = true;
        else if (args.action === 'stop') state.playing = false;
        else state.playing = !state.playing;
        return {
          summary: { playing: state.playing },
          event: { type: 'transport.state', source: 'studio-tools', payload: { playing: state.playing } },
        };
      },
    },
  ];

  const byName = new Map(tools.map((t) => [t.name, t]));

  return {
    list() {
      return tools.map(({ name, description, parameters }) => ({
        name,
        description,
        parameters,
      }));
    },
    get(name) {
      return byName.get(name) || null;
    },
    resolveCalls(rawCalls = []) {
      return rawCalls.map((c) => {
        const tool = byName.get(c.name);
        if (!tool) throw new ValidationError(`Unknown studio tool "${c.name}"`);
        return { name: tool.name, args: c.args ?? {}, executor: tool.execute };
      });
    },
  };
}
