"""One heavy GPU job at a time: a lock file with the holder's pid. Stale if that process is gone."""
import contextlib, os, time

from .paths import ANALYSIS

LOCK = ANALYSIS / ".gpu.lock"


def _holder():
    try:
        pid = int(LOCK.read_text().split()[0])
        os.kill(pid, 0)
        return pid
    except (FileNotFoundError, ProcessLookupError, ValueError, IndexError):
        return None
    except PermissionError:
        return -1


@contextlib.contextmanager
def gpu(wait=5.0):
    """Hold the lock for a block. Take it per batch, not per run, so the other job gets a turn."""
    LOCK.parent.mkdir(parents=True, exist_ok=True)
    said = False
    while True:
        try:
            fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
            break
        except FileExistsError:
            pid = _holder()
            if pid == os.getpid():
                raise RuntimeError("this process already holds the GPU lock")
            if pid is None:
                # An empty file may be a lock being written this instant, so look twice.
                time.sleep(0.2)
                if _holder() is None:
                    LOCK.unlink(missing_ok=True)
                continue
            if not said:
                print(f"waiting for the GPU (held by {pid})", flush=True)
                said = True
            time.sleep(wait)
    try:
        yield
    finally:
        LOCK.unlink(missing_ok=True)
