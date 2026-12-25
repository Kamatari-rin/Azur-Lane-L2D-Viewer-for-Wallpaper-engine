import json
import tempfile
import unittest
from pathlib import Path

from tools.audit_dynamic_dualform import (
    _dualform_pairs,
    _viewer_mode,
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

    def test_report_schema_is_read_only_and_machine_addressable(self):
        report = json.loads(Path('assets/alr085-dynamic-dualform-audit.json').read_text(encoding='utf-8'))
        self.assertTrue(report['readOnly'])
        self.assertEqual(report['counts']['dockGroups'], 913)
        self.assertEqual(report['counts']['dualformPairs'], 8)
        self.assertEqual(report['counts']['dualformSplits'], 7)
        self.assertEqual(report['counts']['cubismPackagesComplete'], report['counts']['cubismDockMappings'])
        self.assertEqual(report['counts']['spinePackagesComplete'], report['counts']['spineDockRows'])
        self.assertIn({'shipId': '960003', 'skinIds': ['9600032', '9600033']}, [
            {'shipId': pair['shipId'], 'skinIds': pair['skinIds']} for pair in report['dualformPairs']])


if __name__ == '__main__':
    unittest.main()
