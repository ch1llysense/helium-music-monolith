import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandBus, EventBus } from './core/index.mjs';
import { SessionRepository, SessionStore } from './modules/session/index.mjs';
import { buildPresetSession } from './modules/presets/index.mjs';
import { createToolRegistry } from './modules/studio-tools/index.mjs';
import { VoiceHumPipeline } from './modules/voice-hum/index.mjs';
import { AIComposer } from './modules/ai-composer/index.mjs';
import { StreamingHub } from './modules/streaming/index.mjs';
import { createStudioServer } from './modules/api/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Composition Root for the Helium Music Modular Monolith.
 * Instantiates every bounded module and wires explicit dependencies in-process.
 */
export function createApplication(options = {}) {
  const dataDir = options.dataDir || path.join(ROOT_DIR, 'data', 'sessions');
  const publicDir = options.publicDir || path.join(ROOT_DIR, 'public');

  const eventBus = new EventBus();
  const initialSession = buildPresetSession(options.initialPreset || 'helium_disco');
  const sessionStore = new SessionStore(initialSession);
  const sessionRepository = new SessionRepository(dataDir);
  const commandBus = new CommandBus({ sessionStore, eventBus });
  const toolRegistry = createToolRegistry();
  const voiceHumPipeline = new VoiceHumPipeline({ eventBus, commandBus, toolRegistry });
  const aiComposer = new AIComposer({
    toolRegistry,
    commandBus,
    voiceHumPipeline,
    sessionStore,
    eventBus,
  });
  const streamingHub = new StreamingHub({ eventBus, sessionStore });

  eventBus.emit(
    'system.boot',
    {
      architecture: 'modular-monolith',
      preset: initialSession.id,
      bpm: initialSession.bpm,
      key: initialSession.key,
      tools: toolRegistry.list().length,
      aiMode: aiComposer.getModeInfo().mode,
    },
    { source: 'core' }
  );

  const server = createStudioServer({
    publicDir,
    eventBus,
    commandBus,
    sessionStore,
    sessionRepository,
    toolRegistry,
    voiceHumPipeline,
    aiComposer,
    streamingHub,
  });

  return {
    server,
    eventBus,
    sessionStore,
    commandBus,
    toolRegistry,
    voiceHumPipeline,
    aiComposer,
    streamingHub,
  };
}

// Direct CLI entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4321);
  const host = process.env.HOST || '0.0.0.0';
  const app = createApplication();

  app.server.listen(port, host, () => {
    console.log('');
    console.log('  HELIUM · MUSIC STUDIO (Modular Monolith)');
    console.log(`  Studio UI   : http://localhost:${port}`);
    console.log(`  MCP Endpoint: http://localhost:${port}/mcp`);
    console.log(`  SSE Stream  : http://localhost:${port}/api/stream`);
    console.log(`  AI Mode     : ${app.aiComposer.getModeInfo().mode}`);
    console.log('');
  });

  const shutdown = () => {
    app.streamingHub.dispose();
    app.server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
