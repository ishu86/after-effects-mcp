/**
 * AE-MCP Background Listener & CEP Event Bridge
 *
 * Runs inside the hidden com.aemcp.background extension on After Effects startup
 * so commands work without opening the status panel. Uses Node fs to check for
 * pending .json files with zero evalScript calls to After Effects while idle.
 */

var BRIDGE_EVENTS = {
  start: 'com.aemcp.bridge.start',
  stop: 'com.aemcp.bridge.stop',
  statusRequest: 'com.aemcp.bridge.statusRequest',
  status: 'com.aemcp.bridge.status'
};

var COMMAND_CHECK_INTERVAL_MS = 100;
var INIT_RETRY_TICKS = 10;
var STUCK_FILE_MAX_ATTEMPTS = 3;
var EVAL_SAFETY_TIMEOUT_MS = 420000;
var COMMAND_FILE_PATTERN = /\.json$/i;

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
    aeVersion: null,
    project: null,
    processedCount: 0,
    lastError: null,
    ticksUntilInitRetry: 0,
    timer: null
  };
  var stuckFileAttempts = {};

  function evalWithSafety(script, callback) {
    var settled = false;
    var safetyTimer = null;
    if (typeof setTimeout === 'function') {
      safetyTimer = setTimeout(function () {
        if (!settled) {
          settled = true;
          callback('{"error":"evalScript safety timeout"}');
        }
      }, EVAL_SAFETY_TIMEOUT_MS);
    }

    csInterface.evalScript(script, function (result) {
      if (settled) return;
      settled = true;
      if (safetyTimer !== null && typeof clearTimeout === 'function') {
        clearTimeout(safetyTimer);
      }
      callback(result);
    });
  }

  function listWaitingCommands() {
    if (!fileSystem || !state.folder) return { skipHost: false, files: null };
    try {
      var names = fileSystem.readdirSync(state.folder);
      var pending = [];
      for (var i = 0; i < names.length; i++) {
        var name = names[i];
        if (COMMAND_FILE_PATTERN.test(name) && (stuckFileAttempts[name] || 0) < STUCK_FILE_MAX_ATTEMPTS) {
          pending.push(name);
        }
      }
      return { skipHost: pending.length === 0, files: pending };
    } catch (e) {
      return { skipHost: false, files: null };
    }
  }

  function publishStatus() {
    var event = new CSEvent(BRIDGE_EVENTS.status, 'APPLICATION');
    event.data = JSON.stringify({
      running: state.running,
      folder: state.folder,
      aeVersion: state.aeVersion,
      project: state.project,
      processedCount: state.processedCount,
      lastError: state.lastError,
      idleChecksSkipHost: !!fileSystem
    });
    csInterface.dispatchEvent(event);
  }

  function initializeHost() {
    state.starting = true;
    evalWithSafety('initMCP()', function (result) {
      state.starting = false;
      var data = parseHostResult(result);
      if (!data || !data.success) {
        state.lastError = 'initMCP failed: ' + result;
        state.ticksUntilInitRetry = INIT_RETRY_TICKS;
        publishStatus();
        return;
      }
      state.folder = data.folder;
      if (data.aeVersion) state.aeVersion = data.aeVersion;
      if (data.project) state.project = data.project;
      state.running = state.wanted;
      state.lastError = null;
      publishStatus();
    });
  }

  function processWaitingCommands(candidateFiles) {
    state.busy = true;
    evalWithSafety('processCommands()', function (result) {
      state.busy = false;
      var data = parseHostResult(result);
      if (!data) {
        state.lastError = 'processCommands failed: ' + result;
        publishStatus();
        return;
      }
      if (data.aeVersion) state.aeVersion = data.aeVersion;
      if (data.project) state.project = data.project;

      if (data.processed > 0) {
        state.processedCount += data.processed;
        state.lastError = null;
        stuckFileAttempts = {};
        publishStatus();
      } else if (data.processed === 0 && !data.hasMore && candidateFiles && candidateFiles.length > 0 && fileSystem && state.folder) {
        // Quarantine undeletable/already-processed .json files so we never loop evalScript while idle
        for (var i = 0; i < candidateFiles.length; i++) {
          var fname = candidateFiles[i];
          var tries = (stuckFileAttempts[fname] || 0) + 1;
          stuckFileAttempts[fname] = tries;
          if (tries >= STUCK_FILE_MAX_ATTEMPTS && typeof fileSystem.unlinkSync === 'function') {
            try {
              fileSystem.unlinkSync(state.folder + '/' + fname);
            } catch (eUnlink) {}
          }
        }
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
    var check = listWaitingCommands();
    if (!check.skipHost) {
      processWaitingCommands(check.files);
    }
  }

  function start() {
    state.wanted = true;
    stuckFileAttempts = {};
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
    if (typeof cep_node !== 'undefined' && cep_node && cep_node.require) return cep_node.require('fs');
    if (typeof require === 'function') return require('fs');
  } catch (e) {}
  return null;
}

function startBackgroundBridge() {
  var bridge = createBridge(new CSInterface(), loadNodeFileSystem(), setInterval);
  bridge.start();
  return bridge;
}
