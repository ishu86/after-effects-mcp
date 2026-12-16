/**
 * Advanced Automation, Introspection & Diagnostics Generators
 *
 * Provides:
 * - execute_extendscript: Controlled ES3 script escape hatch
 * - batch_commands: Multi-step atomic single-IPC / single-undo-group execution
 * - inspect_property_tree: Deep recursive layer/effect/shape property inspector
 * - get_project_diagnostics: Whole-project DAG, expression error & audio scanner
 * - render_contact_sheet: Multi-frame capture generator (stitched by contactSheet.ts)
 * - analyze_audio_beats: Footage/layer audio path & timeline mapper (analyzed by audioAnalyzer.ts)
 */

import vm from 'node:vm';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  escapeString,
  arrayToES3,
  generateProjectCheck,
  generateCompAccess,
  generateLayerAccess,
  generateResultObject,
  wrapInUndoGroup
} from './helpers.js';

import * as projectGen from './projectGenerators.js';
import * as compGen from './compositionGenerators.js';
import * as layerGen from './layerGenerators.js';
import * as keyframeGen from './keyframeGenerators.js';
import * as exprGen from './expressionGenerators.js';
import * as effectGen from './effectsGenerators.js';
import * as templateGen from './templateGenerators.js';
import * as assetGen from './assetGenerators.js';
import * as markerGen from './markerGenerators.js';
import * as shapeGen from './shapeGenerators.js';
import * as threeDGen from './threeDGenerators.js';
import * as maskGen from './maskGenerators.js';
import * as rqGen from './renderQueueGenerators.js';

/**
 * Map of tool names supported inside batch_commands to their generator functions.
 */
