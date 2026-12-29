import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { createApplication } from '../src/main.mjs';
import { quantizeHumEvents, generateDemoHumPhrase } from '../src/modules/music-theory/index.mjs';
import { exportSessionToMidi } from '../src/modules/session/index.mjs';

test('Unified 18-tool registry is complete and atomic undo/redo works', () => {
  const app = createApplication({ dataDir: path.join(os.tmpdir(), 'helium-test-1') });
  const tools = app.toolRegistry.list();
  assert.equal(tools.length, 18);

  const initialBpm = app.sessionStore.getSnapshot().bpm;
  assert.equal(initialBpm, 122);

  // Execute multi-tool atomic transaction
  const resolved = app.toolRegistry.resolveCalls([
    { name: 'set_tempo', args: { bpm: 132 } },
    { name: 'change_patch', args: { trackId: 'chords', patch: 'disco_piano' } },
  ]);
  const tx = app.commandBus.runTransaction(resolved, { origin: 'test', label: 'combo' });
  assert.equal(tx.state.bpm, 132);
  assert.equal(tx.state.tracks.chords.patch, 'disco_piano');
  assert.equal(tx.state.canUndo, true);

  // ONE undo reverts BOTH tool calls cleanly!
  const undone = app.sessionStore.undo();
  assert.equal(undone.bpm, 122);
  assert.equal(undone.tracks.chords.patch, 'phaser_organ');
});

test('AI Composer handles Polish & English prompts and filters reactions', async () => {
  const app = createApplication({ dataDir: path.join(os.tmpdir(), 'helium-test-2') });

  // Reaction should NOT mutate session or run tools
  const reaction = await app.aiComposer.composeFromPrompt('Sztos!', { source: 'voice' });
  assert.equal(reaction.reactionOnly, true);
  assert.equal(reaction.results.length, 0);

  // Polish command: tempo + organ + bass + arpeggio
  const res = await app.aiComposer.composeFromPrompt(
    'Zmień na organy z phaserem, dodaj linię basu, iskrzące arpeggio i ustaw 128 BPM',
    { source: 'voice' }
  );
  assert.equal(res.ok, true);
  assert.equal(res.state.bpm, 128);
  assert.equal(res.state.tracks.chords.patch, 'phaser_organ');
  assert.ok(res.state.tracks.bass.notes.length > 0);
  assert.ok(res.state.tracks.arp.notes.length > 0);

  // Check JSON_STREAM captured voice.prompt + compose events
  const events = app.eventBus.getHistory(30);
  assert.ok(events.some((e) => e.type === 'voice.prompt'));
  assert.ok(events.some((e) => e.type === 'compose.generate_bassline'));
});

test('Hum-to-MIDI quantization aligns vocal drift onto scale and beat grid', () => {
  const raw = generateDemoHumPhrase('C minor');
  const quantized = quantizeHumEvents(raw, { key: 'C minor', barCount: 4, timingMode: 'on_beat', grid: '1/16' });
  assert.ok(quantized.length >= 10);
  assert.equal(quantized[0].startBeat, 0);
  assert.ok(quantized.every((n) => typeof n.hz === 'number' && n.note.length >= 2));
});

test('Standard MIDI File exporter produces valid Format 1 .mid binary', () => {
  const app = createApplication({ dataDir: path.join(os.tmpdir(), 'helium-test-3') });
  const midiBuf = exportSessionToMidi(app.sessionStore.getSnapshot());
  assert.equal(midiBuf.subarray(0, 4).toString('ascii'), 'MThd');
  assert.ok(midiBuf.length > 200);
});

test('HTTP API and MCP JSON-RPC endpoints respond properly', async () => {
  const app = createApplication({ dataDir: path.join(os.tmpdir(), 'helium-test-4') });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);

    const arch = await fetch(`${base}/api/architecture`).then((r) => r.json());
    assert.equal(arch.architecture, 'Modular Monolith');
    assert.equal(arch.toolCount, 18);

    const mcpList = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }).then((r) => r.json());
    assert.equal(mcpList.result.tools.length, 18);

    const mcpCall = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'set_tempo', arguments: { bpm: 118 } },
      }),
    }).then((r) => r.json());
    assert.equal(mcpCall.result.isError, false);
    assert.equal(app.sessionStore.getSnapshot().bpm, 118);

    const midiRes = await fetch(`${base}/api/export/midi`);
    assert.equal(midiRes.status, 200);
    assert.equal(midiRes.headers.get('content-type'), 'audio/midi');

    const promptRes = await fetch(`${base}/api/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Dodaj bas', source: 'voice' }),
    });
    assert.equal(promptRes.status, 200);
    const promptJson = await promptRes.json();
    assert.equal(promptJson.ok, true);

    const sessionsRes = await fetch(`${base}/api/sessions`);
    assert.equal(sessionsRes.status, 200);

    const humRes = await fetch(`${base}/api/hum/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demo: true, timingMode: 'on_beat' }),
    });
    assert.equal(humRes.status, 200);

    const favRes = await fetch(`${base}/favicon.ico`);
    assert.equal(favRes.status, 204);
  } finally {
    app.streamingHub.dispose();
    await new Promise((resolve) => app.server.close(resolve));
  }
});
