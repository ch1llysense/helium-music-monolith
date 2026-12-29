const REACTION_ONLY_REGEX = /^(nice|sick|dope|cool|awesome|fire|yeah|yes|yup|wow|whoa|oh|aha|ok|okay|mm+|hm+|super|ekstra|nieźle|niezle|sztos|wow|spoko|świetnie|swietnie|fajne|dobrze|mega|kozak|git|tak)[!.?,\s]*$/i;

export class VoiceHumPipeline {
  constructor({ eventBus, commandBus, toolRegistry }) {
    this.eventBus = eventBus;
    this.commandBus = commandBus;
    this.toolRegistry = toolRegistry;
  }

  logUtterance(text, meta = {}) {
    const clean = String(text || '').trim();
    const isReaction = REACTION_ONLY_REGEX.test(clean);
    this.eventBus.emit(
      'voice.prompt',
      {
        text: clean,
        engine: 'voice_engine',
        reactionOnly: isReaction,
        language: meta.language || 'auto',
      },
      { source: 'voice-hum' }
    );
    return { text: clean, isReaction };
  }

  transcribeHum({ notes = [], demo = false, timingMode = 'on_beat', grid = '1/16' } = {}) {
    this.eventBus.emit(
      'transcribe.vocal_melody',
      {
        instrument: 'lead_synth',
        demo: Boolean(demo),
        inputCount: demo ? 'demo_phrase' : notes.length,
        timingMode,
      },
      { source: 'voice-hum' }
    );

    const calls = this.toolRegistry.resolveCalls([
      {
        name: 'transcribe_notes',
        args: { notes, demo, timingMode, grid },
      },
    ]);

    return this.commandBus.runTransaction(calls, {
      origin: 'voice-hum',
      label: demo ? 'Hum demo melody → topLine' : 'Transcribe hum → topLine',
    });
  }
}