const BATCHABLE_GENERATORS: Record<string, (params: any) => string> = {
  // Project & Assets
  import_footage: projectGen.generateImportFootage,
  list_project_items: projectGen.generateListProjectItems,
  import_folder: assetGen.generateImportFolder,
  replace_footage: assetGen.generateReplaceFootage,
  organize_project_items: assetGen.generateOrganizeProjectItems,
  find_missing_footage: assetGen.generateFindMissingFootage,
  set_proxy: assetGen.generateSetProxy,
  remove_proxy: assetGen.generateRemoveProxy,

  // Compositions
  create_composition: compGen.generateCreateComposition,
  modify_composition: compGen.generateModifyComposition,
  duplicate_composition: compGen.generateDuplicateComposition,
  delete_composition: compGen.generateDeleteComposition,
  list_compositions: compGen.generateListCompositions,
  get_composition_info: compGen.generateGetCompositionInfo,
  set_active_composition: compGen.generateSetActiveComposition,
  get_comp_report: compGen.generateGetCompReport,

  // Layers
  add_solid_layer: layerGen.generateAddSolidLayer,
  add_text_layer: layerGen.generateAddTextLayer,
  add_text_layer_advanced: layerGen.generateAddTextLayerAdvanced,
  add_shape_layer: layerGen.generateAddShapeLayer,
  add_null_layer: layerGen.generateAddNullLayer,
  add_adjustment_layer: layerGen.generateAddAdjustmentLayer,
  add_camera_layer: layerGen.generateAddCameraLayer,
  add_light_layer: layerGen.generateAddLightLayer,
  add_av_layer: layerGen.generateAddAVLayer,
  precompose_layers: layerGen.generatePrecomposeLayers,
  modify_layer: layerGen.generateModifyLayer,
  delete_layer: layerGen.generateDeleteLayer,
  list_layers: layerGen.generateListLayers,
  get_layer_info: layerGen.generateGetLayerInfo,
  duplicate_layer: layerGen.generateDuplicateLayer,
  reorder_layer: layerGen.generateReorderLayer,
  set_track_matte: layerGen.generateSetTrackMatte,
  set_time_remap: layerGen.generateSetTimeRemap,
  center_anchor_point: layerGen.generateCenterAnchorPoint,
  modify_text_layer: layerGen.generateModifyTextLayer,

  // Shapes & Masks
  create_path: shapeGen.generateCreatePath,
  get_path: shapeGen.generateGetPath,
  set_path_keyframes: shapeGen.generateSetPathKeyframes,
  add_shape_operator: shapeGen.generateAddShapeOperator,
  add_mask: maskGen.generateAddMask,
  list_masks: maskGen.generateListMasks,
  get_mask_path: maskGen.generateGetMaskPath,
  set_mask_path: maskGen.generateSetMaskPath,
  set_mask_keyframes: maskGen.generateSetMaskKeyframes,
  set_mask_properties: maskGen.generateSetMaskProperties,
  delete_mask: maskGen.generateDeleteMask,

  // 3D
  set_comp_renderer: threeDGen.generateSetCompRenderer,
  get_3d_info: threeDGen.generateGet3DInfo,
  set_3d_layer: threeDGen.generateSet3DLayer,
  set_material_options: threeDGen.generateSetMaterialOptions,
  set_geometry_options: threeDGen.generateSetGeometryOptions,
  set_camera_options: threeDGen.generateSetCameraOptions,
  set_light_options: threeDGen.generateSetLightOptions,

  // Keyframes & Properties
  set_keyframe: keyframeGen.generateSetKeyframe,
  set_keyframe_advanced: keyframeGen.generateSetKeyframeAdvanced,
  set_keyframes_batch: keyframeGen.generateSetKeyframesBatch,
  delete_keyframes: keyframeGen.generateDeleteKeyframes,
  set_property_value: keyframeGen.generateSetPropertyValue,
  apply_easy_ease: keyframeGen.generateApplyEasyEase,
  set_temporal_ease: keyframeGen.generateSetTemporalEase,
  offset_keyframes: keyframeGen.generateOffsetKeyframes,
  scale_keyframe_timing: keyframeGen.generateScaleKeyframeTiming,
  reverse_keyframes: keyframeGen.generateReverseKeyframes,
  copy_keyframes: keyframeGen.generateCopyKeyframes,
  get_keyframes: keyframeGen.generateGetKeyframes,

  // Expressions & Effects
  set_expression: exprGen.generateSetExpression,
  get_expression: exprGen.generateGetExpression,
  remove_expression: exprGen.generateRemoveExpression,
  enable_expression: exprGen.generateEnableExpression,
  add_expression_control: exprGen.generateAddExpressionControl,
  apply_expression_template: exprGen.generateApplyExpressionTemplate,
  link_properties: exprGen.generateLinkProperties,
  batch_set_expressions: exprGen.generateBatchSetExpressions,
  apply_effect: effectGen.generateApplyEffect,
  apply_effect_template: effectGen.generateApplyEffectTemplate,
  modify_effect_properties: effectGen.generateModifyEffectProperties,
  remove_effect: effectGen.generateRemoveEffect,
  reorder_effects: effectGen.generateReorderEffects,
  copy_effects: effectGen.generateCopyEffects,
  list_effects: effectGen.generateListEffects,

  // Templates & Markers & Render Queue setup
  create_lower_third: templateGen.generateCreateLowerThird,
  create_title_card: templateGen.generateCreateTitleCard,
  create_transition: templateGen.generateCreateTransition,
  create_logo_reveal: templateGen.generateCreateLogoReveal,
  create_text_animator: templateGen.generateCreateTextAnimator,
  add_composition_marker: markerGen.generateAddCompositionMarker,
  add_layer_marker: markerGen.generateAddLayerMarker,
  get_markers: markerGen.generateGetMarkers,
  delete_marker: markerGen.generateDeleteMarker,
  set_work_area: markerGen.generateSetWorkArea,
  snap_to_marker: markerGen.generateSnapToMarker,
  get_current_time: markerGen.generateGetCurrentTime,
  set_current_time: markerGen.generateSetCurrentTime,
  get_nearest_marker: markerGen.generateGetNearestMarker,
  navigate_markers: markerGen.generateNavigateMarkers,
  add_to_render_queue: rqGen.generateAddToRenderQueue,
  list_render_queue: rqGen.generateListRenderQueue,
  list_render_templates: rqGen.generateListRenderTemplates,
  set_render_queue_item: rqGen.generateSetRenderQueueItem,
  remove_from_render_queue: rqGen.generateRemoveFromRenderQueue
};

/**
 * Execute custom ES3-compatible ExtendScript inside After Effects' undo/dialog-suppressed host wrapper.
 * Supports both top-level `return ...;` snippets and expression-terminated scripts.
 */
export function generateExecuteExtendscript(params: {
  script: string;
}): string {
  if (typeof params.script !== 'string' || params.script.trim().length === 0) {
    throw new Error('execute_extendscript requires a non-empty ES3 script string');
  }

  const userCode = params.script;
  let usesTopLevelReturn = false;
  try {
    new vm.Script(userCode);
  } catch (err: any) {
    // Check if wrapping in a function makes it syntactically valid (e.g. top-level `return`)
    try {
      new vm.Script('(function() {\n' + userCode + '\n})()');
      usesTopLevelReturn = true;
    } catch (syntaxErr: any) {
      throw new Error('ExtendScript syntax error: ' + (syntaxErr?.message || String(syntaxErr)));
    }
  }

  let script = '';
  if (usesTopLevelReturn) {
    script += 'var __rawResult = (function() {\n' + userCode + '\n})();\n';
  } else {
    script += 'var __rawResult = (function() { return eval("' + escapeString(userCode) + '"); })();\n';
  }
  script += 'var result = { result: (__rawResult === undefined ? null : __rawResult) };\n';
  script += 'result;\n';

  return wrapInUndoGroup(script, 'Execute ExtendScript');
}

