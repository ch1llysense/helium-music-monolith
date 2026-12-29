import { interpretPromptOffline } from './internal/offline-interpreter.mjs';
import { interpretPromptWithGemini } from './internal/gemini-adapter.mjs';

export class AIComposer {
  constructor({ toolRegistry, commandBus, voiceHumPipeline, sessionStore, eventBus }) {
    this.toolRegistry = toolRegistry;
    this.commandBus = commandBus;
    this.voiceHumPipeline = voiceHumPipeline;
    this.sessionStore = sessionStore;
    this.eventBus = eventBus;
  }

  getModeInfo() {
    const hasKey = Boolean(process.env.GEMINI_API_KEY);
    return {
      mode: hasKey ? 'gemini-api' : 'offline-pl-en',
      model: hasKey ? (process.env.GEMINI_MODEL || 'gemini-2.5-flash') : 'helium-local-interpreter',
      geminiConfigured: hasKey,
    };
  }

  async composeFromPrompt(promptText, { source = 'prompt', language = 'auto' } = {}) {
    const utterance = this.voiceHumPipeline.logUtterance(promptText, { language });
    if (!utterance.text) {
      return { ok: false, reply: 'Pusta komenda.', results: [], state: this.sessionStore.getSnapshot() };
    }

    if (utterance.isReaction) {
      return {
        ok: true,
        reactionOnly: true,
        provider: 'voice-gate',
        reply: 'Reakcja zapisana w JSON_STREAM (bez uruchamiania narzędzi).',
        results: [],
        state: this.sessionStore.getSnapshot(),
      };
    }

    const state = this.sessionStore.getSnapshot();
    let plan = null;

    if (process.env.GEMINI_API_KEY) {
      try {
        plan = await interpretPromptWithGemini({
          prompt: utterance.text,
          state,
          tools: this.toolRegistry.list(),
          apiKey: process.env.GEMINI_API_KEY,
          model: process.env.GEMINI_MODEL,
        });
      } catch (err) {
        this.eventBus.emit(
          'ai.fallback',
          { reason: err.message },
          { source: 'ai-composer', level: 'warn' }
        );
      }
    }

    if (!plan) {
      plan = interpretPromptOffline(utterance.text, state);
    }

    if (!plan.calls || plan.calls.length === 0) {
      return {
        ok: true,
        provider: plan.provider,
        reply: plan.reply,
        results: [],
        state: this.sessionStore.getSnapshot(),
      };
    }

    const resolved = this.toolRegistry.resolveCalls(plan.calls);
    const tx = this.commandBus.runTransaction(resolved, {
      origin: source === 'voice' ? 'voice-hum' : 'ai-composer',
      label: `${source}: ${utterance.text.slice(0, 40)}`,
    });

    this.eventBus.emit(
      'ai.turn_completed',
      {
        provider: plan.provider,
        toolCalls: plan.calls.map((c) => c.name),
      },
      { source: 'ai-composer' }
    );

    return {
      ok: true,
      provider: plan.provider,
      reply: plan.reply,
      results: tx.results,
      state: tx.state,
    };
  }
}
