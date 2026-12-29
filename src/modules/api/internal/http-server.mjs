import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DomainError, ValidationError } from '../../../core/index.mjs';
import { exportSessionToMidi, PATCH_OPTIONS } from '../../session/index.mjs';
import { listPresets } from '../../presets/index.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const MAX_BODY_BYTES = 1_500_000;

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        req.destroy();
        reject(new ValidationError('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ValidationError('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function getArchitectureMetadata(deps) {
  return {
    architecture: 'Modular Monolith',
    runtime: `Node.js ${process.version}`,
    dependencies: 0,
    modules: [
      { id: 'core', role: 'EventBus, CommandBus (atomic transactions), DomainErrors' },
      { id: 'music-theory', role: 'Scales, chord voicings, generators, hum-to-MIDI quantization' },
      { id: 'session', role: 'Looping DAW aggregate, undo/redo stacks, JSON repo, .mid exporter' },
      { id: 'presets', role: 'Curated starter sessions (Helium Disco 1979, Synthwave, House, Funk)' },
      { id: 'studio-tools', role: `${deps.toolRegistry.list().length} unified tools shared by UI, Voice, AI & MCP` },
      { id: 'voice-hum', role: 'Timestamped speech log, reaction filter & hum transcription pipeline' },
      { id: 'ai-composer', role: 'Offline PL/EN interpreter + optional Gemini Helium API adapter' },
      { id: 'streaming', role: 'Real-time SSE hub pushing JSON_STREAM & session deltas' },
      { id: 'api', role: 'HTTP REST + SSE + MCP JSON-RPC + static studio server' },
    ],
    eventCounts: deps.eventBus.getModuleStats(),
    connectedClients: deps.streamingHub.clientCount(),
    aiMode: deps.aiComposer.getModeInfo(),
    toolCount: deps.toolRegistry.list().length,
  };
}

export function createStudioServer(deps) {
  const {
    publicDir,
    eventBus,
    commandBus,
    sessionStore,
    sessionRepository,
    toolRegistry,
    voiceHumPipeline,
    aiComposer,
    streamingHub,
  } = deps;

  const resolvedPublic = path.resolve(publicDir);

  async function handleMcp(req, res) {
    const rpc = await readJsonBody(req);
    const { id = null, method, params = {} } = rpc;

    if (method === 'initialize') {
      return sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          serverInfo: { name: 'helium-music-monolith', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
    }

    if (method === 'tools/list') {
      return sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          tools: toolRegistry.list().map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.parameters,
          })),
        },
      });
    }

    if (method === 'tools/call') {
      const resolved = toolRegistry.resolveCalls([{ name: params.name, args: params.arguments || {} }]);
      const tx = commandBus.runTransaction(resolved, {
        origin: 'mcp',
        label: `mcp: ${params.name}`,
      });
      return sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(tx.results[0]?.result ?? { ok: true }) }],
          isError: false,
        },
      });
    }

    return sendJson(res, 404, {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }

  async function handleApi(req, res, url) {
    const { pathname } = url;
    const method = req.method || 'GET';

    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, ts: new Date().toISOString() });
    }

    if (method === 'GET' && pathname === '/api/stream') {
      return streamingHub.attach(req, res);
    }

    if (method === 'GET' && pathname === '/api/session') {
      return sendJson(res, 200, {
        session: sessionStore.getSnapshot(),
        presets: listPresets(),
        patchOptions: PATCH_OPTIONS,
        tools: toolRegistry.list(),
        ai: aiComposer.getModeInfo(),
        events: eventBus.getHistory(50),
        architecture: getArchitectureMetadata(deps),
      });
    }

    if (method === 'GET' && pathname === '/api/architecture') {
      return sendJson(res, 200, getArchitectureMetadata(deps));
    }

    if (method === 'GET' && pathname === '/api/tools') {
      return sendJson(res, 200, { tools: toolRegistry.list() });
    }

    if (method === 'POST' && pathname === '/api/tools/run') {
      const body = await readJsonBody(req);
      const rawCalls = Array.isArray(body.calls)
        ? body.calls
        : body.name
          ? [{ name: body.name, args: body.args || {} }]
          : [];
      const resolved = toolRegistry.resolveCalls(rawCalls);
      const tx = commandBus.runTransaction(resolved, {
        origin: body.origin || 'ui',
        label: body.label,
        skipUndo: Boolean(body.skipUndo),
      });
      return sendJson(res, 200, {
        ok: true,
        results: tx.results,
        state: tx.state,
      });
    }

    if (method === 'POST' && pathname === '/api/prompt') {
      const body = await readJsonBody(req);
      const result = await aiComposer.composeFromPrompt(body.text, {
        source: body.source || 'prompt',
        language: body.language || 'auto',
      });
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/hum/transcribe') {
      const body = await readJsonBody(req);
      const tx = voiceHumPipeline.transcribeHum({
        notes: body.notes || [],
        demo: Boolean(body.demo),
        timingMode: body.timingMode || 'on_beat',
        grid: body.grid || '1/16',
      });
      return sendJson(res, 200, { ok: true, results: tx.results, state: tx.state });
    }

    if (method === 'POST' && pathname === '/api/undo') {
      const next = sessionStore.undo();
      if (!next) return sendJson(res, 200, { ok: false, state: sessionStore.getSnapshot() });
      eventBus.emit('session.undo', { version: next.version }, { source: 'session' });
      return sendJson(res, 200, { ok: true, state: next });
    }

    if (method === 'POST' && pathname === '/api/redo') {
      const next = sessionStore.redo();
      if (!next) return sendJson(res, 200, { ok: false, state: sessionStore.getSnapshot() });
      eventBus.emit('session.redo', { version: next.version }, { source: 'session' });
      return sendJson(res, 200, { ok: true, state: next });
    }

    if (method === 'GET' && pathname === '/api/sessions') {
      const items = await sessionRepository.list();
      return sendJson(res, 200, { sessions: items });
    }

    if (method === 'POST' && pathname === '/api/sessions/save') {
      const body = await readJsonBody(req);
      const snapshot = sessionStore.getSnapshot();
      if (body.name) snapshot.name = String(body.name).trim();
      const saved = await sessionRepository.save(snapshot);
      eventBus.emit('session.saved', saved, { source: 'session' });
      return sendJson(res, 200, { ok: true, saved });
    }

    if (method === 'POST' && pathname === '/api/sessions/load') {
      const body = await readJsonBody(req);
      const loaded = await sessionRepository.load(body.id);
      const next = sessionStore.loadState(loaded);
      eventBus.emit('session.updated', { version: next.version, label: `load:${body.id}` }, { source: 'session' });
      return sendJson(res, 200, { ok: true, state: next });
    }

    if (method === 'GET' && pathname === '/api/export/midi') {
      const snap = sessionStore.getSnapshot();
      const buf = exportSessionToMidi(snap);
      const filename = `${(snap.name || 'helium-studio').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.mid`;
      eventBus.emit('export.midi', { filename, bytes: buf.length }, { source: 'session' });
      res.writeHead(200, {
        'Content-Type': 'audio/midi',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': buf.length,
      });
      return res.end(buf);
    }

    if (method === 'POST' && pathname === '/mcp') {
      return handleMcp(req, res);
    }

    return sendJson(res, 404, { error: `Unknown endpoint: ${pathname}` });
  }

  async function handleStatic(res, pathname) {
    const cleanPath = pathname === '/' ? '/index.html' : pathname;
    const safeTarget = path.resolve(resolvedPublic, `.${path.posix.normalize(cleanPath)}`);
    if (!safeTarget.startsWith(resolvedPublic)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    try {
      const data = await readFile(safeTarget);
      const ext = path.extname(safeTarget).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204);
        return res.end();
      }
      if (url.pathname.startsWith('/api/') || url.pathname === '/mcp') {
        res.on('finish', () => {
          if (res.statusCode >= 400) {
            console.warn(`[HTTP] ${req.method} ${url.pathname} -> ${res.statusCode}`);
          }
        });
        await handleApi(req, res, url);
      } else {
        await handleStatic(res, url.pathname);
      }
    } catch (err) {
      if (err instanceof DomainError) {
        return sendJson(res, err.status, {
          error: err.message,
          code: err.code,
          details: err.details,
        });
      }
      console.error('[HTTP Server] unhandled error:', err);
      return sendJson(res, 500, { error: 'Internal server error' });
    }
  });
}
