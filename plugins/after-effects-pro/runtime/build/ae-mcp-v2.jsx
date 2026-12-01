#target aftereffects
(function () {
// JSON polyfill for ExtendScript (when JSON is undefined)
if (typeof JSON === "undefined") {
    JSON = {};
}
if (typeof JSON.parse !== "function") {
    JSON.parse = function (text) {
        // Bounded ES3 recursive descent. Command data is never evaluated as code.
        if (typeof text !== "string") text = String(text);
        if (text.length > 4194304) throw new SyntaxError("JSON input exceeds 4 MiB");
        var at = 0;
        function fail(message) { throw new SyntaxError(message + " at character " + at); }
        function whitespace() { while (at < text.length && /[ \t\r\n]/.test(text.charAt(at))) at++; }
        function stringValue() {
            var result = "", c, escaped, hex;
            if (text.charAt(at++) !== '"') fail("Expected string");
            while (at < text.length) {
                c = text.charAt(at++);
                if (c === '"') return result;
                if (c === "\\") {
                    if (at >= text.length) fail("Unterminated escape");
                    escaped = text.charAt(at++);
                    if (escaped === '"' || escaped === "\\" || escaped === "/") result += escaped;
                    else if (escaped === "b") result += "\b";
                    else if (escaped === "f") result += "\f";
                    else if (escaped === "n") result += "\n";
                    else if (escaped === "r") result += "\r";
                    else if (escaped === "t") result += "\t";
                    else if (escaped === "u") {
                        hex = text.substr(at, 4);
                        if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("Invalid Unicode escape");
                        result += String.fromCharCode(parseInt(hex, 16)); at += 4;
                    } else fail("Invalid escape");
                } else {
                    if (c.charCodeAt(0) < 32) fail("Unescaped control character");
                    result += c;
                }
            }
            fail("Unterminated string");
        }
        function value(depth) {
            if (depth > 64) fail("JSON nesting exceeds 64 levels");
            whitespace();
            var c = text.charAt(at), result, key, match;
            if (c === '"') return stringValue();
            if (c === "{") {
                at++; result = {}; whitespace();
                if (text.charAt(at) === "}") { at++; return result; }
                while (true) {
                    whitespace();
                    if (text.charAt(at) !== '"') fail("Expected object key");
                    key = stringValue();
                    if (key === "__proto__") fail("Reserved object key");
                    whitespace(); if (text.charAt(at++) !== ":") fail("Expected colon");
                    result[key] = value(depth + 1); whitespace();
                    c = text.charAt(at++);
                    if (c === "}") return result;
                    if (c !== ",") fail("Expected comma or closing brace");
                }
            }
            if (c === "[") {
                at++; result = []; whitespace();
                if (text.charAt(at) === "]") { at++; return result; }
                while (true) {
                    result.push(value(depth + 1)); whitespace(); c = text.charAt(at++);
                    if (c === "]") return result;
                    if (c !== ",") fail("Expected comma or closing bracket");
                }
            }
            if (text.substr(at, 4) === "true") { at += 4; return true; }
            if (text.substr(at, 5) === "false") { at += 5; return false; }
            if (text.substr(at, 4) === "null") { at += 4; return null; }
            match = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(text.substr(at));
            if (match) { at += match[0].length; return Number(match[0]); }
            fail("Invalid JSON value");
        }
        var parsed = value(0); whitespace();
        if (at !== text.length) fail("Unexpected trailing input");
        return parsed;
    };
}
if (typeof JSON.stringify !== "function") {
    (function () {
        function esc(str) {
            return (str + "")
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"')
                .replace(/\n/g, "\\n")
                .replace(/\r/g, "\\r")
                .replace(/\t/g, "\\t")
                .replace(/[\u0000-\u001f\u2028\u2029]/g, function(c) {
                    return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4);
                });
        }
        function toJSON(val) {
            if (val === null) return "null";
            var t = typeof val;
            if (t === "number") return isFinite(val) ? String(val) : "null";
            if (t === "boolean") return String(val);
            if (t === "string") return '"' + esc(val) + '"';
            if (val instanceof Array) {
                var a = [];
                for (var i = 0; i < val.length; i++) a.push(toJSON(val[i]));
                return "[" + a.join(",") + "]";
            }
            if (t === "object") {
                var props = [];
                for (var k in val) {
                    if (Object.prototype.hasOwnProperty.call(val, k) && typeof val[k] !== "function" && typeof val[k] !== "undefined") {
                        props.push('"' + esc(k) + '":' + toJSON(val[k]));
                    }
                }
                return "{" + props.join(",") + "}";
            }
            return "null";
        }
        JSON.stringify = function (value, _replacer, _space) {
            return toJSON(value);
        };
    })();
}

// This bridge is launched only after Node creates a private queue directory.
if (parseFloat(app.version) < 24) throw new Error('After Effects MCP v2 requires AE 2024 (24.x) or newer.');
if (!$.global.aeMcpRoot) throw new Error('Launch the bridge through MCP so its private queue is initialized.');
var root = new Folder($.global.aeMcpRoot);
var pending = new Folder(root.fsName + '/pending');
var running = new Folder(root.fsName + '/running');
var results = new Folder(root.fsName + '/results');
var quarantine = new Folder(root.fsName + '/quarantine');
var folders = [root, pending, running, results, quarantine];
for (var directoryIndex = 0; directoryIndex < folders.length; directoryIndex++) {
    if (!folders[directoryIndex].exists || folders[directoryIndex].alias) throw new Error('Missing or aliased private bridge directory');
}
var instanceId = String(new Date().getTime()) + '-' + String(Math.floor(Math.random() * 1000000000));
var lastHeartbeat = 0;
var requestIdPattern = /^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function logToPanel(message) { $.writeln(message); }
function readJSON(file) {
    if (file.alias) throw new Error('Aliased bridge JSON rejected');
    file.encoding = 'UTF-8';
    if (!file.open('r')) throw new Error('Cannot read ' + file.fsName);
    var text;
    try { text = file.read(); } finally { file.close(); }
    if (text.length > 16 * 1024 * 1024) throw new Error('Oversized bridge JSON rejected');
    return JSON.parse(text);
}
function writeJSON(file, value) {
    if (file.alias) throw new Error('Aliased bridge JSON rejected');
    file.encoding = 'UTF-8';
    if (!file.open('w')) throw new Error('Cannot write ' + file.fsName);
    try { if (!file.write(JSON.stringify(value))) throw new Error('Write failed'); } finally { file.close(); }
}
function heartbeat(state, requestId) {
    var now = new Date().getTime();
    writeJSON(new File(root.fsName + '/heartbeat.json'), {
        instanceId: instanceId, updatedAt: now, state: state, requestId: requestId || null,
        version: app.version, bridgeVersion: 3, edition: 'after-effects-pro/v1',
        projectPath: app.project && app.project.file ? app.project.file.fsName : null
    });
    lastHeartbeat = now;
}
function publish(response) {
    var target = new File(results.fsName + '/' + response.id + '.json');
    if (target.exists) throw new Error('Result already exists; refusing duplicate execution');
    var temporary = new File(results.fsName + '/' + response.id + '.tmp');
    if (temporary.exists) throw new Error('Unpublished result exists; inspect recovery state');
    writeJSON(temporary, response);
    if (!temporary.rename(response.id + '.json')) throw new Error('Cannot publish result');
}
function isolate(file, reason) {
    if (file.alias) throw new Error('Aliased request is blocked; inspect it manually without following its target');
    var name = file.name;
    var destination = new File(quarantine.fsName + '/' + name);
    if (destination.exists) destination = new File(quarantine.fsName + '/' + new Date().getTime() + '-' + name);
    if (!file.copy(destination.fsName) || !file.remove()) throw new Error('Cannot quarantine malformed request');
    $.writeln('AE MCP quarantined ' + name + ': ' + reason);
}
function absolutePath(value) {
    if (typeof value !== 'string' || !value.length) return false;
    if (value.charCodeAt(0) === 47) return true;
    if (value.length > 1 && value.charCodeAt(0) === 92 && value.charCodeAt(1) === 92) return true;
    return value.length > 2 && /^[A-Za-z]:/.test(value) && (value.charCodeAt(2) === 47 || value.charCodeAt(2) === 92);
}
function movieOutput(value) {
    if (!absolutePath(value) || !/\.(mov|mp4|avi)$/i.test(value) || /[\[\]#%*?]/.test(value)) throw new Error('Use an absolute movie output path; image sequences need a separately reviewed script and new directory');
    var output = new File(value);
    if (output.exists || output.alias) throw new Error('Output already exists or is an alias');
    if (!output.parent.exists) throw new Error('Output directory does not exist');
    return output;
}
function targetComp(args) {
    var found = null;
    for (var i = 1; i <= app.project.numItems; i++) {
        var item = app.project.item(i);
        if (item instanceof CompItem && item.id === args.compId) found = item;
    }
    if (!found) throw new Error('Composition ID not found: ' + args.compId);
    return found;
}
function layerInfo(layer) {
    return {id: layer.id, name: layer.name, index: layer.index};
}
function targetLayer(comp, id) {
    for (var i = 1; i <= comp.numLayers; i++) if (comp.layer(i).id === id) return comp.layer(i);
    throw new Error('Layer ID not found in target composition: ' + id);
}
function localProperty(layer, key) {
    var table = {position: 'ADBE Position', scale: 'ADBE Scale', rotation: 'ADBE Rotate Z', opacity: 'ADBE Opacity'};
    if (!table.hasOwnProperty(key)) throw new Error('Unsupported transform property');
    return layer.property('ADBE Transform Group').property(table[key]);
}
function inspectProject() {
    var p = app.project, comps = [];
    for (var i = 1; i <= p.numItems; i++) {
        var item = p.item(i);
        if (item instanceof CompItem) comps.push({id: item.id, name: item.name, width: item.width, height: item.height, duration: item.duration, frameRate: item.frameRate, layers: item.numLayers});
    }
    return {path: p.file ? p.file.fsName : null, dirty: p.dirty, items: p.numItems, queueItems: p.renderQueue.numItems, rendering: p.renderQueue.rendering,
        bits: p.bitsPerChannel, workingSpace: p.workingSpace, linear: p.linearizeWorkingSpace, aeVersion: app.version, compositions: comps};
}
function inspectComposition(a) {
    var c = targetComp(a), rows = [], keys = ['position','scale','rotation','opacity'];
    for (var i = a.offset + 1; i <= Math.min(c.numLayers, a.offset + a.limit); i++) {
        var l = c.layer(i), row = layerInfo(l), fx = l.property('ADBE Effect Parade');
        row.keys = {}; row.effects = []; row.locked = l.locked;
        for (var j = 0; j < keys.length; j++) {
            var p = localProperty(l, keys[j]);
            if (p) row.keys[keys[j]] = p.numKeys;
        }
        if (fx) for (var k = 1; k <= fx.numProperties; k++) row.effects.push(fx.property(k).matchName);
        rows.push(row);
    }
    return {id:c.id,name:c.name,width:c.width,height:c.height,frameRate:c.frameRate,duration:c.duration,totalLayers:c.numLayers,offset:a.offset,layers:rows};
}
function createComposition(a) {
    var c = app.project.items.addComp(a.name,a.width,a.height,1,a.duration,a.frameRate);
    if (a.background) c.bgColor = a.background;
    return {compId:c.id,name:c.name,width:c.width,height:c.height,duration:c.duration,frameRate:c.frameRate};
}
function createTextLayer(a) {
    var l = targetComp(a).layers.addText(a.text);
    if (a.name) l.name = a.name;
    var src = l.property('ADBE Text Properties').property('ADBE Text Document');
    var doc = src.value;
    if (a.font) doc.font = a.font;
    doc.fontSize=a.fontSize; doc.applyFill=true; doc.fillColor=a.color; doc.justification=ParagraphJustification.CENTER_JUSTIFY;
    src.setValue(doc);
    localProperty(l,'position').setValue(a.position);
    var result=layerInfo(l); result.actualFont=src.value.font;
    return result;
}
function createShapeLayer(a) {
    if (a.shape !== 'rectangle' && a.shape !== 'ellipse') throw new Error('Unknown shape');
    var l=targetComp(a).layers.addShape(); l.name=a.name;
    var g=l.property('ADBE Root Vectors Group').addProperty('ADBE Vector Group').property('ADBE Vectors Group');
    var geom, size;
    if (a.shape==='rectangle') { geom=g.addProperty('ADBE Vector Shape - Rect'); size=geom.property('ADBE Vector Rect Size'); }
    else { geom=g.addProperty('ADBE Vector Shape - Ellipse'); size=geom.property('ADBE Vector Ellipse Size'); }
    size.setValue(a.size);
    var fill=g.addProperty('ADBE Vector Graphic - Fill'); fill.property('ADBE Vector Fill Color').setValue(a.color);
    localProperty(l,'position').setValue(a.position);
    return layerInfo(l);
}
function setTransformKeyframe(a) {
    var c=targetComp(a), l=targetLayer(c,a.layerId), p=localProperty(l,a.property);
    if (a.time<0 || a.time>c.duration || l.locked || !p || !p.canVaryOverTime || p.expressionEnabled || (p.isSeparationLeader && p.dimensionsSeparated)) throw new Error('Target is locked, separated, expression-driven or outside the composition');
    var vector=a.property==='position'||a.property==='scale', value=a.value;
    if (vector) {
        if (!(value instanceof Array)) throw new Error('Expected a vector');
        var current=p.value;
        if (value.length===2 && current.length===3 && !l.threeDLayer) value=[value[0],value[1],current[2]];
        if (value.length!==current.length) throw new Error('Value axis count must match the property');
    } else if (typeof value!=='number' || (a.property==='opacity' && (value<0 || value>100))) throw new Error('Invalid scalar');
    p.setValueAtTime(a.time,value);
    var k=p.nearestKeyIndex(a.time);
    if (a.easeInfluence !== undefined) {
        p.setInterpolationTypeAtKey(k,KeyframeInterpolationType.BEZIER,KeyframeInterpolationType.BEZIER);
        var ei=p.keyInTemporalEase(k), eo=p.keyOutTemporalEase(k), n;
        for (n=0;n<ei.length;n++) ei[n]=new KeyframeEase(0,a.easeInfluence);
        for (n=0;n<eo.length;n++) eo[n]=new KeyframeEase(0,a.easeInfluence);
        p.setTemporalEaseAtKey(k,ei,eo);
    }
    return {layerId:l.id,property:a.property,time:p.keyTime(k),value:p.keyValue(k),keyIndex:k,numKeys:p.numKeys};
}
function applyGaussianBlur(a) {
    var l=targetLayer(targetComp(a),a.layerId), fx=l.property('ADBE Effect Parade');
    if (l.locked || !fx || !fx.canAddProperty('ADBE Gaussian Blur 2')) throw new Error('Gaussian Blur unavailable on layer');
    var effect=fx.addProperty('ADBE Gaussian Blur 2'), radius=effect.property('ADBE Gaussian Blur 2-0001');
    radius.setValue(a.radius);
    return {layerId:l.id,matchName:effect.matchName,radius:radius.value};
}
function listRenderTemplates(a) {
    var rq=app.project.renderQueue;
    if (rq.rendering) throw new Error('Render queue is busy');
    var item=rq.items.add(targetComp(a));
    try { return {renderTemplates:item.templates,outputTemplates:item.outputModule(1).templates}; }
    finally { item.remove(); }
}
var commands = {
    inspectProject: inspectProject, inspectComposition: inspectComposition, listRenderTemplates: listRenderTemplates,
    createComposition: createComposition, createTextLayer: createTextLayer, createShapeLayer: createShapeLayer,
    setTransformKeyframe: setTransformKeyframe, applyGaussianBlur: applyGaussianBlur,
    importFootage: function(a) {
        if (!absolutePath(a.path) || !/\.(png|jpe?g|tiff?|psd|exr|webp|mov|mp4|m4v|mxf|avi|wav|aif|aiff|mp3|m4a)$/i.test(a.path)) throw new Error('Unsupported local footage path');
        var file = new File(a.path); if (!file.exists || file.alias) throw new Error('Footage does not exist');
        var comp = a.compId !== undefined ? targetComp(a) : null;
        var options = new ImportOptions(file); options.sequence = !!a.sequence;
        var footage = app.project.importFile(options);
        var layer = comp ? comp.layers.add(footage) : null;
        return { id: footage.id, name: footage.name, path: footage.file ? footage.file.fsName : null, width: footage.width, height: footage.height, missing: footage.footageMissing, layerId: layer ? layer.id : null, layerIndex: layer ? layer.index : null };
    },
    saveProject: function(a) {
        if (!absolutePath(a.path) || !/\.aep$/i.test(a.path)) throw new Error('Use an absolute .aep path');
        var output = new File(a.path);
        if (output.exists || output.alias) throw new Error('Project already exists; save a new version instead');
        if (!output.parent.exists) throw new Error('Project directory does not exist');
        app.project.save(output);
        if (!output.exists || !app.project.file || app.project.file.fsName !== output.fsName) throw new Error('Project save could not be verified');
        return { path: app.project.file.fsName };
    },
    renderComposition: function(a) {
        var queue = app.project.renderQueue;
        var output = movieOutput(a.outputPath);
        if (queue.rendering) throw new Error('AE render queue is already busy');
        var comp = targetComp(a), states = [], item = null, response = null, failure = null, cleanup = [];
        try {
            for (var i = 1; i <= queue.numItems; i++) { var old = queue.item(i); states.push({ item: old, render: old.render }); if (old.render) old.render = false; }
            item = queue.items.add(comp);
            if (a.renderTemplate) item.applyTemplate(a.renderTemplate);
            if (a.outputTemplate) item.outputModule(1).applyTemplate(a.outputTemplate);
            item.outputModule(1).file = output;
            var actual = movieOutput(item.outputModule(1).file.fsName);
            if (actual.fsName !== output.fsName) throw new Error('Output template changed the target path; inspect the selected template');
            queue.render();
            if (item.status !== RQItemStatus.DONE) throw new Error('Render did not finish: ' + item.status);
            if (!actual.exists || actual.length <= 0) throw new Error('Rendered movie is absent or empty');
            response = { outputPath: actual.fsName, status: 'rendered' };
        } catch (error) { failure = error; }
        // Restore every prior selection, even if removing our temporary item fails.
        if (item) { try { item.remove(); } catch (removeError) { cleanup.push(removeError.toString()); } }
        for (var j = 0; j < states.length; j++) {
            try { if (states[j].item.render !== states[j].render) states[j].item.render = states[j].render; }
            catch (restoreError) { cleanup.push(restoreError.toString()); }
        }
        if (failure || cleanup.length) throw new Error((failure ? failure.toString() : 'Render completed') + (cleanup.length ? '; queue restoration needs inspection: ' + cleanup.join('; ') : ''));
        return response;
    }
};
if ($.global.aeMcpV2Task && $.global.aeMcpProEdition !== 'after-effects-pro/v1') throw new Error('Another AE bridge is already active');
$.global.aeMcpProEdition = 'after-effects-pro/v1';
if ($.global.aeMcpV2Task) app.cancelTask($.global.aeMcpV2Task);
function tick() {
    // A newly launched bridge owns the root. An older process must stop, not race it.
    var owner = readJSON(new File(root.fsName + '/heartbeat.json'));
    if (owner.instanceId !== instanceId) {
        app.cancelTask($.global.aeMcpV2Task);
        throw new Error('Bridge ownership changed; this consumer stopped');
    }
    // Any unresolved running record is evidence of an interrupted/uncertain mutation.
    // Recovery requires inspection; never process more work automatically.
    if (running.getFiles('*.json').length) return;
    var files = pending.getFiles('*.json');
    files.sort(function(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    for (var fileIndex = 0; fileIndex < files.length; fileIndex++) {
        var file = files[fileIndex], request, id = file.name.replace(/\.json$/, '');
        try {
            if (!requestIdPattern.test(id)) throw new Error('Invalid request filename');
            request = readJSON(file);
            if (!request || request.id !== id || !requestIdPattern.test(request.id)) throw new Error('Request ID does not match filename');
            if (typeof request.command !== 'string' || typeof request.instanceId !== 'string' || (request.expectedProjectPath !== null && typeof request.expectedProjectPath !== 'string') || typeof request.createdAt !== 'number' || typeof request.expiresAt !== 'number') throw new Error('Invalid request envelope');
        } catch (malformed) {
            try { isolate(file, malformed.toString()); } catch (isolationError) { $.writeln(isolationError.toString()); }
            continue;
        }
        var claimed = new File(running.fsName + '/' + file.name);
        if (claimed.exists || new File(results.fsName + '/' + id + '.json').exists || new File(results.fsName + '/' + id + '.tmp').exists) {
            isolate(file, 'Request already has execution evidence; not replayed');
            continue;
        }
        var now = new Date().getTime();
        var currentProjectPath = app.project && app.project.file ? app.project.file.fsName : null;
        var invalid = request.instanceId !== instanceId ? 'Bridge session changed; request was not executed' :
            request.expiresAt <= now || request.createdAt > now + 1000 || request.expiresAt - request.createdAt > 120000 || request.expiresAt <= request.createdAt ? 'Pending request expired or has invalid timestamps; it was not executed' :
            request.expectedProjectPath !== currentProjectPath ? 'Active project path changed; request was not executed' : null;
        if (invalid) {
            publish({ id: id, status: 'error', error: invalid });
            if (!file.remove()) throw new Error('Cannot remove rejected request');
            continue;
        }
        // Claim before executing. Interrupted running requests are never replayed.
        if (!file.copy(claimed.fsName)) throw new Error('Cannot claim request');
        if (!file.remove()) { claimed.remove(); throw new Error('Cannot remove pending request'); }
        heartbeat('busy', id);
        var response;
        try {
            if (!commands.hasOwnProperty(request.command)) throw new Error('Unknown command: ' + request.command);
            var result = commands[request.command](request.args || {});
            if (typeof result === 'string') { try { result = JSON.parse(result); } catch (_) {} }
            var failed = result && (result.status === 'error' || result.success === false || result.error);
            response = { id: id, status: failed ? 'error' : 'completed', result: result === undefined ? null : result };
        } catch (error) { response = { id: id, status: 'error', error: error.toString(), line: error.line }; }
        publish(response);
        if (!claimed.remove()) throw new Error('Result published but running record remains; inspect recovery state');
        heartbeat('idle');
        return;
    }
    if (new Date().getTime() - lastHeartbeat >= 1000) heartbeat('idle');
}
$.global.aeMcpV2Tick = function() {
    try { tick(); } catch (error) { $.writeln('AE MCP bridge: ' + error.toString()); }
};
heartbeat('idle');
$.global.aeMcpV2Task = app.scheduleTask('$.global.aeMcpV2Tick()', 250, true);

})();
