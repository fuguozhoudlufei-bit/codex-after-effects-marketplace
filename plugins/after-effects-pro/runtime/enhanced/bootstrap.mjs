// Do not cancel a bridge installed by another copy with a different private queue.
export function buildBootstrap(root, bridgeScript, conflictMarker) {
  return [
    '#target aftereffects',
    '(function () {',
    '    var wanted = new Folder(' + JSON.stringify(root) + ');',
    '    if ($.global.aeMcpV2Task && ($.global.aeMcpProEdition !== "after-effects-pro/v1" || !$.global.aeMcpRoot || new Folder($.global.aeMcpRoot).fsName !== wanted.fsName)) {',
    '        var conflict = new File(' + JSON.stringify(conflictMarker) + ');',
    '        if (!conflict.open("w")) throw new Error("Could not report bridge conflict");',
    '        try { conflict.write("Active bridge owns another queue"); } finally { conflict.close(); }',
    '        return;',
    '    }',
    '    $.global.aeMcpRoot = wanted.fsName;',
    '    $.evalFile(new File(' + JSON.stringify(bridgeScript) + '));',
    '})();',
    ''
  ].join('\n');
}
