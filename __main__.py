"""Update only known Luma files in an existing Git checkout. No commit or push."""
import hashlib, subprocess, sys, zipfile
from pathlib import Path

expected = {'.github/workflows/android.yml': ['655b69328c8c4a6f93ead8633a3e2fd98fab9464', '8f47ac025d6174931550c1dddf4bb05ba89f5408'], '.github/workflows/linux.yml': ['20677aa199d70a3cc25a1ab985c08fbb857b5c3b', 'e6288eaabbbc4aba36490efb1129bc3192271bb2'], '.github/workflows/windows.yml': ['1ff6a55103a8636d496b1518b7ee75d46847e459', 'b26b8c47cd644a5308e0b76c24971e0453cea1e2'], 'README.md': ['e22b237b47860b8432ad95477fd5e24c9f89184e', 'eb1402ccc5297bf1f6d42b8369ed6bce8a055f60'], 'docs/RustyPipe-GPL-3.txt': [], 'src-tauri/Cargo.lock': ['1ff083b7a3a136253d75613f4336bae72ada40d4', '9c157c75abe006a46b3d7c7b3d22bb939d4b4d3d'], 'src-tauri/Cargo.toml': ['02a9a5077d66385c8a17a8af1ea4d0e963cd36cb', 'c488adeebe51fbbc297088abb44626141319f77b'], 'src-tauri/src/api.rs': ['46f366e1a35842ef33c0e193ae9dd550e4db064f'], 'src-tauri/src/database.rs': ['7e69e419f08163298e14fae8f025fd95c3aa60ad', 'b37a0e320b78d802d3d6edba629ca33880878a89'], 'src-tauri/src/embed.rs': ['0dcd6b4bc4bc256c77d58fb8ee528bd2efeba526'], 'src-tauri/src/innertube.rs': [], 'src-tauri/src/lib.rs': ['20a0413b33a5b3258f45750102060dcd20301c93', 'cd9b5e48f93ea3b736ff7febce5ba422db7cd275'], 'src-tauri/tauri.conf.json': ['0d0ec657354de319ce2ee880efd29f79a5ea4bff', 'ed7b9b8a822b2ccf0294e76de2c90a5d52010b80'], 'tests/audius.py': ['6ebc55688a8257e8d6c15f81386690359ae3d54a'], 'tests/audius.test.js': ['82ff9a0bf1e57b27b8294e48735d67e076a8f0c7'], 'tests/benchmark.py': ['34d4b08e2972aa742f51c752fc2b8d7e66f33d0e', '50b864bcf8c14edcc6b52723e0e0c77c02f6a233'], 'tests/embed.py': ['c259935eea34def2e7d19b9a409f5af82868d325'], 'tests/innertube.py': [], 'tests/search_ui.py': ['000d76ad4fef7673b4199847cc6284ea78c82d68', 'ef2a9852cc977cace7e220183ea82359de800332'], 'ui/audio.js': ['72d56888085aa5f54e854dd3edfc83a02d95fbe7'], 'ui/audius.js': ['2103b4b1e1fd201b68b2588dd06c2e59e59e3ba1', '5592998c46f441ce7ef91dcc44f6010fc3be0fef'], 'ui/innertube.js': [], 'ui/main.js': ['26da0c97c3a0f37fccf9238ab3ee0b31640bc5e4', 'daf4278b03da747030653a34447335de251b82a7']}

def git(*args):
    return subprocess.check_output(["git", *args],text=True).strip()

def blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()

if not Path("src-tauri/Cargo.toml").is_file() or git("rev-parse","--show-prefix"):
    sys.exit("Run from the Luma-Music repository root in Codespaces.")
changes = {}
unrecognized = []
if git("diff","--cached","--name-only"):
    sys.exit("There are staged files. Save your changes before updating.")
with zipfile.ZipFile(sys.argv[0]) as archive:
    for filename, allowed in expected.items():
        path = Path(filename)
        if path.is_symlink() or not path.resolve().is_relative_to(Path.cwd()):
            sys.exit("Unexpected path " + filename)
        new = archive.read(filename) if filename in archive.namelist() else None
        old = path.read_bytes() if path.exists() else None
        if old == new:
            continue
        if old is not None and blob(old) not in allowed and blob(old.replace(b'\r\n',b'\n')) not in allowed:
            unrecognized.append(filename)
        elif old is None and allowed and git("ls-files","--",filename):
            unrecognized.append(filename)
        else:
            changes[filename] = new
if unrecognized:
    sys.exit("Stopped before writing. These files have other edits " + ", ".join(unrecognized))
if not changes:
    sys.exit("Luma is already updated.")
for name, data in changes.items():
    path = Path(name)
    if data is None:
        path.unlink()
    else:
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
git("add","-A","--",*changes.keys())
print("Updated Luma. Review the staged changes below.")
print(git("diff","--cached","--stat"))
