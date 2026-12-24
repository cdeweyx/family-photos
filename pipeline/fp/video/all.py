"""Every video step in order. Safe to run again at any time: finished work is skipped, so this is also how files that
were still in iCloud get added once they've downloaded.

    cd pipeline && .venv/bin/python -m fp.video.all
"""
import subprocess, sys

from fp import paths

from .common import by_id, log, ready

STEPS = [["probe"], ["signatures"], ["blanks"], ["match"], ["repeats"], ["frames"], ["scenes"], ["stamps", "--read"], ["scenes"], ["stamps"],
         ["posters"], ["notes"], ["rollup"], ["speech"], ["rollup"]]


def main():
    waiting = [paths.rel(p) for p in by_id().values() if not ready(p)]
    if waiting:
        log(f"{len(waiting)} files are still in iCloud and will be skipped:", ", ".join(waiting))
    for name, *args in STEPS:
        log("==", name, *args)
        if subprocess.run(["nice", "-n", "10", sys.executable, "-m", f"fp.video.{name}", *args]).returncode:
            sys.exit(f"{name} stopped. Fix it and run this again: it picks up where it left off.")


if __name__ == "__main__":
    main()
