"""Entry point (kept at this path so Render's `python backend/server.py` keeps working)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from asia_center.app import main  # noqa: E402

if __name__ == "__main__":
    main()
