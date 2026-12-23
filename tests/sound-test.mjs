import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { SoundManager } from '../src/sound-manager.js';

// Run npm run build first; this checks the files actually shipped to players.
test('production build ships and references all built-in sound files', async () => {
  const assets = new URL('../dist/assets/', import.meta.url);
  const files = await readdir(assets);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const emitted = await Promise.all(files.map(async name => ({ name, bytes: await readFile(new URL(name, assets)) })));
  const scripts = emitted.filter(file => file.name.endsWith('.js')).map(file => file.bytes.toString()).join('\n');
  const manager = new SoundManager();
  for (const item of manager.builtinSoundList) {
    const original = await readFile(new URL(`../sounds/${item.id}.wav`, import.meta.url));
    const asset = emitted.find(file => hash(file.bytes) === hash(original));
    assert.ok(asset, `${item.id}: original WAV is missing from the production build`);
    assert.ok(scripts.includes(asset.name), `${item.id}: built app must reference the emitted WAV`);
  }
});

test('only the selected sounds are downloaded, and failed downloads still provide audible buffers', async t => {
  const sources = [];
  const destination = {};
  const gain = { gain: { setValueAtTime() {} }, connect(target) { assert.equal(target, destination); } };
  class AudioContext {
    state = 'running';
    currentTime = 0;
    sampleRate = 44100;
    destination = destination;
    createGain() { return gain; }
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return { sampleRate, getChannelData: () => data };
    }
    createBufferSource() {
      const source = {
        connect(target) { assert.equal(target, gain); },
        start() { this.started = true; },
        disconnect() { this.disconnected = true; },
      };
      sources.push(source);
      return source;
    }
  }
  const previousWindow = globalThis.window;
  globalThis.window = { AudioContext, addEventListener() {} };
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  const { mock: downloads } = t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 404 }));
  t.mock.method(console, 'warn', () => {});

  const manager = new SoundManager();
  await manager.init();
  assert.deepEqual([...manager.sounds.keys()], ['cha-ching'], 'Start must load only the selected sound');
  assert.equal(downloads.callCount(), 1);
  const second = manager.builtinSoundList.find(item => item.id !== 'cha-ching');
  const loading = manager.setActiveSound(second.id);
  manager.playScoreSound();
  assert.equal(sources.pop().buffer, manager.sounds.get('cha-ching').buffer, 'A basket during loading still makes a sound');
  await loading;
  await manager.setActiveSound(second.id);
  assert.equal(downloads.callCount(), 2, 'A loaded sound must not be downloaded again');
  await manager.setActiveSound('missing');
  assert.equal(manager.activeSoundId, second.id);

  await manager.setActiveSound('random');
  assert.equal(downloads.callCount(), manager.builtinSoundList.length);
  assert.equal(manager.sounds.size, manager.builtinSoundList.length, 'All built-in choices need a working fallback');
  for (const item of manager.builtinSoundList) {
    const buffer = manager.sounds.get(item.id).buffer;
    assert.ok(buffer.getChannelData(0).some(sample => Math.abs(sample) > 0.01), `${item.id}: fallback must contain sound`);
    await manager.setActiveSound(item.id);
    manager.playScoreSound();
    assert.equal(sources.at(-1).buffer, buffer);
    assert.equal(sources.at(-1).started, true);
    sources.at(-1).onended();
    assert.equal(sources.at(-1).disconnected, true, 'Ended sources must be cleaned up');
  }
  await manager.setActiveSound('random');
  manager.playScoreSound();
  assert.equal(sources.length, manager.builtinSoundList.length + 1);
  assert.equal(sources.at(-1).started, true);
});
