import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const bridgeSource = readFileSync(
  new URL('../../cep-extension/js/bridge.js', import.meta.url),
  'utf8'
);

const FOLDER = '/Users/test/Documents/ae-mcp-commands';

type HostReply = (result: string) => void;

class FakeCSEvent {
  data: unknown;
  constructor(public type: string, public scope: string) {}
}

function loadBridgeScript() {
  const context = vm.createContext({ JSON, CSEvent: FakeCSEvent });
  vm.runInContext(bridgeSource, context);
  return context;
}

function createHarness(options: { files?: string[]; fileSystem?: 'missing' | 'throws' } = {}) {
  const context = loadBridgeScript();
  const hostCalls: Array<{ script: string; reply: HostReply }> = [];
  const listeners: Record<string, (event?: unknown) => void> = {};
  const published: Array<Record<string, unknown>> = [];
  const scheduled: Array<{ tick: () => void; interval: number }> = [];
  const unlinked: string[] = [];
  let files = options.files ?? [];

  const csInterface = {
    evalScript(script: string, reply: HostReply) {
      hostCalls.push({ script, reply });
    },
    addEventListener(type: string, handler: (event?: unknown) => void) {
      listeners[type] = handler;
    },
    dispatchEvent(event: FakeCSEvent) {
      published.push(JSON.parse(event.data as string));
    }
  };

  const fileSystem = options.fileSystem === 'missing' ? null : {
    readdirSync(folder: string) {
      assert.equal(folder, FOLDER);
      if (options.fileSystem === 'throws') throw new Error('EACCES');
      return files;
    },
    unlinkSync(targetPath: string) {
      unlinked.push(targetPath);
    }
  };

  const bridge = context.createBridge(csInterface, fileSystem, (tick: () => void, interval: number) => {
    scheduled.push({ tick, interval });
    return scheduled.length;
  });

  function replyToLastHostCall(result: unknown) {
    const call = hostCalls[hostCalls.length - 1];
    call.reply(typeof result === 'string' ? result : JSON.stringify(result));
  }

  function startRunning() {
    bridge.start();
    assert.equal(hostCalls[hostCalls.length - 1].script, 'initMCP()');
    replyToLastHostCall({ success: true, folder: FOLDER });
  }

  function processCommandCalls() {
    return hostCalls.filter(call => call.script === 'processCommands()').length;
  }

  return {
    context,
    bridge,
    hostCalls,
    listeners,
    published,
    scheduled,
    unlinked,
    setFiles: (next: string[]) => { files = next; },
    replyToLastHostCall,
    startRunning,
    processCommandCalls,
    lastStatus: () => published[published.length - 1]
  };
}

