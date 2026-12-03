"""Build a reproducible, offline copy of the playable site and its source assets."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
destination = root / "downloads" / "ai-arcade-classroom.zip"
destination.parent.mkdir(exist_ok=True)
files = [*root.glob("*.html"), root / "styles.css", root / "LICENSE", root / "classroom.txt"]
for directory in ("arcade", "assets", "core", "labs", "models", "styles"):
    files.extend(p for p in (root / directory).rglob("*") if p.is_file())

with NamedTemporaryFile(dir=destination.parent, delete=False) as temporary:
    staging = Path(temporary.name)
try:
    with ZipFile(staging, "w") as archive:
        for path in sorted(files):
            info = ZipInfo("AI-Training-Arcade/" + path.relative_to(root).as_posix())
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED)
    staging.chmod(0o644)
    staging.replace(destination)
finally:
    staging.unlink(missing_ok=True)
print(f"{destination.name}: {len(files)} files, {destination.stat().st_size:,} bytes")

