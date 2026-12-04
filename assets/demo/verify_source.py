"""Check the bundled speech against the official LibriSpeech dev-clean archive.

Streams https://www.openslr.org/resources/12/dev-clean.tar.gz (about 322 MB), stops as
soon as it reaches utterance 1272-128104-0000, decodes the FLAC, and compares the
samples with assets/demo/source_1272-128104-0000.flac. TLS verification stays on.

    backend\\.venv\\Scripts\\python.exe assets\\demo\\verify_source.py
"""
from __future__ import annotations

import hashlib
import io
import sys
import tarfile
from pathlib import Path

import ssl

import httpx
import numpy as np
import soundfile as sf

try:  # use the operating system trust store (verification stays on); needs `pip install truststore`
    import truststore

    VERIFY: ssl.SSLContext | bool = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
except ImportError:
    VERIFY = True

URL = "https://www.openslr.org/resources/12/dev-clean.tar.gz"
MEMBER = "LibriSpeech/dev-clean/1272/128104/1272-128104-0000.flac"
LOCAL = Path(__file__).resolve().parent / "source_1272-128104-0000.flac"


class StreamReader(io.RawIOBase):
    def __init__(self, response: httpx.Response) -> None:
        self.it = response.iter_raw(1 << 20)
        self.buf = b""
        self.total = 0

    def readable(self) -> bool:
        return True

    def readinto(self, b) -> int:  # noqa: ANN001
        if not self.buf:
            try:
                self.buf = next(self.it)
            except StopIteration:
                return 0
            self.total += len(self.buf)
        n = min(len(b), len(self.buf))
        b[:n] = self.buf[:n]
        self.buf = self.buf[n:]
        return n


def main() -> int:
    with httpx.stream("GET", URL, timeout=60, follow_redirects=True, verify=VERIFY) as r:
        r.raise_for_status()
        reader = StreamReader(r)
        with tarfile.open(fileobj=io.BufferedReader(reader), mode="r|gz") as tar:
            for m in tar:
                if m.name == MEMBER:
                    flac = tar.extractfile(m).read()
                    break
            else:
                print("member not found in archive", file=sys.stderr)
                return 2
        print(f"found {MEMBER} after streaming {reader.total / 1e6:.1f} MB")
    official, sr_o = sf.read(io.BytesIO(flac), dtype="int16")
    local, sr_l = sf.read(LOCAL, dtype="int16")
    print(f"official flac sha256 {hashlib.sha256(flac).hexdigest()}")
    print(f"official: {sr_o} Hz, {len(official)} frames; local: {sr_l} Hz, {len(local)} frames")
    same = sr_o == sr_l and official.shape == local.shape and bool(np.array_equal(official, local))
    print("decoded samples identical:", same)
    return 0 if same else 1


if __name__ == "__main__":
    raise SystemExit(main())