describe('CEP background bridge', () => {
  it('initializes the host, schedules command checks and reports running', () => {
    const harness = createHarness();
    harness.startRunning();

    assert.equal(harness.scheduled.length, 1);
    assert.equal(harness.scheduled[0].interval, harness.context.COMMAND_CHECK_INTERVAL_MS);
    assert.equal(harness.lastStatus().running, true);
    assert.equal(harness.lastStatus().folder, FOLDER);
    assert.equal(harness.lastStatus().idleChecksSkipHost, true);
  });

  it('does not call After Effects while no command files are waiting', () => {
    const harness = createHarness({ files: ['a.json.response', 'b.json.processed', '.DS_Store'] });
    harness.startRunning();

    for (let i = 0; i < 20; i++) harness.bridge.tick();

    assert.equal(harness.processCommandCalls(), 0);
  });

  it('processes waiting commands once at a time and counts them', () => {
    const harness = createHarness({ files: ['client_1_cmd_1.json'] });
    harness.startRunning();

    harness.bridge.tick();
    harness.bridge.tick();
    harness.bridge.tick();
    assert.equal(harness.processCommandCalls(), 1);

    harness.replyToLastHostCall({ processed: 1 });
    assert.equal(harness.lastStatus().processedCount, 1);

    harness.setFiles(['client_1_cmd_1.json.processed']);
    harness.bridge.tick();
    assert.equal(harness.processCommandCalls(), 1);
  });

  it('quarantines and unlinks stuck .json files after 3 empty replies to prevent infinite evalScript loops', () => {
    const harness = createHarness({ files: ['stuck_cmd.json'] });
    harness.startRunning();

    for (let attempt = 1; attempt <= 3; attempt++) {
      harness.bridge.tick();
      assert.equal(harness.processCommandCalls(), attempt);
      harness.replyToLastHostCall({ processed: 0, hasMore: false });
    }

    assert.deepEqual(harness.unlinked, [`${FOLDER}/stuck_cmd.json`]);

    // Even if unlink failed on disk and the filename persists, subsequent ticks skip AE completely
    for (let i = 0; i < 10; i++) harness.bridge.tick();
    assert.equal(harness.processCommandCalls(), 3);
  });

  it('reports a broken host reply and keeps listening', () => {
    const harness = createHarness({ files: ['client_1_cmd_1.json'] });
    harness.startRunning();

    harness.bridge.tick();
    harness.replyToLastHostCall('EvalScript error.');
    assert.match(String(harness.lastStatus().lastError), /EvalScript error/);

    harness.bridge.tick();
    assert.equal(harness.processCommandCalls(), 2);
  });

  it('falls back to asking After Effects every tick when Node fs is unavailable', () => {
    const harness = createHarness({ fileSystem: 'missing' });
    harness.startRunning();

    harness.bridge.tick();
    harness.replyToLastHostCall({ processed: 0 });
    harness.bridge.tick();

    assert.equal(harness.processCommandCalls(), 2);
    assert.equal(harness.lastStatus().idleChecksSkipHost, false);
  });

  it('asks After Effects when the folder cannot be listed', () => {
    const harness = createHarness({ fileSystem: 'throws' });
    harness.startRunning();

    harness.bridge.tick();

    assert.equal(harness.processCommandCalls(), 1);
  });

  it('stops and restarts from panel events without a second timer', () => {
    const harness = createHarness({ files: ['client_1_cmd_1.json'] });
    harness.startRunning();

    harness.listeners[harness.context.BRIDGE_EVENTS.stop]();
    assert.equal(harness.lastStatus().running, false);
    harness.bridge.tick();
    assert.equal(harness.processCommandCalls(), 0);

    harness.listeners[harness.context.BRIDGE_EVENTS.start]();
    harness.replyToLastHostCall({ success: true, folder: FOLDER });
    harness.bridge.tick();

    assert.equal(harness.scheduled.length, 1);
    assert.equal(harness.processCommandCalls(), 1);
  });

  it('answers status requests from the panel', () => {
    const harness = createHarness();
    harness.startRunning();
    const before = harness.published.length;

    harness.listeners[harness.context.BRIDGE_EVENTS.statusRequest]();

    assert.equal(harness.published.length, before + 1);
    assert.equal(harness.lastStatus().running, true);
  });

  it('initializes once when start is requested twice', () => {
    const harness = createHarness();
    harness.bridge.start();
    harness.bridge.start();

    assert.equal(harness.hostCalls.filter(call => call.script === 'initMCP()').length, 1);
  });

  it('reports a failed initialization and retries until the host is ready', () => {
    const harness = createHarness({ files: ['client_1_cmd_1.json'] });
    const initCalls = () => harness.hostCalls.filter(call => call.script === 'initMCP()').length;
    harness.bridge.start();
    harness.replyToLastHostCall('EvalScript error.');

    assert.equal(harness.lastStatus().running, false);
    assert.match(String(harness.lastStatus().lastError), /initMCP failed/);

    for (let i = 1; i < harness.context.INIT_RETRY_TICKS; i++) harness.bridge.tick();
    assert.equal(initCalls(), 1);
    harness.bridge.tick();
    assert.equal(initCalls(), 2);

    harness.replyToLastHostCall({ success: true, folder: FOLDER });
    assert.equal(harness.lastStatus().running, true);
    assert.equal(harness.lastStatus().lastError, null);
    harness.bridge.tick();
    assert.equal(harness.processCommandCalls(), 1);
  });

  it('stays stopped when stop arrives before initialization finishes', () => {
    const harness = createHarness({ files: ['client_1_cmd_1.json'] });
    harness.bridge.start();
    harness.listeners[harness.context.BRIDGE_EVENTS.stop]();
    harness.replyToLastHostCall({ success: true, folder: FOLDER });

    assert.equal(harness.lastStatus().running, false);
    for (let i = 0; i < 20; i++) harness.bridge.tick();
    assert.equal(harness.processCommandCalls(), 0);
    assert.equal(harness.hostCalls.length, 1);
  });

  it('reads panel event data sent as a string or an object', () => {
    const { parseEventData } = loadBridgeScript();

    assert.deepEqual({ ...parseEventData({ data: '{"running":true}' }) }, { running: true });
    assert.deepEqual(parseEventData({ data: { running: false } }), { running: false });
    assert.equal(parseEventData({ data: '' }), null);
    assert.equal(parseEventData({ data: 'not json' }), null);
  });
});
