/**
 * Layer-related Script Generators
 *
 * Generates ES3-compatible ExtendScript for layer operations.
 */

import {
  escapeString,
  generateProjectCheck,
  generateCompAccess,
  generateLayerAccess,
  colorToES3,
  positionToES3,
  arrayToES3,
  wrapInUndoGroup,
  generateResultObject,
  generateJustification,
  generateBlendMode,
  generateLightType,
  generateCameraType
} from './helpers.js';

/**
 * Generate script to add a solid layer
 */
export function generateAddSolidLayer(params: {
  compId?: number;
  compName?: string;
  name: string;
  color: { r: number; g: number; b: number };
  width?: number;
  height?: number;
  duration?: number;
  startTime?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  const width = params.width || 'comp.width';
  const height = params.height || 'comp.height';

  script += 'var solidWidth = ' + width + ';\n';
  script += 'var solidHeight = ' + height + ';\n';
  script += 'var layer = comp.layers.addSolid(\n';
  script += '  ' + colorToES3(params.color) + ',\n';
  script += '  "' + escapeString(params.name) + '",\n';
  script += '  solidWidth,\n';
  script += '  solidHeight,\n';
  script += '  1\n'; // pixel aspect ratio
  script += ');\n';

  if (params.duration !== undefined) {
    script += 'layer.outPoint = layer.inPoint + ' + params.duration + ';\n';
  }
  if (params.startTime !== undefined) {
    script += 'layer.startTime = ' + params.startTime + ';\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name',
    inPoint: 'layer.inPoint',
    outPoint: 'layer.outPoint'
  });

  return wrapInUndoGroup(script, 'Add Solid Layer');
}

/**
 * Generate script to add a text layer
 */
export function generateAddTextLayer(params: {
  compId?: number;
  compName?: string;
  text: string;
  name?: string;
  position?: { x: number; y: number };
  fontSize?: number;
  fontFamily?: string;
  color?: { r: number; g: number; b: number };
  justification?: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  script += 'var layer = comp.layers.addText("' + escapeString(params.text) + '");\n';

  if (params.name) {
    script += 'layer.name = "' + escapeString(params.name) + '";\n';
  }

  // Get text document for styling (using ADBE matchNames for non-English AE compatibility)
  script += 'var textProp = layer.property("ADBE Text Properties").property("ADBE Text Document");\n';
  script += 'var textDoc = textProp.value;\n';

  if (params.fontSize) {
    script += 'textDoc.fontSize = ' + params.fontSize + ';\n';
  }
  if (params.fontFamily) {
    script += 'textDoc.font = "' + escapeString(params.fontFamily) + '";\n';
  }
  if (params.color) {
    script += 'textDoc.fillColor = ' + colorToES3(params.color) + ';\n';
  }
  if (params.justification) {
    script += 'textDoc.justification = ' + generateJustification(params.justification) + ';\n';
  }

  script += 'textProp.setValue(textDoc);\n';

  if (params.position) {
    script += 'layer.property("ADBE Transform Group").property("ADBE Position").setValue(' + positionToES3(params.position) + ');\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name',
    text: '"' + escapeString(params.text) + '"'
  });

  return wrapInUndoGroup(script, 'Add Text Layer');
}

/**
 * Generate script to add an advanced text layer with more options
 */
export function generateAddTextLayerAdvanced(params: {
  compId?: number;
  compName?: string;
  text: string;
  name?: string;
  position?: { x: number; y: number };
  fontSize?: number;
  fontFamily?: string;
  color?: { r: number; g: number; b: number };
  justification?: string;
  tracking?: number;
  leading?: number;
  baselineShift?: number;
  strokeColor?: { r: number; g: number; b: number };
  strokeWidth?: number;
  strokeOverFill?: boolean;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  script += 'var layer = comp.layers.addText("' + escapeString(params.text) + '");\n';

  if (params.name) {
    script += 'layer.name = "' + escapeString(params.name) + '";\n';
  }

  script += 'var textProp = layer.property("ADBE Text Properties").property("ADBE Text Document");\n';
  script += 'var textDoc = textProp.value;\n';

  if (params.fontSize) {
    script += 'textDoc.fontSize = ' + params.fontSize + ';\n';
  }
  if (params.fontFamily) {
    script += 'textDoc.font = "' + escapeString(params.fontFamily) + '";\n';
  }
  if (params.color) {
    script += 'textDoc.fillColor = ' + colorToES3(params.color) + ';\n';
  }
  if (params.justification) {
    script += 'textDoc.justification = ' + generateJustification(params.justification) + ';\n';
  }
  if (params.tracking !== undefined) {
    script += 'textDoc.tracking = ' + params.tracking + ';\n';
  }
  if (params.leading !== undefined) {
    script += 'textDoc.leading = ' + params.leading + ';\n';
  }
  if (params.baselineShift !== undefined) {
    script += 'textDoc.baselineShift = ' + params.baselineShift + ';\n';
  }
  if (params.strokeColor) {
    script += 'textDoc.applyStroke = true;\n';
    script += 'textDoc.strokeColor = ' + colorToES3(params.strokeColor) + ';\n';
  }
  if (params.strokeWidth !== undefined) {
    script += 'textDoc.strokeWidth = ' + params.strokeWidth + ';\n';
  }
  if (params.strokeOverFill !== undefined) {
    script += 'textDoc.strokeOverFill = ' + params.strokeOverFill + ';\n';
  }

  script += 'textProp.setValue(textDoc);\n';

  if (params.position) {
    script += 'layer.property("ADBE Transform Group").property("ADBE Position").setValue(' + positionToES3(params.position) + ');\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name',
    text: '"' + escapeString(params.text) + '"'
  });

  return wrapInUndoGroup(script, 'Add Text Layer');
}

/**
 * Generate script to add a shape layer
 */
