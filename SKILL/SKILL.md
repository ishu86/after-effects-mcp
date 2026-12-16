---
name: ae-mcp
description: Drive Adobe After Effects through the ae-mcp tools. Use when the user wants to create, edit, animate, inspect or render anything in After Effects - compositions, text, shape layers and bezier paths, dashes and trim paths, masks, track mattes, time remapping, layer duplication and reordering, keyframes and spatial/temporal easing, batch scene builds, expressions, effects and particles, 3D layers with cameras, lights and extrusion, contact sheet previews, audio beat detection, project diagnostics, and the render queue or Adobe Media Encoder. Trigger on phrases like "in After Effects", "make a motion graphic", "animate this", "add keyframes", "sync to beats", "draw on a line", "mask this", "track matte", "extrude the text", "render this comp", or AE terms like comp, precomp, expression, trim paths, time remap, render queue.
---

# After Effects MCP

These tools send ExtendScript to After Effects through the AE-MCP CEP extension, which starts automatically in the background when After Effects opens. Opening **Window > Extensions > AE-MCP** is optional and shows the listener status. If every call times out, ask the user to check that After Effects is open (restarting it if AE-MCP was just installed) and no modal dialog is blocking it.

## Before you act

- **Ask before calling tools that change the open project as a whole**: `save_project`, `close_project`, `open_project`, `create_project`, `reduce_project`, `collect_files`, `organize_project_items`, `import_footage`, `import_folder`, `replace_footage`. The user usually has real work open.
- **Look before you edit.** Call `get_project_diagnostics`, `list_compositions`, `list_layers` or `get_layer_info` rather than guessing names, precomp nesting, or audio state.
- **Batch multi-step edits.** Each tool call runs inside one AE undo group. Use `batch_commands` when creating or modifying several layers/effects at once, and `set_keyframes_batch` when writing multiple keyframes or animating several properties on a layer — both collapse dozens of IPC round-trips into one fast call and one clean `Ctrl+Z`.
- Times are in **seconds**. Colours are **0-1** RGB objects: `{"r": 1, "g": 0.5, "b": 0}`.

## Property paths

Keyframe, expression and effect-property tools take a `property` string.

**1. Prefer the camelCase shortcuts.** They resolve to internal match names, so they also work on non-English installs:

| Shortcut | Property |
|---|---|
| `position`, `anchorPoint`, `scale`, `opacity` | Transform |
| `rotation` | Rotation (Z rotation on 3D layers) |
| `rotationX`, `rotationY`, `rotationZ` | 3D rotation |
| `sourceText` | Text layer Source Text |
| `audioLevels` | Audio levels |
| `pointOfInterest` | Camera point of interest (AE stores it as the camera's anchor point) |
| `zoom`, `focusDistance`, `aperture` | Camera options |
| `lightIntensity`, `lightColor`, `coneAngle`, `coneFeather`, `castsShadows`, `shadowDarkness`, `shadowDiffusion` | Light options |

English display names (`"Position"`, `"Rotation"`, `"Source Text"`) also work on an English install.

**2. For nested properties, separate levels with `/` - never `.`.**

```
Effects/Gaussian Blur/Blurriness
Effects/Gradient Ramp/Start Color
Contents/Group 1/Transform/Position
Contents/Group 1/Contents/Trim Paths 1/End
```

A dotted path such as `Effects.Gaussian Blur.Blurriness` is looked up as one property with that literal name and fails with "Property not found".

**3. Shape groups created by these tools are named `Group 1`**, not `Shape 1` (that name only appears on shapes drawn by hand with the Pen tool). Operators live *inside* the group's `Contents`, so Trim Paths is `Contents/Group 1/Contents/Trim Paths 1/...`.

**4. Discover unknown deep paths with `inspect_property_tree`.** It walks any layer or `rootPath` (Effects, Contents, Text, Masks, 3D) and returns both localized display `path` and universal `matchPath` (`ADBE ...`) strings ready to pass directly into `set_property_value`, `set_keyframe`, or `set_keyframes_batch`.

For camera, light and material properties, use the dedicated `set_*_options` tools instead of paths - they report which properties the current renderer refused.

## Value formats

| Property | Format |
|---|---|
| Position | `[960, 540]`, `[x, y, z]` on 3D layers, or `{"x": 960, "y": 540}` |
| Scale | `[100, 100]` (percent) |
| Rotation | `45` (degrees) |
| Opacity | `100` (0-100) |
| Shape fill / stroke colour | `{"r", "g", "b"}` |
| Effect colour parameter via `set_keyframe` | `[r, g, b, a]`, 0-1 |

**Enum values are After Effects constants, in capitals.** `modify_layer` `blendMode` takes `NORMAL`, `SCREEN`, `MULTIPLY`, `ADD`, `OVERLAY` and so on - `"Screen"` fails with "Value is undefined". Text `justification` is `LEFT` / `CENTER` / `RIGHT`; `apply_easy_ease` `type` is `IN` / `OUT` / `BOTH`.

## Tool map

| Area | Tools |
|---|---|
| Project & diagnostics | `get_project_info`, `get_project_diagnostics`, `list_project_items`, `find_missing_footage`, `set_proxy`, `remove_proxy`, plus the project-wide tools listed under "Before you act" |
| Compositions & preview | `create_composition`, `modify_composition`, `duplicate_composition`, `delete_composition`, `list_compositions`, `get_composition_info`, `get_comp_report`, `set_active_composition`, `set_work_area`, `render_frame`, `render_contact_sheet` |
| Layers | `add_solid_layer`, `add_text_layer`, `add_text_layer_advanced`, `modify_text_layer`, `add_shape_layer`, `add_null_layer`, `add_adjustment_layer`, `add_camera_layer`, `add_light_layer`, `add_av_layer`, `modify_layer`, `duplicate_layer`, `reorder_layer`, `set_track_matte`, `set_time_remap`, `center_anchor_point`, `delete_layer`, `list_layers`, `get_layer_info`, `precompose_layers` (see Known issues) |
| Shape paths | `create_path`, `get_path`, `set_path_keyframes`, `add_shape_operator` |
| Masks | `add_mask`, `list_masks`, `get_mask_path`, `set_mask_path`, `set_mask_keyframes`, `set_mask_properties`, `delete_mask` |
| 3D | `set_comp_renderer`, `get_3d_info`, `set_3d_layer`, `set_material_options`, `set_geometry_options`, `set_camera_options`, `set_light_options` |
| Keyframes & properties | `set_property_value`, `set_keyframe`, `set_keyframe_advanced`, `set_keyframes_batch`, `delete_keyframes`, `get_keyframes`, `apply_easy_ease`, `set_temporal_ease`, `offset_keyframes`, `scale_keyframe_timing`, `reverse_keyframes`, `copy_keyframes` |
| Expressions | `set_expression`, `get_expression`, `remove_expression`, `enable_expression`, `batch_set_expressions`, `add_expression_control`, `apply_expression_template`, `link_properties` |
| Effects | `apply_effect`, `apply_effect_template`, `modify_effect_properties`, `remove_effect`, `reorder_effects`, `copy_effects`, `list_effects` |
| Automation & audio | `batch_commands`, `execute_extendscript`, `inspect_property_tree`, `analyze_audio_beats` |
| Templates | `create_lower_third`, `create_title_card`, `create_transition`, `create_logo_reveal`, `create_text_animator` |
| Markers and time | `add_composition_marker`, `add_layer_marker`, `get_markers`, `delete_marker`, `get_current_time`, `set_current_time`, `snap_to_marker`, `get_nearest_marker`, `navigate_markers` |
| Render | `add_to_render_queue`, `list_render_queue`, `list_render_templates`, `set_render_queue_item`, `remove_from_render_queue`, `control_render`, `queue_in_ame` |

**Not available in ExtendScript** - say so rather than improvising: adding Layer Styles from scratch and setting gradient colour stops (`ADBE Vector Grad Colors` is exposed as `NO_VALUE`). For rare ExtendScript DOM features not covered by a dedicated tool, use `execute_extendscript` (strictly ES3: `var` / `function`, no `let`/`const`/arrow functions).

## Keyframes, spatial paths & layer workflow

- `set_property_value` - sets a static value on any non-animated property path without creating keyframes (rejects properties that already have keyframes; use `set_keyframe` or `delete_keyframes` for animated properties).
- `set_keyframes_batch` - writes an entire keyframe timeline on one property (`property` + `keyframes`) or across multiple properties (`tracks: [{ property, spatialLinear?, keyframes }]`) in one call.
- `set_keyframe_advanced` / `set_keyframes_batch` - supports `inType` / `outType` (`LINEAR`, `BEZIER`, `HOLD`), `inEase` / `outEase` (`{"speed": 0, "influence": 80}` or per-dimension array), `spatialLinear: true` (zeros spatial tangents and disables auto-bezier on `Position` to prevent curved "boomerang" drift between stops), explicit `spatialInTangent` / `spatialOutTangent`, and `roving`.
- `delete_keyframes` - removes keys by `keyframeIndices`, `time`, `timeRange`, or `all: true`.
- `get_keyframes` - returns readable interpolation types (`LINEAR` / `BEZIER` / `HOLD`), temporal `inEase` / `outEase` (`speed`, `influence`), and spatial tangents.
- `apply_easy_ease` - `keyframeIndex` for one key, omit it for all; optional `influence` (0.1-100, default 33.33). Works on Position and 2D/3D Scale.
- `set_temporal_ease` - `keyframeIndex`, `inSpeed`, `inInfluence`, `outSpeed`, `outInfluence`.
- `offset_keyframes` - `offset` in seconds. Refuses, changing nothing, if any key would move before 0.
- `scale_keyframe_timing` - **`scale`** (must be > 0; 2 doubles the timing) and optional `anchorTime`. Refuses if keys would move before 0 or merge onto one frame.
- `copy_keyframes` - `sourceLayerName`, `sourceProperty`, `targetLayerName`, `targetProperty`, `timeOffset`.
- `center_anchor_point` - aligns a layer's anchor point to its `sourceRectAtTime` bounds (`center`, corners, or edges) while compensating `Position` for scale and 2D rotation so the layer does not jump. Always center the anchor on text/shape layers before animating `scale` or `rotation` if you want them to pivot around their visual center.
- `duplicate_layer` - duplicates a layer `count` times in one step with optional `timeOffset`, `positionOffset`, `scaleOffset`, `rotationOffset`, `opacityDelta`, and `placeBelowOriginal`.
- `set_track_matte` - sets `alpha`, `alphaInverted`, `luma`, `lumaInverted`, or `none` referencing any `matteLayerName` / `matteLayerIndex` (works on solids, footage, precomps, shape layers, and text layers).
- `set_time_remap` - enables Time Remapping and writes `{ time, sourceTime, inType?, outType? }` keyframes (use `outType: "HOLD"` for freeze-frames).
- `analyze_audio_beats` - extracts transient beat timestamps (`compTime`), estimated BPM, and an RMS loudness envelope from an audio layer, footage item, or `.wav` / media file so motion keyframes or markers can align to real audio hits.

If a keyframe retiming tool refuses with "Nothing was changed", the keyframes are untouched - fix the input and retry.

## Shape layers and paths

- `add_shape_layer` - `shape`: `rectangle` (supports `roundness`), `ellipse`, `polygon`, `star` (`points`, `outerRadius`, `innerRadius`).
- `create_path` - a real editable bezier path. `vertices` are `[x, y]` points relative to the layer, which the tool places at the comp centre. **`inTangents` / `outTangents` are relative to their own vertex**, not absolute. Omit them for corner points. `closed: false` for an open line. Also supports stroke `lineCap` (`butt`, `round`, `projecting`), `lineJoin` (`miter`, `round`, `bevel`), `dashes` (`[dash, gap]`), and `dashOffset`. For a circular arc, tangent handle length is ~0.552 × radius (e.g. 55 for radius 100).
- `set_path_keyframes` - each keyframe carries its own full vertex list. Keep the vertex count the same between keys for clean morphing.
- `add_shape_operator` - `operator` is one of `trimPaths`, `repeater`, `roundCorners`, `zigZag`, `twist`, `puckerBloat`, `offsetPaths`, `wigglePaths`, `wiggleTransform`, `mergePaths`, `gradientFill`, `gradientStroke`. Set values with friendly keys, for example `{"start": 0, "end": 50}` for trim paths or `{"copies": 6}` for a repeater. To animate an operator, keyframe it through its path (see Property paths).
- **Gradient colour stops cannot be set by script.** After Effects exposes them as read-only, so gradients render with default colours. Tell the user to set the colours by hand.

## Masks

- `add_mask` - optional `vertices` / tangents in the layer's own pixel space, where `(0, 0)` is the layer's **top-left** corner. Also `mode` (`none`, `add`, `subtract`, `intersect`, `lighten`, `darken`, `difference`), `inverted`, `feather` (pixels), `opacity`, `expansion`.
- `set_mask_keyframes` animates the path; `set_mask_properties` changes settings and works through a lock.
- Identify masks by `maskName` or 1-based `maskIndex`. With neither, the first mask is used.

## 3D

1. **Check the renderer first** with `get_3d_info`. New comps use the Classic renderer. Its internal name is `ADBE Advanced 3d` - that is *not* Advanced 3D.
2. `set_comp_renderer` takes `classic`, `advanced` or `cinema4d`. Each exposes a **different** set of properties; newer is not simply better:

| Feature | classic | advanced | cinema4d |
|---|---|---|---|
| Extrusion and bevel | no | yes | yes |
| Camera blur level, iris, highlights | yes | no | no |
| Depth of field, focus distance, aperture | yes | yes | no |
| Shadow colour, focus area width | no | yes | no |
| Reflections | no | no | yes |

3. `set_3d_layer` with `enable3D: true` before setting 3D properties.
4. Extrusion (`set_geometry_options` `extrusionDepth`, `bevelDepth`, `bevelStyle`) works on **text and shape layers only**, never solids.
5. The `set_*_options` tools apply what they can and return `applied` and `failed`. Each failure lists `availableUnderRenderers`. Read it and switch renderer, or tell the user the property isn't available - don't assume the call fully succeeded.

## Templates

- `create_lower_third` - `style` (`modern`, `corporate`, `news`, `minimal`, `social`), `position` (`bottomLeft`, `bottomRight`, `bottomCenter`). **`name` is the name of the precomp it builds**; `title` is the main line and `subtitle` the second. It adds one precomp layer to the target comp.
- `create_title_card` - `style`: `cinematic`, `documentary`, `social`, `minimal`.
- `create_transition` - `type`: `wipe_left`, `wipe_right`, `wipe_up`, `wipe_down`, `dissolve`, `push`, `slide`, `zoom`; `easing`: `linear`, `easeIn`, `easeOut`, `easeInOut`.
- `create_logo_reveal` - needs an **already imported** logo (`logoItemName` or `logoItemId`). `style`: `fade`, `scale`, `slide`, `spin`, `glitch`, `particle`. `particle` assembles the logo out of particles with CC Scatterize and fires a soft CC Particle Systems II burst as it lands. For text, put the text in its own comp first and pass that comp as `logoItemName`. The burst goes on its own solid, "Logo Particles", and the result says whether it was added.
- `create_text_animator` - needs a text layer (`layerName`); `animatorType`: `typewriter`, `fadeInChars`, `scaleInChars`, `slideInChars`, `randomize`, `wave`; optional `duration`, `delay`.

## Effects and expressions

- `apply_effect` - `effect` is the effect's English name (`"Gaussian Blur"`, `"Glow"`, `"Gradient Ramp"`, `"Turbulent Displace"`) or its match name (`"ADBE Gaussian Blur 2"`). **Third-party plugins can share a display name** with a built-in effect, and the name resolves to whichever loads first. Check the `matchName` in the result, and pass the match name when it matters.
- `apply_effect_template` - `template`: `gaussianBlur`, `directionalBlur`, `glassBlur`, `curves`, `colorBalance`, `brightnessContrast`, `vibrance`, `glow`, `dropShadow`, `vignette`, `cinematicLook`, `vhsRetro`, `neonGlow`, `filmGrain`, `chromaticAberration`, `duotone`; optional `intensity`.
- `apply_expression_template` - pass settings in `params`. Unknown keys are ignored; numeric settings must be numbers.
  - Wiggle: `wiggle`, `wiggleSmooth`, `wiggleFadeIn`, `wiggleFadeOut` (`frequency`, `amplitude`); `loopingWiggle` repeats seamlessly (`frequency`, `amplitude`, `loopTime`); `wiggleOneAxis` wiggles one axis and leaves the others on their keyframes (`axis`: 0 x, 1 y, 2 z).
  - Loops and time: `loopCycle`, `loopPingpong`, `loopOffset`, `loopContinue`, `time`, `clock`, `countdown`, `frameNumber`.
  - Linking: `matchPosition`, `offsetPosition`, `inverseRotation`, `followPath`.
  - **Physics - these act after every keyframe on the property:**
    - `overshoot` wobbles past each key and settles (`frequency`, `decay`). Higher frequency means a smaller, tighter overshoot.
    - `bounce` retains the original bouncy-overshoot parameters (`amplitude`, `frequency`, `decay`).
    - `bounceBack` rebounds off each key value like a ball off a floor (`elasticity` 0-1, `gravity`, `maxBounces`). For a dropped object, keyframe only the fall and let the template add the rebounds.
    - `inertia` drifts on past each key and eases to a stop (`friction`).
    - `springy` springs past each key (`mass`, `stiffness`, `damping`; damping must stay below 2 x sqrt(mass x stiffness) or nothing happens).
    - All five take their size from how fast the property arrives at the key, so a key with no incoming motion gets no effect - including a key with easy ease on its incoming side.
  - `speedControl` accumulates a keyframed speed slider (units per second) from the layer's `inPoint`. Add the slider first with `add_expression_control(controlType="slider", controlName="Speed")`; `params`: `controlName`, `multiplier`. Exact for linear and HOLD keys, including intervals clipped by trimming. Eased keys use a midpoint approximation; use linear/HOLD keys when accurate integration matters. On array properties such as Scale it adds to every dimension.
- **Effect parameter lists are flat and reuse names.** Particle Playground has a dozen `Position`, `Affects`, `Min` and `Max` entries; CC Particle World has two `Distance`s. A display-name path such as `Effects/Particle Playground/Position` silently hits the first one. Use the parameter's match name as the last path segment instead: `Effects/CC Particle Systems II/CC Particle Systems II-0001`.
- `link_properties` - `offset` is **added** to the linked value. It shifts a layer; it cannot scale motion. For parallax or other multipliers, write the expression with `set_expression` (e.g. `var c = thisComp.layer("Ctrl").transform.position; value + (c - c.valueAtTime(0)) * 0.5`).
- In your own expressions, use `value` for the pre-expression value and `thisComp.layer("Name")` to reference other layers.

## Particles

There is no particle API in ExtendScript. Particles come from the bundled effects, added with `apply_effect` like any other effect: `CC Particle World`, `CC Particle Systems II`, `Particle Playground`, and effects that break a layer apart - `CC Scatterize`, `CC Pixel Polly`, `Shatter`. Emitters (Particle World, Particle Systems II, Playground) replace the layer they sit on, so put them on their own solid, usually with `blendMode: ADD`.

CC Particle Systems II behaves in ways that aren't obvious (match names in brackets):
- **Radius X/Y (`-0005`/`-0006`) and Velocity (`-0010`) are relative, not pixels.** On a 1920-wide layer one radius unit is roughly 10 px, so a radius of 30 surrounds a mid-size logo and 100 fills the frame. Keep velocity well under 1 on a comp-sized solid.
- **Particle Type (`-0018`) is a numbered menu**: 1 lines (the default), 2 stars, 4 shaded spheres, **5 faded spheres (soft dots)**, 7 bubbles, 10-15 polygon shards, 17-19 large bokeh lenses. 3, 8 and 16 are menu separators and render almost nothing.
- Birth Rate (`-0001`) runs 0-1000 and is continuous. For a burst, keyframe it on and off with HOLD keyframes.

**Effects are clipped to their layer's bounds.** Scatterize or a glow on a tight precomp fills that rectangle and stops. To give an effect room:
- **Precomps, solids and vector layers:** `modify_layer` with `collapseTransformation: true` renders the layer's effects in the parent comp's space.
- **Raster footage (PNG, JPG, video)** can't collapse. Add `apply_effect(effect="ADBE GROW BOUNDS")` *before* the effect that needs room, and set its Pixels (`Effects/ADBE GROW BOUNDS/ADBE GROW BOUNDS-0001`). Use the match name: Red Giant's plugin is also called "Grow Bounds", and the display name picks whichever loads first.

`create_logo_reveal` style `particle` does this automatically and reports which method it used in `logoBoundsExpandedBy`.

Check a particle setup with `render_frame` before calling it done - these parameters are hard to judge any other way. For a full preview, **render through the render queue** rather than frame by frame: a single particle frame has to re-simulate from time 0, so 30 frames via `render_frame` took minutes, while a 4-second comp rendered through the queue in 4 seconds.

## Rendering

- Call `list_render_templates` first and use the user's existing presets by name.
- `add_to_render_queue` - `outputPath`, `renderSettingsTemplate`, `outputModuleTemplate`, `timeSpanStart`, `timeSpanDuration`. **The output module decides the file type**: a `.mov` path with an H.264 module produces `.mp4`. Report the returned `outputPath`.
- **`control_render` only supports `start` and `showWindow`.** `start` is synchronous and blocks the CEP bridge until the whole queue finishes: polling and stop/pause/resume are unavailable. **A command timeout does not cancel rendering.** Do not retry or modify the queue after a timeout until AE finishes; use AE's UI to interrupt a native render. Prefer `queue_in_ame` (`renderImmediately: true` to start encoding) for long jobs. `list_render_queue` inspects the native queue before/after rendering, not AME progress.
- `render_frame` saves a single PNG (`time`, optional `outputDir` and `fileName`) and waits until the file is fully written.
- `render_contact_sheet` renders multiple frames across a composition (`count` or explicit `times`) and stitches them into a single grid PNG with timestamp/frame badges — prefer this over calling `render_frame` in a loop when checking motion progression.

## Known issues

- **`precompose_layers` is broken.** It moves the layers into the new precomp and then errors. If you must use it, check the result with `list_layers` afterwards.
- `delete_composition` does not delete the solids that comp used. They stay in the project's Solids folder.

## Common errors

| Error | Likely cause |
|---|---|
| Timeout on every call | After Effects not open, AE not restarted after installing AE-MCP, listener stopped in Window > Extensions > AE-MCP, or a modal dialog open in After Effects |
| "Property not found" | Dotted path, wrong group name (`Group 1`, not `Shape 1`), or the property doesn't exist on this layer type |
| "property or a parent property is hidden" | Renderer doesn't support it (see 3D), layer isn't 3D, or you asked for extrusion on a solid |
| "Value is undefined" | Enum written in the wrong case, such as `"Screen"` instead of `SCREEN` |
| "Unknown expression template" | Name not in the template list, such as `randomize`, which is a text animator type |
| "Nothing was changed" | A keyframe tool refused input that would have lost keys; nothing was modified |
| "Composition not found" / "Layer not found" | Check exact names with `list_compositions` / `list_layers` |
| File couldn't be saved | Use a full absolute path with forward slashes, such as `C:/Projects/job.aep` |
