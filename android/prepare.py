"""Apply Luma assets to a fresh Tauri Android project."""
from pathlib import Path
import os
import shutil

# The regular APK uses native Glasmio surfaces and controls. The compatibility APK has no
# dependency on API 31 classes and retains the original minimum SDK.
glasmio = os.environ.get("LUMA_LEGACY", "false").lower() != "true"
kotlin = "2.4.21" if glasmio else "2.4.10"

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

# Android streaming uses Media3 and InnerTubeX. Keep generated files reproducible.
import re
app = base.parents[1]
build = app.parent / "build.gradle.kts"
root_source = build.read_text()
# Tauri's buildSrc also loads AGP, which brings its own Kotlin plugin into
# the parent classloader. A root classpath override alone cannot replace it.
kgp = f"org.jetbrains.kotlin:kotlin-gradle-plugin:{kotlin}"
root_source, count = re.subn(r'org.jetbrains.kotlin:kotlin-gradle-plugin:[0-9.]+',
                             kgp, root_source)
if not count:
    raise RuntimeError("Missing Tauri Kotlin plugin declaration")
plugin_build = app.parent / "buildSrc" / "build.gradle.kts"
plugin_source = plugin_build.read_text()
# Only change the exported runtime. Gradle compiles the Rust plugin using
# its own embedded kotlin-dsl compiler.
pin = f'runtimeOnly("{kgp}")'
if pin not in plugin_source:
    anchor = 'implementation("com.android.tools.build:gradle:'
    if plugin_source.count(anchor) != 1:
        raise RuntimeError("Unexpected Tauri buildSrc Android dependency")
    plugin_source = plugin_source.replace(anchor, pin + "\n    " + anchor, 1)
def kotlin_mirror(script):
    # The two ABI jobs can hit Maven Central's shared runner rate limit.
    # Restrict the mirror to Kotlin and retain Central for missing artifacts.
    url = "https://maven-central.storage-download.googleapis.com/maven2/"
    if url in script:
        return script
    def insert(match):
        indent = match.group(1)
        return (indent + 'maven("' + url + '") {\n'
                + indent + '    content { includeGroup("org.jetbrains.kotlin") }\n'
                + indent + '}\n' + match.group(0))
    result, count = re.subn(r'(?m)^([ \t]*)mavenCentral\(\)', insert, script)
    if not count:
        raise RuntimeError("Missing Maven Central repository in Android template")
    return result

plugin_build.write_text(kotlin_mirror(plugin_source))
root_source = kotlin_mirror(root_source)
print("Android project and buildSrc runtime configured for", kgp)
if 'https://jitpack.io' not in root_source:
    anchor = 'allprojects {\n    repositories {'
    if anchor not in root_source:
        raise RuntimeError("Cannot find Android dependency repositories")
    root_source = root_source.replace(anchor, anchor + '''
        maven("https://jitpack.io") {
            content { includeGroup("com.github.MetrolistGroup.innertubex") }
        }''', 1)
build.write_text(root_source)
source = gradle.read_text()
source = source.replace("JavaVersion.VERSION_1_8", "JavaVersion.VERSION_17")
source = source.replace("JvmTarget.JVM_1_8", "JvmTarget.JVM_17")
if 'innertubex-android:' not in source:
    source = source.replace("dependencies {", '''dependencies {
    implementation("com.github.MetrolistGroup.innertubex:innertubex-android:v0.7.0")
    implementation("io.ktor:ktor-client-okhttp:3.5.2")
    implementation("io.ktor:ktor-client-content-negotiation:3.5.2")
    implementation("io.ktor:ktor-serialization-kotlinx-json:3.5.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.11.0")
    implementation("androidx.media3:media3-exoplayer:1.11.0")
    implementation("androidx.media3:media3-datasource-okhttp:1.11.0")
    implementation("com.squareup.okhttp3:okhttp:5.3.2")
    implementation("org.jspecify:jspecify:1.0.0")''', 1)
    source = source.replace("android {", '''android {
    packaging.resources.excludes.addAll(listOf("META-INF/INDEX.LIST", "META-INF/io.netty.versions.properties", "META-INF/versions/9/OSGI-INF/MANIFEST.MF"))''', 1)
gradle.write_text(source)
for filename in ("AndroidMusic.kt", "MusicResolver.kt"):
    shutil.copyfile(Path(__file__).with_name(filename), activity.with_name(filename))
