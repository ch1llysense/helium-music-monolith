const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function midiLabel(midi) {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/**
 * Interactive 16-step / pitch grid editor (Loop view).
 * Clicking any cell dispatches edit_track_mix.toggleNote through the server's
 * atomic CommandBus so piano-roll edits share the exact same undo/redo & JSON_STREAM history.
 */
export function renderPianoRoll({ container, session, trackId, activeBeat = -1, onToggleNote }) {
  if (!container || !session) return;
  const track = session.tracks?.[trackId];
  if (!track) return;

  const isDrums = trackId === 'drums';
  const rows = isDrums
    ? [
        { midi: 46, label: 'OHH' },
        { midi: 42, label: 'CHH' },
        { midi: 39, label: 'Clap' },
        { midi: 38, label: 'Snare' },
        { midi: 36, label: 'Kick' },
      ]
    : Array.from(
        new Set(
          (track.notes || []).map((n) => n.midi).concat(
            trackId === 'bass' ? [36, 39, 41, 43, 46, 48] : [60, 62, 63, 65, 67, 70, 72]
          )
        )
      )
        .sort((a, b) => b - a)
        .slice(0, 8)
        .map((m) => ({ midi: m, label: midiLabel(m) }));

  const totalSteps = 16; // First bar (4 beats * 4 sixteenths) for ultra-clean tactile control
  const noteSet = new Set(
    (track.notes || [])
      .filter((n) => n.startBeat < 4)
      .map((n) => `${n.midi}:${Math.round(n.startBeat * 4)}`)
  );

  const currentStep = activeBeat >= 0 ? Math.floor((activeBeat % 4) * 4) : -1;

  container.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'roll-grid';

  for (const row of rows) {
    const label = document.createElement('div');
    label.className = 'roll-label';
    label.textContent = row.label;
    grid.appendChild(label);

    for (let s = 0; s < totalSteps; s++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = noteSet.has(`${row.midi}:${s}`);
      btn.className = `roll-cell${active ? ' active' : ''}${s % 4 === 0 ? ' beat-start' : ''}${s === currentStep ? ' playhead' : ''}`;
      btn.style.setProperty('--cell-color', track.color || '#22d3ee');
      btn.title = `${row.label} @ step ${s + 1}`;
      btn.addEventListener('click', () => {
        onToggleNote?.({
          trackId,
          midi: row.midi,
          note: row.label,
          startBeat: s * 0.25,
          duration: isDrums ? 0.2 : 0.25,
          velocity: 0.85,
        });
      });
      grid.appendChild(btn);
    }
  }

  container.appendChild(grid);
}
