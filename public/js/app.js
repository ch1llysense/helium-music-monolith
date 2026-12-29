import { AudioEngine } from './audio-engine.js';
import { NeonVisualizer } from './visualizer.js';
import { EarsController } from './ears.js';
import { renderPianoRoll } from './piano-roll.js';

const audio = new AudioEngine();
const ears = new EarsController();
const visualizer = new NeonVisualizer(document.getElementById('visualizer-canvas'), audio);

let state = null;
let patchOptions = {};
let activeRollTrack = 'drums';
let toastTimer = null;

// Elements
const el = {
  btnPlay: document.getElementById('btn-play'),
  playIcon: document.getElementById('play-icon'),
  playLabel: document.getElementById('play-label'),
  bpmSlider: document.getElementById('bpm-slider'),
  bpmValue: document.getElementById('bpm-value'),
  keyBadge: document.getElementById('key-badge'),
  sectionBadge: document.getElementById('section-badge'),
  presetSelect: document.getElementById('preset-select'),
  btnUndo: document.getElementById('btn-undo'),
  btnRedo: document.getElementById('btn-redo'),
  btnToggleStream: document.getElementById('btn-toggle-stream'),
  btnToggleDrawer: document.getElementById('btn-toggle-drawer'),
  btnProjection: document.getElementById('btn-projection'),
  projectionExit: document.getElementById('projection-exit'),
  streamPanel: document.getElementById('json-stream-panel'),
  streamModeBadge: document.getElementById('stream-mode-badge'),
  streamLog: document.getElementById('stream-log'),
  drawer: document.getElementById('studio-drawer'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  mixerTracks: document.getElementById('mixer-tracks'),
  btnCleanMix: document.getElementById('btn-clean-mix'),
  btnSongMode: document.getElementById('btn-song-mode'),
  midiOutSelect: document.getElementById('midi-out-select'),
  rollTrackTabs: document.getElementById('roll-track-tabs'),
  rollContainer: document.getElementById('piano-roll-container'),
  btnClearTrack: document.getElementById('btn-clear-track'),
  btnRecordVocal: document.getElementById('btn-record-vocal'),
  vocalFxSelect: document.getElementById('vocal-fx-select'),
  vocalStatus: document.getElementById('vocal-status'),
  btnExportWav: document.getElementById('btn-export-wav'),
  btnSaveSession: document.getElementById('btn-save-session'),
  savedSessionsList: document.getElementById('saved-sessions-list'),
  archContainer: document.getElementById('arch-container'),
  promptForm: document.getElementById('prompt-form'),
  promptInput: document.getElementById('prompt-input'),
  btnMic: document.getElementById('btn-mic'),
  btnHum: document.getElementById('btn-hum'),
  humHud: document.getElementById('hum-hud'),
  humPitchLabel: document.getElementById('hum-pitch-label'),
  humPitchHz: document.getElementById('hum-pitch-hz'),
  statusToast: document.getElementById('status-toast'),
};

function showToast(msg, duration = 3400) {
  el.statusToast.textContent = msg;
  el.statusToast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.statusToast.classList.add('hidden'), duration);
}

async function apiPost(path, body = {}) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function runTool(name, args = {}, label = name) {
  const data = await apiPost('/api/tools/run', { name, args, label });
  if (data.state) applySession(data.state);
  return data;
}

function formatStreamPayload(ev) {
  const p = ev.payload || {};
  if (ev.type === 'voice.prompt') {
    const tag = p.reactionOnly ? ' (reakcja — bez akcji)' : '';
    return `"${p.text}" [${p.engine}]${tag}`;
  }
  if (ev.type === 'transcribe.notes' && Array.isArray(p.notes)) {
    return p.notes.map((n) => `${n.note} (${n.hz} Hz) ${n.beat}`).join(' · ');
  }
  return JSON.stringify(p);
}

function appendStreamEvent(ev) {
  if (!ev) return;
  const row = document.createElement('div');
  const cls = ev.type.startsWith('voice.')
    ? 'voice'
    : ev.type.startsWith('transcribe.')
      ? 'transcribe'
      : ev.level === 'warn'
        ? 'warn'
        : '';
  row.className = `stream-entry ${cls}`;

  const top = document.createElement('div');
  top.className = 'stream-line-top';
  top.innerHTML = `<span class="stream-type">${ev.type}</span><span class="stream-time">${Number(ev.t || 0).toFixed(2)}s</span>`;

  const body = document.createElement('div');
  body.className = 'stream-payload';
  body.textContent = formatStreamPayload(ev);

  row.appendChild(top);
  row.appendChild(body);
  el.streamLog.appendChild(row);

  while (el.streamLog.children.length > 40) {
    el.streamLog.removeChild(el.streamLog.firstChild);
  }
  el.streamLog.scrollTop = el.streamLog.scrollHeight;
}

