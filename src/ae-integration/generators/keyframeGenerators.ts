/**
 * Keyframe-related Script Generators
 *
 * Generates ES3-compatible ExtendScript for keyframe operations.
 */

import {
  escapeString,
  generateProjectCheck,
  generateCompAccess,
  generateLayerAccess,
  generatePropertyAccess,
  formatKeyframeValue,
  generateInterpolationType,
  wrapInUndoGroup,
  generateResultObject,
  arrayToES3
} from './helpers.js';

/**
 * Generate script to set a keyframe
 */
export function generateSetKeyframe(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
  time: number;
  value: number | number[] | string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  script += 'var keyTime = ' + params.time + ';\n';
  script += 'var keyValue = ' + formatKeyframeValue(params.value) + ';\n';

  // Check if property can have keyframes
  script += 'if (!prop.canVaryOverTime) {\n';
  script += '  throw new Error("Property cannot have keyframes: ' + escapeString(params.property) + '");\n';
  script += '}\n';

  // Add or update keyframe
  script += 'var keyIndex = prop.addKey(keyTime);\n';
  script += 'prop.setValueAtKey(keyIndex, keyValue);\n';

  script += generateResultObject({
    keyIndex: 'keyIndex',
    time: 'keyTime',
    property: '"' + escapeString(params.property) + '"'
  });

  return wrapInUndoGroup(script, 'Set Keyframe');
}

export interface KeyframeSpec {
	time: number;
	value: number | boolean | number[] | string | { x: number; y: number; z?: number } | { r: number; g: number; b: number; a?: number };
	inType?: string;
	outType?: string;
	inEase?: { speed?: number; influence: number } | Array<{ speed?: number; influence: number }>;
	outEase?: { speed?: number; influence: number } | Array<{ speed?: number; influence: number }>;
	spatialLinear?: boolean;
	spatialInTangent?: number[];
	spatialOutTangent?: number[];
	roving?: boolean;
}

