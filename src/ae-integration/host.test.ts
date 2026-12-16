import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const hostSource = readFileSync(
  new URL('../../cep-extension/jsx/host.jsx', import.meta.url),
  'utf8'
);

function createHost(failAt?: string) {
  const calls: string[] = [];
  const responses: Array<{ success: boolean; data?: unknown; error?: string }> = [];
  const context = vm.createContext({
    JSON,
    app: Object.fromEntries(
      ['beginSuppressDialogs', 'beginUndoGroup', 'endUndoGroup', 'endSuppressDialogs']
        .map(name => [name, () => {
          calls.push(name);
          if (name === failAt) throw new Error(name + ' failed');
        }])
    )
  });
  vm.runInContext(hostSource, context);
  context.writeSuccessResponse = (_file: unknown, data: unknown) => {
    assert.ok(_file, 'response must use the original command file');
    if (failAt === 'writeSuccessResponse') throw new Error('response write failed');
    responses.push({ success: true, data });
  };
  context.writeErrorResponse = (_file: unknown, error: string) => {
    if (failAt === 'writeErrorResponse') throw new Error('error response write failed');
    responses.push({ success: false, error });
  };
  context.markAsProcessed = () => {
    if (failAt === 'markAsProcessed') throw new Error('archive failed');
  };
  function process(script = '({ answer: 42 });') {
    return context.processCommandFile({
      open() {},
      read: () => JSON.stringify({ id: 'test', script }),
      close() {}
    });
  }
  return { context, calls, responses, process };
}

const balancedCalls = [
  'beginSuppressDialogs', 'beginUndoGroup', 'endUndoGroup', 'endSuppressDialogs'
];

