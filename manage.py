#!/usr/bin/env python
"""Keep the original project entry point for local IDE configurations."""
import sys
from pathlib import Path
from runpy import run_path

backend = Path(__file__).resolve().parent / "backend"
sys.path.insert(0, str(backend))
run_path(str(backend / "manage.py"), run_name="__main__")