function emitSpatialAndTemporalKeySettings(keyIndexExpr: string, spec: {
  inType?: string;
  outType?: string;
  inEase?: { speed?: number; influence: number } | Array<{ speed?: number; influence: number }>;
  outEase?: { speed?: number; influence: number } | Array<{ speed?: number; influence: number }>;
  spatialLinear?: boolean;
  spatialInTangent?: number[];
  spatialOutTangent?: number[];
  roving?: boolean;
}, varSuffix = ''): string {
  let script = '';

  // Set interpolation types first (defaulting eased sides to BEZIER)
  if (spec.inType || spec.outType || spec.inEase || spec.outEase) {
    const inExpr = spec.inType
      ? generateInterpolationType(spec.inType)
      : (spec.inEase ? 'KeyframeInterpolationType.BEZIER' : 'prop.keyInInterpolationType(' + keyIndexExpr + ')');
    const outExpr = spec.outType
      ? generateInterpolationType(spec.outType)
      : (spec.outEase ? 'KeyframeInterpolationType.BEZIER' : 'prop.keyOutInterpolationType(' + keyIndexExpr + ')');
    script += 'prop.setInterpolationTypeAtKey(' + keyIndexExpr + ', ' + inExpr + ', ' + outExpr + ');\n';
  }

  // Set temporal ease using the property's actual ease dimension count
  // (Spatial Position has length 1, whereas Scale has length 3 even on 2D layers)
  if (spec.inEase || spec.outEase) {
    const curIn = 'curInEase' + varSuffix;
    const curOut = 'curOutEase' + varSuffix;
    const nDims = 'numDims' + varSuffix;
    const inArr = 'inEaseArr' + varSuffix;
    const outArr = 'outEaseArr' + varSuffix;
    script += 'var ' + curIn + ' = prop.keyInTemporalEase(' + keyIndexExpr + ');\n';
    script += 'var ' + curOut + ' = prop.keyOutTemporalEase(' + keyIndexExpr + ');\n';
    script += 'var ' + nDims + ' = (' + curIn + ' && ' + curIn + '.length > 0) ? ' + curIn + '.length : 1;\n';
    script += 'var ' + inArr + ' = [];\n';
    script += 'var ' + outArr + ' = [];\n';

    if (Array.isArray(spec.inEase)) {
      script += 'var specIn' + varSuffix + ' = [' + spec.inEase.map(e => 'new KeyframeEase(' + (e.speed ?? 0) + ', ' + Math.max(0.1, Math.min(100, e.influence)) + ')').join(', ') + '];\n';
    }
    if (Array.isArray(spec.outEase)) {
      script += 'var specOut' + varSuffix + ' = [' + spec.outEase.map(e => 'new KeyframeEase(' + (e.speed ?? 0) + ', ' + Math.max(0.1, Math.min(100, e.influence)) + ')').join(', ') + '];\n';
    }

    script += 'for (var d = 0; d < ' + nDims + '; d++) {\n';
    if (Array.isArray(spec.inEase)) {
      script += '  ' + inArr + '.push(specIn' + varSuffix + '[d < specIn' + varSuffix + '.length ? d : specIn' + varSuffix + '.length - 1]);\n';
    } else if (spec.inEase) {
      const inf = Math.max(0.1, Math.min(100, spec.inEase.influence));
      script += '  ' + inArr + '.push(new KeyframeEase(' + (spec.inEase.speed ?? 0) + ', ' + inf + '));\n';
    } else {
      script += '  ' + inArr + '.push((' + curIn + ' && ' + curIn + '[d]) ? ' + curIn + '[d] : new KeyframeEase(0, 33.33));\n';
    }

    if (Array.isArray(spec.outEase)) {
      script += '  ' + outArr + '.push(specOut' + varSuffix + '[d < specOut' + varSuffix + '.length ? d : specOut' + varSuffix + '.length - 1]);\n';
    } else if (spec.outEase) {
      const inf = Math.max(0.1, Math.min(100, spec.outEase.influence));
      script += '  ' + outArr + '.push(new KeyframeEase(' + (spec.outEase.speed ?? 0) + ', ' + inf + '));\n';
    } else {
      script += '  ' + outArr + '.push((' + curOut + ' && ' + curOut + '[d]) ? ' + curOut + '[d] : new KeyframeEase(0, 33.33));\n';
    }
    script += '}\n';
    script += 'prop.setTemporalEaseAtKey(' + keyIndexExpr + ', ' + inArr + ', ' + outArr + ');\n';
    // Re-apply explicit HOLD or non-eased side interpolation if setTemporalEaseAtKey flipped both sides to BEZIER
    if (spec.inType === 'HOLD' || spec.outType === 'HOLD' || (spec.inType === 'LINEAR' && !spec.inEase) || (spec.outType === 'LINEAR' && !spec.outEase)) {
      const inT = spec.inType || 'BEZIER';
      const outT = spec.outType || 'BEZIER';
      script += 'prop.setInterpolationTypeAtKey(' + keyIndexExpr + ', ' + generateInterpolationType(inT) + ', ' + generateInterpolationType(outT) + ');\n';
    }
  }

  // Spatial tangents / anti-boomerang linear spatial path
  if (spec.spatialLinear) {
    script += 'if (prop.isSpatial) {\n';
    script += '  prop.setSpatialAutoBezierAtKey(' + keyIndexExpr + ', false);\n';
    script += '  prop.setSpatialContinuousAtKey(' + keyIndexExpr + ', false);\n';
    script += '  var curSp' + varSuffix + ' = prop.keyInSpatialTangent(' + keyIndexExpr + ');\n';
    script += '  var zTan' + varSuffix + ' = (curSp' + varSuffix + ' && curSp' + varSuffix + '.length === 3) ? [0, 0, 0] : [0, 0];\n';
    script += '  prop.setSpatialTangentsAtKey(' + keyIndexExpr + ', zTan' + varSuffix + ', zTan' + varSuffix + ');\n';
    script += '}\n';
  } else if (spec.spatialInTangent || spec.spatialOutTangent) {
    script += 'if (prop.isSpatial) {\n';
    script += '  prop.setSpatialAutoBezierAtKey(' + keyIndexExpr + ', false);\n';
    const inTanExpr = spec.spatialInTangent ? arrayToES3(spec.spatialInTangent) : 'prop.keyInSpatialTangent(' + keyIndexExpr + ')';
    const outTanExpr = spec.spatialOutTangent ? arrayToES3(spec.spatialOutTangent) : 'prop.keyOutSpatialTangent(' + keyIndexExpr + ')';
    script += '  prop.setSpatialTangentsAtKey(' + keyIndexExpr + ', ' + inTanExpr + ', ' + outTanExpr + ');\n';
    script += '}\n';
  }

  if (spec.roving !== undefined) {
    script += 'if (prop.isSpatial) { try { prop.setRovingAtKey(' + keyIndexExpr + ', ' + (spec.roving ? 'true' : 'false') + '); } catch (eRov) {} }\n';
  }

  return script;
}

/**
 * Generate script to set an advanced keyframe with temporal & spatial easing
 */
