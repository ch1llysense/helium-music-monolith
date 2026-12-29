/**
 * Pure-JS Standard MIDI File (Format 1) binary encoder.
 * Zero dependencies — outputs a valid multi-track .mid buffer ready for Ableton/FL/Logic.
 */
function encodeVarLen(value) {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

function uint32BE(n) {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function uint16BE(n) {
  return [(n >>> 8) & 0xff, n & 0xff];
}

function encodeTrackChunk(events) {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const delta = Math.max(0, ev.tick - prevTick);
    body.push(...encodeVarLen(delta), ...ev.bytes);
    prevTick = ev.tick;
  }
  // End of track meta event
  body.push(0x00, 0xff, 0x2f, 0x00);
  return Buffer.from([0x4d, 0x54, 0x72, 0x6b, ...uint32BE(body.length), ...body]);
}

function textMeta(type, str) {
  const buf = Buffer.from(String(str), 'utf8');
  return [0xff, type, ...encodeVarLen(buf.length), ...buf];
}

export function exportSessionToMidi(session) {
  const ticksPerBeat = 480;
  const bpm = Math.max(40, Math.min(240, Number(session.bpm || 122)));
  const mpq = Math.round(60_000_000 / bpm);

  const tempoTrack = encodeTrackChunk([
    { tick: 0, order: 0, bytes: textMeta(0x03, session.name || 'Helium Music Studio') },
    { tick: 0, order: 1, bytes: [0xff, 0x51, 0x03, (mpq >>> 16) & 0xff, (mpq >>> 8) & 0xff, mpq & 0xff] },
    { tick: 0, order: 2, bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] },
  ]);

  const trackChunks = [tempoTrack];
  for (const track of Object.values(session.tracks || {})) {
    if (!track.notes || track.notes.length === 0) continue;
    const ch = Math.max(0, Math.min(15, (track.channel || 1) - 1));
    const events = [{ tick: 0, order: 0, bytes: textMeta(0x03, track.name || track.id) }];

    for (const n of track.notes) {
      const startTick = Math.round(n.startBeat * ticksPerBeat);
      const endTick = Math.max(startTick + 10, Math.round((n.startBeat + n.duration) * ticksPerBeat));
      const pitch = Math.max(0, Math.min(127, Math.round(n.midi)));
      const vel = Math.max(1, Math.min(127, Math.round((n.velocity ?? 0.8) * 127)));
      events.push({ tick: startTick, order: 2, bytes: [0x90 | ch, pitch, vel] });
      events.push({ tick: endTick, order: 1, bytes: [0x80 | ch, pitch, 0x00] });
    }
    trackChunks.push(encodeTrackChunk(events));
  }

  const header = Buffer.from([
    0x4d, 0x54, 0x68, 0x64,
    ...uint32BE(6),
    ...uint16BE(1),
    ...uint16BE(trackChunks.length),
    ...uint16BE(ticksPerBeat),
  ]);

  return Buffer.concat([header, ...trackChunks]);
}