export function generateAddShapeLayer(params: {
  compId?: number;
  compName?: string;
  name?: string;
  shape?: string;
  size?: { width: number; height: number };
  position?: { x: number; y: number };
  fillColor?: { r: number; g: number; b: number };
  strokeColor?: { r: number; g: number; b: number };
  strokeWidth?: number;
  points?: number;
  innerRadius?: number;
  outerRadius?: number;
  roundness?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  script += 'var layer = comp.layers.addShape();\n';

  if (params.name) {
    script += 'layer.name = "' + escapeString(params.name) + '";\n';
  }

  // Add shape content.
  // Everything below addresses properties by matchName rather than English
  // display name. property("Size") returns null on a non-English After Effects
  // and the script then dies on a null dereference.
  script += 'var contents = layer.property("ADBE Root Vectors Group");\n';
  script += 'var shapeGroup = contents.addProperty("ADBE Vector Group");\n';
  script += 'var shapeContents = shapeGroup.property("ADBE Vectors Group");\n';

  const shape = params.shape || 'rectangle';
  const sizeW = params.size?.width || 200;
  const sizeH = params.size?.height || 200;

  if (shape === 'rectangle') {
    script += 'var rect = shapeContents.addProperty("ADBE Vector Shape - Rect");\n';
    script += 'rect.property("ADBE Vector Rect Size").setValue([' + sizeW + ', ' + sizeH + ']);\n';
    if (params.roundness !== undefined) {
      script += 'rect.property("ADBE Vector Rect Roundness").setValue(' + params.roundness + ');\n';
    }
  } else if (shape === 'ellipse') {
    script += 'var ellipse = shapeContents.addProperty("ADBE Vector Shape - Ellipse");\n';
    script += 'ellipse.property("ADBE Vector Ellipse Size").setValue([' + sizeW + ', ' + sizeH + ']);\n';
  } else if (shape === 'polygon') {
    script += 'var poly = shapeContents.addProperty("ADBE Vector Shape - Star");\n';
    // Polystar Type is 1 = STAR, 2 = POLYGON (verified: Inner Radius is only
    // settable under 1). These were reversed, so 'polygon' silently drew a star.
    script += 'poly.property("ADBE Vector Star Type").setValue(2);\n'; // polygon
    script += 'poly.property("ADBE Vector Star Points").setValue(' + (params.points || 6) + ');\n';
    script += 'poly.property("ADBE Vector Star Outer Radius").setValue(' + (params.outerRadius || 100) + ');\n';
  } else if (shape === 'star') {
    script += 'var star = shapeContents.addProperty("ADBE Vector Shape - Star");\n';
    script += 'star.property("ADBE Vector Star Type").setValue(1);\n'; // star
    script += 'star.property("ADBE Vector Star Points").setValue(' + (params.points || 5) + ');\n';
    script += 'star.property("ADBE Vector Star Outer Radius").setValue(' + (params.outerRadius || 100) + ');\n';
    script += 'star.property("ADBE Vector Star Inner Radius").setValue(' + (params.innerRadius || 50) + ');\n';
  }

  // Add fill
  if (params.fillColor) {
    script += 'var fill = shapeContents.addProperty("ADBE Vector Graphic - Fill");\n';
    script += 'fill.property("ADBE Vector Fill Color").setValue(' + colorToES3(params.fillColor) + ');\n';
  }

  // Add stroke
  if (params.strokeColor) {
    script += 'var stroke = shapeContents.addProperty("ADBE Vector Graphic - Stroke");\n';
    script += 'stroke.property("ADBE Vector Stroke Color").setValue(' + colorToES3(params.strokeColor) + ');\n';
    if (params.strokeWidth !== undefined) {
      script += 'stroke.property("ADBE Vector Stroke Width").setValue(' + params.strokeWidth + ');\n';
    }
  }

  // Position
  script += 'var xform = layer.property("ADBE Transform Group");\n';
  if (params.position) {
    script += 'xform.property("ADBE Position").setValue(' + positionToES3(params.position) + ');\n';
  } else {
    // Center in comp
    script += 'xform.property("ADBE Position").setValue([comp.width/2, comp.height/2]);\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name'
  });

  return wrapInUndoGroup(script, 'Add Shape Layer');
}

/**
 * Generate script to add a null layer
 */
export function generateAddNullLayer(params: {
  compId?: number;
  compName?: string;
  name?: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  script += 'var layer = comp.layers.addNull();\n';

  if (params.name) {
    script += 'layer.name = "' + escapeString(params.name) + '";\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name'
  });

  return wrapInUndoGroup(script, 'Add Null Layer');
}

/**
 * Generate script to add an adjustment layer
 */
export function generateAddAdjustmentLayer(params: {
  compId?: number;
  compName?: string;
  name?: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  // Create solid and set as adjustment layer
  script += 'var layer = comp.layers.addSolid(\n';
  script += '  [1, 1, 1],\n';
  script += '  "' + escapeString(params.name || 'Adjustment Layer') + '",\n';
  script += '  comp.width,\n';
  script += '  comp.height,\n';
  script += '  1\n';
  script += ');\n';
  script += 'layer.adjustmentLayer = true;\n';

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name'
  });

  return wrapInUndoGroup(script, 'Add Adjustment Layer');
}

/**
 * Generate script to add a camera layer
 */
export function generateAddCameraLayer(params: {
  compId?: number;
  compName?: string;
  name?: string;
  type?: string;
  zoom?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  const cameraType = params.type || 'ONE_NODE';
  script += 'var layer = comp.layers.addCamera(\n';
  script += '  "' + escapeString(params.name || 'Camera') + '",\n';
  script += '  [comp.width/2, comp.height/2]\n';
  script += ');\n';

  // Set camera type
  if (cameraType === 'TWO_NODE') {
    script += 'layer.autoOrient = AutoOrientType.ALONG_PATH;\n';
  }

  if (params.zoom) {
    script += 'layer.property("ADBE Camera Options Group").property("ADBE Camera Zoom").setValue(' + params.zoom + ');\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name'
  });

  return wrapInUndoGroup(script, 'Add Camera Layer');
}

/**
 * Generate script to add a light layer
 */
export function generateAddLightLayer(params: {
  compId?: number;
  compName?: string;
  name?: string;
  type?: string;
  color?: { r: number; g: number; b: number };
  intensity?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  const lightType = params.type || 'POINT';
  script += 'var layer = comp.layers.addLight(\n';
  script += '  "' + escapeString(params.name || 'Light') + '",\n';
  script += '  [comp.width/2, comp.height/2]\n';
  script += ');\n';

  script += 'layer.lightType = ' + generateLightType(lightType) + ';\n';

  if (params.color) {
    script += 'layer.property("ADBE Light Options Group").property("ADBE Light Color").setValue(' + colorToES3(params.color) + ');\n';
  }
  if (params.intensity !== undefined) {
    script += 'layer.property("ADBE Light Options Group").property("ADBE Light Intensity").setValue(' + params.intensity + ');\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name'
  });

  return wrapInUndoGroup(script, 'Add Light Layer');
}

/**
 * Generate script to add an AV (audio/video) layer from project item
 */
export function generateAddAVLayer(params: {
  compId?: number;
  compName?: string;
  itemId?: number;
  itemName?: string;
  startTime?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  // Find the source item
  if (params.itemId) {
    script += 'var sourceItem = app.project.itemByID(' + params.itemId + ');\n';
    script += 'if (!sourceItem) {\n';
    script += '  throw new Error("Item not found with ID: ' + params.itemId + '");\n';
    script += '}\n';
  } else if (params.itemName) {
    script += 'var sourceItem = null;\n';
    script += 'for (var i = 1; i <= app.project.numItems; i++) {\n';
    script += '  if (app.project.item(i).name === "' + escapeString(params.itemName) + '") {\n';
    script += '    sourceItem = app.project.item(i);\n';
    script += '    break;\n';
    script += '  }\n';
    script += '}\n';
    script += 'if (!sourceItem) {\n';
    script += '  throw new Error("Item not found: ' + escapeString(params.itemName) + '");\n';
    script += '}\n';
  } else {
    script += 'throw new Error("itemId or itemName must be provided");\n';
  }

  script += 'var layer = comp.layers.add(sourceItem);\n';

  if (params.startTime !== undefined) {
    script += 'layer.startTime = ' + params.startTime + ';\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name',
    source: 'sourceItem.name'
  });

  return wrapInUndoGroup(script, 'Add AV Layer');
}

/**
 * Generate script to precompose layers
 */
