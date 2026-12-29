/**
 * Server-Sent Events (SSE) hub broadcasting live Domain Events (JSON_STREAM)
 * and session updates from the EventBus to connected browser clients.
 */
export class StreamingHub {
  constructor({ eventBus, sessionStore }) {
    this.eventBus = eventBus;
    this.sessionStore = sessionStore;
    this.clients = new Set();

    this.unsubscribe = this.eventBus.on('*', (event) => {
      this.broadcast('stream', event);
      if (event.type === 'session.updated' || event.type === 'session.undo' || event.type === 'session.redo') {
        this.broadcast('session', this.sessionStore.getSnapshot());
      }
    });
  }

  attach(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const client = { res };
    this.clients.add(client);

    // Send initial hydration snapshot + recent JSON_STREAM log
    this.sendTo(client, 'init', {
      session: this.sessionStore.getSnapshot(),
      history: this.eventBus.getHistory(40),
      stats: this.eventBus.getModuleStats(),
    });

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        this.clients.delete(client);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      this.clients.delete(client);
    });
  }

  sendTo(client, eventName, data) {
    try {
      client.res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      this.clients.delete(client);
    }
  }

  broadcast(eventName, data) {
    for (const client of this.clients) {
      this.sendTo(client, eventName, data);
    }
  }

  clientCount() {
    return this.clients.size;
  }

  dispose() {
    this.unsubscribe?.();
    for (const client of this.clients) {
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }
}
