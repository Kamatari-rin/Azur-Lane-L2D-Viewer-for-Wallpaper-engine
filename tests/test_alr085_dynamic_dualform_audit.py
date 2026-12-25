import json
import tempfile
import unittest
from pathlib import Path

from tools.audit_dynamic_dualform import (
    _cubism_package,
    _dualform_pairs,
    _spine_package,
    _viewer_mode,
    audit,
    parse_jp_rows,
)


class Alr085DynamicDualFormAuditTests(unittest.TestCase):
    def test_parser_keeps_explicit_change_skin_identity_evidence(self):
        source = '''
_G.pg.base.ship_skin_template[9600032] = {
 ship_group = 960003,
 group_index = 2,
 name = "微笑む怪談の金鹿様",
 painting = "jinluhao_3",
 prefab = "jinluhao_3",
 voice_actor = 384,
 l2d_animations = { "idle" },
 change_skin = {
  group = 960003,
  action = "changeBlack",
  next = 9600033,
  state = 4,
  index = 2
 }
 next = 999999
}
_G.pg.base.ship_skin_template[9600033] = {
 ship_group = 960003,
 group_index = 3,
 name = "微笑む怪談の金鹿様",
 painting = "jinluhao_4",
 prefab = "jinluhao_4",
 voice_actor = 384,
 l2d_animations = "",
 change_skin = {
  group = 960003,
  action = "changeBlack",
  next = 9600032,
  state = 4,
  index = 1
 }
 next = 999998
}
'''
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'skin.lua'
            path.write_text(source, encoding='utf-8')
            rows = parse_jp_rows(path)
        self.assertEqual(rows[('960003', '9600032')]['changeSkin']['next'], '9600033')
        self.assertTrue(rows[('960003', '9600032')]['l2dDynamic'])
        self.assertFalse(rows[('960003', '9600033')]['l2dDynamic'])

    def test_dualform_requires_reciprocal_link_and_common_identity(self):
        rows = {
            ('1', '11'): {'name': 'same', 'voiceActor': 4, 'changeSkin': {'next': '12', 'group': '1', 'action': 'swap'}},
            ('1', '12'): {'name': 'same', 'voiceActor': 4, 'changeSkin': {'next': '11', 'group': '1', 'action': 'swap'}},
            ('2', '21'): {'name': 'similar', 'voiceActor': 4, 'changeSkin': {'next': '22', 'group': '2', 'action': 'swap'}},
            ('2', '22'): {'name': 'similar', 'voiceActor': 5, 'changeSkin': {'next': '21', 'group': '2', 'action': 'swap'}},
        }
        pairs = _dualform_pairs(rows, {('1', '11'), ('2', '21')}, {('1', '12'), ('2', '22')})
        self.assertEqual(len(pairs), 2)
        self.assertTrue(pairs[0]['identityConfirmed'])
        self.assertFalse(pairs[1]['identityConfirmed'])
        self.assertEqual(pairs[0]['status'], 'dualform_split')
        self.assertEqual(pairs[1]['status'], 'unconfirmed')

    def test_viewer_mode_uses_toggle_only_for_verified_dual_or_spine(self):
        static = {'mapped': True}
        self.assertEqual(_viewer_mode(('1', '101'), True, False, static), ('live2d', False))
        self.assertEqual(_viewer_mode(('1', '101170'), True, False, static), ('dual', True))
        self.assertEqual(_viewer_mode(('1', '101'), False, True, static), ('spine', True))
        self.assertEqual(_viewer_mode(('1', '101'), False, False, static), ('static', False))

    def test_synthetic_audit_reports_duplicate_mapping_and_missing_packages(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            assets = root / 'assets'
            assets.mkdir()
            (root / 'js').mkdir()
            (root / 'js/viewer-runtime.js').write_text(
                "const STATIC_FALLBACK_SKIN_IDS = new Set(['101170','201210','301050','301160','312010','317020','401230']);\n"
                "live && staticFallback ? 'dual' : 'live2d'; skin.mode === 'dual' && skin.folder; "
                "isStaticFallback; Static / Dynamic", encoding='utf-8')
            (assets / 'jp.lua').write_text('''
_G.pg.base.ship_skin_template[101171] = {
 ship_group = 10117,
 group_index = 0,
 name = "Base",
 painting = "lafei",
 prefab = "lafei",
 voice_actor = 1,
 l2d_animations = { "idle" }
}
''', encoding='utf-8')
            (assets / 'static.json').write_text(json.dumps({'ships': [{
                'shipId': '10117', 'skins': [{'skinId': '101171', 'kind': 'live2d',
                'imageAvailable': True, 'imagePath': 'assets/lafei.png', 'voices': []}]}]}), encoding='utf-8')
            (assets / 'lafei.png').write_bytes(b'png')
            (assets / 'dock.json').write_text(json.dumps([{
                'shipId': '10117', 'skinId': '101171', 'folder': 'missing-dynamic'
            }]), encoding='utf-8')
            spine = {'models': [
                {'prefab': 'duplicate-a', 'folder': 'missing-spine-a', 'layers': [],
                 'jpSkins': [{'shipId': '10117', 'skinId': '101171'}]},
                {'prefab': 'duplicate-b', 'folder': 'missing-spine-b', 'layers': [],
                 'jpSkins': [{'shipId': '10117', 'skinId': '101171'}]},
            ]}
            (assets / 'spine.json').write_text(json.dumps(spine), encoding='utf-8')
            (assets / 'full.json').write_text(json.dumps([{'shipId': '10117', 'skinId': '101171'}]), encoding='utf-8')
            report = audit(root / 'report.json', assets_root=assets, root=root,
                           full_path=assets / 'full.json', dock_path=assets / 'dock.json',
                           static_path=assets / 'static.json', spine_path=assets / 'spine.json',
                           jp_path=assets / 'jp.lua')
        issues = {(item['category'], item['detail']) for item in report['issues']}
        self.assertIn(('duplicate', 'source_catalog_duplicate'), issues)
        self.assertIn(('missing_resources', 'cubism_package_incomplete'), issues)
        self.assertEqual(report['counts']['toggleMissingInferred'], 1)

    def test_package_checks_are_synthetic_and_report_missing_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            assets = root / 'assets'
            assets.mkdir()
            self.assertFalse(_cubism_package('absent', assets, root)['complete'])
            self.assertFalse(_spine_package({
                'folder': 'spine-absent',
                'layers': [{'skeleton': 'a.skel.bytes', 'atlas': 'a.atlas'}],
            }, assets, root)['complete'])

    def test_report_schema_is_read_only_and_machine_addressable(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            assets = root / 'assets'
            assets.mkdir()
            (root / 'js').mkdir()
            viewer = root / 'js/viewer-runtime.js'
            viewer.write_text("const STATIC_FALLBACK_SKIN_IDS = new Set(['101170','201210','301050','301160','312010','317020','401230']);\nlive && staticFallback ? 'dual' : 'live2d'; skin.mode === 'dual' && skin.folder; isStaticFallback; Static / Dynamic", encoding='utf-8')
            (assets / 'jp.lua').write_text('''
_G.pg.base.ship_skin_template[1] = {
 ship_group = 1,
 group_index = 0,
 name = "A",
 painting = "a",
 prefab = "a"
}
''', encoding='utf-8')
            for name, payload in {'full.json': [], 'dock.json': [], 'static.json': {'ships': []}, 'spine.json': {'models': []}}.items():
                (assets / name).write_text(json.dumps(payload), encoding='utf-8')
            report = audit(root / 'report.json', assets_root=assets, root=root, viewer_path=viewer,
                           full_path=assets / 'full.json', dock_path=assets / 'dock.json',
                           static_path=assets / 'static.json', spine_path=assets / 'spine.json',
                           jp_path=assets / 'jp.lua')
        self.assertTrue(report['readOnly'])
        self.assertEqual(report['counts']['dockGroups'], 0)
        self.assertIn('generatedAt', report)
        self.assertEqual(len(report['inputs']['jpLua']['sha256']), 64)
        self.assertTrue(report['viewerModeEvidence']['allRequiredPatternsPresent'])
        self.assertEqual(report['counts']['cubismPackagesComplete'], report['counts']['cubismDockMappings'])
        self.assertEqual(report['counts']['spinePackagesComplete'], report['counts']['spineDockRows'])


if __name__ == '__main__':
    unittest.main()
