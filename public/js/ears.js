/**
 * Ears module — handles browser microphone workflows:
 * 1. Speech recognition (Web Speech API, Polish/English)
 * 2. Autocorrelation real-time Hum-to-MIDI pitch tracking
 * 3. Vocal Loop Recorder (4-click count-in + loop playback buffer)
 */
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function hzToNote(hz) {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return { midi, label: `${name}${octave}` };
}

function autoCorrelate(buffer, sampleRate) {
  const size = buffer.length;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.018) return -1;

  let r1 = 0;
  let r2 = size - 1;
  const threshold = 0.2;
  for (let i = 0; i < size / 2; i++) {
    if (Math.abs(buffer[i]) < threshold) { r1 = i; break; }
  }
  for (let i = 1; i < size / 2; i++) {
    if (Math.abs(buffer[size - i]) < threshold) { r2 = size - i; break; }
  }

  const trimmed = buffer.slice(r1, r2);
  const tSize = trimmed.length;
  const c = new Float32Array(tSize);
  for (let i = 0; i < tSize; i++) {
    for (let j = 0; j < tSize - i; j++) {
      c[i] += trimmed[j] * trimmed[j + i];
    }
  }

  let d = 0;
  while (d + 1 < tSize && c[d] > c[d + 1]) d++;
  let maxVal = -1;
  let maxPos = -1;
  for (let i = d; i < tSize; i++) {
    if (c[i] > maxVal) { maxVal = c[i]; maxPos = i; }
  }
  if (maxPos <= 0) return -1;
  const freq = sampleRate / maxPos;
  return freq >= 70 && freq <= 1100 ? freq : -1;
}

export class EarsController {
  constructor() {
    this.recognition = null;
    this.listening = false;

    this.humming = false;
    this.humStream = null;
    this.humCtx = null;
    this.humTimer = null;
    this.humEvents = [];
    this.humStartedAt = 0;
    this.activeHumNote = null;

    this.recordingVocal = false;
    this.mediaRecorder = null;
  }

  isSpeechSupported() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  startSpeech({ lang = 'pl-PL', onTranscript, onStatus, onError }) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      onError?.('Przeglądarka nie wspiera Web Speech API — użyj pola tekstowego.');
      return false;
    }

    if (this.listening) {
      this.stopSpeech();
      return false;
    }

    this.recognition = new SpeechRec();
    this.recognition.lang = lang;
    this.recognition.continuous = true;
    this.recognition.interimResults = true;

    this.recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0].transcript.trim();
        if (res.isFinal) {
          onTranscript?.(text, true);
        } else {
          interim += `${text} `;
        }
      }
      if (interim.trim()) onTranscript?.(interim.trim(), false);
    };

    this.recognition.onerror = (ev) => {
      onError?.(ev.error === 'not-allowed' ? 'Brak dostępu do mikrofonu.' : `Mikrofon: ${ev.error}`);
      this.listening = false;
      onStatus?.(false);
    };

    this.recognition.onend = () => {
      this.listening = false;
      onStatus?.(false);
    };

    this.recognition.start();
    this.listening = true;
    onStatus?.(true);
    return true;
  }

  stopSpeech() {
    this.listening = false;
    try { this.recognition?.stop(); } catch { /* ignore */ }
  }

  async toggleHum({ bpm = 122, onPitch, onFinish, onError }) {
    if (this.humming) {
      const captured = this._stopHum();
      onFinish?.(captured);
      return false;
    }

    try {
      this.humStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.humCtx = new AudioCtx();
      const source = this.humCtx.createMediaStreamSource(this.humStream);
      const analyser = this.humCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      const buf = new Float32Array(analyser.fftSize);
      this.humEvents = [];
      this.activeHumNote = null;
      this.humStartedAt = performance.now();
      this.humming = true;
      const beatMs = (60 / bpm) * 1000;

      this.humTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const hz = autoCorrelate(buf, this.humCtx.sampleRate);
        const beatPos = (performance.now() - this.humStartedAt) / beatMs;

        if (hz > 0) {
          const { midi, label } = hzToNote(hz);
          onPitch?.({ hz: Number(hz.toFixed(1)), midi, label });
          if (!this.activeHumNote) {
            this.activeHumNote = { midi, hz, startBeat: beatPos, lastBeat: beatPos };
          } else if (Math.abs(this.activeHumNote.midi - midi) >= 1) {
            const dur = Math.max(0.2, beatPos - this.activeHumNote.startBeat);
            this.humEvents.push({
              midi: this.activeHumNote.midi,
              hz: this.activeHumNote.hz,
              startBeat: this.activeHumNote.startBeat,
              duration: dur,
              velocity: 0.85,
            });
            this.activeHumNote = { midi, hz, startBeat: beatPos, lastBeat: beatPos };
          } else {
            this.activeHumNote.lastBeat = beatPos;
          }
        } else {
          onPitch?.(null);
          if (this.activeHumNote && beatPos - this.activeHumNote.lastBeat > 0.25) {
            const dur = Math.max(0.2, this.activeHumNote.lastBeat - this.activeHumNote.startBeat);
            this.humEvents.push({
              midi: this.activeHumNote.midi,
              hz: this.activeHumNote.hz,
              startBeat: this.activeHumNote.startBeat,
              duration: dur,
              velocity: 0.85,
            });
            this.activeHumNote = null;
          }
        }
      }, 45);
      return true;
    } catch {
      onError?.('Brak mikrofonu — użyj przycisku „Demo nucenia”, aby przetestować kwantyzację!');
      return false;
    }
  }

  _stopHum() {
    this.humming = false;
    if (this.humTimer) {
      clearInterval(this.humTimer);
      this.humTimer = null;
    }
    if (this.activeHumNote) {
      this.humEvents.push({
        midi: this.activeHumNote.midi,
        hz: this.activeHumNote.hz,
        startBeat: this.activeHumNote.startBeat,
        duration: Math.max(0.25, this.activeHumNote.lastBeat - this.activeHumNote.startBeat),
        velocity: 0.85,
      });
      this.activeHumNote = null;
    }
    this.humStream?.getTracks().forEach((t) => t.stop());
    this.humCtx?.close().catch(() => {});
    return this.humEvents;
  }

  async recordVocalTake({ durationMs = 4000, onBuffer, onError, onStatus }) {
    if (this.recordingVocal) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      this.mediaRecorder = new MediaRecorder(stream);
      this.recordingVocal = true;
      onStatus?.('recording');

      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      this.mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        this.recordingVocal = false;
        onStatus?.('idle');
        try {
          const blob = new Blob(chunks, { type: 'audio/webm' });
          const arr = await blob.arrayBuffer();
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          const tmp = new AudioCtx();
          const decoded = await tmp.decodeAudioData(arr);
          tmp.close();
          onBuffer?.(decoded, blob);
        } catch {
          onError?.('Nie udało się zdekodować nagrania wokalnego.');
        }
      };

      this.mediaRecorder.start();
      setTimeout(() => {
        if (this.mediaRecorder?.state === 'recording') this.mediaRecorder.stop();
      }, durationMs);
    } catch {
      this.recordingVocal = false;
      onStatus?.('idle');
      onError?.('Brak dostępu do mikrofonu do nagrania wokalu.');
    }
  }
}
