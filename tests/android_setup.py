"""Check SDK shell logic against temporary installed/missing package fixtures."""
import os,subprocess,tempfile,yaml
from pathlib import Path
steps=yaml.load(Path('.github/workflows/android.yml').read_text(),Loader=yaml.BaseLoader)['jobs']['build']['steps']
assert not any('setup-android' in s.get('uses','') for s in steps)
script=next(s['run'] for s in steps if s.get('name')=='Configure Android SDK and NDK')
with tempfile.TemporaryDirectory() as root:
    sdk=Path(root)
    def executable(rel,body='exit 0'):
        path=sdk/rel
        path.parent.mkdir(exist_ok=True,parents=True)
        path.write_text('#!/bin/bash\n'+body)
        path.chmod(0o755)
    executable('cmdline-tools/latest/bin/sdkmanager','printf "%s\\n" "$@" >> "$ANDROID_HOME/calls"')
    executable('ndk/27.2.12479018/toolchains/llvm/prebuilt/linux-x86_64/bin/clang')
    executable('build-tools/37.0.0/apksigner')
    def run():
        subprocess.run(['bash','-c',script],env={**os.environ,'ANDROID_HOME':root,'GITHUB_ENV':root+'/env','GITHUB_PATH':root+'/paths'},check=True)
    run()
    assert (sdk/'calls').read_text().splitlines()[1:]==['platform-tools','platforms;android-37','ndk;27.2.12479018']
    (sdk/'calls').unlink()
    for rel in ['platform-tools/adb','platforms/android-37/android.jar','ndk/27.2.12479018/source.properties']:
        executable(rel)
    run()
    assert not (sdk/'calls').exists()
    assert 'NDK_HOME='+root+'/ndk/27.2.12479018' in (sdk/'env').read_text()
    print('SDK package selection passed')