export function generateSetKeyframeAdvanced(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
  time: number;
  value: number | number[] | string | { x: number; y: number; z?: number };
  inType?: string;
  outType?: string;
  inEase?: { speed?: number; influence: number } | Array<{ speed?: number; influence: number }>;
  outEase?: { speed?: number; influence: number } | Array<{ speed?: number; influence: number }>;
  spatialLinear?: boolean;
  spatialInTangent?: number[];
  spatialOutTangent?: number[];
  roving?: boolean;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  script += 'var keyTime = ' + params.time + ';\n';
  script += 'var keyValue = ' + formatKeyframeValue(params.value) + ';\n';

  script += 'if (!prop.canVaryOverTime) {\n';
  script += '  throw new Error("Property cannot have keyframes: ' + escapeString(params.property) + '");\n';
  script += '}\n';

  script += 'var keyIndex = prop.addKey(keyTime);\n';
  script += 'prop.setValueAtKey(keyIndex, keyValue);\n';
  script += emitSpatialAndTemporalKeySettings('keyIndex', params);

  script += generateResultObject({
    keyIndex: 'keyIndex',
    time: 'keyTime',
    property: '"' + escapeString(params.property) + '"'
  });

  return wrapInUndoGroup(script, 'Set Keyframe');
}

/**
 * Generate script to apply easy ease to keyframes
 */
export function generateApplyEasyEase(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
  keyframeIndex?: number;
  type?: string;
  influence?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  const easeType = params.type || 'BOTH';
  const influence = params.influence !== undefined
    ? Math.max(0.1, Math.min(100, params.influence))
    : 33.33;

  script += 'if (prop.numKeys === 0) {\n';
  script += '  throw new Error("Property has no keyframes");\n';
  script += '}\n';

  if (params.keyframeIndex) {
    script += 'var startKey = ' + params.keyframeIndex + ';\n';
    script += 'var endKey = ' + params.keyframeIndex + ';\n';
  } else {
    script += 'var startKey = 1;\n';
    script += 'var endKey = prop.numKeys;\n';
  }

  script += 'var easeValue = ' + influence + ';\n';
  script += 'for (var k = startKey; k <= endKey; k++) {\n';
  script += '  var curIn = prop.keyInTemporalEase(k);\n';
  script += '  var curOut = prop.keyOutTemporalEase(k);\n';
  script += '  var numDims = (curIn && curIn.length > 0) ? curIn.length : 1;\n';
  script += '  var inEaseArr = [];\n';
  script += '  var outEaseArr = [];\n';
  script += '  for (var d = 0; d < numDims; d++) {\n';

  if (easeType === 'IN' || easeType === 'BOTH') {
    script += '    inEaseArr.push(new KeyframeEase(0, easeValue));\n';
  } else {
    script += '    inEaseArr.push((curIn && curIn[d]) ? curIn[d] : new KeyframeEase(0, 33.33));\n';
  }

  if (easeType === 'OUT' || easeType === 'BOTH') {
    script += '    outEaseArr.push(new KeyframeEase(0, easeValue));\n';
  } else {
    script += '    outEaseArr.push((curOut && curOut[d]) ? curOut[d] : new KeyframeEase(0, 33.33));\n';
  }

  script += '  }\n';
  script += '  prop.setTemporalEaseAtKey(k, inEaseArr, outEaseArr);\n';
  script += '}\n';

  script += generateResultObject({
    success: 'true',
    keyframesModified: 'endKey - startKey + 1'
  });

  return wrapInUndoGroup(script, 'Apply Easy Ease');
}

/**
 * Generate script to set temporal ease on a keyframe
 */
export function generateSetTemporalEase(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
  keyframeIndex: number;
  inSpeed?: number;
  inInfluence?: number;
  outSpeed?: number;
  outInfluence?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  script += 'var keyIndex = ' + params.keyframeIndex + ';\n';
  script += 'if (keyIndex < 1 || keyIndex > prop.numKeys) {\n';
  script += '  throw new Error("Keyframe index out of range");\n';
  script += '}\n';

  script += 'var currentInEase = prop.keyInTemporalEase(keyIndex);\n';
  script += 'var currentOutEase = prop.keyOutTemporalEase(keyIndex);\n';
  script += 'var numDims = (currentInEase && currentInEase.length > 0) ? currentInEase.length : 1;\n';

  script += 'var inEaseArr = [];\n';
  script += 'var outEaseArr = [];\n';

  const inSpeed = params.inSpeed !== undefined ? params.inSpeed : '(currentInEase[d] ? currentInEase[d].speed : 0)';
  const inInfluence = params.inInfluence !== undefined
    ? Math.max(0.1, Math.min(100, params.inInfluence))
    : '(currentInEase[d] ? currentInEase[d].influence : 33.33)';
  const outSpeed = params.outSpeed !== undefined ? params.outSpeed : '(currentOutEase[d] ? currentOutEase[d].speed : 0)';
  const outInfluence = params.outInfluence !== undefined
    ? Math.max(0.1, Math.min(100, params.outInfluence))
    : '(currentOutEase[d] ? currentOutEase[d].influence : 33.33)';

  script += 'for (var d = 0; d < numDims; d++) {\n';
  script += '  inEaseArr.push(new KeyframeEase(' + inSpeed + ', ' + inInfluence + '));\n';
  script += '  outEaseArr.push(new KeyframeEase(' + outSpeed + ', ' + outInfluence + '));\n';
  script += '}\n';

  script += 'prop.setTemporalEaseAtKey(keyIndex, inEaseArr, outEaseArr);\n';

  script += generateResultObject({
    success: 'true',
    keyIndex: 'keyIndex'
  });

  return wrapInUndoGroup(script, 'Set Temporal Ease');
}