export function generatePrecomposeLayers(params: {
  compId?: number;
  compName?: string;
  layerIndices: number[];
  name: string;
  moveAttributes?: boolean;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  script += 'var layerIndices = ' + arrayToES3(params.layerIndices) + ';\n';
  script += 'var precompName = "' + escapeString(params.name) + '";\n';
  script += 'var moveAttributes = ' + (params.moveAttributes !== false) + ';\n';

  // Precompose
  // precompose() returns the new CompItem, not the new layer. Reading .index on
  // it throws "TypeError: undefined is not an object", which makes the call look
  // like it failed even though the precomposition did happen.
  script += 'var precompItem = comp.layers.precompose(layerIndices, precompName, moveAttributes);\n';
  // The new layer takes the slot of the topmost layer that went into it.
  script += 'var minIdx = layerIndices[0];\n';
  script += 'for (var pi = 1; pi < layerIndices.length; pi++) { if (layerIndices[pi] < minIdx) minIdx = layerIndices[pi]; }\n';
  script += 'var precompLayer = comp.layer(minIdx);\n';

  script += generateResultObject({
    index: 'precompLayer.index',
    name: 'precompLayer.name',
    sourceCompId: 'precompItem.id'
  });

  return wrapInUndoGroup(script, 'Precompose Layers');
}

/**
 * Generate script to modify layer properties
 */
export function generateModifyLayer(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  name?: string;
  enabled?: boolean;
  solo?: boolean;
  shy?: boolean;
  locked?: boolean;
  audioEnabled?: boolean;
  motionBlur?: boolean;
  guideLayer?: boolean;
  timeRemapEnabled?: boolean;
  dimensionsSeparated?: boolean;
  autoOrient?: string;
  label?: number;
  inPoint?: number;
  outPoint?: number;
  startTime?: number;
  stretch?: number;
  blendMode?: string;
  parent?: number;
  is3D?: boolean;
  collapseTransformation?: boolean;
  anchorPoint?: { x: number; y: number; z?: number } | number[];
  position?: { x: number; y: number; z?: number } | number[];
  scale?: number[];
  rotation?: number;
  opacity?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);

  if (params.name !== undefined) {
    script += 'layer.name = "' + escapeString(params.name) + '";\n';
  }
  if (params.enabled !== undefined) {
    script += 'layer.enabled = ' + params.enabled + ';\n';
  }
  if (params.solo !== undefined) {
    script += 'layer.solo = ' + params.solo + ';\n';
  }
  if (params.shy !== undefined) {
    script += 'layer.shy = ' + params.shy + ';\n';
  }
  if (params.locked !== undefined) {
    script += 'layer.locked = ' + params.locked + ';\n';
  }
  if (params.audioEnabled !== undefined) {
    script += 'if (layer.hasAudio) { layer.audioEnabled = ' + (params.audioEnabled ? 'true' : 'false') + '; }\n';
  }
  if (params.motionBlur !== undefined) {
    script += 'if (typeof layer.motionBlur !== "undefined") { layer.motionBlur = ' + (params.motionBlur ? 'true' : 'false') + '; }\n';
  }
  if (params.guideLayer !== undefined) {
    script += 'if (typeof layer.guideLayer !== "undefined") { layer.guideLayer = ' + (params.guideLayer ? 'true' : 'false') + '; }\n';
  }
  if (params.timeRemapEnabled !== undefined) {
    script += 'if (!layer.canSetTimeRemapEnabled && ' + (params.timeRemapEnabled ? 'true' : 'false') + ') {\n';
    script += '  throw new Error("Time Remapping cannot be enabled on layer: " + layer.name);\n';
    script += '}\n';
    script += 'layer.timeRemapEnabled = ' + (params.timeRemapEnabled ? 'true' : 'false') + ';\n';
  }
	if (params.autoOrient !== undefined) {
		// Schema speaks camelCase, old callers speak SCREAMING_SNAKE; accept both instead of faceplanting pre-IPC
		const aoMap: Record<string, string> = {
			'off': 'AutoOrientType.NO_AUTO_ORIENT',
			'alongPath': 'AutoOrientType.ALONG_PATH',
			'cameraOrPointOfInterest': 'AutoOrientType.CAMERA_OR_POINT_OF_INTEREST',
			'charactersTowardCamera': 'AutoOrientType.CHARACTERS_TOWARD_CAMERA',
			'NONE': 'AutoOrientType.NO_AUTO_ORIENT',
			'NO_AUTO_ORIENT': 'AutoOrientType.NO_AUTO_ORIENT',
			'ALONG_PATH': 'AutoOrientType.ALONG_PATH',
			'CAMERA_OR_POINT_OF_INTEREST': 'AutoOrientType.CAMERA_OR_POINT_OF_INTEREST',
			'CHARACTERS_TOWARD_CAMERA': 'AutoOrientType.CHARACTERS_TOWARD_CAMERA'
		};
		const aoExpr = aoMap[params.autoOrient];
		if (!aoExpr) {
			throw new Error('autoOrient must be one of: off, alongPath, cameraOrPointOfInterest, charactersTowardCamera');
		}
		script += 'layer.autoOrient = ' + aoExpr + ';\n';
	}
  if (params.label !== undefined) {
    script += 'layer.label = ' + params.label + ';\n';
  }
  if (params.inPoint !== undefined) {
    script += 'layer.inPoint = ' + params.inPoint + ';\n';
  }
  if (params.outPoint !== undefined) {
    script += 'layer.outPoint = ' + params.outPoint + ';\n';
  }
  if (params.startTime !== undefined) {
    script += 'layer.startTime = ' + params.startTime + ';\n';
  }
  if (params.stretch !== undefined) {
    script += 'layer.stretch = ' + params.stretch + ';\n';
  }
  if (params.blendMode !== undefined) {
    script += 'layer.blendingMode = ' + generateBlendMode(params.blendMode) + ';\n';
  }
  if (params.parent !== undefined) {
    if (params.parent === 0) {
      script += 'layer.parent = null;\n';
    } else {
      script += 'layer.parent = comp.layer(' + params.parent + ');\n';
    }
  }
  if (params.is3D !== undefined) {
    script += 'layer.threeDLayer = ' + params.is3D + ';\n';
  }
  if (params.collapseTransformation !== undefined) {
    script += 'if (!layer.canSetCollapseTransformation) {\n';
    script += '  throw new Error("Collapse Transformations is not available on this layer (raster footage can\'t collapse; use the Grow Bounds effect to give effects more room): " + layer.name);\n';
    script += '}\n';
    script += 'layer.collapseTransformation = ' + (params.collapseTransformation ? 'true' : 'false') + ';\n';
  }

  script += 'var xform = layer.property("ADBE Transform Group");\n';
  if (params.dimensionsSeparated !== undefined) {
    script += 'if (xform && xform.property("ADBE Position")) {\n';
    script += '  xform.property("ADBE Position").dimensionsSeparated = ' + (params.dimensionsSeparated ? 'true' : 'false') + ';\n';
    script += '}\n';
  }
  if (params.anchorPoint) {
    const apES3 = Array.isArray(params.anchorPoint) ? arrayToES3(params.anchorPoint) : positionToES3(params.anchorPoint);
    script += 'if (xform && xform.property("ADBE Anchor Point")) { xform.property("ADBE Anchor Point").setValue(' + apES3 + '); }\n';
  }
  if (params.position) {
    const posES3 = Array.isArray(params.position) ? arrayToES3(params.position) : positionToES3(params.position);
    script += 'if (xform && xform.property("ADBE Position")) { xform.property("ADBE Position").setValue(' + posES3 + '); }\n';
  }
  if (params.scale) {
    script += 'if (xform && xform.property("ADBE Scale")) { xform.property("ADBE Scale").setValue(' + arrayToES3(params.scale) + '); }\n';
  }
  if (params.rotation !== undefined) {
    script += 'if (xform && xform.property("ADBE Rotate Z")) { xform.property("ADBE Rotate Z").setValue(' + params.rotation + '); }\n';
  }
  if (params.opacity !== undefined) {
    script += 'if (xform && xform.property("ADBE Opacity")) { xform.property("ADBE Opacity").setValue(' + params.opacity + '); }\n';
  }

  script += generateResultObject({
    index: 'layer.index',
    name: 'layer.name'
  });

  return wrapInUndoGroup(script, 'Modify Layer');
}

