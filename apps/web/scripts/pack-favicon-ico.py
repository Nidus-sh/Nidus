"""Packs favicon-16/32/48.png (written by render-brand-images.swift) into favicon.ico.

  python3 apps/web/scripts/pack-favicon-ico.py apps/web/public

PNG-compressed ICO entries, which every browser reads. Standard library only.
"""

import struct
import sys
from pathlib import Path

SIZES = (16, 32, 48)


def main(directory: Path) -> None:
    images = [(size, (directory / f"favicon-{size}.png").read_bytes()) for size in SIZES]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = len(header) + 16 * len(images)
    entries = b""
    for size, data in images:
        # Width and height are one byte each, so 256 would be written as 0. These sizes never hit that.
        entries += struct.pack("<BBBBHHII", size, size, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    (directory / "favicon.ico").write_bytes(header + entries + b"".join(data for _, data in images))
    print(f"wrote {directory / 'favicon.ico'}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
