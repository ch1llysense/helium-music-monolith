/**
 * Offline bilingual (Polish + English) music command interpreter.
 * Translates natural voice/text prompts into atomic studio tool calls,
 * echoing the Gemini Helium disco demo phrases without requiring an API key.
 */
export function interpretPromptOffline(rawText, currentState = {}) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const calls = [];
  const replies = [];

  // Exact tempo setting ("124 bpm", "tempo 118", "set the tempo to 124")
  const bpmMatch = /\b(?:tempo\s*(?:to|na|=)?\s*|do\s+)?(\d{2,3})\s*bpm\b/i.exec(lower)
    || /\btempo\s+(?:to|na)?\s*(\d{2,3})\b/i.exec(lower);
  if (bpmMatch) {
    const bpm = Math.max(50, Math.min(200, Number(bpmMatch[1])));
    calls.push({ name: 'set_tempo', args: { bpm } });
    replies.push(`Tempo ustawione na ${bpm} BPM.`);
  } else if (/(przyspiesz|szybciej|speed\s*up|faster)/i.test(lower)) {
    calls.push({ name: 'set_tempo', args: { delta: 8 } });
    replies.push('Przyspieszam o +8 BPM.');
  } else if (/(zwolnij|wolniej|slow\s*down|slower)/i.test(lower)) {
    calls.push({ name: 'set_tempo', args: { delta: -6 } });
    replies.push('Zwalniam o -6 BPM.');
  }

  // Key changes ("C minor", "w A moll", "F minor", "D dorian")
  const keyMatch = /\b([a-g][#b]?)\s*(minor|major|dorian|moll|dur|dorycka|min|maj)\b/i.exec(lower);
  if (keyMatch) {
    const rawMode = keyMatch[2].toLowerCase();
    const mode = rawMode.startsWith('maj') || rawMode === 'dur'
      ? 'major'
      : rawMode.startsWith('dor')
        ? 'dorian'
        : 'minor';
    const key = `${keyMatch[1].toUpperCase()} ${mode}`;
    calls.push({ name: 'set_key', args: { key } });
    replies.push(`Tonacja zmieniona na ${key}.`);
  }

  // Style switching
  if (/\b(disco|dyskotek)/i.test(lower)) {
    calls.push({ name: 'set_style', args: { style: 'disco', regenerate: true } });
    replies.push('Styl: Disco 4-on-the-floor.');
  } else if (/\b(synthwave|retrowave|80s|osiemdziesi)/i.test(lower)) {
    calls.push({ name: 'set_style', args: { style: 'synthwave', regenerate: true } });
    replies.push('Styl: Neon Synthwave.');
  } else if (/\b(house|club|klubow)/i.test(lower)) {
    calls.push({ name: 'set_style', args: { style: 'house', regenerate: true } });
    replies.push('Styl: Afterhours House.');
  } else if (/\b(funk|funky|funkow)/i.test(lower)) {
    calls.push({ name: 'set_style', args: { style: 'funk', regenerate: true } });
    replies.push('Styl: Electric Funk.');
  } else if (/\b(hip[\s-]?hop|rap|boom\s*bap)/i.test(lower)) {
    calls.push({ name: 'set_style', args: { style: 'hiphop', regenerate: true } });
    replies.push('Styl: Hip-Hop.');
  } else if (/\b(ambient|chill|spokojn|calm)/i.test(lower)) {
    calls.push({ name: 'set_style', args: { style: 'ambient', regenerate: true } });
    replies.push('Styl: Ambient.');
  }

  // Organ / chords / harmony / pad / piano
  if (/(organ|organy|organów)/i.test(lower)) {
    const wantsPhaser = /(phaser|fazer|wobble|wiruj|kosmiczn)/i.test(lower) || true;
    calls.push({
      name: 'change_patch',
      args: { trackId: 'chords', patch: 'phaser_organ', phaser: wantsPhaser ? 0.8 : 0.25 },
    });
    if (!currentState.tracks?.chords?.notes?.length) {
      calls.push({ name: 'generate_harmony', args: { patch: 'phaser_organ' } });
    }
    replies.push('Akordy zmienione na Phaser Organ.');
  } else if (/(piano|fortepian)/i.test(lower)) {
    calls.push({ name: 'change_patch', args: { trackId: 'chords', patch: 'disco_piano', phaser: 0.1 } });
    if (!currentState.tracks?.chords?.notes?.length) {
      calls.push({ name: 'generate_harmony', args: { patch: 'disco_piano' } });
    }
    replies.push('Akordy: Disco Piano.');
  } else if (/(warm\s*pad|\bpad\b|pady)/i.test(lower)) {
    calls.push({ name: 'change_patch', args: { trackId: 'chords', patch: 'warm_pad', reverb: 0.55 } });
    if (!currentState.tracks?.chords?.notes?.length) {
      calls.push({ name: 'generate_harmony', args: { patch: 'warm_pad' } });
    }
    replies.push('Akordy: Warm Pad.');
  } else if (/(akord|chords?|harmony|harmoni)/i.test(lower)) {
    calls.push({ name: 'generate_harmony', args: {} });
    replies.push('Wygenerowano progresję akordów.');
  }

  // Bassline
  if (/(bass|bas\b|basu|basow|lini[eaę]\s*bas)/i.test(lower)) {
    if (/(wycisz|mute|usuń|clear)/i.test(lower)) {
      calls.push({ name: 'edit_track_mix', args: { trackId: 'bass', mute: true } });
      replies.push('Bas wyciszony.');
    } else if (/(ciszej|quieter|down|lower)/i.test(lower)) {
      calls.push({
        name: 'edit_track_mix',
        args: { trackId: 'bass', volume: Math.max(0.15, (currentState.tracks?.bass?.volume ?? 0.8) - 0.2) },
      });
      replies.push('Ściszam bas.');
    } else if (/(głośniej|glosniej|louder|boost)/i.test(lower)) {
      calls.push({
        name: 'edit_track_mix',
        args: { trackId: 'bass', volume: Math.min(1, (currentState.tracks?.bass?.volume ?? 0.8) + 0.15) },
      });
      replies.push('Podgłaśniam bas.');
    } else {
      const patch = /acid|303|kwaśn/i.test(lower)
        ? 'acid_bass'
        : /upright|kontrabas/i.test(lower)
          ? 'upright_bass'
          : /synth/i.test(lower)
            ? 'synth_bass'
            : 'disco_octave';
      calls.push({ name: 'generate_bassline', args: { patch } });
      replies.push(`Dodano linię basu (${patch}).`);
    }
  }

  // Drums
  if (/(drum|perkusj|b[ęe]bn|beat\b|bit\b|kick|stop[aę]|4\s*na\s*4|four\s*on\s*the\s*floor)/i.test(lower) && !/tempo|bpm|slow|speed|wolniej|szybciej/i.test(lower)) {
    if (/(wycisz|mute|bez)/i.test(lower)) {
      calls.push({ name: 'edit_track_mix', args: { trackId: 'drums', mute: true } });
      replies.push('Perkusja wyciszona.');
    } else {
      calls.push({ name: 'generate_drums', args: { style: currentState.style || 'disco' } });
      replies.push('Dodano beat perkusyjny.');
    }
  }

  // Sparkling arpeggio
  if (/(arp|arpegg|iskrz|sparkl|błyszcz|blyszcz|na górze|on top)/i.test(lower)) {
    calls.push({ name: 'generate_arpeggio', args: { patch: 'sparkle_arp' } });
    replies.push('Dodano iskrzące arpeggio.');
  }

  // Melody / Hum demo
  if (/(zanu[ćc]|hum\s|melodi[ęea]|lead|top\s*line|melody)/i.test(lower)) {
    if (/(zanu[ćc]|hum)/i.test(lower)) {
      calls.push({ name: 'transcribe_notes', args: { demo: true, timingMode: 'on_beat' } });
      replies.push('Zanucenie skwantowane i zapisane na ścieżce topLine.');
    } else {
      const patch = /string|smyczk/i.test(lower)
        ? 'disco_strings'
        : /flute|flet/i.test(lower)
          ? 'flute_lead'
          : 'lead_synth';
      calls.push({ name: 'generate_melody', args: { patch } });
      replies.push(`Wygenerowano melodię (${patch}).`);
    }
  }

  // Clean mix
  if (/(clean\s*mix|wyczy[śs][ćc]\s*miks|zbalansuj|master|sidechain|miks)/i.test(lower)) {
    calls.push({ name: 'clean_mix', args: {} });
    replies.push('Clean mix: zbalansowano ścieżki, wycentrowano bas i włączono sidechain ducking.');
  }

  // Song mode / arrangement
  if (/(build\s*(a\s*)?song|zbuduj\s*(cał[aą]\s*)?piosenk|aran[żz]acj|ca[łl]y\s*utw[óo]r|drop\b|breakdown|intro)/i.test(lower)) {
    const section = /breakdown/i.test(lower)
      ? 'breakdown'
      : /drop/i.test(lower)
        ? 'drop'
        : /intro/i.test(lower)
          ? 'intro'
          : 'intro';
    calls.push({ name: 'set_song_mode', args: { songMode: true, activeSection: section } });
    replies.push('Tryb Song aktywny: Intro → Build → Breakdown → Drop → Outro.');
  } else if (/(back\s*to\s*(the\s*)?loop|powr[óo]t\s*do\s*p[ęe]tli|tylko\s*loop|sam\s*loop)/i.test(lower)) {
    calls.push({ name: 'set_song_mode', args: { songMode: false, activeSection: 'loop' } });
    replies.push('Powrót do trybu Loop.');
  }

  // Vocal FX
  if (/(vocoder|wokoder)/i.test(lower)) {
    calls.push({ name: 'set_vocal_fx', args: { mode: 'vocoder' } });
    replies.push('Efekt wokalu: Vocoder.');
  } else if (/(tune\s*vocal|autotune|str[óo]j\s*wokal)/i.test(lower)) {
    calls.push({ name: 'set_vocal_fx', args: { mode: 'tune' } });
    replies.push('Efekt wokalu: Tune to key.');
  } else if (/(harmony\s*vocal|harmoni[ae]\s*wokal)/i.test(lower)) {
    calls.push({ name: 'set_vocal_fx', args: { mode: 'harmony' } });
    replies.push('Efekt wokalu: Harmony (tercja).');
  } else if (/(dry\s*vocal|czysty\s*wokal)/i.test(lower)) {
    calls.push({ name: 'set_vocal_fx', args: { mode: 'dry' } });
    replies.push('Efekt wokalu: Dry.');
  }

  // Clear / reset
  if (/(wyczy[śs][ćc]\s*wszystko|clear\s*all|start\s*over|od\s*nowa|reset)/i.test(lower)) {
    calls.push({ name: 'clear_track', args: { trackId: 'all' } });
    replies.push('Wyczyszczono wszystkie ścieżki.');
  }

  // Transport controls
  if (/\b(stop|pause|pauza|zatrzymaj)\b/i.test(lower)) {
    calls.push({ name: 'set_transport', args: { action: 'stop' } });
    replies.push('Zatrzymano odtwarzanie.');
  } else if (/\b(play|graj|start|odtw[óo]rz|w[łl][ąa]cz\s*muzyk[ęe])\b/i.test(lower)) {
    calls.push({ name: 'set_transport', args: { action: 'play' } });
    replies.push('Odtwarzanie uruchomione.');
  }

  // Deduplicate by tool name preserving last intent
  const deduped = [];
  const seen = new Set();
  for (let i = calls.length - 1; i >= 0; i--) {
    if (seen.has(calls[i].name)) continue;
    seen.add(calls[i].name);
    deduped.unshift(calls[i]);
  }

  return {
    provider: 'offline-helium-interpreter',
    calls: deduped,
    reply: replies.length > 0
      ? replies.join(' ')
      : 'Zalogowałem wypowiedź w JSON_STREAM. Spróbuj np. „dodaj bas”, „zmień na organy z phaserem”, „iskrzące arpeggio”, „przyspiesz do 128 BPM” lub „zbuduj piosenkę”.',
  };
}