/**
 * Generate script to delete a layer
 */
export function generateDeleteLayer(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);

  script += 'var deletedName = layer.name;\n';
  script += 'layer.remove();\n';

  script += generateResultObject({
    success: 'true',
    deleted: 'deletedName'
  });

  return wrapInUndoGroup(script, 'Delete Layer');
}

function emitLayerEnumHelpers(): string {
  let s = '';
  s += 'function __blendName(bm) {\n';
  s += '  if (typeof BlendingMode === "undefined" || bm === undefined) return null;\n';
  s += '  var map = [\n';
  s += '    [BlendingMode.NORMAL, "NORMAL"], [BlendingMode.ADD, "ADD"], [BlendingMode.MULTIPLY, "MULTIPLY"],\n';
  s += '    [BlendingMode.SCREEN, "SCREEN"], [BlendingMode.OVERLAY, "OVERLAY"], [BlendingMode.SOFT_LIGHT, "SOFT_LIGHT"],\n';
  s += '    [BlendingMode.HARD_LIGHT, "HARD_LIGHT"], [BlendingMode.COLOR_DODGE, "COLOR_DODGE"], [BlendingMode.COLOR_BURN, "COLOR_BURN"],\n';
  s += '    [BlendingMode.DARKEN, "DARKEN"], [BlendingMode.LIGHTEN, "LIGHTEN"], [BlendingMode.DIFFERENCE, "DIFFERENCE"],\n';
  s += '    [BlendingMode.EXCLUSION, "EXCLUSION"], [BlendingMode.HUE, "HUE"], [BlendingMode.SATURATION, "SATURATION"],\n';
  s += '    [BlendingMode.COLOR, "COLOR"], [BlendingMode.LUMINOSITY, "LUMINOSITY"], [BlendingMode.STENCIL_ALPHA, "STENCIL_ALPHA"],\n';
  s += '    [BlendingMode.SILHOUETTE_ALPHA, "SILHOUETTE_ALPHA"]\n';
  s += '  ];\n';
  s += '  for (var i = 0; i < map.length; i++) { if (bm === map[i][0]) return map[i][1]; }\n';
  s += '  return String(bm);\n';
  s += '}\n';
  s += 'function __matteName(tm) {\n';
  s += '  if (typeof TrackMatteType === "undefined" || tm === undefined) return "NONE";\n';
  s += '  if (tm === TrackMatteType.NO_TRACK_MATTE) return "NONE";\n';
  s += '  if (tm === TrackMatteType.ALPHA) return "ALPHA";\n';
  s += '  if (tm === TrackMatteType.ALPHA_INVERTED) return "ALPHA_INVERTED";\n';
  s += '  if (tm === TrackMatteType.LUMA) return "LUMA";\n';
  s += '  if (tm === TrackMatteType.LUMA_INVERTED) return "LUMA_INVERTED";\n';
  s += '  return String(tm);\n';
  s += '}\n';
  return s;
}

/**
 * Generate script to list all layers in a composition
 */