function applySession(next) {
  state = next;
  audio.setSession(state);
  visualizer.setSession(state);

  el.bpmSlider.value = String(state.bpm || 122);
  el.bpmValue.textContent = `${state.bpm || 122} BPM`;
  el.keyBadge.textContent = state.key || 'C minor';
  const section = audio.playing ? audio.getActiveSection() : (state.activeSection || 'loop');
  el.sectionBadge.textContent = String(section).toUpperCase();
  el.btnUndo.disabled = !state.canUndo;
  el.btnRedo.disabled = !state.canRedo;
  el.btnSongMode.classList.toggle('active', Boolean(state.songMode));
  el.vocalFxSelect.value = state.vocalFx || 'dry';

  if ([...el.presetSelect.options].some((o) => o.value === state.id)) {
    el.presetSelect.value = state.id;
  }

  renderMixer();
  renderRollTrackTabs();
  renderPianoRollView();
}

function renderMixer() {
  if (!state?.tracks) return;
  el.mixerTracks.innerHTML = '';

  for (const track of Object.values(state.tracks)) {
    const card = document.createElement('div');
    card.className = 'track-card';

    const options = (patchOptions[track.id] || [track.patch])
      .map((p) => `<option value="${p}"${p === track.patch ? ' selected' : ''}>${p}</option>`)
      .join('');

    card.innerHTML = `
      <div class="track-head">
        <span class="track-title"><span class="track-dot" style="background:${track.color}"></span>${track.name}</span>
        <div class="track-ms">
          <button type="button" class="ms-btn${track.mute ? ' mute-on' : ''}" data-action="mute">M</button>
          <button type="button" class="ms-btn${track.solo ? ' solo-on' : ''}" data-action="solo">S</button>
        </div>
      </div>
      <select class="select-ghost" data-action="patch" aria-label="Brzmienie ${track.name}">${options}</select>
      <label class="slider-row">Vol <input type="range" min="0" max="1" step="0.02" value="${track.volume}" data-action="volume" /></label>
      <label class="slider-row">Rev <input type="range" min="0" max="1" step="0.02" value="${track.reverb}" data-action="reverb" /></label>
    `;

    card.querySelector('[data-action="mute"]').addEventListener('click', () => {
      runTool('edit_track_mix', { trackId: track.id, mute: !track.mute });
    });
    card.querySelector('[data-action="solo"]').addEventListener('click', () => {
      runTool('edit_track_mix', { trackId: track.id, solo: !track.solo });
    });
    card.querySelector('[data-action="patch"]').addEventListener('change', (ev) => {
      runTool('change_patch', { trackId: track.id, patch: ev.target.value });
    });
    card.querySelector('[data-action="volume"]').addEventListener('input', (ev) => {
      if (state.tracks[track.id]) state.tracks[track.id].volume = Number(ev.target.value);
    });
    card.querySelector('[data-action="volume"]').addEventListener('change', (ev) => {
      runTool('edit_track_mix', { trackId: track.id, volume: Number(ev.target.value) });
    });
    card.querySelector('[data-action="reverb"]').addEventListener('change', (ev) => {
      runTool('edit_track_mix', { trackId: track.id, reverb: Number(ev.target.value) });
    });

    el.mixerTracks.appendChild(card);
  }
}

