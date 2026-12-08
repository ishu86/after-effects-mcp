var BRIDGE_EVENTS = {
  start: 'com.aemcp.bridge.start',
  stop: 'com.aemcp.bridge.stop',
  statusRequest: 'com.aemcp.bridge.statusRequest',
  status: 'com.aemcp.bridge.status'
};

var COMMAND_CHECK_INTERVAL_MS = 100;
var INIT_RETRY_TICKS = 10;
var COMMAND_FILE_PATTERN = /\.json$/;

function parseHostResult(result) {
  try {
    return JSON.parse(result);
  } catch (e) {
    return null;
  }
}

function parseEventData(event) {
  if (!event || event.data === undefined || event.data === null || event.data === '') return null;
  if (typeof event.data !== 'string') return event.data;
  return parseHostResult(event.data);
}

function createBridge(csInterface, fileSystem, scheduleRepeating) {
  var state = {
    wanted: false,
    running: false,
    starting: false,
    busy: false,
    folder: null,
    processedCount: 0,
    lastError: null,
    ticksUntilInitRetry: 0,
    timer: null
  };

  function hasPendingCommands() {
    if (!fileSystem || !state.folder) return true;
    try {
      return fileSystem.readdirSync(state.folder).some(function (name) {
        return COMMAND_FILE_PATTERN.test(name);
      });
    } catch (e) {
      return true;
    }
  }

  function publishStatus() {
    var event = new CSEvent(BRIDGE_EVENTS.status, 'APPLICATION');
    event.data = JSON.stringify({
      running: state.running,
      folder: state.folder,
      processedCount: state.processedCount,
      lastError: state.lastError,
      idleChecksSkipHost: !!fileSystem
    });
    csInterface.dispatchEvent(event);
  }

  function initializeHost() {
    state.starting = true;
    csInterface.evalScript('initMCP()', function (result) {
      state.starting = false;
      var data = parseHostResult(result);
      if (!data || !data.success) {
        state.lastError = 'initMCP failed: ' + result;
        state.ticksUntilInitRetry = INIT_RETRY_TICKS;
        publishStatus();
        return;
      }
      state.folder = data.folder;
      state.running = state.wanted;
      state.lastError = null;
      publishStatus();
    });
  }

  function processWaitingCommands() {
    state.busy = true;
    csInterface.evalScript('processCommands()', function (result) {
      state.busy = false;
      var data = parseHostResult(result);
      if (!data) {
        state.lastError = 'processCommands failed: ' + result;
        publishStatus();
        return;
      }
      if (data.processed > 0) {
        state.processedCount += data.processed;
        state.lastError = null;
        publishStatus();
      }
    });
  }

  function tick() {
    if (!state.wanted || state.starting || state.busy) return;
    if (!state.running) {
      state.ticksUntilInitRetry -= 1;
      if (state.ticksUntilInitRetry <= 0) initializeHost();
      return;
    }
    if (hasPendingCommands()) processWaitingCommands();
  }

  function start() {
    state.wanted = true;
    if (!state.timer) state.timer = scheduleRepeating(tick, COMMAND_CHECK_INTERVAL_MS);
    if (state.running || state.starting) {
      publishStatus();
      return;
    }
    initializeHost();
  }

  function stop() {
    state.wanted = false;
    state.running = false;
    publishStatus();
  }

  csInterface.addEventListener(BRIDGE_EVENTS.start, start);
  csInterface.addEventListener(BRIDGE_EVENTS.stop, stop);
  csInterface.addEventListener(BRIDGE_EVENTS.statusRequest, publishStatus);

  return { state: state, start: start, stop: stop, tick: tick, publishStatus: publishStatus };
}

function loadNodeFileSystem() {
  try {
    if (typeof require === 'function') return require('fs');
    if (typeof cep_node !== 'undefined' && cep_node.require) return cep_node.require('fs');
  } catch (e) {}
  return null;
}

function startBackgroundBridge() {
  var bridge = createBridge(new CSInterface(), loadNodeFileSystem(), setInterval);
  bridge.start();
  return bridge;
}
