"""Wire the checked-in updater into a freshly generated Scholarity Android project."""
import argparse
from pathlib import Path
import re
import shutil

HERE = Path(__file__).resolve().parent
MAIN = HERE.parent / 'src-tauri/gen/android/app/src/main'
HOOK = '''
  private val releaseUpdater by lazy { ReleaseUpdater(this) }

  override fun onResume() {
    super.onResume()
    releaseUpdater.onResume()
  }

  override fun onPause() {
    releaseUpdater.onPause()
    super.onPause()
  }
'''
PERMISSION = '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n'
PROVIDER = '''        <provider android:name=".UpdateFileProvider"
            android:authorities="${applicationId}.updates"
            android:exported="false" android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/scholarity_update_paths" />
        </provider>
'''
PATHS = '''<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="updates" path="updates/" />
</paths>
'''


def integrate(main=MAIN, source=HERE / 'ReleaseUpdater.kt'):
    activities = list((main / 'java').rglob('MainActivity.kt'))
    if len(activities) != 1:
        raise ValueError('Expected one generated MainActivity.kt; run tauri android init first')
    activity, = activities
    kotlin = activity.read_text(encoding='utf-8')
    package = re.search(r'^package ([\w.]+)$', kotlin, re.M)
    if not package or package[0] not in source.read_text(encoding='utf-8').splitlines():
        raise ValueError('ReleaseUpdater.kt must declare the generated MainActivity package')
    anchor = 'class MainActivity : TauriActivity() {\n'
    if kotlin.count(anchor) != 1:
        raise ValueError('Unrecognized generated MainActivity; review lifecycle integration')
    if anchor + HOOK not in kotlin:
        if re.search(r'fun\s+(?:onResume|onPause)\s*\(|\breleaseUpdater\b', kotlin):
            raise ValueError('Conflicting lifecycle callbacks in MainActivity')
        kotlin = kotlin.replace(anchor, anchor + HOOK)

    manifest_file = main / 'AndroidManifest.xml'
    manifest = manifest_file.read_text(encoding='utf-8')
    for block, before, conflict in [
        (PERMISSION, '    <application', 'android.permission.REQUEST_INSTALL_PACKAGES'),
        (PROVIDER, '    </application>', '${applicationId}.updates'),
    ]:
        if block not in manifest:
            if manifest.count(before) != 1 or conflict in manifest:
                raise ValueError(f'Unrecognized generated manifest around {conflict}')
            manifest = manifest.replace(before, block + before)

    provider = f'{package[0]}\n\nclass UpdateFileProvider : androidx.core.content.FileProvider()\n'
    for file, text in [(activity, kotlin), (manifest_file, manifest),
                       (activity.with_name('UpdateFileProvider.kt'), provider),
                       (main / 'res/xml/scholarity_update_paths.xml', PATHS)]:
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(text.encode('utf-8'))
    shutil.copyfile(source, activity.with_name('ReleaseUpdater.kt'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    integrate()