/**
 * Execute multiple AE-MCP tool operations in order in a single IPC call and single Undo Group.
 * Failed steps do not roll back earlier edits.
 */
export function generateBatchCommands(params: {
  operations: Array<{
    tool: string;
    args?: Record<string, any>;
  }>;
  stopOnError?: boolean;
}): string {
  if (!params.operations || !Array.isArray(params.operations) || params.operations.length === 0) {
    throw new Error('batch_commands requires a non-empty operations array');
  }
  if (params.operations.length > 200) {
    throw new Error('batch_commands supports at most 200 operations per batch');
  }

  const stopOnError = params.stopOnError !== false;
  const compiledSteps: Array<{ tool: string; code: string }> = [];

  for (let i = 0; i < params.operations.length; i++) {
    const op = params.operations[i];
    if (!op || typeof op.tool !== 'string' || !op.tool.trim()) {
      throw new Error('operations[' + i + '].tool must be a non-empty tool name');
    }
    if (op.tool === 'batch_commands') {
      throw new Error('Nested batch_commands is not allowed (step ' + i + ')');
    }
    if (
      op.tool === 'control_render' ||
      op.tool === 'render_frame' ||
      op.tool === 'render_contact_sheet' ||
      op.tool === 'analyze_audio_beats'
    ) {
      throw new Error('Tool "' + op.tool + '" cannot be embedded inside batch_commands; call it directly');
    }

    let subCode: string;
    if (op.tool === 'execute_extendscript') {
      subCode = generateExecuteExtendscript((op.args || {}) as { script: string });
    } else {
      const gen = BATCHABLE_GENERATORS[op.tool];
      if (!gen) {
        throw new Error('Unsupported or project-destructive tool in batch_commands at step ' + i + ': "' + op.tool + '"');
      }
      subCode = gen(op.args || {});
    }
    compiledSteps.push({ tool: op.tool, code: subCode });
  }

  let script = '';
  script += 'var __batchResults = [];\n';
  script += 'var __completed = 0;\n';
  script += 'var __failed = 0;\n';
  script += 'var __aborted = false;\n';

  for (let i = 0; i < compiledSteps.length; i++) {
    const step = compiledSteps[i];
    script += 'if (!__aborted) {\n';
    script += '  try {\n';
    script += '    var __stepOut_' + i + ' = (function() { return eval("' + escapeString(step.code) + '"); })();\n';
    script += '    __batchResults.push({ index: ' + i + ', tool: "' + escapeString(step.tool) + '", success: true, data: (__stepOut_' + i + ' === undefined ? null : __stepOut_' + i + ') });\n';
    script += '    __completed++;\n';
    script += '  } catch (__err_' + i + ') {\n';
    script += '    __failed++;\n';
    script += '    __batchResults.push({ index: ' + i + ', tool: "' + escapeString(step.tool) + '", success: false, error: __err_' + i + '.toString() });\n';
    if (stopOnError) {
      script += '    __aborted = true;\n';
    }
    script += '  }\n';
    script += '}\n';
  }

  script += generateResultObject({
    totalCount: String(compiledSteps.length),
    completedCount: '__completed',
    failedCount: '__failed',
    aborted: '__aborted',
    results: '__batchResults'
  });

  return wrapInUndoGroup(script, 'Batch Commands');
}

/**
 * Recursively inspect a layer's property hierarchy (Effects, Shape Contents, Transform, Masks, Text, 3D, etc.).
 * Returns exact display paths and matchName paths usable directly in set_property_value / set_keyframe.
 */