export function generateListLayers(params: {
  compId?: number;
  compName?: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += emitLayerEnumHelpers();

  script += 'var layers = [];\n';
  script += 'for (var i = 1; i <= comp.numLayers; i++) {\n';
  script += '  var layer = comp.layer(i);\n';
  script += '  var layerType = "unknown";\n';
  script += '  if (layer instanceof CameraLayer) layerType = "camera";\n';
  script += '  else if (layer instanceof LightLayer) layerType = "light";\n';
  script += '  else if (layer instanceof TextLayer) layerType = "text";\n';
  script += '  else if (layer instanceof ShapeLayer) layerType = "shape";\n';
  script += '  else if (layer.adjustmentLayer) layerType = "adjustment";\n';
  script += '  else if (layer.nullLayer) layerType = "null";\n';
  script += '  else if (layer.source instanceof CompItem) layerType = "precomp";\n';
  script += '  else if (layer.source) layerType = "av";\n';
  script += '  else layerType = "solid";\n';
  script += '  var entry = {\n';
  script += '    index: layer.index,\n';
  script += '    name: layer.name,\n';
  script += '    type: layerType,\n';
  script += '    enabled: layer.enabled,\n';
  script += '    solo: layer.solo,\n';
  script += '    shy: layer.shy,\n';
  script += '    locked: layer.locked,\n';
  script += '    inPoint: layer.inPoint,\n';
  script += '    outPoint: layer.outPoint,\n';
  script += '    startTime: layer.startTime,\n';
  script += '    is3D: !!layer.threeDLayer,\n';
  script += '    parent: layer.parent ? layer.parent.index : null,\n';
  script += '    sourceId: (layer.source && layer.source.id !== undefined) ? layer.source.id : null,\n';
  script += '    sourceName: layer.source ? layer.source.name : null\n';
  script += '  };\n';
  script += '  try { entry.blendMode = __blendName(layer.blendingMode); } catch (eB) {}\n';
  script += '  try { entry.trackMatteType = __matteName(layer.trackMatteType); entry.trackMatteLayerIndex = layer.trackMatteLayer ? layer.trackMatteLayer.index : null; } catch (eM) {}\n';
  script += '  try { entry.collapseTransformation = !!layer.collapseTransformation; } catch (eC) {}\n';
  script += '  try { entry.motionBlur = !!layer.motionBlur; } catch (eMB) {}\n';
  script += '  try { if (layer.hasAudio) entry.audioEnabled = !!layer.audioEnabled; } catch (eA) {}\n';
  script += '  layers.push(entry);\n';
  script += '}\n';
  script += 'layers;\n';

  return script;
}

/**
 * Generate script to get layer info
 */
export function generateGetLayerInfo(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += emitLayerEnumHelpers();

  script += 'var layerType = "unknown";\n';
  script += 'if (layer instanceof CameraLayer) layerType = "camera";\n';
  script += 'else if (layer instanceof LightLayer) layerType = "light";\n';
  script += 'else if (layer instanceof TextLayer) layerType = "text";\n';
  script += 'else if (layer instanceof ShapeLayer) layerType = "shape";\n';
  script += 'else if (layer.adjustmentLayer) layerType = "adjustment";\n';
  script += 'else if (layer.nullLayer) layerType = "null";\n';
  script += 'else if (layer.source instanceof CompItem) layerType = "precomp";\n';
  script += 'else if (layer.source) layerType = "av";\n';
  script += 'else layerType = "solid";\n';

  script += 'var info = {\n';
  script += '  index: layer.index,\n';
  script += '  name: layer.name,\n';
  script += '  type: layerType,\n';
  script += '  enabled: layer.enabled,\n';
  script += '  solo: layer.solo,\n';
  script += '  shy: layer.shy,\n';
  script += '  locked: layer.locked,\n';
  script += '  label: layer.label,\n';
  script += '  inPoint: layer.inPoint,\n';
  script += '  outPoint: layer.outPoint,\n';
  script += '  startTime: layer.startTime,\n';
  script += '  stretch: layer.stretch,\n';
  script += '  is3D: !!layer.threeDLayer,\n';
  script += '  parent: layer.parent ? layer.parent.index : null,\n';
  script += '  hasVideo: layer.hasVideo,\n';
  script += '  hasAudio: layer.hasAudio,\n';
  script += '  source: layer.source ? layer.source.name : null,\n';
  script += '  sourceId: (layer.source && layer.source.id !== undefined) ? layer.source.id : null,\n';
  script += '  sourcePath: (layer.source && layer.source.file) ? layer.source.file.fsName : null\n';
  script += '};\n';
  script += 'try { info.audioEnabled = layer.hasAudio ? !!layer.audioEnabled : false; } catch (eAu) {}\n';
  script += 'try { info.motionBlur = !!layer.motionBlur; } catch (eMb) {}\n';
  script += 'try { info.collapseTransformation = !!layer.collapseTransformation; } catch (eCt) {}\n';
  script += 'try { info.timeRemapEnabled = !!layer.timeRemapEnabled; } catch (eTr) {}\n';
  script += 'try { info.blendMode = __blendName(layer.blendingMode); } catch (eBm) {}\n';
  script += 'try { info.trackMatteType = __matteName(layer.trackMatteType); info.trackMatteLayerIndex = layer.trackMatteLayer ? layer.trackMatteLayer.index : null; } catch (eTm) {}\n';
  script += 'try { var sr = layer.sourceRectAtTime(comp.time, false); info.bounds = { left: sr.left, top: sr.top, width: sr.width, height: sr.height }; } catch (eSr) {}\n';

  // Get transform values via ADBE matchNames
  script += 'var xf = layer.property("ADBE Transform Group");\n';
  script += 'if (xf) {\n';
  script += '  try { info.anchorPoint = xf.property("ADBE Anchor Point").value; } catch (eAp) {}\n';
  script += '  try {\n';
  script += '    var posP = xf.property("ADBE Position");\n';
  script += '    info.position = posP.value;\n';
  script += '    info.dimensionsSeparated = !!posP.dimensionsSeparated;\n';
  script += '  } catch (ePs) {}\n';
  script += '  try { info.scale = xf.property("ADBE Scale").value; } catch (eSc) {}\n';
  script += '  try { info.opacity = xf.property("ADBE Opacity").value; } catch (eOp) {}\n';
  script += '  if (layer.threeDLayer) {\n';
  script += '    try { info.orientation = xf.property("ADBE Orientation").value; } catch (eOr) {}\n';
  script += '    try { info.rotationX = xf.property("ADBE Rotate X").value; } catch (eRx) {}\n';
  script += '    try { info.rotationY = xf.property("ADBE Rotate Y").value; } catch (eRy) {}\n';
  script += '    try { info.rotationZ = xf.property("ADBE Rotate Z").value; info.rotation = info.rotationZ; } catch (eRz) {}\n';
  script += '  } else {\n';
  script += '    try { info.rotation = xf.property("ADBE Rotate Z").value; } catch (eR2) { info.rotation = 0; }\n';
  script += '  }\n';
  script += '}\n';

  script += 'info;\n';

  return script;
}

/**
 * Duplicate a layer one or more times, optionally staggering time and transform offsets per copy.
 */
export function generateDuplicateLayer(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  count?: number;
  newName?: string;
  timeOffset?: number;
  positionOffset?: number[];
  scaleOffset?: number[];
  rotationOffset?: number;
  opacityDelta?: number;
  placeBelowOriginal?: boolean;
}): string {
  const count = params.count !== undefined ? params.count : 1;
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error('count must be an integer between 1 and 100');
  }

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);

	script += 'var dupRefs = [];\n';
	script += 'var prevRef = layer;\n';
	script += 'for (var c = 1; c <= ' + count + '; c++) {\n';
  script += '  var dup = layer.duplicate();\n';
  if (params.placeBelowOriginal) {
    script += '  dup.moveAfter(prevRef);\n';
    script += '  prevRef = dup;\n';
  }
  if (params.newName) {
    if (count === 1) {
      script += '  dup.name = "' + escapeString(params.newName) + '";\n';
    } else {
      script += '  dup.name = "' + escapeString(params.newName) + '_" + c;\n';
    }
  }
  if (params.timeOffset !== undefined && params.timeOffset !== 0) {
    script += '  dup.startTime = layer.startTime + (' + params.timeOffset + ' * c);\n';
  }
  script += '  var dxf = dup.property("ADBE Transform Group");\n';
  if (params.positionOffset && params.positionOffset.length >= 2) {
    script += '  if (dxf && dxf.property("ADBE Position") && dxf.property("ADBE Position").numKeys === 0) {\n';
    script += '    var pv = dxf.property("ADBE Position").value;\n';
    script += '    var po = ' + arrayToES3(params.positionOffset) + ';\n';
    script += '    var np = [pv[0] + po[0] * c, pv[1] + po[1] * c];\n';
    script += '    if (pv.length > 2) { np.push(pv[2] + ((po.length > 2 ? po[2] : 0) * c)); }\n';
    script += '    dxf.property("ADBE Position").setValue(np);\n';
    script += '  }\n';
  }
  if (params.scaleOffset && params.scaleOffset.length >= 2) {
    script += '  if (dxf && dxf.property("ADBE Scale") && dxf.property("ADBE Scale").numKeys === 0) {\n';
    script += '    var sv = dxf.property("ADBE Scale").value;\n';
    script += '    var so = ' + arrayToES3(params.scaleOffset) + ';\n';
    script += '    var ns = [sv[0] + so[0] * c, sv[1] + so[1] * c];\n';
    script += '    if (sv.length > 2) { ns.push(sv[2] + ((so.length > 2 ? so[2] : 0) * c)); }\n';
    script += '    dxf.property("ADBE Scale").setValue(ns);\n';
    script += '  }\n';
  }
  if (params.rotationOffset !== undefined && params.rotationOffset !== 0) {
    script += '  if (dxf && dxf.property("ADBE Rotate Z") && dxf.property("ADBE Rotate Z").numKeys === 0) {\n';
    script += '    dxf.property("ADBE Rotate Z").setValue(dxf.property("ADBE Rotate Z").value + (' + params.rotationOffset + ' * c));\n';
    script += '  }\n';
  }
  if (params.opacityDelta !== undefined && params.opacityDelta !== 0) {
    script += '  if (dxf && dxf.property("ADBE Opacity") && dxf.property("ADBE Opacity").numKeys === 0) {\n';
    script += '    var nOp = Math.max(0, Math.min(100, dxf.property("ADBE Opacity").value + (' + params.opacityDelta + ' * c)));\n';
    script += '    dxf.property("ADBE Opacity").setValue(nOp);\n';
    script += '  }\n';
  }
	script += '  dupRefs.push(dup);\n';
	script += '}\n';
	// Read indices AFTER all duplicates exist, otherwise earlier copies report pre-shift stack slots
	script += 'var copies = [];\n';
	script += 'for (var r = 0; r < dupRefs.length; r++) {\n';
	script += '  copies.push({ index: dupRefs[r].index, name: dupRefs[r].name, startTime: dupRefs[r].startTime });\n';
	script += '}\n';

  script += generateResultObject({
    sourceLayerName: 'layer.name',
    count: 'copies.length',
    copies: 'copies'
  });

  return wrapInUndoGroup(script, 'Duplicate Layer');
}

