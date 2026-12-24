"""Runs every test_ function in this folder. Usage: python tests/run.py"""
import importlib.util, pathlib, sys, traceback
root = pathlib.Path(__file__).parent
sys.path.insert(0, str(root.parent))
bad = n = 0
for f in sorted(root.glob("test_*.py")):
    spec = importlib.util.spec_from_file_location(f.stem, f)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    for k, fn in list(vars(m).items()):
        if k.startswith("test_"):
            n += 1
            try:
                fn()
            except Exception:
                bad += 1
                print("FAILED", f.stem, k)
                traceback.print_exc()
print(f"{n - bad} of {n} passed")
sys.exit(bool(bad))