source = activity.read_text()
if "private val audioEngine" not in source:
    source = source.replace(marker, marker + """
  private val audioEngine = AndroidMusic(this)
  override fun onDestroy() {
    audioEngine.destroy()
    super.onDestroy()
  }
""", 1).replace("playlistAccess.attach(webView)", "playlistAccess.attach(webView)\n    audioEngine.attach(webView)", 1)
    if "audioEngine.attach(webView)" not in source:
        raise RuntimeError("Missing Android audio attachment")
    activity.write_text(source)

# Register the Android photo picker before the activity starts.
shutil.copyfile(Path(__file__).with_name("Gallery.kt"), activity.with_name("Gallery.kt"))
source = activity.read_text()
if "private val galleryBridge" not in source:
    source = source.replace(marker, marker + "\n  private val galleryBridge = Gallery(this)", 1)
    source = source.replace("audioEngine.attach(webView)", "audioEngine.attach(webView)\n    galleryBridge.attach(webView)", 1)
    if "galleryBridge.attach(webView)" not in source:
        raise RuntimeError("Missing Android gallery attachment")
    activity.write_text(source)


# The service and player run in the same process. Only the app may start it.
shutil.copyfile(Path(__file__).with_name("PlaybackService.kt"), activity.with_name("PlaybackService.kt"))
tree = ET.parse(path)
root = tree.getroot()
for permission in ("FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MEDIA_PLAYBACK", "WAKE_LOCK"):
    name = "android.permission." + permission
    if not any(e.get(android+"name") == name for e in root.findall("uses-permission")):
        root.insert(0, ET.Element("uses-permission", {android+"name": name}))
application = root.find("application")
if not any(e.get(android+"name") == ".PlaybackService" for e in application.findall("service")):
    ET.SubElement(application, "service", {
        android+"name": ".PlaybackService", android+"exported": "false",
        android+"foregroundServiceType": "mediaPlayback"})
tree.write(path, encoding="utf-8", xml_declaration=True)

shutil.copyfile(Path(__file__).with_name("CompanionControls.kt"), activity.with_name("CompanionControls.kt"))
for folder in ("layout","xml"):
    (base/"res"/folder).mkdir(parents=True,exist_ok=True)
(base/"res/layout/luma_widget.xml").write_text("""<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="match_parent" android:layout_height="match_parent" android:orientation="vertical" android:gravity="center" android:background="#ED181521" android:padding="8dp">
<TextView android:id="@+id/luma_title" android:layout_width="match_parent" android:layout_height="wrap_content" android:gravity="center" android:maxLines="1" android:ellipsize="end" android:textColor="#FFFFA3B8" android:textSize="16sp"/>
<LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:gravity="center">""" + "".join(f'<Button android:id="@+id/luma_{key}" android:layout_width="0dp" android:layout_weight="1" android:layout_height="48dp" android:text="{title}"/>' for key,title in (("prev","Prev"),("toggle","Play"),("next","Next"))) + "</LinearLayout></LinearLayout>")
(base/"res/xml/luma_widget_info.xml").write_text('<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android" android:minWidth="220dp" android:minHeight="80dp" android:updatePeriodMillis="0" android:initialLayout="@layout/luma_widget" android:resizeMode="horizontal|vertical" android:widgetCategory="home_screen"/>')
if not any(e.get(android+"name")==".LumaWidget" for e in application.findall("receiver")):
    receiver=ET.SubElement(application,"receiver",{android+"name":".LumaWidget",android+"exported":"false"})
    ET.SubElement(ET.SubElement(receiver,"intent-filter"),"action",{android+"name":"android.appwidget.action.APPWIDGET_UPDATE"})
    ET.SubElement(receiver,"meta-data",{android+"name":"android.appwidget.provider",android+"resource":"@xml/luma_widget_info"})
tree.write(path, encoding="utf-8", xml_declaration=True)
(base/"res/xml/luma_automotive.xml").write_text('<automotiveApp><uses name="media"/></automotiveApp>')
if not any(e.get(android+"name")==".LumaCarBrowser" for e in application.findall("service")):
    car=ET.SubElement(application,"service",{android+"name":".LumaCarBrowser",android+"exported":"true"})
    ET.SubElement(ET.SubElement(car,"intent-filter"),"action",{android+"name":"android.media.browse.MediaBrowserService"})
    ET.SubElement(application,"meta-data",{android+"name":"com.google.android.gms.car.application",android+"resource":"@xml/luma_automotive"})
