import { DomainError } from './errors.mjs';

/**
 * Atomic transactional Command Bus.
 * Every turn (single slider drag, AI multi-tool batch, hum transcription)
 * executes against a cloned snapshot of session state and commits as ONE
 * atomic undoable step.
 */
export class CommandBus {
  constructor({ sessionStore, eventBus }) {
    this.sessionStore = sessionStore;
    this.eventBus = eventBus;
  }

  /**
   * Execute one or more tool calls inside a single atomic transaction.
   * @param {Array<{ name: string, args: object, executor: Function }>} calls
   * @param {{ origin?: string, label?: string, skipUndo?: boolean }} options
   */
  runTransaction(calls, options = {}) {
    if (!Array.isArray(calls) || calls.length === 0) {
      return {
        committed: false,
        results: [],
        state: this.sessionStore.getSnapshot(),
      };
    }

    const origin = options.origin ?? 'ui';
    const label = options.label ?? calls.map((c) => c.name).join(' + ');
    const working = this.sessionStore.cloneState();
    const results = [];
    const stagedEvents = [];

    for (const call of calls) {
      if (typeof call.executor !== 'function') {
        throw new DomainError(`Missing executor for command "${call.name}"`, 'BAD_COMMAND', 500);
      }
      const res = call.executor(working, call.args ?? {});
      results.push({
        tool: call.name,
        args: call.args ?? {},
        result: res?.summary ?? res ?? { ok: true },
      });
      if (res?.event) {
        stagedEvents.push(res.event);
      }
    }

    const committedState = this.sessionStore.commitTransaction(working, {
      label,
      origin,
      skipUndo: Boolean(options.skipUndo),
    });

    for (const ev of stagedEvents) {
      this.eventBus.emit(ev.type, ev.payload, { source: ev.source ?? origin });
    }

    this.eventBus.emit(
      'session.updated',
      {
        version: committedState.version,
        label,
        origin,
        commands: calls.map((c) => c.name),
      },
      { source: 'session' }
    );

    return {
      committed: true,
      label,
      results,
      state: committedState,
    };
  }
}
