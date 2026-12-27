const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const schema = require('../src/viewer/profile-keys.json');

test('Viewer and Python accept the same profile key families and boundaries', async () => {
    const { knownPreferenceKey } = await import('../dist/viewer/viewer/preferences.js');
    const keys = [
        ...schema.exact,
        ...schema.exact.map(key => key + '\n'),
        ...schema.scoped.flatMap(prefix => ['', '_', '_0', '_ID_-', '_é', '_a/b', '_a\n',
            '_' + 'a'.repeat(schema.suffixMaxLength), '_' + 'a'.repeat(schema.suffixMaxLength + 1)]
            .map(suffix => prefix + suffix)),
        'dualFormMode_50301_503012', 'outside', '__proto__', 'constructor',
        'skinTransform_aljp_50301_503011_live2d', 'skinTransform_aljp_50301_503011_static',
        'skinTransform_aljp_50301_503011_spine', 'skinTransform_aljp_50301_503011_spine\n',
        'skinTransform_aljp_50301_503011_spine\u2028', 'skinTransform_aljp_folder_503011_spine',
        'skinTransform_other_50301_503011_live2d', 'skinTransform_aljp_50301_503011_dynamic',
        'DockDensity', 'unexpected_900457',
    ];
    const script = [
        'import json, sys',
        'from user_profile import valid_preferences',
        'def accepts(key):',
        '    try: valid_preferences({key: None})',
        '    except ValueError: return False',
        '    return True',
        'print(json.dumps([accepts(key) for key in json.load(sys.stdin)]))',
    ].join('\n');
    const python = JSON.parse(execFileSync(process.env.PYTHON || 'python', ['-c', script], {
        input: JSON.stringify(keys), encoding: 'utf8',
    }));
    assert.deepEqual(keys.map(knownPreferenceKey), python);
    for (const key of schema.exact) assert.equal(knownPreferenceKey(key), true);
    for (const key of schema.scoped) assert.equal(knownPreferenceKey(key + '_0'), true);
});