/**
 * Generate script to offset keyframes in time
 */
export function generateOffsetKeyframes(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
  offset: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  if (typeof params.offset !== 'number' || !isFinite(params.offset)) {
    throw new Error('offset must be a finite number of seconds');
  }
  script += 'var offset = ' + params.offset + ';\n';

  script += 'if (prop.numKeys === 0) {\n';
  script += '  throw new Error("Property has no keyframes");\n';
  script += '}\n';

  // Store keyframe data
  script += 'var keyData = [];\n';
  script += 'for (var i = 1; i <= prop.numKeys; i++) {\n';
  script += '  keyData.push({\n';
  script += '    time: prop.keyTime(i),\n';
  script += '    value: prop.keyValue(i),\n';
  script += '    inType: prop.keyInInterpolationType(i),\n';
  script += '    outType: prop.keyOutInterpolationType(i),\n';
  script += '    inEase: prop.keyInTemporalEase(i),\n';
  script += '    outEase: prop.keyOutTemporalEase(i)\n';
  script += '  });\n';
  script += '}\n';

  // Compute and validate every new time BEFORE touching the property. This
  // used to remove all keys first and silently drop any that landed before
  // 0, destroying animation while reporting success.
  script += 'var earliest = null;\n';
  script += 'for (var i = 0; i < keyData.length; i++) {\n';
  script += '  keyData[i].newTime = keyData[i].time + offset;\n';
  script += '  if (!isFinite(keyData[i].newTime) || (i > 0 && keyData[i].newTime <= keyData[i - 1].newTime)) {\n';
  script += '    throw new Error("Offset would produce non-finite or overlapping key times. Nothing was changed.");\n';
  script += '  }\n';
  script += '  if (earliest === null || keyData[i].newTime < earliest) { earliest = keyData[i].newTime; }\n';
  script += '}\n';
  script += 'if (earliest < 0) {\n';
  script += '  throw new Error("Offset " + offset + " would move a keyframe before time 0 (it would land at " + earliest + "s). Nothing was changed.");\n';
  script += '}\n';

  // All destination times are valid before rewriting any keys.
  script += 'while (prop.numKeys > 0) {\n';
  script += '  prop.removeKey(1);\n';
  script += '}\n';

  script += 'var keysWritten = 0;\n';
  script += 'for (var i = 0; i < keyData.length; i++) {\n';
  script += '  var keyIndex = prop.addKey(keyData[i].newTime);\n';
  script += '  prop.setValueAtKey(keyIndex, keyData[i].value);\n';
  script += '  prop.setInterpolationTypeAtKey(keyIndex, keyData[i].inType, keyData[i].outType);\n';
  script += '  prop.setTemporalEaseAtKey(keyIndex, keyData[i].inEase, keyData[i].outEase);\n';
  script += '  keysWritten++;\n';
  script += '}\n';

  script += generateResultObject({
    success: 'true',
    keyframesMoved: 'keysWritten',
    offset: 'offset'
  });

  return wrapInUndoGroup(script, 'Offset Keyframes');
}

/**
 * Generate script to scale keyframe timing
 */