/**
 * Reorder a layer in the composition stack (moveToBeginning, moveToEnd, moveBefore, moveAfter, or targetIndex).
 */
export function generateReorderLayer(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  position?: 'top' | 'bottom' | 'before' | 'after';
  targetLayerIndex?: number;
  targetLayerName?: string;
  targetIndex?: number;
}): string {
  if (!params.position && params.targetIndex === undefined) {
    throw new Error('Provide either position ("top", "bottom", "before", "after") or targetIndex (1-based)');
  }
  if ((params.position === 'before' || params.position === 'after') &&
      params.targetLayerIndex === undefined && params.targetLayerName === undefined) {
    throw new Error('position "' + params.position + '" requires targetLayerIndex or targetLayerName');
  }

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += 'var movingLayer = layer;\n';
  script += 'var previousIndex = movingLayer.index;\n';

  if (params.targetIndex !== undefined) {
    if (!Number.isInteger(params.targetIndex) || params.targetIndex < 1) {
      throw new Error('targetIndex must be a positive integer');
    }
    script += 'var ti = Math.min(' + params.targetIndex + ', comp.numLayers);\n';
    script += 'if (ti !== movingLayer.index) {\n';
    script += '  if (ti === 1) { movingLayer.moveToBeginning(); }\n';
    script += '  else if (ti >= comp.numLayers) { movingLayer.moveToEnd(); }\n';
    script += '  else if (ti < movingLayer.index) { movingLayer.moveBefore(comp.layer(ti)); }\n';
    script += '  else { movingLayer.moveAfter(comp.layer(ti)); }\n';
    script += '}\n';
  } else if (params.position === 'top') {
    script += 'movingLayer.moveToBeginning();\n';
  } else if (params.position === 'bottom') {
    script += 'movingLayer.moveToEnd();\n';
  } else if (params.position === 'before' || params.position === 'after') {
    script += generateLayerAccess('comp', params.targetLayerIndex, params.targetLayerName);
    script += 'var refLayer = layer;\n';
    script += 'if (refLayer.index !== movingLayer.index) {\n';
    script += '  movingLayer.' + (params.position === 'before' ? 'moveBefore' : 'moveAfter') + '(refLayer);\n';
    script += '}\n';
  }

  script += generateResultObject({
    layerName: 'movingLayer.name',
    previousIndex: 'previousIndex',
    newIndex: 'movingLayer.index'
  });

  return wrapInUndoGroup(script, 'Reorder Layer');
}

/**
 * Configure or clear a Track Matte on a layer (AE 2023+ arbitrary matte layer API with legacy fallback).
 */
export function generateSetTrackMatte(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  mode: 'none' | 'alpha' | 'alphaInverted' | 'luma' | 'lumaInverted';
  matteLayerIndex?: number;
  matteLayerName?: string;
  hideMatteLayer?: boolean;
}): string {
  const modeMap: Record<string, string> = {
    none: 'TrackMatteType.NO_TRACK_MATTE',
    alpha: 'TrackMatteType.ALPHA',
    alphaInverted: 'TrackMatteType.ALPHA_INVERTED',
    luma: 'TrackMatteType.LUMA',
    lumaInverted: 'TrackMatteType.LUMA_INVERTED'
  };
  const tmConst = modeMap[params.mode];
  if (!tmConst) {
    throw new Error('mode must be one of: ' + Object.keys(modeMap).join(', '));
  }
  if (params.mode !== 'none' && params.matteLayerIndex === undefined && params.matteLayerName === undefined) {
    throw new Error('matteLayerIndex or matteLayerName is required when mode is not "none"');
  }

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += 'var targetLayer = layer;\n';
  script += 'if (targetLayer instanceof CameraLayer || targetLayer instanceof LightLayer) {\n';
  script += '  throw new Error("Camera and Light layers do not support Track Matte: " + targetLayer.name);\n';
  script += '}\n';

  if (params.mode === 'none') {
    script += 'if (typeof targetLayer.removeTrackMatte === "function") {\n';
    script += '  targetLayer.removeTrackMatte();\n';
    script += '} else {\n';
    script += '  targetLayer.trackMatteType = TrackMatteType.NO_TRACK_MATTE;\n';
    script += '}\n';
    script += generateResultObject({
      layerName: 'targetLayer.name',
      mode: '"none"',
      matteLayerName: 'null'
    });
  } else {
    script += generateLayerAccess('comp', params.matteLayerIndex, params.matteLayerName);
    script += 'var matteLayer = layer;\n';
    script += 'if (matteLayer.index === targetLayer.index) {\n';
    script += '  throw new Error("A layer cannot be its own track matte");\n';
    script += '}\n';
    script += 'if (typeof targetLayer.setTrackMatte === "function") {\n';
    script += '  targetLayer.setTrackMatte(matteLayer, ' + tmConst + ');\n';
    script += '} else {\n';
    script += '  matteLayer.moveBefore(targetLayer);\n';
    script += '  targetLayer.trackMatteType = ' + tmConst + ';\n';
    script += '}\n';
    if (params.hideMatteLayer !== false) {
      script += 'matteLayer.enabled = false;\n';
    }
    script += generateResultObject({
      layerName: 'targetLayer.name',
      mode: '"' + params.mode + '"',
      matteLayerName: 'matteLayer.name',
      matteLayerIndex: 'matteLayer.index'
    });
  }

  return wrapInUndoGroup(script, 'Set Track Matte');
}

/**
 * Enable/disable Time Remapping on a layer and optionally author time-remap keyframes / freeze-frames.
 */