export function generateInspectPropertyTree(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  rootPath?: string;
  maxDepth?: number;
  includeValues?: boolean;
}): string {
  const maxDepth = params.maxDepth !== undefined ? Math.max(1, Math.min(8, params.maxDepth)) : 4;
  const includeValues = params.includeValues !== false;

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);

  script += 'function __valueTypeName(vt) {\n';
  script += '  if (typeof PropertyValueType === "undefined") return "UNKNOWN";\n';
  script += '  if (vt === PropertyValueType.NO_VALUE) return "NO_VALUE";\n';
  script += '  if (vt === PropertyValueType.ThreeD_SPATIAL) return "ThreeD_SPATIAL";\n';
  script += '  if (vt === PropertyValueType.ThreeD) return "ThreeD";\n';
  script += '  if (vt === PropertyValueType.TwoD_SPATIAL) return "TwoD_SPATIAL";\n';
  script += '  if (vt === PropertyValueType.TwoD) return "TwoD";\n';
  script += '  if (vt === PropertyValueType.OneD) return "OneD";\n';
  script += '  if (vt === PropertyValueType.COLOR) return "COLOR";\n';
  script += '  if (vt === PropertyValueType.CUSTOM_VALUE) return "CUSTOM_VALUE";\n';
  script += '  if (vt === PropertyValueType.MARKER) return "MARKER";\n';
  script += '  if (vt === PropertyValueType.LAYER_INDEX) return "LAYER_INDEX";\n';
  script += '  if (vt === PropertyValueType.MASK_INDEX) return "MASK_INDEX";\n';
  script += '  if (vt === PropertyValueType.SHAPE) return "SHAPE";\n';
  script += '  if (vt === PropertyValueType.TEXT_DOCUMENT) return "TEXT_DOCUMENT";\n';
  script += '  return String(vt);\n';
  script += '}\n';

  script += 'function __safeReadValue(p) {\n';
  if (!includeValues) {
    script += '  return undefined;\n';
  } else {
    script += '  try {\n';
    script += '    var vt = p.propertyValueType;\n';
    script += '    if (typeof PropertyValueType !== "undefined") {\n';
    script += '      if (vt === PropertyValueType.NO_VALUE || vt === PropertyValueType.CUSTOM_VALUE) return null;\n';
    script += '      if (vt === PropertyValueType.SHAPE) {\n';
    script += '        var sv = p.value;\n';
    script += '        return { vertexCount: sv.vertices ? sv.vertices.length : 0, closed: !!sv.closed };\n';
    script += '      }\n';
    script += '      if (vt === PropertyValueType.TEXT_DOCUMENT) {\n';
    script += '        var tv = p.value;\n';
    script += '        return { text: String(tv.text), font: tv.font, fontSize: tv.fontSize };\n';
    script += '      }\n';
    script += '    }\n';
    script += '    var v = p.value;\n';
    script += '    if (typeof v === "number") return isFinite(v) ? Math.round(v * 10000) / 10000 : null;\n';
    script += '    if (typeof v === "boolean" || typeof v === "string") return v;\n';
    script += '    if (v instanceof Array) {\n';
    script += '      var out = [];\n';
    script += '      for (var i = 0; i < v.length; i++) {\n';
    script += '        out.push((typeof v[i] === "number" && isFinite(v[i])) ? Math.round(v[i] * 10000) / 10000 : v[i]);\n';
    script += '      }\n';
    script += '      return out;\n';
    script += '    }\n';
    script += '  } catch (eV) {}\n';
    script += '  return null;\n';
  }
  script += '}\n';

  script += 'function __inspectNode(node, dispPrefix, matchPrefix, depth) {\n';
  script += '  var items = [];\n';
  script += '  var count = 0;\n';
  script += '  try { count = node.numProperties || 0; } catch (eN) { return items; }\n';
  script += '  for (var i = 1; i <= count; i++) {\n';
  script += '    var child = null;\n';
  script += '    try { child = node.property(i); } catch (eC) { continue; }\n';
  script += '    if (!child) continue;\n';
  script += '    var dPath = dispPrefix ? (dispPrefix + "/" + child.name) : child.name;\n';
  script += '    var mPath = matchPrefix ? (matchPrefix + "/" + child.matchName) : child.matchName;\n';
  script += '    var isLeaf = (typeof PropertyType !== "undefined") ? (child.propertyType === PropertyType.PROPERTY) : (child.numProperties === undefined);\n';
  script += '    if (isLeaf) {\n';
  script += '      var leaf = {\n';
  script += '        index: i,\n';
  script += '        type: "property",\n';
  script += '        name: child.name,\n';
  script += '        matchName: child.matchName,\n';
  script += '        path: dPath,\n';
  script += '        matchPath: mPath,\n';
  script += '        valueType: __valueTypeName(child.propertyValueType),\n';
  script += '        canVaryOverTime: !!child.canVaryOverTime,\n';
  script += '        numKeys: child.numKeys || 0\n';
  script += '      };\n';
  if (includeValues) {
    script += '      leaf.value = __safeReadValue(child);\n';
  }
  script += '      try { if (child.expressionEnabled && child.expression) leaf.expression = child.expression; } catch (eEx) {}\n';
  script += '      try { if (child.expressionError) leaf.expressionError = child.expressionError; } catch (eEr) {}\n';
  script += '      items.push(leaf);\n';
  script += '    } else {\n';
  script += '      var grp = {\n';
  script += '        index: i,\n';
  script += '        type: "group",\n';
  script += '        name: child.name,\n';
  script += '        matchName: child.matchName,\n';
  script += '        path: dPath,\n';
  script += '        matchPath: mPath,\n';
  script += '        numProperties: child.numProperties || 0\n';
  script += '      };\n';
  script += '      try { grp.enabled = child.enabled; } catch (eEn) {}\n';
  script += '      if (depth < ' + maxDepth + ') {\n';
  script += '        grp.children = __inspectNode(child, dPath, mPath, depth + 1);\n';
  script += '      }\n';
  script += '      items.push(grp);\n';
  script += '    }\n';
  script += '  }\n';
  script += '  return items;\n';
  script += '}\n';

  script += 'var startNode = layer;\n';
  script += 'var dispRoot = "";\n';
  script += 'var matchRoot = "";\n';
  if (params.rootPath && params.rootPath.trim()) {
    const parts = params.rootPath.split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      script += 'if (startNode) { startNode = startNode.property("' + escapeString(parts[i]) + '"); }\n';
      script += 'if (!startNode) { throw new Error("rootPath segment not found: ' + escapeString(parts[i]) + '"); }\n';
      script += 'dispRoot = dispRoot ? (dispRoot + "/" + startNode.name) : startNode.name;\n';
      script += 'matchRoot = matchRoot ? (matchRoot + "/" + startNode.matchName) : startNode.matchName;\n';
    }
  }

  script += 'var tree = __inspectNode(startNode, dispRoot, matchRoot, 1);\n';
  script += generateResultObject({
    compName: 'comp.name',
    layerIndex: 'layer.index',
    layerName: 'layer.name',
    rootPath: 'dispRoot || "/"',
    maxDepth: String(maxDepth),
    properties: 'tree'
  });

  return script;
}

