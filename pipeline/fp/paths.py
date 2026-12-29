"""Where things live, and how ids are made. Originals are only ever opened for reading."""
import hashlib, json, os, subprocess, unicodedata
from pathlib import Path


def _main_checkout() -> Path:
    here = Path(__file__).resolve().parents[2]
    try:
        out = subprocess.run(["git", "-C", str(here), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                             capture_output=True, text=True, check=True).stdout.strip()
        return Path(out).parent
    except Exception:
        return here


def _originals(checkout: Path) -> Path:
    source = os.environ.get("FAMILY_ORIGINALS")
    if source is None:
        try:
            owner = json.loads((checkout / ".env.owner.json").read_text())
        except FileNotFoundError:
            owner = {}
        except (OSError, ValueError):
            raise ValueError("Can't read the main checkout's .env.owner.json. Check its permissions and JSON.") from None
        if not isinstance(owner, dict):
            raise ValueError("Expected an object in .env.owner.json.")
        source = owner.get("originals", "~/Pictures/Family Photos/Originals")
    if not isinstance(source, str) or not source.strip():
        raise ValueError("Set FAMILY_ORIGINALS to the source folder.")
    return Path(source).expanduser()


_CHECKOUT = _main_checkout()
ORIGINALS = _originals(_CHECKOUT)
LIBRARY = Path(os.environ.get("FAMILY_LIBRARY") or _CHECKOUT / "library").expanduser()
ANALYSIS = LIBRARY / "analysis"
MEDIA = LIBRARY / "media"


def rel(path) -> str:
    return unicodedata.normalize("NFC", Path(path).relative_to(ORIGINALS).as_posix())


def item_id(kind: str, relpath: str) -> str:
    return kind + hashlib.sha1(unicodedata.normalize("NFC", relpath).encode()).hexdigest()[:10]


def scene_id(video_id: str, start: float) -> str:
    return f"{video_id}-{int(start):05d}"


def photos():
    return sorted(p for p in ORIGINALS.rglob("*") if p.suffix.lower() in (".jpg", ".jpeg") and p.is_file())


def videos():
    return sorted(p for p in ORIGINALS.rglob("*.mp4") if p.is_file())


def on_disk(path) -> bool:
    return os.stat(path).st_blocks > 0


def write_json(path: Path, data, **kw):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, **kw))
    tmp.replace(path)


def read_json(path: Path, default=None):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default