export function generateSetTimeRemap(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  enabled: boolean;
  keyframes?: Array<{
    time: number;
    sourceTime: number;
    inType?: 'LINEAR' | 'BEZIER' | 'HOLD';
    outType?: 'LINEAR' | 'BEZIER' | 'HOLD';
  }>;
  clearDefaultKeys?: boolean;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);

  if (!params.enabled) {
    script += 'layer.timeRemapEnabled = false;\n';
    script += generateResultObject({
      layerName: 'layer.name',
      timeRemapEnabled: 'false',
      numKeys: '0'
    });
    return wrapInUndoGroup(script, 'Disable Time Remap');
  }

  script += 'if (!layer.canSetTimeRemapEnabled) {\n';
  script += '  throw new Error("Time Remapping cannot be enabled on layer: " + layer.name);\n';
  script += '}\n';
  script += 'layer.timeRemapEnabled = true;\n';
  script += 'var trProp = layer.property("ADBE Time Remapping");\n';

  if (params.keyframes && params.keyframes.length > 0) {
    for (let i = 0; i < params.keyframes.length; i++) {
      const kf = params.keyframes[i];
      if (typeof kf.time !== 'number' || !Number.isFinite(kf.time) ||
          typeof kf.sourceTime !== 'number' || !Number.isFinite(kf.sourceTime)) {
        throw new Error('keyframes[' + i + '] requires finite time and sourceTime');
      }
      script += 'var tk_' + i + ' = trProp.addKey(' + kf.time + ');\n';
      script += 'trProp.setValueAtKey(tk_' + i + ', ' + kf.sourceTime + ');\n';
    }
    if (params.clearDefaultKeys !== false) {
      // Remove any keys not matching the requested times (AE auto-creates 2 keys at start/end, and refuses removing the very last key while >0)
      const requestedTimes = params.keyframes.map(k => k.time);
      script += 'var keepTimes = ' + arrayToES3(requestedTimes) + ';\n';
      script += 'for (var rk = trProp.numKeys; rk >= 1 && trProp.numKeys > 1; rk--) {\n';
      script += '  var kt = trProp.keyTime(rk);\n';
      script += '  var keep = false;\n';
      script += '  for (var j = 0; j < keepTimes.length; j++) {\n';
      script += '    if (Math.abs(kt - keepTimes[j]) < 1e-4) { keep = true; break; }\n';
      script += '  }\n';
      script += '  if (!keep) { trProp.removeKey(rk); }\n';
      script += '}\n';
    }
    for (let i = 0; i < params.keyframes.length; i++) {
      const kf = params.keyframes[i];
      if (kf.inType || kf.outType) {
        const inMap: Record<string, string> = { LINEAR: 'KeyframeInterpolationType.LINEAR', BEZIER: 'KeyframeInterpolationType.BEZIER', HOLD: 'KeyframeInterpolationType.HOLD' };
        const inC = inMap[kf.inType || 'LINEAR'] || 'KeyframeInterpolationType.LINEAR';
        const outC = inMap[kf.outType || kf.inType || 'LINEAR'] || 'KeyframeInterpolationType.LINEAR';
        script += 'var ik_' + i + ' = trProp.nearestKeyIndex(' + kf.time + ');\n';
        script += 'trProp.setInterpolationTypeAtKey(ik_' + i + ', ' + inC + ', ' + outC + ');\n';
      }
    }
  }

  script += generateResultObject({
    layerName: 'layer.name',
    timeRemapEnabled: 'layer.timeRemapEnabled',
    numKeys: 'trProp ? trProp.numKeys : 0'
  });

  return wrapInUndoGroup(script, 'Set Time Remap');
}

/**
 * Align a layer's Anchor Point to its visual bounds (sourceRectAtTime) while compensating Position so the layer stays stationary.
 */
export function generateCenterAnchorPoint(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  alignment?: 'center' | 'topLeft' | 'topCenter' | 'topRight' | 'middleLeft' | 'middleRight' | 'bottomLeft' | 'bottomCenter' | 'bottomRight';
  evalTime?: number;
  includeExtents?: boolean;
}): string {
  const alignment = params.alignment || 'center';
  const validAlignments: Record<string, [number, number]> = {
    topLeft: [0, 0],
    topCenter: [0.5, 0],
    topRight: [1, 0],
    middleLeft: [0, 0.5],
    center: [0.5, 0.5],
    middleRight: [1, 0.5],
    bottomLeft: [0, 1],
    bottomCenter: [0.5, 1],
    bottomRight: [1, 1]
  };
  const factors = validAlignments[alignment];
  if (!factors) {
    throw new Error('alignment must be one of: ' + Object.keys(validAlignments).join(', '));
  }

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);

  const tExpr = params.evalTime !== undefined ? String(params.evalTime) : 'comp.time';
  const extExpr = params.includeExtents ? 'true' : 'false';

  script += 'var xf = layer.property("ADBE Transform Group");\n';
  script += 'if (!xf || !xf.property("ADBE Anchor Point") || !xf.property("ADBE Position")) {\n';
  script += '  throw new Error("Layer has no editable Anchor Point / Position: " + layer.name);\n';
  script += '}\n';
	script += 'if (layer.threeDLayer && typeof AutoOrientType !== "undefined" && layer.autoOrient && layer.autoOrient !== AutoOrientType.NO_AUTO_ORIENT) {\n';
	script += '  throw new Error("Disable autoOrient on 3D layer before centering anchor point: " + layer.name);\n';
	script += '}\n';
	// AE 3D transform applies Scale -> Rz -> Ry -> Rx -> Orientation(Rz -> Ry -> Rx)
	script += 'function __rotXYZ(v, axDeg, ayDeg, azDeg) {\n';
	script += '  var k = Math.PI / 180;\n';
	script += '  var rx = axDeg * k, ry = ayDeg * k, rz = azDeg * k;\n';
	script += '  var cz = Math.cos(rz), sz = Math.sin(rz);\n';
	script += '  var x1 = v[0] * cz - v[1] * sz;\n';
	script += '  var y1 = v[0] * sz + v[1] * cz;\n';
	script += '  var z1 = v[2];\n';
	script += '  var cy = Math.cos(ry), sy = Math.sin(ry);\n';
	script += '  var x2 = x1 * cy + z1 * sy;\n';
	script += '  var y2 = y1;\n';
	script += '  var z2 = -x1 * sy + z1 * cy;\n';
	script += '  var cx = Math.cos(rx), sx = Math.sin(rx);\n';
	script += '  return [x2, y2 * cx - z2 * sx, y2 * sx + z2 * cx];\n';
	script += '}\n';
	script += 'var tEval = ' + tExpr + ';\n';
	script += 'var rect = layer.sourceRectAtTime(tEval, ' + extExpr + ');\n';
	script += 'var apProp = xf.property("ADBE Anchor Point");\n';
	script += 'var posProp = xf.property("ADBE Position");\n';
	script += 'var oldAp = apProp.valueAtTime(tEval, false);\n';
	script += 'var newAx = rect.left + rect.width * ' + factors[0] + ';\n';
	script += 'var newAy = rect.top + rect.height * ' + factors[1] + ';\n';
	script += 'var dx = newAx - oldAp[0];\n';
	script += 'var dy = newAy - oldAp[1];\n';
	script += 'var sc = xf.property("ADBE Scale") ? xf.property("ADBE Scale").valueAtTime(tEval, false) : [100, 100, 100];\n';
	script += 'var sdx = (sc[0] / 100) * dx;\n';
	script += 'var sdy = (sc[1] / 100) * dy;\n';
	script += 'var deltaVec;\n';
	script += 'if (layer.threeDLayer) {\n';
	script += '  var rxDeg = xf.property("ADBE Rotate X") ? xf.property("ADBE Rotate X").valueAtTime(tEval, false) : 0;\n';
	script += '  var ryDeg = xf.property("ADBE Rotate Y") ? xf.property("ADBE Rotate Y").valueAtTime(tEval, false) : 0;\n';
	script += '  var rzDeg = xf.property("ADBE Rotate Z") ? xf.property("ADBE Rotate Z").valueAtTime(tEval, false) : 0;\n';
	script += '  var ori = xf.property("ADBE Orientation") ? xf.property("ADBE Orientation").valueAtTime(tEval, false) : [0, 0, 0];\n';
	script += '  deltaVec = __rotXYZ([sdx, sdy, 0], rxDeg, ryDeg, rzDeg);\n';
	script += '  deltaVec = __rotXYZ(deltaVec, ori[0] || 0, ori[1] || 0, ori[2] || 0);\n';
	script += '} else {\n';
	script += '  var rot2d = xf.property("ADBE Rotate Z") ? xf.property("ADBE Rotate Z").valueAtTime(tEval, false) : 0;\n';
	script += '  deltaVec = __rotXYZ([sdx, sdy, 0], 0, 0, rot2d);\n';
	script += '}\n';
	script += 'var compDx = deltaVec[0], compDy = deltaVec[1], compDz = deltaVec[2];\n';
	script += 'var newAp = (oldAp.length > 2) ? [newAx, newAy, oldAp[2]] : [newAx, newAy];\n';
	script += 'if (apProp.numKeys > 0) { apProp.setValueAtTime(tEval, newAp); } else { apProp.setValue(newAp); }\n';
	script += 'if (!posProp.dimensionsSeparated) {\n';
	script += '  var oldPos = posProp.valueAtTime(tEval, false);\n';
	script += '  var newPos = (layer.threeDLayer || oldPos.length > 2) ? [oldPos[0] + compDx, oldPos[1] + compDy, (oldPos[2] || 0) + compDz] : [oldPos[0] + compDx, oldPos[1] + compDy];\n';
	script += '  if (posProp.numKeys > 0) { posProp.setValueAtTime(tEval, newPos); } else { posProp.setValue(newPos); }\n';
	script += '} else {\n';
	script += '  var xp = xf.property("ADBE Position_0"), yp = xf.property("ADBE Position_1"), zp = xf.property("ADBE Position_2");\n';
	script += '  if (xp) { if (xp.numKeys > 0) xp.setValueAtTime(tEval, xp.valueAtTime(tEval, false) + compDx); else xp.setValue(xp.value + compDx); }\n';
	script += '  if (yp) { if (yp.numKeys > 0) yp.setValueAtTime(tEval, yp.valueAtTime(tEval, false) + compDy); else yp.setValue(yp.value + compDy); }\n';
	script += '  if (layer.threeDLayer && zp) { if (zp.numKeys > 0) zp.setValueAtTime(tEval, zp.valueAtTime(tEval, false) + compDz); else zp.setValue(zp.value + compDz); }\n';
	script += '}\n';

  script += generateResultObject({
    layerName: 'layer.name',
    alignment: '"' + alignment + '"',
    bounds: '{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }',
    anchorPoint: 'apProp.value',
    position: 'posProp.value'
  });

  return wrapInUndoGroup(script, 'Center Anchor Point');
}

