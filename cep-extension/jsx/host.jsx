/**
 * AE-MCP Host Script (ExtendScript)
 *
 * This script runs in After Effects and processes commands from the MCP server.
 * IMPORTANT: This file MUST be ES3 compatible!
 */

// Global state (preserve live folder/running state across script reloads)
var AEMCP = (typeof AEMCP !== "undefined" && AEMCP) ? AEMCP : {
  commandsFolder: null,
  processedCommands: {},
  processedCount: 0,
  pollInterval: 100, // ms
  isRunning: false,
  clientPrefixes: {},
  commandInProgress: false
};

function getCommandsFolder() {
  if (!AEMCP.commandsFolder) {
    var documentsPath = Folder.myDocuments.fsName;
    AEMCP.commandsFolder = new Folder(documentsPath + "/ae-mcp-commands");
  }
  if (!AEMCP.commandsFolder.exists) {
    AEMCP.commandsFolder.create();
  }
  return AEMCP.commandsFolder;
}

function getHostProjectLabel() {
  try {
    if (typeof app !== "undefined" && app && app.project && app.project.file) {
      return app.project.file.name;
    }
  } catch (eProj) {}
  return "Untitled";
}

function getHostVersionLabel() {
  try {
    if (typeof app !== "undefined" && app && app.version) {
      return app.version;
    }
  } catch (eVer) {}
  return "Unknown";
}

/**
 * Initialize the MCP bridge
 */
function initMCP() {
  var folder = getCommandsFolder();

  // Self-heal off-screen floating panel coordinates if dragged past display bounds
  if (typeof app !== "undefined" && app && app.preferences && typeof PREFType !== "undefined") {
    try {
      var prefSec = "CEP_com.aemcp.panel";
      var prefType = PREFType.PREF_Type_MACHINE_SPECIFIC;
      if (app.preferences.havePref(prefSec, "PlugPlugWindowGeometry.x", prefType)) {
        var gx = parseFloat(app.preferences.getPrefAsString(prefSec, "PlugPlugWindowGeometry.x", prefType));
        var gy = parseFloat(app.preferences.getPrefAsString(prefSec, "PlugPlugWindowGeometry.y", prefType));
        if (isNaN(gx) || isNaN(gy) || gx < -3840 || gy < -2160 || gx > 7680 || gy > 4320) {
          app.preferences.savePrefAsString(prefSec, "PlugPlugWindowGeometry.x", "300.000000", prefType);
          app.preferences.savePrefAsString(prefSec, "PlugPlugWindowGeometry.y", "200.000000", prefType);
          app.preferences.saveToDisk();
        }
      }
    } catch (ePref) {}
  }

  AEMCP.isRunning = true;
  return JSON.stringify({
    success: true,
    folder: folder.fsName,
    aeVersion: getHostVersionLabel(),
    project: getHostProjectLabel()
  });
}

/**
 * Return true only for pending .json command files (excluding .response/.processed/.tmp).
 */
function isCommandJsonFile(file) {
  if (!file || typeof file.open !== "function") return false;
  var name = file.name;
  if (!name || name.length <= 5) return false;
  var lower = name.toLowerCase();
  return lower.substring(lower.length - 5) === ".json";
}

/**
 * Process at most one pending command per call so After Effects' Win32 message loop
 * can handle user mouse and keyboard input between commands.
 */
function processCommands() {
  if (!AEMCP.commandsFolder || !AEMCP.commandsFolder.exists) {
    return JSON.stringify({ processed: 0, hasMore: false });
  }

  var files = AEMCP.commandsFolder.getFiles();
  var processed = 0;
  var hasMore = false;

  for (var i = 0; i < files.length; i++) {
    var file = files[i];

    if (!isCommandJsonFile(file)) continue;

    // Skip already processed commands
    if (AEMCP.processedCommands[file.name]) continue;

    if (processed >= 1) {
      hasMore = true;
      break;
    }

    try {
      processed += processCommandFile(file);
    } catch (e) {
      // Log error but continue processing
      $.writeln("Error processing " + file.name + ": " + e.toString());
    }
  }

  return JSON.stringify({
    processed: processed,
    hasMore: hasMore,
    aeVersion: getHostVersionLabel(),
    project: getHostProjectLabel()
  });
}