export function generateScaleKeyframeTiming(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
  scale: number;
  anchorTime?: number;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  const anchor = params.anchorTime !== undefined ? params.anchorTime : 0;
  if (typeof params.scale !== 'number' || !isFinite(params.scale) || params.scale <= 0) {
    throw new Error('scale must be a finite number greater than 0 (2 doubles the timing, 0.5 halves it)');
  }
  if (params.anchorTime !== undefined && (typeof params.anchorTime !== 'number' || !isFinite(params.anchorTime))) {
    throw new Error('anchorTime must be a finite number of seconds');
  }
  script += 'var scaleFactor = ' + params.scale + ';\n';
  script += 'var anchorTime = ' + anchor + ';\n';

  script += 'if (prop.numKeys === 0) {\n';
  script += '  throw new Error("Property has no keyframes");\n';
  script += '}\n';

  // Store keyframe data
  script += 'var keyData = [];\n';
  script += 'for (var i = 1; i <= prop.numKeys; i++) {\n';
  script += '  keyData.push({\n';
  script += '    time: prop.keyTime(i),\n';
  script += '    value: prop.keyValue(i),\n';
  script += '    inType: prop.keyInInterpolationType(i),\n';
  script += '    outType: prop.keyOutInterpolationType(i),\n';
  script += '    inEase: prop.keyInTemporalEase(i),\n';
  script += '    outEase: prop.keyOutTemporalEase(i)\n';
  script += '  });\n';
  script += '}\n';

  // Compute and validate every new time BEFORE touching the property. This
  // used to remove all keys first and re-add only those it could place, so
  // a missing scale (NaN) or a key pushed before 0 wiped the animation while
  // reporting success.
  script += 'for (var i = 0; i < keyData.length; i++) {\n';
  script += '  var nt = anchorTime + (keyData[i].time - anchorTime) * scaleFactor;\n';
  script += '  if (!isFinite(nt)) {\n';
  script += '    throw new Error("Scaling would produce a non-finite key time. Nothing was changed.");\n';
  script += '  }\n';
  script += '  if (nt < 0) {\n';
  script += '    throw new Error("Scaling by " + scaleFactor + " around " + anchorTime + "s would move a keyframe before time 0 (to " + nt + "s). Nothing was changed.");\n';
  script += '  }\n';
  // AE supports subframe keys. Only reject times that actually collapse
  // together through floating-point rounding, not keys in the same frame.
  script += '  if (i > 0 && nt <= keyData[i - 1].newTime) {\n';
  script += '    throw new Error("Scaling would produce overlapping key times. Nothing was changed.");\n';
  script += '  }\n';
  script += '  keyData[i].newTime = nt;\n';
  script += '}\n';

  // All destination times are valid before rewriting any keys.
  script += 'while (prop.numKeys > 0) {\n';
  script += '  prop.removeKey(1);\n';
  script += '}\n';

  script += 'var keysWritten = 0;\n';
  script += 'for (var i = 0; i < keyData.length; i++) {\n';
  script += '  var keyIndex = prop.addKey(keyData[i].newTime);\n';
  script += '  prop.setValueAtKey(keyIndex, keyData[i].value);\n';
  script += '  prop.setInterpolationTypeAtKey(keyIndex, keyData[i].inType, keyData[i].outType);\n';
  script += '  prop.setTemporalEaseAtKey(keyIndex, keyData[i].inEase, keyData[i].outEase);\n';
  script += '  keysWritten++;\n';
  script += '}\n';

  script += generateResultObject({
    success: 'true',
    keyframesScaled: 'keysWritten',
    scale: 'scaleFactor'
  });

  return wrapInUndoGroup(script, 'Scale Keyframe Timing');
}

/**
 * Generate script to reverse keyframes
 */
export function generateReverseKeyframes(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  script += 'if (prop.numKeys < 2) {\n';
  script += '  throw new Error("Need at least 2 keyframes to reverse");\n';
  script += '}\n';

  // Store keyframe data
  script += 'var keyData = [];\n';
  script += 'var firstTime = prop.keyTime(1);\n';
  script += 'var lastTime = prop.keyTime(prop.numKeys);\n';
  script += 'for (var i = 1; i <= prop.numKeys; i++) {\n';
  script += '  keyData.push({\n';
  script += '    time: prop.keyTime(i),\n';
  script += '    value: prop.keyValue(i),\n';
  script += '    inType: prop.keyInInterpolationType(i),\n';
  script += '    outType: prop.keyOutInterpolationType(i),\n';
  script += '    inEase: prop.keyInTemporalEase(i),\n';
  script += '    outEase: prop.keyOutTemporalEase(i)\n';
  script += '  });\n';
  script += '}\n';

  // Remove all keyframes
  script += 'while (prop.numKeys > 0) {\n';
  script += '  prop.removeKey(1);\n';
  script += '}\n';

  // Re-add keyframes in reverse order with reversed times
  script += 'for (var i = keyData.length - 1; i >= 0; i--) {\n';
  script += '  var newTime = firstTime + (lastTime - keyData[i].time);\n';
  script += '  var keyIndex = prop.addKey(newTime);\n';
  script += '  prop.setValueAtKey(keyIndex, keyData[i].value);\n';
  // Swap in/out types
  script += '  prop.setInterpolationTypeAtKey(keyIndex, keyData[i].outType, keyData[i].inType);\n';
  // Swap in/out ease
  script += '  prop.setTemporalEaseAtKey(keyIndex, keyData[i].outEase, keyData[i].inEase);\n';
  script += '}\n';

  script += generateResultObject({
    success: 'true',
    keyframesReversed: 'keyData.length'
  });

  return wrapInUndoGroup(script, 'Reverse Keyframes');
}

/**
 * Generate script to copy keyframes between properties
 */
