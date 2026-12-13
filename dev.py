"""Apply saved migrations and run the local backend."""
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
for command in (["migrate", "--noinput"], ["runserver", "127.0.0.1:8000"]):
    result = subprocess.run([sys.executable, "-B", "manage.py", *command], cwd=root)
    if result.returncode:
        raise SystemExit(result.returncode)
