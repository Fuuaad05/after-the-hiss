"""Production serving: one FastAPI origin for the built frontend and /api. Needs `npm.cmd run build` first."""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import STATIC_DIR, app

pytestmark = pytest.mark.skipif(not (STATIC_DIR / "index.html").is_file(), reason="frontend not built")
client = TestClient(app)


def test_index_and_api_share_one_origin():
    page = client.get("/")
    assert page.status_code == 200 and page.headers["content-type"].startswith("text/html")
    assert "After the Hiss" in page.text and page.headers["cache-control"] == "no-cache"
    assert client.get("/api/limits").json()["maxDurationSeconds"] == 90
    assert client.get("/health").json() == {"status": "ok"}


def test_assets_fonts_and_demo_have_correct_types():
    assets = sorted(p.name for p in (STATIC_DIR / "assets").iterdir())
    js = next(n for n in assets if n.endswith(".js"))
    woff2 = next(n for n in assets if n.endswith(".woff2"))
    r = client.get(f"/assets/{js}")
    assert r.headers["content-type"].startswith("text/javascript")
    assert r.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert client.get(f"/assets/{woff2}").headers["content-type"] == "font/woff2"
    assert client.get("/favicon.svg").headers["content-type"].startswith("image/svg+xml")
    demo = client.get("/demo/demo-tape.wav")
    assert demo.status_code == 200 and demo.headers["content-type"] == "audio/wav" and demo.content[:4] == b"RIFF"
    assert r.headers["x-content-type-options"] == "nosniff"


def test_unknown_paths_are_404_not_index():
    assert client.get("/nope.js").status_code == 404
    assert client.get("/api/nope").status_code == 404