export function generateCopyKeyframes(params: {
  compId?: number;
  compName?: string;
  sourceLayerIndex?: number;
  sourceLayerName?: string;
  sourceProperty: string;
  targetLayerIndex?: number;
  targetLayerName?: string;
  targetProperty?: string;
  timeOffset?: number;
}): string {
  // Without this, a missing sourceProperty crashes in TypeScript with
  // "Cannot read properties of undefined (reading 'split')".
  if (!params.sourceProperty) {
    throw new Error('copy_keyframes requires sourceProperty');
  }
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);

  // Get source layer and property
  script += generateLayerAccess('comp', params.sourceLayerIndex, params.sourceLayerName);
  script += 'var sourceLayer = layer;\n';
  script += generatePropertyAccess('sourceLayer', params.sourceProperty);
  script += 'var sourceProp = prop;\n';

  // Get target layer and property
  if (params.targetLayerIndex || params.targetLayerName) {
    script += generateLayerAccess('comp', params.targetLayerIndex, params.targetLayerName);
  } else {
    script += 'layer = sourceLayer;\n';
  }
  const targetProp = params.targetProperty || params.sourceProperty;
  script += generatePropertyAccess('layer', targetProp);
  script += 'var targetProp = prop;\n';

  const timeOffset = params.timeOffset || 0;

  script += 'if (sourceProp.numKeys === 0) {\n';
  script += '  throw new Error("Source property has no keyframes");\n';
  script += '}\n';

  // Copy keyframes
  // Snapshot every source key BEFORE writing any. The loop used to read
  // sourceProp.numKeys live, so copying onto the same property grew the
  // bound with every key added - a 2-key copy produced 4,321 keys - and the
  // added keys also shifted the source indices mid-loop.
  script += 'var srcCount = sourceProp.numKeys;\n';
  script += 'var snap = [];\n';
  script += 'for (var i = 1; i <= srcCount; i++) {\n';
  script += '  snap.push({\n';
  script += '    time: sourceProp.keyTime(i),\n';
  script += '    value: sourceProp.keyValue(i),\n';
  script += '    inInterp: sourceProp.keyInInterpolationType(i),\n';
  script += '    outInterp: sourceProp.keyOutInterpolationType(i),\n';
  script += '    inEase: sourceProp.keyInTemporalEase(i),\n';
  script += '    outEase: sourceProp.keyOutTemporalEase(i)\n';
  script += '  });\n';
  script += '}\n';
  script += 'var keysCopied = 0;\n';
  script += 'for (var s = 0; s < snap.length; s++) {\n';
  script += '  var newTime = snap[s].time + ' + timeOffset + ';\n';
  script += '  if (newTime >= 0) {\n';
  script += '    var keyIndex = targetProp.addKey(newTime);\n';
  script += '    targetProp.setValueAtKey(keyIndex, snap[s].value);\n';
  script += '    targetProp.setInterpolationTypeAtKey(keyIndex, snap[s].inInterp, snap[s].outInterp);\n';
  script += '    targetProp.setTemporalEaseAtKey(keyIndex, snap[s].inEase, snap[s].outEase);\n';
  script += '    keysCopied++;\n';
  script += '  }\n';
  script += '}\n';

  script += generateResultObject({
    success: 'true',
    keyframesCopied: 'keysCopied'
  });

  return wrapInUndoGroup(script, 'Copy Keyframes');
}

/**
 * Generate script to get keyframes from a property (including temporal ease & spatial tangents)
 */
export function generateGetKeyframes(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
}): string {
  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  script += 'function __interpName(v) {\n';
  script += '  if (typeof KeyframeInterpolationType !== "undefined") {\n';
  script += '    if (v === KeyframeInterpolationType.LINEAR) return "LINEAR";\n';
  script += '    if (v === KeyframeInterpolationType.BEZIER) return "BEZIER";\n';
  script += '    if (v === KeyframeInterpolationType.HOLD) return "HOLD";\n';
  script += '  }\n';
  script += '  return String(v);\n';
  script += '}\n';
  script += 'function __serializeEase(arr) {\n';
  script += '  if (!arr) return [];\n';
  script += '  var out = [];\n';
  script += '  for (var e = 0; e < arr.length; e++) {\n';
  script += '    out.push({ speed: Math.round(arr[e].speed * 1000) / 1000, influence: Math.round(arr[e].influence * 1000) / 1000 });\n';
  script += '  }\n';
  script += '  return out;\n';
  script += '}\n';

  script += 'var keyframes = [];\n';
  script += 'for (var i = 1; i <= prop.numKeys; i++) {\n';
  script += '  var kf = {};\n';
  script += '  kf.index = i;\n';
  script += '  kf.time = prop.keyTime(i);\n';
  script += '  kf.value = prop.keyValue(i);\n';
  script += '  kf.inInterpolation = __interpName(prop.keyInInterpolationType(i));\n';
  script += '  kf.outInterpolation = __interpName(prop.keyOutInterpolationType(i));\n';
  script += '  try { kf.inEase = __serializeEase(prop.keyInTemporalEase(i)); } catch (eIE) {}\n';
  script += '  try { kf.outEase = __serializeEase(prop.keyOutTemporalEase(i)); } catch (eOE) {}\n';
  script += '  if (prop.isSpatial) {\n';
  script += '    try {\n';
  script += '      kf.spatialInTangent = prop.keyInSpatialTangent(i);\n';
  script += '      kf.spatialOutTangent = prop.keyOutSpatialTangent(i);\n';
  script += '      kf.spatialContinuous = prop.keySpatialContinuous(i);\n';
  script += '      kf.spatialAutoBezier = prop.keySpatialAutoBezier(i);\n';
  script += '      kf.roving = prop.keyRoving(i);\n';
  script += '    } catch (eSp) {}\n';
  script += '  }\n';
  script += '  keyframes.push(kf);\n';
  script += '}\n';

  script += 'var result = {};\n';
  script += 'result.property = "' + escapeString(params.property) + '";\n';
  script += 'result.matchName = prop.matchName || null;\n';
  script += 'result.isSpatial = !!prop.isSpatial;\n';
  script += 'try { result.dimensionsSeparated = !!prop.dimensionsSeparated; } catch (eDS) {}\n';
  script += 'result.currentValue = prop.value;\n';
  script += 'result.numKeys = prop.numKeys;\n';
  script += 'result.keyframes = keyframes;\n';
  script += 'result;\n';

  return script;
}