/**
 * Process a single command file
 */
function processCommandFile(file) {
  // Read the command file
  file.open("r");
  var content = file.read();
  file.close();

  // Parse JSON
  var command;
  try {
    command = JSON.parse(content);
  } catch (e) {
    writeErrorResponse(file, "Invalid JSON: " + e.toString());
    markAsProcessed(file);
    return 1;
  }

  // Validate command structure
  if (!command.id || !command.script) {
    writeErrorResponse(file, "Invalid command structure: missing id or script");
    markAsProcessed(file);
    return 1;
  }

  // Reentrancy guard: the CEP panel polls processCommands() every 100ms
  // via an async evalScript() call, without waiting for the previous poll
  // to finish. ExtendScript itself is single-threaded so true overlap is
  // rare, but if a previous command is still inside a blocking dialog
  // (see below) when a poll fires, we must not open a second, nested
  // undo group on top of one that hasn't closed yet - that is exactly
  // what corrupts AE's undo stack ("取り消しのグループが一致しません").
  if (AEMCP.commandInProgress) {
    return 0;
  }
  AEMCP.commandInProgress = true;

  try {
    var result;
    try {
      var useUndo = (command.undoGroup === false || command.undoGroup === null) ? false : true;
      var undoLabel = (typeof command.undoGroup === "string" && command.undoGroup.length > 0)
        ? command.undoGroup
        : ("AE-MCP: " + command.id);
      result = runCommandScript(command.script, undoLabel, useUndo);
    } catch (e) {
      writeErrorResponse(file, e.toString());
      markAsProcessed(file);
      return 1;
    }

    // Response failures must not enter the script/undo cleanup path again.
    writeSuccessResponse(file, result);
    markAsProcessed(file);
    return 1;
  } finally {
    AEMCP.commandInProgress = false;
  }
}

/**
 * Keep script declarations out of the caller's cleanup and file variables.
 */
function evaluateCommandScript(script) {
  return eval(script);
}

/**
 * Detect commands that must never be wrapped in app.beginUndoGroup() because
 * they manage their own undo group, reset/flush AE's project undo history,
 * or yield inside saveFrameToPng().
 */
function shouldSkipUndoGroup(script, useUndoGroup) {
  if (useUndoGroup === false || useUndoGroup === null) {
    return true;
  }
  if (typeof script !== "string") {
    return false;
  }
  if (
    script.indexOf("beginUndoGroup(") !== -1 ||
    script.indexOf("endUndoGroup(") !== -1 ||
    script.indexOf("app.newProject(") !== -1 ||
    script.indexOf("app.open(") !== -1 ||
    script.indexOf("app.project.close(") !== -1 ||
    script.indexOf("app.project.save(") !== -1 ||
    script.indexOf(".reduceProject(") !== -1 ||
    script.indexOf(".saveFrameToPng(") !== -1 ||
    script.indexOf("rq.render(") !== -1 ||
    script.indexOf("renderQueue.render(") !== -1 ||
    script.indexOf(".queueInAME(") !== -1
  ) {
    return true;
  }
  return false;
}

/**
 * Close each successfully opened scope once, including on execution errors.
 * Prevents nested beginUndoGroup calls and avoids calling endUndoGroup() if
 * the evaluated script closed or replaced app.project mid-execution.
 */