describe('CEP host command cleanup', () => {
  it('returns script data and balances successful file commands', () => {
    const host = createHost();
    assert.equal(host.process(), 1);
    assert.equal((host.responses[0].data as { answer: number }).answer, 42);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
  });

  it('reports script errors and accepts the next command', () => {
    const host = createHost();
    assert.equal(host.process('throw new Error("script failed");'), 1);
    assert.match(host.responses[0].error!, /script failed/);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
    assert.equal(host.process(), 1);
  });

  it('does not repeat undo cleanup when a success response fails', () => {
    const host = createHost('writeSuccessResponse');
    assert.throws(() => host.process(), /response write failed/);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
    host.context.writeSuccessResponse = () => {};
    assert.equal(host.process(), 1);
  });

  it('releases the guard when an error response fails', () => {
    const host = createHost('writeErrorResponse');
    assert.throws(() => host.process('throw new Error("script failed");'), /error response write failed/);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
    assert.equal(host.process(), 1);
  });

  it('releases the guard when archiving fails', () => {
    const host = createHost('markAsProcessed');
    assert.throws(() => host.process(), /archive failed/);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
  });

  for (const direct of [false, true]) {
    for (const failAt of balancedCalls) {
      it(`cleans up ${direct ? 'direct' : 'file'} commands when ${failAt} throws`, () => {
        const host = createHost(failAt);
        const response = direct
          ? JSON.parse(host.context.executeScript('42;'))
          : (host.process(), host.responses[0]);
        assert.equal(response.success, false);
        assert.match(response.error, new RegExp(failAt));
        const expected = failAt === 'beginSuppressDialogs'
          ? ['beginSuppressDialogs']
          : failAt === 'beginUndoGroup'
            ? ['beginSuppressDialogs', 'beginUndoGroup', 'endSuppressDialogs']
            : balancedCalls;
        assert.deepEqual(host.calls, expected);
        assert.equal(host.context.AEMCP.commandInProgress, false);
      });
    }
  }

  it('balances direct execution and preserves the result', () => {
    const host = createHost();
    assert.deepEqual(JSON.parse(host.context.executeScript('({ answer: 42 });')), {
      success: true, data: { answer: 42 }
    });
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
  });

  it('cleans up a direct script failure and accepts the next call', () => {
    const host = createHost();
    const response = JSON.parse(host.context.executeScript('throw new Error("script failed");'));
    assert.equal(response.success, false);
    assert.match(response.error, /script failed/);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
    assert.equal(JSON.parse(host.context.executeScript('42;')).data, 42);
  });

  it('does not close undo groups again if direct result serialization fails', () => {
    const host = createHost();
    host.context.JSON = { ...JSON, stringify() { throw new Error('serialization failed'); } };
    assert.throws(() => host.context.executeScript('42;'), /serialization failed/);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.context.AEMCP.commandInProgress, false);
  });

  it('rejects reentrant calls without releasing the active command guard', () => {
    const host = createHost();
    host.context.AEMCP.commandInProgress = true;
    assert.equal(host.process(), 0);
    assert.equal(JSON.parse(host.context.executeScript('42;')).success, false);
    assert.deepEqual(host.calls, []);
    assert.equal(host.context.AEMCP.commandInProgress, true);
  });

  it('isolates script variables from command bookkeeping', () => {
    const host = createHost();
    assert.equal(host.process('var file = null; var undoGroupStarted = false; 42;'), 1);
    assert.deepEqual(host.calls, balancedCalls);
    assert.equal(host.responses[0].data, 42);
  });

  it('processes at most one .json command per processCommands() call and ignores sidecar files', () => {
    const responses: Array<{ success: boolean; data?: unknown }> = [];
    const context = vm.createContext({
      JSON,
      app: Object.fromEntries(
        ['beginSuppressDialogs', 'beginUndoGroup', 'endUndoGroup', 'endSuppressDialogs']
          .map(name => [name, () => {}])
      )
    });
    vm.runInContext(hostSource, context);
    context.writeSuccessResponse = (_file: unknown, data: unknown) => {
      responses.push({ success: true, data });
    };

    const removed: string[] = [];
    const makeFile = (name: string, script: string) => ({
      name,
      fsName: `/tmp/${name}`,
      open() {},
      read: () => JSON.stringify({ id: name, script }),
      close() {},
      remove() {
        removed.push(name);
        return true;
      }
    });

    const files = [
      makeFile('cmd0.json.response', '1;'),
      makeFile('cmd0.json.processed', '2;'),
      makeFile('cmd0.json.tmp', '3;'),
      { name: 'subdir' }, // Folder entry without open()
      makeFile('cmd1.json', '({ seq: 1 });'),
      makeFile('cmd2.json', '({ seq: 2 });')
    ];

    context.AEMCP.commandsFolder = {
      exists: true,
      getFiles: () => files
    };

    const first = JSON.parse(context.processCommands());
    assert.equal(first.processed, 1);
    assert.equal(first.hasMore, true);
    assert.deepEqual(removed, ['cmd1.json']);
    assert.equal(responses.length, 1);
    assert.equal((responses[0].data as { seq: number }).seq, 1);

    const second = JSON.parse(context.processCommands());
    assert.equal(second.processed, 1);
    assert.equal(second.hasMore, false);
    assert.deepEqual(removed, ['cmd1.json', 'cmd2.json']);
    assert.equal(responses.length, 2);
    assert.equal((responses[1].data as { seq: number }).seq, 2);
    assert.equal(context.AEMCP.processedCount, 2);
  });

  it('never blocks the After Effects UI thread with $.sleep()', () => {
    assert.equal(hostSource.includes('$.sleep('), false);
  });

  it('skips beginUndoGroup/endUndoGroup when undoGroup is false or script resets/renders project', () => {
    const host = createHost();
    assert.equal(host.context.processCommandFile({
      open() {},
      read: () => JSON.stringify({ id: 'ro', script: '({ ok: 1 });', undoGroup: false }),
      close() {}
    }), 1);
    assert.deepEqual(host.calls, ['beginSuppressDialogs', 'endSuppressDialogs']);

    host.calls.length = 0;
    assert.equal(host.process('var x = "comp.saveFrameToPng(0, f)"; 1;'), 1);
    assert.deepEqual(host.calls, ['beginSuppressDialogs', 'endSuppressDialogs']);

    host.calls.length = 0;
    assert.equal(host.process('var y = "app.newProject()"; 1;'), 1);
    assert.deepEqual(host.calls, ['beginSuppressDialogs', 'endSuppressDialogs']);
  });

  it('intercepts or skips outer undo when script contains beginUndoGroup even if app.beginUndoGroup is non-writable (real AE 26)', () => {
    const calls: string[] = [];
    const appObj: Record<string, unknown> = {};
    for (const name of ['beginSuppressDialogs', 'beginUndoGroup', 'endUndoGroup', 'endSuppressDialogs']) {
      Object.defineProperty(appObj, name, {
        value: () => { calls.push(name); },
        writable: false,
        configurable: false
      });
    }
    const context = vm.createContext({ JSON, app: appObj });
    vm.runInContext(hostSource, context);
    context.writeSuccessResponse = () => {};
    context.markAsProcessed = () => {};

    // Script manages its own undo group on a read-only native Application host object:
    // host.jsx must skip its outer beginUndoGroup so AE sees exactly 1 pair, not 2 nested pairs!
    assert.equal(context.processCommandFile({
      open() {},
      read: () => JSON.stringify({
        id: 'self_undo',
        script: 'app.beginUndoGroup("inner"); app.endUndoGroup(); ({ ok: true });'
      }),
      close() {}
    }), 1);
    assert.deepEqual(calls, balancedCalls);
  });

  it('does not call endUndoGroup on a replaced or closed app.project', () => {
    const host = createHost();
    const initialProject = { id: 'projA' };
    host.context.app.project = initialProject;

    // Simulate script unexpectedly replacing app.project mid-execution
    assert.equal(host.process('app.project = { id: "projB" }; ({ switched: true });'), 1);
    assert.deepEqual(host.calls, ['beginSuppressDialogs', 'beginUndoGroup', 'endSuppressDialogs']);
  });

  it('keeps listener state when the host script loads again in the same engine', () => {
    const host = createHost();
    const folder = { fsName: '/docs/ae-mcp-commands', exists: true };
    host.context.AEMCP.commandsFolder = folder;
    host.context.AEMCP.processedCommands['a.json'] = true;

    vm.runInContext(hostSource, host.context);

    assert.equal(host.context.AEMCP.commandsFolder, folder);
    assert.equal(host.context.AEMCP.processedCommands['a.json'], true);
  });

  it('finds the commands folder for cleanup without initMCP', () => {
    const host = createHost();
    const created: string[] = [];
    host.context.Folder = class {
      static myDocuments = { fsName: '/docs' };
      exists = false;
      constructor(public fsName: string) {}
      create() { created.push(this.fsName); this.exists = true; }
      getFiles() { return []; }
    };

    assert.deepEqual(JSON.parse(host.context.cleanupProcessedFiles()), { cleaned: 0 });
    assert.deepEqual(created, ['/docs/ae-mcp-commands']);
  });
});
