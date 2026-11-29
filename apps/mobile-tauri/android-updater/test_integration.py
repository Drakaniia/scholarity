"""Exercise the integration on copies of the real Tauri android init outputs."""
from pathlib import Path
import shutil
import tempfile
import unittest
import xml.etree.ElementTree as ET

from integrate import HERE, MAIN, integrate

A = '{http://schemas.android.com/apk/res/android}'


class GeneratedIntegrationTest(unittest.TestCase):
    def test_generated_project(self):
        with tempfile.TemporaryDirectory() as tmp:
            main = Path(tmp) / 'main'
            original, = (MAIN / 'java').rglob('MainActivity.kt')
            activity = main / original.relative_to(MAIN)
            activity.parent.mkdir(parents=True)
            shutil.copyfile(original, activity)
            manifest = main / 'AndroidManifest.xml'
            shutil.copyfile(MAIN / manifest.name, manifest)

            source = HERE / 'ReleaseUpdater.kt'
            integrate(main, source)
            snapshot = {p: p.read_bytes() for p in main.rglob('*') if p.is_file()}
            integrate(main, source)
            self.assertEqual(snapshot, {p: p.read_bytes() for p in main.rglob('*') if p.is_file()})
            self.assertEqual(activity.with_name(source.name).read_bytes(), source.read_bytes())
            kotlin = activity.read_text(encoding='utf-8')
            self.assertEqual(kotlin.count('releaseUpdater.onResume()'), 1)
            self.assertEqual(kotlin.count('releaseUpdater.onPause()'), 1)
            root = ET.parse(manifest)
            self.assertEqual(len(root.findall(f"uses-permission[@{A}name='android.permission.REQUEST_INSTALL_PACKAGES']")), 1)
            providers = {p.get(A + 'authorities'): p for p in root.findall('application/provider')}
            self.assertIn('${applicationId}.fileprovider', providers)
            provider = providers['${applicationId}.updates']
            self.assertEqual(provider.get(A + 'name'), '.UpdateFileProvider')
            self.assertEqual(provider.get(A + 'exported'), 'false')
            self.assertEqual(provider.get(A + 'grantUriPermissions'), 'true')
            meta, = provider.findall('meta-data')
            self.assertEqual(meta.get(A + 'resource'), '@xml/scholarity_update_paths')
            path, = ET.parse(main / 'res/xml/scholarity_update_paths.xml').getroot()
            self.assertEqual((path.tag, path.get('path')), ('cache-path', 'updates/'))


if __name__ == '__main__':
    unittest.main()
