var LISTENER_SILENCE_LIMIT_MS = 6000;
var STATUS_REFRESH_INTERVAL_MS = 2000;
var LOG_LINE_LIMIT = 100;

var csInterface;
var statusElement;
var logElement;
var listenerStatus = null;
var listenerLastSeenAt = 0;
var hostStatus = null;
var panelOpenedAt = Date.now();

function init() {
  csInterface = new CSInterface();
  statusElement = document.getElementById('status');
  logElement = document.getElementById('log');

  document.getElementById('startBtn').addEventListener('click', function () {
    sendToListener(BRIDGE_EVENTS.start);
  });
  document.getElementById('stopBtn').addEventListener('click', function () {
    sendToListener(BRIDGE_EVENTS.stop);
  });
  document.getElementById('cleanupBtn').addEventListener('click', cleanup);

  csInterface.addEventListener(BRIDGE_EVENTS.status, receiveListenerStatus);

  refreshStatus();
  setInterval(refreshStatus, STATUS_REFRESH_INTERVAL_MS);
  log('AE-MCP panel loaded. Commands are handled by the background listener; this panel is optional.');
}

function sendToListener(type) {
  csInterface.dispatchEvent(new CSEvent(type, 'APPLICATION'));
}

function receiveListenerStatus(event) {
  var next = parseEventData(event);
  if (!next) return;

  var previous = listenerStatus;
  listenerStatus = next;
  listenerLastSeenAt = Date.now();

  if (!previous) {
    log('Background listener ' + (next.running ? 'running' : 'stopped') + '. Folder: ' + next.folder);
  } else if (previous.running !== next.running) {
    log('Background listener ' + (next.running ? 'started' : 'stopped'));
  } else if (next.processedCount > previous.processedCount) {
    log('Processed ' + (next.processedCount - previous.processedCount) + ' command(s)');
  }
  if (next.lastError && (!previous || previous.lastError !== next.lastError)) {
    log('Listener error: ' + next.lastError);
  }
  render();
}

function refreshStatus() {
  sendToListener(BRIDGE_EVENTS.statusRequest);
  csInterface.evalScript('getMCPStatus()', function (result) {
    hostStatus = parseHostResult(result);
    render();
  });
}

function listenerIsSilent() {
  var lastHeard = listenerLastSeenAt || panelOpenedAt;
  return Date.now() - lastHeard > LISTENER_SILENCE_LIMIT_MS;
}

function describeListener() {
  if (listenerIsSilent()) return 'Not responding. Restart After Effects after installing AE-MCP.';
  if (!listenerStatus) return 'Checking...';
  return listenerStatus.running ? 'Running' : 'Stopped';
}

function render() {
  var running = !!(listenerStatus && listenerStatus.running && !listenerIsSilent());
  document.getElementById('startBtn').disabled = running;
  document.getElementById('stopBtn').disabled = !running;

  statusElement.textContent = [
    'Listener: ' + describeListener(),
    'AE Version: ' + (hostStatus ? hostStatus.aeVersion : 'unknown'),
    'Project: ' + ((hostStatus && hostStatus.project) || 'None'),
    'Commands Processed: ' + (listenerStatus ? listenerStatus.processedCount : 0)
  ].join('\n');
}

function cleanup() {
  csInterface.evalScript('cleanupProcessedFiles()', function (result) {
    var data = parseHostResult(result);
    log(data ? 'Cleaned up ' + data.cleaned + ' old file(s)' : 'Cleanup failed: ' + result);
  });
}

function log(message) {
  var lines = (logElement.textContent + '[' + new Date().toLocaleTimeString() + '] ' + message + '\n').split('\n');
  logElement.textContent = lines.slice(-LOG_LINE_LIMIT).join('\n');
  logElement.scrollTop = logElement.scrollHeight;
}

document.addEventListener('DOMContentLoaded', init);