function runCommandScript(script, undoName, useUndoGroup) {
  var dialogsSuppressed = false;
  var undoGroupStarted = false;
  var wantUndo = !shouldSkipUndoGroup(script, useUndoGroup);
  var hadProjectBefore = false;
  var projectBefore = null;
  var origBeginUndo = null;
  var origEndUndo = null;
  var shimmedUndo = false;

  try {
    app.beginSuppressDialogs();
    dialogsSuppressed = true;

    if (wantUndo) {
      hadProjectBefore = (typeof app !== "undefined" && app && app.project) ? true : false;
      projectBefore = hadProjectBefore ? app.project : null;
      app.beginUndoGroup(undoName);
      undoGroupStarted = true;

      try {
        origBeginUndo = app.beginUndoGroup;
        origEndUndo = app.endUndoGroup;
        var nestedDepth = 0;
        app.beginUndoGroup = function(_innerName) { nestedDepth++; };
        app.endUndoGroup = function() { if (nestedDepth > 0) nestedDepth--; };
        shimmedUndo = (app.beginUndoGroup !== origBeginUndo);
      } catch (eShim) {
        shimmedUndo = false;
      }
    }

    return evaluateCommandScript(script);
  } finally {
    if (shimmedUndo) {
      try {
        app.beginUndoGroup = origBeginUndo;
        app.endUndoGroup = origEndUndo;
      } catch (eRestore) {}
    }
    try {
      if (undoGroupStarted) {
        var projectIntact = !hadProjectBefore || (typeof app !== "undefined" && app && app.project && app.project === projectBefore);
        if (projectIntact) {
          app.endUndoGroup();
        }
      }
    } finally {
      if (dialogsSuppressed) {
        app.endSuppressDialogs(false);
      }
    }
  }
}

/**
 * Write a response payload atomically via temp file + rename without blocking the AE UI thread.
 */
function writeResponsePayload(commandFile, response) {
  var payload = JSON.stringify(response);
  var responsePath = commandFile.fsName + ".response";
  var responseFile = new File(responsePath);
  var tmpFile = new File(responsePath + ".tmp");

  tmpFile.encoding = "UTF-8";
  if (tmpFile.open("w")) {
    tmpFile.write(payload);
    tmpFile.close();
    if (responseFile.exists) {
      responseFile.remove();
    }
    if (tmpFile.rename(commandFile.name + ".response")) {
      return;
    }
    tmpFile.remove();
  }

  // Fallback if atomic rename fails
  responseFile.encoding = "UTF-8";
  responseFile.open("w");
  responseFile.write(payload);
  responseFile.close();
}

/**
 * Write a success response file
 */
function writeSuccessResponse(commandFile, data) {
  writeResponsePayload(commandFile, {
    success: true,
    data: data,
    commandId: extractCommandId(commandFile.name),
    timestamp: new Date().getTime()
  });
}

/**
 * Write an error response file
 */
function writeErrorResponse(commandFile, error) {
  writeResponsePayload(commandFile, {
    success: false,
    error: error,
    commandId: extractCommandId(commandFile.name),
    timestamp: new Date().getTime()
  });
}

/**
 * Mark a command file as processed and delete it to keep the IPC directory clean.
 */
function markAsProcessed(file) {
  AEMCP.processedCount = (AEMCP.processedCount || 0) + 1;

  if (Object.keys(AEMCP.processedCommands).length > 500) {
    AEMCP.processedCommands = {};
  }
  AEMCP.processedCommands[file.name] = true;

  if (file.remove()) {
    return;
  }

  // Fallback: archive as .processed if immediate deletion fails
  var processedPath = file.fsName + ".processed";
  var processedFile = new File(processedPath);
  if (processedFile.exists) {
    processedFile.remove();
  }
  file.rename(file.name + ".processed");
}

/**
 * Extract command ID from filename
 * Format: {clientPrefix}_{commandId}.json
 */
function extractCommandId(filename) {
  // Remove .json extension
  var baseName = filename.replace(".json", "");
  // Get the part after the last underscore (roughly)
  var parts = baseName.split("_");
  if (parts.length >= 3) {
    return parts.slice(2).join("_");
  }
  return baseName;
}

/**
 * Clean up old processed files
 */
function cleanupProcessedFiles(maxAge) {
  var folder = getCommandsFolder();

  maxAge = maxAge || 3600000; // Default 1 hour
  var now = new Date().getTime();
  var cleaned = 0;

  var files = folder.getFiles("*.processed");
  for (var i = 0; i < files.length; i++) {
    var file = files[i];
    var modified = file.modified.getTime();

    if (now - modified > maxAge) {
      file.remove();
      cleaned++;
    }
  }

  // Also clean up response files
  files = folder.getFiles("*.response");
  for (var i = 0; i < files.length; i++) {
    var file = files[i];
    var modified = file.modified.getTime();

    if (now - modified > maxAge) {
      file.remove();
      cleaned++;
    }
  }

  return JSON.stringify({ cleaned: cleaned });
}