/**
 * Generate script to batch-author keyframes across one or multiple properties on a layer in a single undo group.
 */
export function generateSetKeyframesBatch(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property?: string;
  spatialLinear?: boolean;
  clearExisting?: boolean;
  keyframes?: KeyframeSpec[];
  tracks?: Array<{
    property: string;
    spatialLinear?: boolean;
    clearExisting?: boolean;
    keyframes: KeyframeSpec[];
  }>;
}): string {
  const tracks = params.tracks && params.tracks.length > 0
    ? params.tracks
    : (params.property && Array.isArray(params.keyframes) && params.keyframes.length > 0
      ? [{
          property: params.property,
          spatialLinear: params.spatialLinear,
          clearExisting: params.clearExisting,
          keyframes: params.keyframes
        }]
      : null);

  if (!tracks || tracks.length === 0) {
    throw new Error('Provide either (property + non-empty keyframes) or a non-empty tracks array');
  }

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += 'var trackResults = [];\n';

  for (let t = 0; t < tracks.length; t++) {
    const track = tracks[t];
    if (!track.property || !Array.isArray(track.keyframes) || track.keyframes.length === 0) {
      throw new Error('tracks[' + t + '] requires a property string and a non-empty keyframes array');
    }
    for (let k = 0; k < track.keyframes.length; k++) {
      const kf = track.keyframes[k];
      if (typeof kf.time !== 'number' || !Number.isFinite(kf.time)) {
        throw new Error('tracks[' + t + '].keyframes[' + k + '].time must be a finite number');
      }
    }

    script += '(function() {\n';
    script += generatePropertyAccess('layer', track.property);
    script += 'if (!prop.canVaryOverTime) {\n';
    script += '  throw new Error("Property cannot have keyframes: ' + escapeString(track.property) + '");\n';
    script += '}\n';
    if (track.clearExisting) {
      script += 'while (prop.numKeys > 0) { prop.removeKey(1); }\n';
    }

    // Two-pass authoring: add & set all values first so key indices settle in chronological order,
    // then apply interpolation, temporal ease, and spatial tangents at each key's final index.
    for (let k = 0; k < track.keyframes.length; k++) {
      const kf = track.keyframes[k];
      script += 'var ki_add_' + t + '_' + k + ' = prop.addKey(' + kf.time + ');\n';
      script += 'prop.setValueAtKey(ki_add_' + t + '_' + k + ', ' + formatKeyframeValue(kf.value) + ');\n';
    }
    for (let k = 0; k < track.keyframes.length; k++) {
      const kf = track.keyframes[k];
      const mergedSpec: KeyframeSpec = {
        ...kf,
        spatialLinear: kf.spatialLinear !== undefined ? kf.spatialLinear : track.spatialLinear
      };
      if (mergedSpec.inType || mergedSpec.outType || mergedSpec.inEase || mergedSpec.outEase ||
          mergedSpec.spatialLinear || mergedSpec.spatialInTangent || mergedSpec.spatialOutTangent ||
          mergedSpec.roving !== undefined) {
        script += 'var ki_' + t + '_' + k + ' = prop.nearestKeyIndex(' + kf.time + ');\n';
        script += emitSpatialAndTemporalKeySettings('ki_' + t + '_' + k, mergedSpec, '_' + t + '_' + k);
      }
    }

    script += 'trackResults.push({ property: "' + escapeString(track.property) + '", keysWritten: ' + track.keyframes.length + ', totalKeys: prop.numKeys });\n';
    script += '})();\n';
  }

  script += generateResultObject({
    layerName: 'layer.name',
    tracksUpdated: String(tracks.length),
    tracks: 'trackResults'
  });

  return wrapInUndoGroup(script, 'Batch Set Keyframes');
}

