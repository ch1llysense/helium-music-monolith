import {
  getDefaultProgression,
  generateArpeggio,
  generateBassline,
  generateDemoHumPhrase,
  generateDrums,
  generateHarmony,
  generateMelody,
  quantizeHumEvents,
} from '../../music-theory/index.mjs';
import { createEmptySession } from '../../session/index.mjs';

export const PRESET_DEFINITIONS = [
  {
    id: 'helium_disco',
    name: 'Helium Disco 1979',
    description: 'Klasyczny klimat z demo Gemini Helium — phaser organ, octave bass, sparkling arp, 4-on-the-floor.',
    bpm: 122,
    key: 'C minor',
    style: 'disco',
    barCount: 4,
    patches: {
      drums: 'disco_909',
      chords: 'phaser_organ',
      bass: 'disco_octave',
      arp: 'sparkle_arp',
      topLine: 'lead_synth',
    },
    sidechain: true,
    includeHumLead: true,
  },
  {
    id: 'neon_synthwave',
    name: 'Neon Synthwave',
    description: 'Pulsujący bas 8th-note, ciepłe pady analogowe i nostalgiczny lead.',
    bpm: 108,
    key: 'A minor',
    style: 'synthwave',
    barCount: 4,
    patches: {
      drums: 'vintage_707',
      chords: 'warm_pad',
      bass: 'synth_bass',
      arp: 'synth_arp',
      topLine: 'lead_synth',
    },
    sidechain: true,
    includeHumLead: false,
  },
  {
    id: 'afterhours_house',
    name: 'Afterhours House',
    description: 'Głęboki groove 126 BPM, acid bass i krystaliczne akordy epiano.',
    bpm: 126,
    key: 'F minor',
    style: 'house',
    barCount: 4,
    patches: {
      drums: 'disco_909',
      chords: 'epiano',
      bass: 'acid_bass',
      arp: 'pluck_arp',
      topLine: 'flute_lead',
    },
    sidechain: true,
    includeHumLead: false,
  },
  {
    id: 'electric_funk',
    name: 'Electric Funk',
    description: 'Doriański funk 112 BPM z jasnym fortepianem disco i smyczkami.',
    bpm: 112,
    key: 'D dorian',
    style: 'funk',
    barCount: 4,
    patches: {
      drums: 'vintage_707',
      chords: 'disco_piano',
      bass: 'upright_bass',
      arp: 'pluck_arp',
      topLine: 'disco_strings',
    },
    sidechain: false,
    includeHumLead: false,
  },
  {
    id: 'empty_canvas',
    name: 'Czyste Studio (Od zera)',
    description: 'Pusta sesja gotowa do budowania głosem, nuceniem lub tekstem.',
    bpm: 122,
    key: 'C minor',
    style: 'disco',
    barCount: 4,
    empty: true,
  },
];

export function listPresets() {
  return PRESET_DEFINITIONS.map(({ id, name, description, bpm, key, style }) => ({
    id,
    name,
    description,
    bpm,
    key,
    style,
  }));
}

export function buildPresetSession(presetId) {
  const def = PRESET_DEFINITIONS.find((p) => p.id === presetId) || PRESET_DEFINITIONS[0];
  const session = createEmptySession({
    id: def.id,
    name: def.name,
    bpm: def.bpm,
    key: def.key,
    style: def.style,
    barCount: def.barCount,
  });

  const progression = getDefaultProgression(def.key, def.style);
  session.progression = progression;

  if (def.empty) {
    return session;
  }

  session.sidechain = Boolean(def.sidechain);
  for (const [trackId, patch] of Object.entries(def.patches || {})) {
    if (session.tracks[trackId]) {
      session.tracks[trackId].patch = patch;
    }
  }

  session.tracks.drums.notes = generateDrums({ style: def.style, barCount: def.barCount });
  session.tracks.chords.notes = generateHarmony({ progression, key: def.key, style: def.style, barCount: def.barCount });
  session.tracks.bass.notes = generateBassline({ progression, key: def.key, style: def.style, barCount: def.barCount });
  session.tracks.arp.notes = generateArpeggio({ progression, key: def.key, style: def.style, barCount: def.barCount });
  session.tracks.topLine.notes = def.includeHumLead
    ? quantizeHumEvents(generateDemoHumPhrase(def.key), { key: def.key, barCount: def.barCount })
    : generateMelody({ key: def.key, style: def.style, barCount: def.barCount });

  return session;
}