/**
 * Scan the entire open After Effects project in one call:
 * - Composition dependency DAG & root deliverable compositions
 * - All expression errors across every comp/layer/property
 * - Active & muted audio tracks with source file paths
 * - Missing footage items
 */
export function generateGetProjectDiagnostics(params: {
  includeCompGraph?: boolean;
  includeExpressionErrors?: boolean;
  includeAudioAudit?: boolean;
  includeMissingAssets?: boolean;
} = {}): string {
  const wantGraph = params.includeCompGraph !== false;
  const wantExprErrors = params.includeExpressionErrors !== false;
  const wantAudio = params.includeAudioAudit !== false;
  const wantMissing = params.includeMissingAssets !== false;

  let script = '';
  script += generateProjectCheck();

  script += 'var diag = {\n';
  script += '  project: {\n';
  script += '    name: app.project.file ? app.project.file.name : "Untitled",\n';
  script += '    path: app.project.file ? app.project.file.fsName : null,\n';
  script += '    dirty: !!app.project.dirty,\n';
  script += '    numItems: app.project.numItems,\n';
  script += '    bitsPerChannel: app.project.bitsPerChannel\n';
  script += '  }\n';
  script += '};\n';

  if (wantExprErrors) {
    script += 'var exprErrors = [];\n';
    script += 'function __scanExprErrors(compObj, lyrObj, groupObj, pathPrefix, depth) {\n';
    script += '  if (depth > 7) return;\n';
    script += '  var n = 0;\n';
    script += '  try { n = groupObj.numProperties || 0; } catch (eN) { return; }\n';
    script += '  for (var i = 1; i <= n; i++) {\n';
    script += '    var sub = null;\n';
    script += '    try { sub = groupObj.property(i); } catch (eS) { continue; }\n';
    script += '    if (!sub) continue;\n';
    script += '    var curPath = pathPrefix ? (pathPrefix + "/" + sub.name) : sub.name;\n';
    script += '    var isLeaf = (typeof PropertyType !== "undefined") ? (sub.propertyType === PropertyType.PROPERTY) : (sub.numProperties === undefined);\n';
    script += '    if (isLeaf) {\n';
    script += '      try {\n';
    script += '        if (sub.expressionError && sub.expressionError !== "") {\n';
    script += '          exprErrors.push({\n';
    script += '            compId: compObj.id,\n';
    script += '            compName: compObj.name,\n';
    script += '            layerIndex: lyrObj.index,\n';
    script += '            layerName: lyrObj.name,\n';
    script += '            propertyPath: curPath,\n';
    script += '            matchName: sub.matchName,\n';
    script += '            expression: sub.expression,\n';
    script += '            error: sub.expressionError\n';
    script += '          });\n';
    script += '        }\n';
    script += '      } catch (eEE) {}\n';
    script += '    } else {\n';
    script += '      __scanExprErrors(compObj, lyrObj, sub, curPath, depth + 1);\n';
    script += '    }\n';
    script += '  }\n';
    script += '}\n';
  }

  script += 'var comps = [];\n';
  script += 'var rootComps = [];\n';
  script += 'var edges = [];\n';
  script += 'var audioTracks = [];\n';
  script += 'var missingFootage = [];\n';

  script += 'for (var itIdx = 1; itIdx <= app.project.numItems; itIdx++) {\n';
  script += '  var item = app.project.item(itIdx);\n';
  script += '  if (item instanceof CompItem) {\n';
  if (wantGraph) {
    script += '    var usedIds = [];\n';
    script += '    if (item.usedIn) {\n';
    script += '      for (var u = 0; u < item.usedIn.length; u++) { usedIds.push(item.usedIn[u].id); }\n';
    script += '    }\n';
    script += '    var cNode = {\n';
    script += '      id: item.id,\n';
    script += '      name: item.name,\n';
    script += '      width: item.width,\n';
    script += '      height: item.height,\n';
    script += '      duration: Math.round(item.duration * 1000) / 1000,\n';
    script += '      frameRate: Math.round(item.frameRate * 100) / 100,\n';
    script += '      renderer: item.renderer,\n';
    script += '      numLayers: item.numLayers,\n';
    script += '      usedInCompIds: usedIds\n';
    script += '    };\n';
    script += '    comps.push(cNode);\n';
    script += '    if (usedIds.length === 0) { rootComps.push({ id: item.id, name: item.name }); }\n';
  }
  script += '    for (var li = 1; li <= item.numLayers; li++) {\n';
  script += '      var ly = item.layer(li);\n';
  if (wantGraph) {
    script += '      try {\n';
    script += '        if (ly.source && ly.source instanceof CompItem) {\n';
    script += '          edges.push({\n';
    script += '            parentCompId: item.id,\n';
    script += '            parentCompName: item.name,\n';
    script += '            childCompId: ly.source.id,\n';
    script += '            childCompName: ly.source.name,\n';
    script += '            layerIndex: li,\n';
    script += '            layerName: ly.name,\n';
    script += '            inPoint: Math.round(ly.inPoint * 1000) / 1000,\n';
    script += '            outPoint: Math.round(ly.outPoint * 1000) / 1000,\n';
    script += '            startTime: Math.round(ly.startTime * 1000) / 1000\n';
    script += '          });\n';
    script += '        }\n';
    script += '      } catch (eEd) {}\n';
  }
  if (wantAudio) {
    script += '      try {\n';
    script += '        if (ly.hasAudio) {\n';
    script += '          audioTracks.push({\n';
    script += '            compId: item.id,\n';
    script += '            compName: item.name,\n';
    script += '            layerIndex: li,\n';
    script += '            layerName: ly.name,\n';
    script += '            layerEnabled: !!ly.enabled,\n';
    script += '            audioEnabled: !!ly.audioEnabled,\n';
    script += '            sourceId: ly.source ? ly.source.id : null,\n';
    script += '            sourceName: ly.source ? ly.source.name : null,\n';
    script += '            sourcePath: (ly.source && ly.source.file) ? ly.source.file.fsName : null,\n';
    script += '            inPoint: Math.round(ly.inPoint * 1000) / 1000,\n';
    script += '            outPoint: Math.round(ly.outPoint * 1000) / 1000,\n';
    script += '            startTime: Math.round(ly.startTime * 1000) / 1000\n';
    script += '          });\n';
    script += '        }\n';
    script += '      } catch (eAu) {}\n';
  }
  if (wantExprErrors) {
    script += '      __scanExprErrors(item, ly, ly, "", 0);\n';
  }
  script += '    }\n';
  script += '  } else if (item instanceof FootageItem) {\n';
  if (wantMissing) {
    script += '    if (item.footageMissing) {\n';
    script += '      var uNames = [];\n';
    script += '      if (item.usedIn) { for (var m = 0; m < item.usedIn.length; m++) uNames.push(item.usedIn[m].name); }\n';
    script += '      missingFootage.push({\n';
    script += '        id: item.id,\n';
    script += '        name: item.name,\n';
    script += '        expectedPath: item.file ? item.file.fsName : null,\n';
    script += '        usedInComps: uNames\n';
    script += '      });\n';
    script += '    }\n';
  }
  script += '  }\n';
  script += '}\n';

  if (wantGraph) {
    script += 'diag.compGraph = { totalComps: comps.length, rootComps: rootComps, compositions: comps, precompEdges: edges };\n';
  }
  if (wantExprErrors) {
    script += 'diag.expressionErrors = exprErrors;\n';
  }
  if (wantAudio) {
    script += 'diag.audioTracks = audioTracks;\n';
  }
  if (wantMissing) {
    script += 'diag.missingFootage = missingFootage;\n';
  }
  script += 'diag;\n';

  return script;
}

