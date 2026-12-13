"""Apply Luma assets to a fresh Tauri Android project."""
from pathlib import Path
import shutil
import xml.etree.ElementTree as ET
base=Path('src-tauri/gen/android/app/src/main')
path=base/'AndroidManifest.xml'
android='{http://schemas.android.com/apk/res/android}'
ET.register_namespace('android',android[1:-1])
tree=ET.parse(path)
root=tree.getroot()
if not any(e.get(android+'name')=='android.permission.INTERNET' for e in root.findall('uses-permission')):
    root.insert(0,ET.Element('uses-permission',{android+'name':'android.permission.INTERNET'}))
root.find('application').set(android+'allowBackup','false')
tree.write(path,encoding='utf-8',xml_declaration=True)
shutil.copytree('src-tauri/icons/android',base/'res',dirs_exist_ok=True)

# Install the read-only Google playlist bridge in the generated activity.
activity, = base.rglob("MainActivity.kt")
source = activity.read_text()
marker = "class MainActivity : TauriActivity() {"
if "private val playlistAccess" not in source:
    if marker not in source:
        raise RuntimeError("Unexpected Tauri activity template")
    source = source.replace(marker, marker + """
  private val playlistAccess = PlaylistAccess(this)
  override fun onWebViewCreate(webView: android.webkit.WebView) {
    super.onWebViewCreate(webView)
    playlistAccess.attach(webView)
  }
""")
    activity.write_text(source)
shutil.copyfile(Path(__file__).with_name('PlaylistAccess.kt'),activity.with_name('PlaylistAccess.kt'))
gradle = base.parents[1] / "build.gradle.kts"
source = gradle.read_text()
if "com.google.android.gms:play-services-auth:" not in source:
    assert "dependencies {" in source
    gradle.write_text(source.replace("dependencies {", 'dependencies {\n    implementation("com.google.android.gms:play-services-auth:21.3.0")', 1))