tree.write(path, encoding="utf-8", xml_declaration=True)

# Only modify the generated Android host. Keep the web navigation available
# until native layout succeeds. A fresh android init precedes either build.
if glasmio:
    for name in ("GlasmioDock.kt", "GlasmioScene.kt"):
        shutil.copyfile(Path(__file__).with_name(name), activity.with_name(name))
    src = activity.read_text()
    if "private val glassDock" not in src:
        src = src.replace(marker, marker + "\n  private val glassDock = GlasmioDock(this)", 1)
        src = src.replace("galleryBridge.attach(webView)", "galleryBridge.attach(webView)\n    glassDock.attach(webView)", 1)
        src = src.replace("audioEngine.destroy()", "glassDock.destroy()\n    audioEngine.destroy()", 1)
        if "glassDock.attach(webView)" not in src or "glassDock.destroy()" not in src:
            raise RuntimeError("Android host lifecycle has changed")
        activity.write_text(src)
    compose = f'org.jetbrains.kotlin:compose-compiler-gradle-plugin:{kotlin}'
    project = build.read_text()
    if compose not in project:
        anchor = f'classpath("{kgp}")'
        if anchor not in project:
            raise RuntimeError("No Kotlin classpath for Compose")
        build.write_text(project.replace(anchor, anchor + f'\n        classpath("{compose}")', 1))
    src = gradle.read_text()
    if "glasmio-ui:" not in src:
        for anchor, replacement in (
            ('id("org.jetbrains.kotlin.android")', 'id("org.jetbrains.kotlin.android")\n    id("org.jetbrains.kotlin.plugin.compose")'),
            ("compileSdk = 37", "compileSdk { version = release(37) { minorApiLevel = 1 } }"),
            ("minSdk = 26", "minSdk = 31"),
            ("buildFeatures {", "buildFeatures {\n        compose = true"),
            ("dependencies {", 'dependencies {\n    implementation("io.github.neoruaa.glasmio:glasmio-ui:0.1.7")'),
        ):
            if src.count(anchor) != 1:
                raise RuntimeError("Unexpected Android template at " + anchor)
            src = src.replace(anchor, replacement, 1)
        gradle.write_text(src)
    # The 0.1.7 icon AAR stores its public catalogue in 73 numbered files.
    # Only these five glyphs and the two catalogue tables are read by this dock.
    # Keep the native libraries page-aligned and compress only the bytecode.
    src = gradle.read_text()
    if "val lumaSymbolFiles" not in src:
        anchor = '    buildFeatures {'
        if src.count(anchor) != 1:
            raise RuntimeError("Cannot locate Android build features")
        gradle.write_text(src.replace(anchor, """    // Glasmio 0.1.7, verified against assets/glasmio/sfcompose/index.sfc
    val lumaSymbolFiles = setOf(30, 33, 39, 41, 48, 72)
    androidResources.ignoreAssetsPatterns.addAll(
        (0..72).filterNot { it in lumaSymbolFiles }.map { "$it.sfc" }
    )
    packaging.dex.useLegacyPackaging = true
""" + anchor, 1))
elif "glasmio-ui:" in gradle.read_text():
    raise RuntimeError("Please generate a fresh Android project before changing the APK variant")

# An optional, independently installable debug build. The generated Kotlin and
# JNI namespace must stay the same. Normal Android builds keep the original ID.
if glasmio and os.environ.get("LUMA_PREVIEW", "").lower() == "true":
    # Tauri rewrites the debug application ID when its CLI runs. Pass this file
    # to android build with --config so the package suffix survives generation.
    Path("src-tauri/gen/android/luma-preview.json").write_text(
        '{"bundle":{"android":{"debugApplicationIdSuffix":".glasspreview"}}}\n'
    )
    debug = base.parent / "debug/res/values"
    debug.mkdir(parents=True, exist_ok=True)
    (debug / "luma_preview.xml").write_text(
        '<resources>\n'
        '    <string name="app_name">Luma Glass</string>\n'
        '    <string name="main_activity_title">Luma Glass</string>\n'
        '</resources>\n'
    )
