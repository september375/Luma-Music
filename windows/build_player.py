"""Build Luma's Windows x64 player and run its offline test before packaging."""
import concurrent.futures
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
WIN = ROOT / "windows"
MPV = ("9f7cb0c52e4e1297aa5ab2e33fe59273b81646a8d93b9361042d8d4c875d3af5",
       "mpv.7z", "https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/mpv-dev-x86_64-20261210-git-afd386480c.7z")
LOADER = ("281fa31b1a023485d4fd04a092a8b5e9ca2f59804df7fcf9f2d4e5aaa5438af0",
          "loader.tar.zst", "https://repo.msys2.org/mingw/mingw64/mingw-w64-x86_64-vulkan-loader-1~1.4.363.0-1-any.pkg.tar.zst")

def run(*args, cwd=None):
    subprocess.run([str(x) for x in args], cwd=cwd, check=True)

def build(temp, out):
    def fetch(entry):
        digest, name, url = entry
        path = temp / name
        path.parent.mkdir(exist_ok=True, parents=True)
        if not path.exists():
            run("curl.exe", "--retry", 3, "--max-time", 240, "-fsSL", url, "-o", path)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError("SHA-256 mismatch for " + name)
    deps = [row.split() for row in (WIN/"deps.lock").read_text().splitlines() if row]
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        list(pool.map(fetch, deps + [MPV, LOADER]))

    out.mkdir(exist_ok=False, parents=True)
    shutil.copytree(temp/"lib", out/"lib")
    shutil.copy2(WIN/"deps.lock", out/"deps.lock")
    # The regular x86-64 build works on CPUs without AVX2. Video stays disabled.
    run("7z","x","-y",temp/"mpv.7z","libmpv-2.dll","-o"+str(out))
    run("7z","x","-y",temp/"loader.tar.zst","-o"+str(temp))
    run("7z","x","-y",temp/"loader.tar","mingw64/bin/vulkan-1.dll",
        "mingw64/share/licenses/vulkan-loader/LICENSE","-o"+str(temp))
    shutil.copy2(temp/"mingw64/bin/vulkan-1.dll",out)
    shutil.copy2(temp/"mingw64/share/licenses/vulkan-loader/LICENSE",out/"Vulkan-loader-LICENSE")
    jdk = Path(os.environ["JAVA_HOME"])/"bin"
    cp = os.pathsep.join(map(str,sorted((out/"lib").glob("*.jar"))))
    run(jdk/"java.exe","-cp",str(temp/"compiler/*")+os.pathsep+cp,
        "org.jetbrains.kotlin.cli.jvm.K2JVMCompiler","-jvm-target",17,"-no-stdlib","-no-reflect",
        "-cp",cp,"-d",out/"classes",ROOT/"android/MusicResolver.kt",WIN/"Player.kt")
    run(jdk/"jlink.exe","--add-modules",
        "java.base,java.logging,java.management,java.naming,java.sql,java.desktop,java.net.http,java.security.jgss,jdk.crypto.ec,jdk.unsupported,jdk.charsets,jdk.crypto.mscapi",
        "--no-header-files","--no-man-pages","--strip-debug","--output",out/"runtime")
    run(out/"runtime/bin/java.exe","-Xms16m","-Xmx128m","-XX:+UseSerialGC",
        "-cp","classes;lib/*","io.shadowshady.lumamusic.PlayerKt","--self-test",cwd=out)

if __name__ == "__main__":
    if sys.platform != "win32":
        raise SystemExit("Run on the Windows runner with JDK 21 and 7-Zip.")
    with tempfile.TemporaryDirectory() as directory:
        build(Path(directory),Path(sys.argv[1]).resolve())
