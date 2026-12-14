import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

function readExtensionFile(path: string) {
  return readFileSync(new URL(`../../cep-extension/${path}`, import.meta.url), 'utf8');
}

const CS_INTERFACE = readExtensionFile('lib/CSInterface.js');
const BRIDGE = readExtensionFile('js/bridge.js');
const PANEL = readExtensionFile('js/main.js');

type Listener = (event?: unknown) => void;
type HostReply = (result: string) => void;
type SentEvent = { type: string; scope: string; data: unknown };

function loadPage(scripts: string[], extraGlobals: Record<string, unknown> = {}) {
  const listeners: Record<string, Listener[]> = {};
  const sent: SentEvent[] = [];
  const hostCalls: Array<{ script: string; reply: HostReply }> = [];
  const timers: Array<() => void> = [];

  const nativeCep = {
    addEventListener(type: string, listener: Listener) {
      listeners[type] = (listeners[type] || []).concat(listener);
    },
    removeEventListener(type: string, listener: Listener) {
      listeners[type] = (listeners[type] || []).filter(registered => registered !== listener);
    },
    dispatchEvent(event: SentEvent) {
      sent.push({ type: event.type, scope: event.scope, data: event.data });
    },
    evalScript(script: string, reply: HostReply) {
      hostCalls.push({ script, reply });
    }
  };

  const context = vm.createContext({
    window: { __adobe_cep__: nativeCep },
    setInterval(tick: () => void) {
      timers.push(tick);
      return timers.length;
    },
    ...extraGlobals
  });
  for (const script of scripts) vm.runInContext(script, context);

  return { context, listeners, sent, hostCalls, timers };
}

function fakeElement() {
  const clickHandlers: Array<(e?: unknown) => void> = [];
  return {
    textContent: '',
    disabled: false,
    scrollTop: 0,
    scrollHeight: 0,
    addEventListener(type: string, handler: (e?: unknown) => void) {
      if (type === 'click') clickHandlers.push(handler);
    },
    click() {
      clickHandlers.forEach(handler => handler());
    }
  };
}

describe('CEP pages with the bundled lib/CSInterface.js', () => {
  it('starts the background listener', () => {
    const page = loadPage([CS_INTERFACE, BRIDGE]);
    const events = page.context.BRIDGE_EVENTS;

    page.context.startBackgroundBridge();

    assert.equal(page.listeners[events.start]?.length, 1);
    assert.equal(page.listeners[events.stop]?.length, 1);
    assert.equal(page.listeners[events.statusRequest]?.length, 1);
    assert.equal(page.timers.length, 1);
    assert.equal(page.hostCalls[0].script, 'initMCP()');

    page.hostCalls[0].reply(JSON.stringify({ success: true, folder: '/docs/ae-mcp-commands', aeVersion: '26.3', project: 'Demo.aep' }));

    const status = page.sent[page.sent.length - 1];
    assert.equal(status.type, events.status);
    assert.equal(status.scope, 'APPLICATION');
    const payload = JSON.parse(String(status.data));
    assert.equal(payload.running, true);
    assert.equal(payload.aeVersion, '26.3');
    assert.equal(payload.project, 'Demo.aep');
  });

  it('loads the panel, shows listener status, and does NOT poll evalScript on periodic timer ticks', () => {
    const elements: Record<string, ReturnType<typeof fakeElement>> = {};
    const onLoaded: Array<() => void> = [];
    const document = {
      getElementById(id: string) {
        if (!elements[id]) elements[id] = fakeElement();
        return elements[id];
      },
      addEventListener(type: string, handler: () => void) {
        if (type === 'DOMContentLoaded') onLoaded.push(handler);
      }
    };
    const page = loadPage([CS_INTERFACE, BRIDGE, PANEL], { document });
    const events = page.context.BRIDGE_EVENTS;

    assert.equal(onLoaded.length, 1);
    onLoaded[0]();

    assert.equal(page.listeners[events.status]?.length, 1);
    assert.deepEqual(page.sent.map(event => event.type), [events.statusRequest]);
    assert.equal(page.hostCalls.length, 1); // Initial one-shot getMCPStatus() only

    // Simulate 10 periodic 2s heartbeat ticks: must ONLY send CSEvents, ZERO evalScript calls!
    for (let i = 0; i < 10; i++) {
      page.timers[0]();
    }
    assert.equal(page.hostCalls.length, 1);

    page.listeners[events.status][0]({
      data: JSON.stringify({ running: true, folder: '/docs/ae-mcp-commands', aeVersion: '26.3', project: 'Test.aep', processedCount: 0, lastError: null })
    });
    assert.match(elements.status.textContent, /Listener: Running/);
    assert.match(elements.status.textContent, /Project: Test\.aep/);

    elements.stopBtn.click();
    assert.equal(page.sent[page.sent.length - 1].type, events.stop);
  });

  it("forwards events to window.__adobe_cep__ like Adobe's CSInterface.js", () => {
    const page = loadPage([CS_INTERFACE]);
    const csInterface = new page.context.CSInterface();
    const listener = () => {};

    csInterface.addEventListener('com.example.test', listener);
    assert.equal(page.listeners['com.example.test'].length, 1);
    csInterface.removeEventListener('com.example.test', listener);
    assert.equal(page.listeners['com.example.test'].length, 0);

    const event = new page.context.CSEvent('com.example.test', 'APPLICATION');
    event.data = { count: 1 };
    csInterface.dispatchEvent(event);
    assert.deepEqual(page.sent, [{ type: 'com.example.test', scope: 'APPLICATION', data: '{"count":1}' }]);
  });
});