/**
 * Modify text content and typography styling on an existing TextLayer.
 */
export function generateModifyTextLayer(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  color?: { r: number; g: number; b: number };
  applyFill?: boolean;
  strokeColor?: { r: number; g: number; b: number };
  strokeWidth?: number;
  applyStroke?: boolean;
  strokeOverFill?: boolean;
  justification?: string;
  tracking?: number;
  leading?: number;
  baselineShift?: number;
  fauxBold?: boolean;
  fauxItalic?: boolean;
  allCaps?: boolean;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);

  script += 'if (!(layer instanceof TextLayer)) {\n';
  script += '  throw new Error("Layer is not a text layer: " + layer.name);\n';
  script += '}\n';
  script += 'var textProp = layer.property("ADBE Text Properties").property("ADBE Text Document");\n';
  script += 'var textDoc = textProp.value;\n';

  if (params.text !== undefined) {
    script += 'textDoc.text = "' + escapeString(params.text) + '";\n';
  }
  if (params.fontSize !== undefined) {
    script += 'textDoc.fontSize = ' + params.fontSize + ';\n';
  }
  if (params.fontFamily !== undefined) {
    script += 'textDoc.font = "' + escapeString(params.fontFamily) + '";\n';
  }
  if (params.applyFill !== undefined) {
    script += 'textDoc.applyFill = ' + (params.applyFill ? 'true' : 'false') + ';\n';
  }
  if (params.color) {
    script += 'textDoc.applyFill = true;\n';
    script += 'textDoc.fillColor = ' + colorToES3(params.color) + ';\n';
  }
  if (params.applyStroke !== undefined) {
    script += 'textDoc.applyStroke = ' + (params.applyStroke ? 'true' : 'false') + ';\n';
  }
  if (params.strokeColor) {
    script += 'textDoc.applyStroke = true;\n';
    script += 'textDoc.strokeColor = ' + colorToES3(params.strokeColor) + ';\n';
  }
  if (params.strokeWidth !== undefined) {
    script += 'textDoc.strokeWidth = ' + params.strokeWidth + ';\n';
  }
  if (params.strokeOverFill !== undefined) {
    script += 'textDoc.strokeOverFill = ' + (params.strokeOverFill ? 'true' : 'false') + ';\n';
  }
  if (params.justification !== undefined) {
    script += 'textDoc.justification = ' + generateJustification(params.justification) + ';\n';
  }
  if (params.tracking !== undefined) {
    script += 'textDoc.tracking = ' + params.tracking + ';\n';
  }
  if (params.leading !== undefined) {
    script += 'textDoc.leading = ' + params.leading + ';\n';
  }
  if (params.baselineShift !== undefined) {
    script += 'textDoc.baselineShift = ' + params.baselineShift + ';\n';
  }
  if (params.fauxBold !== undefined) {
    script += 'try { textDoc.fauxBold = ' + (params.fauxBold ? 'true' : 'false') + '; } catch (eFb) {}\n';
  }
  if (params.fauxItalic !== undefined) {
    script += 'try { textDoc.fauxItalic = ' + (params.fauxItalic ? 'true' : 'false') + '; } catch (eFi) {}\n';
  }
  if (params.allCaps !== undefined) {
    script += 'try { textDoc.allCaps = ' + (params.allCaps ? 'true' : 'false') + '; } catch (eAc) {}\n';
  }

  script += 'if (textProp.numKeys > 0) {\n';
  script += '  textProp.setValueAtTime(comp.time, textDoc);\n';
  script += '} else {\n';
  script += '  textProp.setValue(textDoc);\n';
  script += '}\n';

  script += generateResultObject({
    layerIndex: 'layer.index',
    layerName: 'layer.name',
    text: 'textProp.value.text',
    font: 'textProp.value.font',
    fontSize: 'textProp.value.fontSize'
  });

  return wrapInUndoGroup(script, 'Modify Text Layer');
}
