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