/**
 * Render multiple timestamps of a composition to temporary PNGs so Node can stitch
 * them into a single labeled contact-sheet grid image.
 */
export function generateRenderContactSheet(params: {
  compId?: number;
  compName?: string;
  times?: number[];
  count?: number;
  startTime?: number;
  endTime?: number;
  columns?: number;
  tileWidth?: number;
  outputDir?: string;
  fileName?: string;
}): string {
  const count = params.count !== undefined ? Math.max(2, Math.min(24, Math.round(params.count))) : 6;
  if (params.times !== undefined) {
    if (!Array.isArray(params.times) || params.times.length === 0 || params.times.length > 24) {
      throw new Error('times must be an array of 1 to 24 timestamps in seconds');
    }
    for (let i = 0; i < params.times.length; i++) {
      if (typeof params.times[i] !== 'number' || !Number.isFinite(params.times[i])) {
        throw new Error('times[' + i + '] must be a finite number');
      }
    }
  }

  const defaultDir = path.join(os.tmpdir(), 'ae-mcp-contact-sheets').replace(/\\/g, '/');
  const outputDir = (params.outputDir || defaultDir).replace(/\\/g, '/');
  const sessionTag = 'cs_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += 'if (!comp.saveFrameToPng) {\n';
  script += '  throw new Error("saveFrameToPng is not available in this After Effects version");\n';
  script += '}\n';
  script += 'var outFolder = new Folder("' + escapeString(outputDir) + '");\n';
  script += 'if (!outFolder.exists && !outFolder.create()) {\n';
  script += '  throw new Error("Failed to create contact sheet folder: " + outFolder.fsName);\n';
  script += '}\n';

  if (params.times && params.times.length > 0) {
    script += 'var sampleTimes = ' + arrayToES3(params.times) + ';\n';
  } else {
    const sExpr = params.startTime !== undefined ? String(params.startTime) : 'comp.workAreaStart';
    const eExpr = params.endTime !== undefined ? String(params.endTime) : '(comp.workAreaStart + comp.workAreaDuration)';
    script += 'var t0 = Math.max(0, ' + sExpr + ');\n';
    script += 'var t1 = Math.min(comp.duration, ' + eExpr + ');\n';
    script += 'if (t1 <= t0) { t0 = 0; t1 = comp.duration; }\n';
    // Avoid sampling the exact exclusive comp.duration endpoint where layers at outPoint=duration disappear
    script += 'var safeEnd = Math.max(t0, t1 - (1 / comp.frameRate) * 0.5);\n';
    script += 'var sampleTimes = [];\n';
    script += 'var nFrames = ' + count + ';\n';
    script += 'for (var si = 0; si < nFrames; si++) {\n';
    script += '  var frac = (nFrames === 1) ? 0 : (si / (nFrames - 1));\n';
    script += '  sampleTimes.push(Math.round((t0 + (safeEnd - t0) * frac) * 1000) / 1000);\n';
    script += '}\n';
  }

	script += 'var renderedFrames = [];\n';
	script += 'var frameFile = null;\n';
	script += 'try {\n';
	script += '  for (var i = 0; i < sampleTimes.length; i++) {\n';
	script += '    var t = Math.max(0, Math.min(comp.duration, sampleTimes[i]));\n';
	script += '    frameFile = new File(outFolder.fsName + "/' + sessionTag + '_f" + i + ".png");\n';
	script += '    if (frameFile.exists) { frameFile.remove(); }\n';
	script += '    comp.saveFrameToPng(t, frameFile);\n';
	script += '    var waited = 0;\n';
	script += '    while (!frameFile.exists && waited < 15000) { $.sleep(40); waited += 40; }\n';
	script += '    var lastLen = -1, stable = 0;\n';
	script += '    while (stable < 2 && waited < 15000) {\n';
	script += '      $.sleep(35); waited += 35;\n';
	script += '      if (frameFile.exists && frameFile.length > 0 && frameFile.length === lastLen) { stable++; } else { stable = 0; }\n';
	script += '      lastLen = frameFile.exists ? frameFile.length : -1;\n';
	script += '    }\n';
	script += '    if (!frameFile.exists || frameFile.length <= 0) {\n';
	script += '      throw new Error("Contact sheet frame render timed out at t=" + t + "s");\n';
	script += '    }\n';
	script += '    renderedFrames.push({\n';
	script += '      index: i,\n';
	script += '      time: t,\n';
	script += '      frame: Math.round(t * comp.frameRate),\n';
	script += '      path: frameFile.fsName\n';
	script += '    });\n';
	script += '  }\n';
	script += '} catch (eRender) {\n';
	script += '  for (var ci = 0; ci < renderedFrames.length; ci++) {\n';
	script += '    try { var cf = new File(renderedFrames[ci].path); if (cf.exists) cf.remove(); } catch (eRm) {}\n';
	script += '  }\n';
	script += '  try { if (frameFile && frameFile.exists) frameFile.remove(); } catch (eRmCur) {}\n';
	script += '  throw eRender;\n';
	script += '}\n';

  script += generateResultObject({
    compId: 'comp.id',
    compName: 'comp.name',
    compWidth: 'comp.width',
    compHeight: 'comp.height',
    frameRate: 'comp.frameRate',
    outputDir: 'outFolder.fsName',
    frames: 'renderedFrames'
  });

  return script;
}

/**
 * Resolve audio source path and layer timeline mapping from After Effects (or pass through direct audioPath)
 * so Node can analyze RMS envelope, transient/onset beat timestamps, and estimated BPM.
 */
export function generateAnalyzeAudioBeats(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  itemId?: number;
  itemName?: string;
  audioPath?: string;
  startTime?: number;
  endTime?: number;
  maxPeaks?: number;
  minPeakDistanceSec?: number;
  sensitivity?: number;
}): string {
  const hasLayer = params.layerIndex !== undefined || params.layerName !== undefined;
  const hasItem = params.itemId !== undefined || params.itemName !== undefined;
  const hasPath = typeof params.audioPath === 'string' && params.audioPath.trim().length > 0;

  if (!hasLayer && !hasItem && !hasPath) {
    throw new Error('Provide audioPath, (itemId | itemName), or (layerIndex | layerName)');
  }

  if (hasPath && !hasLayer && !hasItem) {
    let script = '';
    script += 'var result = {\n';
    script += '  audioPath: "' + escapeString(params.audioPath!) + '",\n';
    script += '  sourceName: null,\n';
    script += '  layerName: null,\n';
    script += '  layerStartTime: 0,\n';
    script += '  inPoint: 0,\n';
    script += '  outPoint: null,\n';
    script += '  stretch: 100\n';
    script += '};\n';
    script += 'result;\n';
    return script;
  }

  let script = '';
  script += generateProjectCheck();

  if (hasLayer) {
    script += generateCompAccess(params.compId, params.compName);
    script += generateLayerAccess('comp', params.layerIndex, params.layerName);
    script += 'if (!layer.source || !(layer.source instanceof FootageItem) || !layer.source.file) {\n';
    script += '  throw new Error("Layer does not reference an audio/video file on disk: " + layer.name);\n';
    script += '}\n';
    script += generateResultObject({
      audioPath: 'layer.source.file.fsName',
      sourceName: 'layer.source.name',
      compId: 'comp.id',
      compName: 'comp.name',
      layerIndex: 'layer.index',
      layerName: 'layer.name',
      layerStartTime: 'layer.startTime',
      inPoint: 'layer.inPoint',
      outPoint: 'layer.outPoint',
      stretch: 'layer.stretch'
    });
    return script;
  }

  // Project FootageItem lookup
  if (params.itemId !== undefined) {
    script += 'var item = app.project.itemByID(' + params.itemId + ');\n';
  } else {
    script += 'var item = null;\n';
    script += 'for (var i = 1; i <= app.project.numItems; i++) {\n';
    script += '  if (app.project.item(i).name === "' + escapeString(params.itemName!) + '") {\n';
    script += '    item = app.project.item(i);\n';
    script += '    break;\n';
    script += '  }\n';
    script += '}\n';
  }
  script += 'if (!item || !(item instanceof FootageItem) || !item.file) {\n';
  script += '  throw new Error("Footage item with a disk file not found");\n';
  script += '}\n';
  script += generateResultObject({
    audioPath: 'item.file.fsName',
    sourceName: 'item.name',
    layerName: 'null',
    layerStartTime: '0',
    inPoint: '0',
    outPoint: 'item.duration || null',
    stretch: '100'
  });

  return script;
}