/**
 * Get MCP status
 */
function getMCPStatus() {
  return JSON.stringify({
    isRunning: AEMCP.isRunning,
    folder: AEMCP.commandsFolder ? AEMCP.commandsFolder.fsName : null,
    processedCount: AEMCP.processedCount || Object.keys(AEMCP.processedCommands).length,
    aeVersion: app.version,
    project: app.project.file ? app.project.file.name : "Untitled"
  });
}

/**
 * Stop the MCP bridge
 */
function stopMCP() {
  AEMCP.isRunning = false;
  AEMCP.processedCommands = {};
  return JSON.stringify({ success: true });
}

/**
 * Execute a script directly (for testing)
 */
function executeScript(script) {
  if (AEMCP.commandInProgress) {
    return JSON.stringify({ success: false, error: "Another AE-MCP command is still in progress" });
  }
  AEMCP.commandInProgress = true;

  try {
    var result = runCommandScript(script, "AE-MCP Direct Execute");
    return JSON.stringify({ success: true, data: result });
  } catch (e) {
    return JSON.stringify({ success: false, error: e.toString() });
  } finally {
    AEMCP.commandInProgress = false;
  }
}

// JSON polyfill for ExtendScript (ES3)
if (typeof JSON === "undefined") {
  JSON = {};
}

if (typeof JSON.parse !== "function") {
  JSON.parse = function(text) {
    return eval("(" + text + ")");
  };
}

if (typeof JSON.stringify !== "function") {
  JSON.stringify = function(value) {
    var type = typeof value;

    if (value === null) {
      return "null";
    }

    if (type === "undefined") {
      return undefined;
    }

    if (type === "number" || type === "boolean") {
      return String(value);
    }

    if (type === "string") {
      return '"' + value.replace(/\\/g, "\\\\")
                        .replace(/"/g, '\\"')
                        .replace(/\n/g, "\\n")
                        .replace(/\r/g, "\\r")
                        .replace(/\t/g, "\\t") + '"';
    }

    if (value instanceof Array) {
      var arr = [];
      for (var i = 0; i < value.length; i++) {
        var v = JSON.stringify(value[i]);
        if (v !== undefined) {
          arr.push(v);
        } else {
          arr.push("null");
        }
      }
      return "[" + arr.join(",") + "]";
    }

    if (type === "object") {
      var pairs = [];
      for (var key in value) {
        if (value.hasOwnProperty(key)) {
          var v = JSON.stringify(value[key]);
          if (v !== undefined) {
            pairs.push('"' + key + '":' + v);
          }
        }
      }
      return "{" + pairs.join(",") + "}";
    }

    return undefined;
  };
}

// Object.keys polyfill for ES3
if (typeof Object.keys !== "function") {
  Object.keys = function(obj) {
    var keys = [];
    for (var key in obj) {
      if (obj.hasOwnProperty(key)) {
        keys.push(key);
      }
    }
    return keys;
  };
}

// Export core bridge entry points onto $.global when running in ExtendScript
// so live $.evalFile() hot-reloads replace older function bindings cleanly.
if (typeof $ !== "undefined" && $ && $.global) {
  $.global.AEMCP = AEMCP;
  $.global.initMCP = initMCP;
  $.global.isCommandJsonFile = isCommandJsonFile;
  $.global.processCommands = processCommands;
  $.global.processCommandFile = processCommandFile;
  $.global.evaluateCommandScript = evaluateCommandScript;
  $.global.shouldSkipUndoGroup = shouldSkipUndoGroup;
  $.global.runCommandScript = runCommandScript;
  $.global.writeResponsePayload = writeResponsePayload;
  $.global.writeSuccessResponse = writeSuccessResponse;
  $.global.writeErrorResponse = writeErrorResponse;
  $.global.markAsProcessed = markAsProcessed;
  $.global.cleanupProcessedFiles = cleanupProcessedFiles;
  $.global.getMCPStatus = getMCPStatus;
  $.global.stopMCP = stopMCP;
  $.global.executeScript = executeScript;
}