function renderRollTrackTabs() {
  if (!state?.tracks) return;
  el.rollTrackTabs.innerHTML = '';
  for (const tid of ['drums', 'bass', 'chords', 'arp', 'topLine']) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn-ghost${tid === activeRollTrack ? ' active' : ''}`;
    btn.textContent = state.tracks[tid]?.name || tid;
    btn.addEventListener('click', () => {
      activeRollTrack = tid;
      renderRollTrackTabs();
      renderPianoRollView();
    });
    el.rollTrackTabs.appendChild(btn);
  }
}

function renderPianoRollView(activeBeat = -1) {
  renderPianoRoll({
    container: el.rollContainer,
    session: state,
    trackId: activeRollTrack,
    activeBeat,
    onToggleNote: ({ trackId, midi, note, startBeat, duration, velocity }) => {
      runTool('edit_track_mix', {
        trackId,
        toggleNote: { midi, note, startBeat, duration, velocity },
      });
    },
  });
}

let cachedArchitecture = null;

function renderArchitectureData(data) {
  if (!data?.modules?.length) {
    el.archContainer.innerHTML = '<div class="muted small">Brak danych architektury.</div>';
    return;
  }
  el.archContainer.innerHTML = data.modules
    .map((m) => `
      <div class="arch-card">
        <div class="arch-card-head">
          <span>modules/${m.id}</span>
          <span>${data.eventCounts?.[m.id] || 0} ev</span>
        </div>
        <div class="arch-card-body">${m.role}</div>
      </div>
    `)
    .join('');
}

async function loadArchitecture() {
  if (cachedArchitecture) {
    renderArchitectureData(cachedArchitecture);
  }
  try {
    const res = await fetch('/api/architecture');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    cachedArchitecture = data;
    renderArchitectureData(data);
  } catch (err) {
    if (!cachedArchitecture) {
      el.archContainer.innerHTML = `<div class="muted small">Nie udało się pobrać metryk (${err.message}).</div>`;
    }
  }
}

async function loadSavedSessions() {
  try {
    const res = await fetch('/api/sessions');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.sessions?.length) {
      el.savedSessionsList.innerHTML = '<div class="muted small">Brak zapisanych sesji.</div>';
      return;
    }
    el.savedSessionsList.innerHTML = '';
    for (const item of data.sessions) {
      const row = document.createElement('div');
      row.className = 'saved-item';
      row.innerHTML = `<span>${item.name} <span class="muted mono">(${item.bpm} BPM · ${item.key})</span></span>`;
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'btn-ghost';
      loadBtn.textContent = 'Wczytaj';
      loadBtn.addEventListener('click', async () => {
        const resLoad = await apiPost('/api/sessions/load', { id: item.id });
        if (resLoad.state) applySession(resLoad.state);
        showToast(`Wczytano sesję: ${item.name}`);
      });
      row.appendChild(loadBtn);
      el.savedSessionsList.appendChild(row);
    }
  } catch (err) {
    el.savedSessionsList.innerHTML = `<div class="muted small">Lista sesji niedostępna (${err.message}).</div>`;
  }
}

async function togglePlayback() {
  if (audio.playing) {
    audio.stop();
    el.playIcon.textContent = '▶';
    el.playLabel.textContent = 'Play';
    el.btnPlay.classList.remove('playing');
  } else {
    await audio.start();
    el.playIcon.textContent = '■';
    el.playLabel.textContent = 'Stop';
    el.btnPlay.classList.add('playing');
  }
}

async function submitPrompt(text, source = 'prompt') {
  const clean = String(text || '').trim();
  if (!clean) return;
  try {
    const res = await apiPost('/api/prompt', { text: clean, source });
    if (res.state) applySession(res.state);
    if (res.reply) showToast(res.reply);
    if (!audio.playing && !res.reactionOnly && /(disco|bas|drum|perkus|arp|organ|play|graj)/i.test(clean)) {
      await togglePlayback();
    }
  } catch (err) {
    showToast(`Błąd komendy: ${err.message}`);
  }
}

function toggleProjection(force) {
  const on = typeof force === 'boolean' ? force : !document.body.classList.contains('projection-mode');
  document.body.classList.toggle('projection-mode', on);
  el.projectionExit.classList.toggle('hidden', !on);
}

function bindEvents() {
  el.btnPlay.addEventListener('click', togglePlayback);

  el.bpmSlider.addEventListener('input', () => {
    const bpm = Number(el.bpmSlider.value);
    el.bpmValue.textContent = `${bpm} BPM`;
    if (state) state.bpm = bpm;
  });
  el.bpmSlider.addEventListener('change', () => {
    runTool('set_tempo', { bpm: Number(el.bpmSlider.value) }, 'set_tempo');
  });

  el.presetSelect.addEventListener('change', async () => {
    await runTool('load_preset', { presetId: el.presetSelect.value }, 'load_preset');
    showToast(`Załadowano preset: ${state.name}`);
  });

  el.btnUndo.addEventListener('click', async () => {
    const res = await apiPost('/api/undo');
    if (res.state) applySession(res.state);
  });
  el.btnRedo.addEventListener('click', async () => {
    const res = await apiPost('/api/redo');
    if (res.state) applySession(res.state);
  });

  el.btnToggleStream.addEventListener('click', () => {
    el.streamPanel.classList.toggle('hidden');
    el.btnToggleStream.classList.toggle('active', !el.streamPanel.classList.contains('hidden'));
  });

  el.btnToggleDrawer.addEventListener('click', () => {
    el.drawer.classList.toggle('hidden');
    el.btnToggleDrawer.classList.toggle('active', !el.drawer.classList.contains('hidden'));
    if (!el.drawer.classList.contains('hidden')) {
      loadArchitecture();
      loadSavedSessions();
    }
  });
  el.btnCloseDrawer.addEventListener('click', () => {
    el.drawer.classList.add('hidden');
    el.btnToggleDrawer.classList.remove('active');
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
      if (btn.dataset.tab === 'arch') loadArchitecture();
      if (btn.dataset.tab === 'vocals') loadSavedSessions();
    });
  });

  el.btnCleanMix.addEventListener('click', async () => {
    await runTool('clean_mix', {}, 'clean_mix');
    showToast('Clean mix aktywny (bas wycentrowany + sidechain ducking).');
  });

  el.btnSongMode.addEventListener('click', async () => {
    await runTool('set_song_mode', { songMode: !state?.songMode }, 'set_song_mode');
    showToast(state.songMode ? 'Tryb Song: Intro → Build → Breakdown → Drop → Outro' : 'Powrót do trybu Loop.');
  });

  el.midiOutSelect.addEventListener('change', () => {
    audio.selectMidiOutput(el.midiOutSelect.value);
  });

  el.btnClearTrack.addEventListener('click', () => {
    runTool('clear_track', { trackId: activeRollTrack }, `clear:${activeRollTrack}`);
  });

  el.vocalFxSelect.addEventListener('change', () => {
    runTool('set_vocal_fx', { mode: el.vocalFxSelect.value }, 'set_vocal_fx');
  });

  el.btnRecordVocal.addEventListener('click', () => {
    ears.recordVocalTake({
      durationMs: 4000,
      onStatus: (status) => {
        el.btnRecordVocal.textContent = status === 'recording' ? '● Nagrywanie...' : '● Nagraj 4s';
        el.vocalStatus.textContent = status === 'recording' ? 'Śpiewaj teraz (4 sekundy)...' : el.vocalStatus.textContent;
      },
      onBuffer: (buf) => {
        audio.setVocalBuffer(buf);
        el.vocalStatus.textContent = `Nagranie gotowe (${buf.duration.toFixed(1)}s) — gra w pętli.`;
        showToast('Pętla wokalna zapisana!');
      },
      onError: (msg) => showToast(msg),
    });
  });

  el.btnExportWav.addEventListener('click', async () => {
    showToast('Renderowanie WAV offline...');
    const blob = await audio.renderWav(state);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(state.name || 'helium-studio').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.wav`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Plik WAV wyeksportowany.');
  });

  el.btnSaveSession.addEventListener('click', async () => {
    const res = await apiPost('/api/sessions/save', { name: state.name });
    showToast(`Zapisano: ${res.saved?.name}`);
    loadSavedSessions();
  });

  el.btnProjection.addEventListener('click', () => toggleProjection());
  el.projectionExit.addEventListener('click', () => toggleProjection(false));

  el.promptForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const text = el.promptInput.value.trim();
    el.promptInput.value = '';
    await submitPrompt(text, 'prompt');
  });

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', async () => {
      if (chip.dataset.action === 'demo-hum') {
        const res = await apiPost('/api/hum/transcribe', { demo: true, timingMode: 'on_beat' });
        if (res.state) applySession(res.state);
        showToast('Demo nucenia skwantowane na ścieżce topLine!');
        if (!audio.playing) await togglePlayback();
        return;
      }
      if (chip.dataset.prompt) {
        await submitPrompt(chip.dataset.prompt, 'voice');
      }
    });
  });

  el.btnMic.addEventListener('click', () => {
    ears.startSpeech({
      lang: 'pl-PL',
      onStatus: (active) => el.btnMic.classList.toggle('recording', active),
      onTranscript: (text, isFinal) => {
        el.promptInput.value = text;
        if (isFinal) {
          el.promptInput.value = '';
          submitPrompt(text, 'voice');
        }
      },
      onError: (msg) => showToast(msg),
    });
  });

  el.btnHum.addEventListener('click', () => {
    ears.toggleHum({
      bpm: state?.bpm || 122,
      onPitch: (info) => {
        if (!info) {
          el.humPitchLabel.textContent = 'Zanuć melodię...';
          el.humPitchHz.textContent = '-- Hz';
          return;
        }
        el.humPitchLabel.textContent = `Nuta: ${info.label}`;
        el.humPitchHz.textContent = `${info.hz} Hz`;
      },
      onFinish: async (captured) => {
        el.btnHum.classList.remove('humming');
        el.humHud.classList.add('hidden');
        if (captured.length === 0) {
          showToast('Nie wykryto melodii — spróbuj ponownie lub kliknij „Zanuć demo”.');
          return;
        }
        const res = await apiPost('/api/hum/transcribe', { notes: captured, timingMode: 'on_beat' });
        if (res.state) applySession(res.state);
        showToast(`Skwantowano ${captured.length} nut z Twojego nucenia na ścieżkę topLine!`);
      },
      onError: (msg) => {
        el.btnHum.classList.remove('humming');
        el.humHud.classList.add('hidden');
        showToast(msg);
      },
    }).then((started) => {
      if (started) {
        el.btnHum.classList.add('humming');
        el.humHud.classList.remove('hidden');
      }
    });
  });

  // Keyboard shortcuts (Space=Mic, Shift+Space=Play, H=Hum, J=JSON_STREAM, L=Studio, F=Projection)
  window.addEventListener('keydown', (ev) => {
    const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (ev.key === 'Escape') {
      toggleProjection(false);
      el.drawer.classList.add('hidden');
      return;
    }
    if (inInput) return;

    if (ev.code === 'Space' && ev.shiftKey) {
      ev.preventDefault();
      togglePlayback();
    } else if (ev.code === 'Space') {
      ev.preventDefault();
      el.btnMic.click();
    } else if (ev.key.toLowerCase() === 'j') {
      el.btnToggleStream.click();
    } else if (ev.key.toLowerCase() === 'l') {
      el.btnToggleDrawer.click();
    } else if (ev.key.toLowerCase() === 'f') {
      toggleProjection();
    } else if (ev.key.toLowerCase() === 'h') {
      el.btnHum.click();
    }
  });

  audio.onSectionChange = (section) => {
    el.sectionBadge.textContent = section.toUpperCase();
    visualizer.setSection(section);
  };
  audio.onBeatCallback = ({ beat }) => {
    if (!el.drawer.classList.contains('hidden')) {
      const cells = el.rollContainer.querySelectorAll('.roll-cell');
      if (cells.length > 0) {
        const activeCol = Math.floor((beat % 4) * 4);
        cells.forEach((cell, idx) => {
          cell.classList.toggle('playhead', idx % 16 === activeCol);
        });
      }
    }
  };
}