/**
 * Generate script to delete specific keyframes or clear all keyframes on a property.
 */
export function generateDeleteKeyframes(params: {
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string;
  property: string;
  keyframeIndices?: number[];
  timeRange?: { start: number; end: number };
  time?: number;
  all?: boolean;
}): string {
  if (!params.property) {
    throw new Error('delete_keyframes requires property');
  }
  const hasIndices = Array.isArray(params.keyframeIndices) && params.keyframeIndices.length > 0;
  const hasRange = params.timeRange !== undefined && typeof params.timeRange.start === 'number' && typeof params.timeRange.end === 'number';
  const hasTime = typeof params.time === 'number' && Number.isFinite(params.time);
  if (!params.all && !hasIndices && !hasRange && !hasTime) {
    throw new Error('Provide one of: all: true, keyframeIndices, timeRange ({ start, end }), or time');
  }

  let script = '';
  script += generateProjectCheck();
  script += generateCompAccess(params.compId, params.compName);
  script += generateLayerAccess('comp', params.layerIndex, params.layerName);
  script += generatePropertyAccess('layer', params.property);

  script += 'var removedCount = 0;\n';
  if (params.all) {
    script += 'while (prop.numKeys > 0) { prop.removeKey(1); removedCount++; }\n';
  } else if (hasIndices) {
    const sortedDesc = Array.from(new Set(params.keyframeIndices!)).sort((a, b) => b - a);
    for (const idx of sortedDesc) {
      if (!Number.isInteger(idx) || idx < 1) {
        throw new Error('keyframeIndices must contain positive integers (>= 1)');
      }
    }
    script += 'var idxs = ' + arrayToES3(sortedDesc) + ';\n';
    script += 'for (var i = 0; i < idxs.length; i++) {\n';
    script += '  if (idxs[i] >= 1 && idxs[i] <= prop.numKeys) {\n';
    script += '    prop.removeKey(idxs[i]);\n';
    script += '    removedCount++;\n';
    script += '  }\n';
    script += '}\n';
  } else if (hasRange) {
    script += 'var tStart = ' + params.timeRange!.start + ';\n';
    script += 'var tEnd = ' + params.timeRange!.end + ';\n';
    script += 'for (var k = prop.numKeys; k >= 1; k--) {\n';
    script += '  var kt = prop.keyTime(k);\n';
    script += '  if (kt >= tStart - 1e-6 && kt <= tEnd + 1e-6) {\n';
    script += '    prop.removeKey(k);\n';
    script += '    removedCount++;\n';
    script += '  }\n';
    script += '}\n';
  } else if (hasTime) {
    script += 'if (prop.numKeys > 0) {\n';
    script += '  var nk = prop.nearestKeyIndex(' + params.time + ');\n';
    script += '  if (Math.abs(prop.keyTime(nk) - ' + params.time + ') <= Math.max(0.001, comp.frameDuration / 2)) {\n';
    script += '    prop.removeKey(nk);\n';
    script += '    removedCount = 1;\n';
    script += '  }\n';
    script += '}\n';
  }

  script += generateResultObject({
    property: '"' + escapeString(params.property) + '"',
    removed: 'removedCount',
    remainingKeys: 'prop.numKeys'
  });

  return wrapInUndoGroup(script, 'Delete Keyframes');
}

/**
 * Generate script to set a static value on any property path without creating unwanted keyframes.
 */
export function generateSetPropertyValue(params: {
	compId?: number;
	compName?: string;
	layerIndex?: number;
	layerName?: string;
	property: string;
	value: number | number[] | boolean | string | { x: number; y: number; z?: number } | { r: number; g: number; b: number; a?: number };
}): string {
	if (!params.property) {
		throw new Error('set_property_value requires property');
	}
	const valExpr = formatKeyframeValue(params.value);

	let script = '';
	script += generateProjectCheck();
	script += generateCompAccess(params.compId, params.compName);
	script += generateLayerAccess('comp', params.layerIndex, params.layerName);
	script += generatePropertyAccess('layer', params.property);

	script += 'if (prop.numKeys > 0) {\n';
	script += '  throw new Error("Property already has " + prop.numKeys + " keyframe(s); use set_keyframe to edit animated properties or delete_keyframes first: ' + escapeString(params.property) + '");\n';
	script += '}\n';
	script += 'prop.setValue(' + valExpr + ');\n';

  script += generateResultObject({
    layerName: 'layer.name',
    property: '"' + escapeString(params.property) + '"',
    matchName: 'prop.matchName || null',
    value: 'prop.value',
    numKeys: 'prop.numKeys'
  });

  return wrapInUndoGroup(script, 'Set Property Value');
}
