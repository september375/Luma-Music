"""Check SDK package selection with a local sdkmanager stub. No downloads."""
import os
from pathlib import Path
import subprocess
import tempfile
import yaml

steps = yaml.load(Path('.github/workflows/android.yml').read_text(),
                  Loader=yaml.BaseLoader)['jobs']['build']['steps']
assert not any('setup-android' in step.get('uses', '') for step in steps)
script = next(step['run'] for step in steps if step.get('name') == 'Configure Android SDK and NDK')
with tempfile.TemporaryDirectory() as root:
    sdk = Path(root)

    def executable(rel, body='exit 0'):
        path = sdk / rel
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_text('#!/bin/bash\n' + body)
        path.chmod(0o755)

    executable('cmdline-tools/latest/bin/sdkmanager', r'''
set -eu
printf "%s\n" "$@" >> "$ANDROID_HOME/calls"
for pkg; do
  case "$pkg" in
    platform-tools) mkdir -p "$ANDROID_HOME/platform-tools"
      touch "$ANDROID_HOME/platform-tools/adb"
      chmod +x "$ANDROID_HOME/platform-tools/adb" ;;
    "ndk;27.2.12479018") touch "$ANDROID_HOME/ndk/27.2.12479018/source.properties" ;;
    "platforms;android-37.1"|"platforms;android-37.0")
      dir="$ANDROID_HOME/platforms/${pkg#*;}"
      mkdir -p "$dir"
      echo stub > "$dir/android.jar"
      echo stub > "$dir/core-for-system-modules.jar" ;;
  esac
done
''')
    executable('ndk/27.2.12479018/toolchains/llvm/prebuilt/linux-x86_64/bin/clang')
    executable('build-tools/36.0.0/aapt2')
    executable('platforms/android-36/android.jar')
    executable('build-tools/37.0.0/apksigner')
    executable('bin/curl', 'exit 101')

    def run(legacy="false"):
        env = {**os.environ, 'LUMA_LEGACY': legacy, 'ANDROID_HOME': root, 'GITHUB_ENV': root + '/env',
               'GITHUB_PATH': root + '/paths', 'RUNNER_TEMP': root,
               'PATH': root + '/bin:' + os.environ['PATH']}
        subprocess.run(['bash', '-c', script], env=env, check=True)

    run()
    arg = '--sdk_root=' + root
    assert (sdk/'calls').read_text().splitlines() == [
        arg, 'platform-tools', 'ndk;27.2.12479018', arg, 'platforms;android-37.1']
    (sdk/'calls').unlink()
    run()
    assert not (sdk/'calls').exists()
    assert 'NDK_HOME=' + root + '/ndk/27.2.12479018' in (sdk/'env').read_text()
    run("true")
    assert (sdk/'calls').read_text().splitlines() == [arg, 'platforms;android-37.0']
    print('SDK package selection passed for Glasmio and legacy APKs')