function connectEventStream() {
  const es = new EventSource('/api/stream');
  es.addEventListener('stream', (ev) => {
    try {
      appendStreamEvent(JSON.parse(ev.data));
    } catch { /* ignore */ }
  });
  es.addEventListener('session', (ev) => {
    try {
      applySession(JSON.parse(ev.data));
    } catch { /* ignore */ }
  });
}

async function bootstrap() {
  bindEvents();
  visualizer.start();

  const res = await fetch('/api/session');
  const data = await res.json();
  patchOptions = data.patchOptions || {};
  cachedArchitecture = data.architecture || null;
  if (cachedArchitecture) renderArchitectureData(cachedArchitecture);
  el.streamModeBadge.textContent = data.ai?.mode || 'offline-pl-en';

  el.presetSelect.innerHTML = (data.presets || [])
    .map((p) => `<option value="${p.id}">${p.name}</option>`)
    .join('');

  (data.events || []).forEach(appendStreamEvent);
  applySession(data.session);
  connectEventStream();

  const midiOuts = await audio.initMidiOutputs();
  for (const out of midiOuts) {
    const opt = document.createElement('option');
    opt.value = out.id;
    opt.textContent = out.name;
    el.midiOutSelect.appendChild(opt);
  }
}

bootstrap().catch((err) => {
  console.error(err);
  showToast('Nie udało się połączyć z serwerem Helium Studio.');
});
