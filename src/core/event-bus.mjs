import { randomUUID } from 'node:crypto';

/**
 * In-process Domain Event Bus for the Modular Monolith.
 * Doubles as the source for the live JSON_STREAM telemetry overlay.
 */
export class EventBus {
  constructor({ maxHistory = 160 } = {}) {
    this.listeners = new Map();
    this.wildcardListeners = new Set();
    this.history = [];
    this.maxHistory = maxHistory;
    this.startedAt = Date.now();
    this.countsByModule = new Map();
  }

  on(type, handler) {
    if (type === '*') {
      this.wildcardListeners.add(handler);
      return () => this.wildcardListeners.delete(handler);
    }
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  emit(type, payload = {}, meta = {}) {
    const elapsedSec = Number(((Date.now() - this.startedAt) / 1000).toFixed(2));
    const source = meta.source ?? 'core';
    const event = {
      id: randomUUID().slice(0, 8),
      type,
      t: elapsedSec,
      ts: new Date().toISOString(),
      source,
      level: meta.level ?? 'info',
      payload,
    };

    this.history.push(event);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    this.countsByModule.set(source, (this.countsByModule.get(source) ?? 0) + 1);

    const exact = this.listeners.get(type);
    if (exact) {
      for (const fn of exact) {
        try {
          fn(event);
        } catch (err) {
          console.error(`[EventBus] listener failed for ${type}:`, err);
        }
      }
    }
    for (const fn of this.wildcardListeners) {
      try {
        fn(event);
      } catch (err) {
        console.error(`[EventBus] wildcard listener failed for ${type}:`, err);
      }
    }

    return event;
  }

  getHistory(limit = 60) {
    return this.history.slice(-limit);
  }

  getModuleStats() {
    return Object.fromEntries(this.countsByModule.entries());
  }

  resetClock() {
    this.startedAt = Date.now();
  }
}
