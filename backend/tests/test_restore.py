"""Focused tests for POST /api/restore.

Quantitative figures printed here (run with `pytest -s`) apply only to the
fixtures named in each test. They are not claims about listening quality.
"""
from __future__ import annotations

import io
import json
import re
import tempfile
import threading
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from app import limits
from app import main as app_main
from app import restore as restore_module
from app.main import app
from app.restore import RestoreResult

REPO = Path(__file__).resolve().parents[2]
DEMO_WAV = REPO / "frontend" / "public" / "demo" / "demo-tape.wav"
DEMO_JSON = REPO / "frontend" / "public" / "demo" / "demo-tape.json"
DEMO_CLEAN = REPO / "assets" / "demo" / "demo-tape-clean-reference.wav"

client = TestClient(app)


# ---------- helpers ----------
def wav_bytes(data: np.ndarray, sr: int, subtype: str = "PCM_16", fmt: str = "WAV") -> bytes:
    buf = io.BytesIO()
    sf.write(buf, data, sr, subtype=subtype, format=fmt)
    return buf.getvalue()


def post(body: bytes | None, start=0.1, end=0.9, reduction=60, name="t.wav", extra=None):
    data = {"noise_start": str(start), "noise_end": str(end), "reduction": str(reduction)}
    if extra is not None:
        data = extra
    files = {"file": (name, body, "audio/wav")} if body is not None else None
    return client.post("/api/restore", data=data, files=files)


def decode(resp) -> tuple[np.ndarray, int, str]:
    info = sf.info(io.BytesIO(resp.content))
    data, sr = sf.read(io.BytesIO(resp.content), dtype="float64", always_2d=True)
    return data, sr, info.subtype


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x))))


def hiss_fixture(seconds=4.0, sr=16000, seed=7, hiss=0.02):
    """Band-limited noise bursts (200-3500 Hz) after a 1 s noise-only lead-in, plus seeded hiss.

    Dense spectrum, so the spectral gate treats it like broadband content. A sparse
    tonal fixture is attenuated heavily by noisereduce's mask smoothing (a pure 1 kHz
    sine falls to ~0.17 gain at Reduction 100), which is a property of the method.
    """
    n = int(seconds * sr)
    t = np.arange(n) / sr
    rng = np.random.default_rng(seed)
    spec = np.fft.rfft(rng.normal(0, 1, n))
    freqs = np.fft.rfftfreq(n, 1 / sr)
    spec[(freqs < 200) | (freqs > 3500)] = 0
    band = np.fft.irfft(spec, n)
    envelope = np.where((t > 1.0) & (t < seconds - 0.5), np.sin(np.pi * 4 * (t - 1.0)) ** 2, 0.0)
    clean = band * envelope
    clean = clean / rms(clean[envelope > 0]) * 0.04
    noise = np.random.default_rng(seed + 1).normal(0, hiss, n)
    return clean.astype(np.float32), (clean + noise).astype(np.float32), sr

# ---------- invalid files ----------
def _three_channels():
    return wav_bytes(np.full((8000, 3), 0.01, dtype=np.float32), 8000)


def _nan_samples():
    x = np.random.default_rng(1).normal(0, 0.05, 16000).astype(np.float32)
    x[5000] = np.nan
    return wav_bytes(x, 16000, "FLOAT")


def _good_wav():
    return wav_bytes(np.random.default_rng(2).normal(0, 0.05, 32000).astype(np.float32), 16000)


def _header_cut():
    return _good_wav()[:30]  # ends inside the fmt chunk


@pytest.mark.parametrize(
    "label,body,status,code",
    [
        ("text file", b"this is not audio", 415, "invalid_audio"),
        ("empty file", b"", 415, "invalid_audio"),
        ("header cut short", _header_cut(), 415, "invalid_audio"),
        ("flac, not wav", wav_bytes(np.full(16000, 0.01, np.float32), 16000, "PCM_16", "FLAC"), 415, "unsupported_format"),
        ("three channels", _three_channels(), 422, "unsupported_channels"),
        ("4 kHz", wav_bytes(np.full(8000, 0.01, np.float32), 4000), 422, "unsupported_sample_rate"),
        ("96 kHz", wav_bytes(np.full(96000, 0.01, np.float32), 96000), 422, "unsupported_sample_rate"),
        ("91 s long", wav_bytes(np.full(91 * 8000, 0.01, np.float32), 8000), 422, "too_long"),
        ("NaN sample", _nan_samples(), 422, "non_finite_samples"),
    ],
)
def test_invalid_files_are_rejected_with_a_specific_error(label, body, status, code):
    r = post(body, 0.1, 0.9, 60)
    assert r.status_code == status, label
    assert r.json()["code"] == code, label
    assert r.json()["message"]


@pytest.mark.parametrize(
    "start,end,reduction,code",
    [
        (0.9, 0.1, 60, "invalid_noise_interval"),  # start after end
        (-0.1, 0.5, 60, "invalid_noise_interval"),
        (0.0, 5.0, 60, "invalid_noise_interval"),  # past the end of a 2 s clip
        (0.5, 0.6, 60, "noise_interval_too_short"),
        ("nan", 1.0, 60, "invalid_setting"),
        (0.1, "inf", 60, "invalid_setting"),
        (0.1, 0.9, "abc", "invalid_setting"),
        (0.1, 0.9, -1, "invalid_reduction"),
        (0.1, 0.9, 100.5, "invalid_reduction"),
        (0.1, 0.9, "nan", "invalid_setting"),
    ],
)
def test_invalid_settings_are_rejected(start, end, reduction, code):
    _, noisy, sr = hiss_fixture(seconds=2.0)
    r = post(wav_bytes(noisy, sr), start, end, reduction)
    assert r.status_code == 422
    assert r.json()["code"] == code


def test_wav_with_cut_off_data_is_processed_for_the_frames_actually_present():
    good = _good_wav()
    r = post(good[: len(good) // 2], 0.1, 0.9, 50)
    assert r.status_code == 200
    out, _, _ = decode(r)
    assert out.shape[0] == int(r.headers["x-frames"]) < 32000


def test_missing_parts_are_rejected():
    _, noisy, sr = hiss_fixture(seconds=2.0)
    assert post(None).status_code == 400
    assert post(wav_bytes(noisy, sr), extra={"noise_start": "0.1", "noise_end": "0.9"}).json()["code"] == "missing_setting"


def test_oversize_upload_is_refused_both_with_and_without_content_length():
    big = b"\0" * (limits.MAX_UPLOAD_BYTES + 1024 * 1024)
    declared = post(big)
    assert declared.status_code == 413 and declared.json()["code"] == "file_too_large"

    boundary = "xBOUNDARYx"
    head = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"big.wav\"\r\n"
        "Content-Type: audio/wav\r\n\r\n"
    ).encode()
    tail = f"\r\n--{boundary}--\r\n".encode()

    def chunks():  # no Content-Length: exercises the streaming byte cap
        yield head
        for i in range(0, len(big), 256 * 1024):
            yield big[i : i + 256 * 1024]
        yield tail

    streamed = client.post(
        "/api/restore", content=chunks(), headers={"content-type": f"multipart/form-data; boundary={boundary}"}
    )
    assert streamed.status_code == 413 and streamed.json()["code"] == "file_too_large"


# ---------- silence ----------
def test_silence_gives_a_clear_error_not_nan():
    assert post(wav_bytes(np.zeros(32000, np.float32), 16000), 0.1, 0.9).json()["code"] == "silent_noise_profile"
    # Noise elsewhere in the file, but the chosen interval is digital silence.
    x = np.zeros(32000, np.float32)
    x[16000:] = np.random.default_rng(3).normal(0, 0.05, 16000)
    r = post(wav_bytes(x, 16000), 0.1, 0.9)
    assert r.status_code == 422 and r.json()["code"] == "silent_noise_profile"


# ---------- format preservation ----------
@pytest.mark.parametrize(
    "channels,sr,subtype",
    [(1, 8000, "PCM_16"), (2, 44100, "PCM_24"), (2, 48000, "FLOAT"), (1, 16000, "PCM_32"), (1, 22050, "PCM_U8")],
)
def test_rate_channels_frames_and_subtype_are_preserved(channels, sr, subtype):
    n = int(sr * 2.0)
    t = np.arange(n) / sr
    rng = np.random.default_rng(11)
    left = 0.2 * np.sin(2 * np.pi * 300 * t) * (t > 1.0)
    right = 0.2 * np.sin(2 * np.pi * 600 * t) * (t > 1.0)
    cols = [left + rng.normal(0, 0.01, n)] + ([right + rng.normal(0, 0.01, n)] if channels == 2 else [])
    src = np.stack(cols, axis=1).astype(np.float32)
    r = post(wav_bytes(src, sr, subtype), 0.1, 0.9, 70)
    assert r.status_code == 200
    out, out_sr, out_subtype = decode(r)
    assert (out_sr, out.shape, out_subtype) == (sr, (n, channels), subtype)
    assert np.isfinite(out).all() and np.abs(out).max() <= 1.0
    assert (r.headers["x-sample-rate"], r.headers["x-channels"], r.headers["x-frames"]) == (str(sr), str(channels), str(n))
    if channels == 2:  # channel orientation is kept
        src_back, _ = sf.read(io.BytesIO(wav_bytes(src, sr, subtype)), dtype="float64", always_2d=True)
        same = np.corrcoef(out[:, 0], src_back[:, 0])[0, 1]
        swapped = np.corrcoef(out[:, 0], src_back[:, 1])[0, 1]
        assert same > 0.9 > abs(swapped)


# ---------- deterministic reduction fixture ----------
def test_stationary_hiss_is_reduced_on_the_known_fixture(capsys):
    clean, noisy, sr = hiss_fixture()
    body = wav_bytes(noisy, sr, "FLOAT")
    results = {}
    for reduction in (20, 50, 90):
        r = post(body, 0.1, 0.9, reduction)
        assert r.status_code == 200
        out, _, _ = decode(r)
        results[reduction] = (rms(out[: sr, 0]), rms(out[:, 0] - clean))  # lead-in rms, error vs clean
    lead_in_noisy, err_noisy = rms(noisy[:sr]), rms(noisy - clean)
    with capsys.disabled():
        print(f"\n[fixture] lead-in rms noisy={lead_in_noisy:.4f}; error vs clean noisy={err_noisy:.4f}")
        for k, (lead, err) in results.items():
            print(f"[fixture] reduction {k}: lead-in rms={lead:.4f}, error vs clean={err:.4f}")
    leads = [results[k][0] for k in (20, 50, 90)]
    assert leads[0] > leads[1] > leads[2]  # stronger setting leaves less lead-in noise
    assert results[90][1] < err_noisy  # on this fixture, output is closer to the clean reference than the noisy input is


# ---------- bundled speech demo ----------
def test_bundled_demo_speech_goes_through_the_endpoint(capsys):
    meta = json.loads(DEMO_JSON.read_text())
    noisy_in = DEMO_WAV.read_bytes()
    src, src_sr = sf.read(DEMO_WAV, dtype="float64", always_2d=True)
    interval = meta["suggestedNoiseInterval"]
    lead_end = int(1.5 * src_sr)
    clean = sf.read(DEMO_CLEAN, dtype="float64", always_2d=True)[0] if DEMO_CLEAN.exists() else None
    lead_rms = {}
    for reduction in (30, 60, 90):
        r = post(noisy_in, interval["start"], interval["end"], reduction, name="demo-tape.wav")
        assert r.status_code == 200
        out, sr, subtype = decode(r)
        assert (sr, out.shape, subtype) == (src_sr, src.shape, "PCM_16")
        assert np.isfinite(out).all() and np.abs(out).max() <= 1.0
        lead_rms[reduction] = rms(out[:lead_end])
        line = f"[demo] reduction {reduction}: lead-in rms {rms(src[:lead_end]):.5f} -> {lead_rms[reduction]:.5f}"
        if clean is not None:
            line += f"; error vs clean {rms(src - clean):.5f} -> {rms(out - clean):.5f}"
        with capsys.disabled():
            print("\n" + line)
    assert lead_rms[30] > lead_rms[60] > lead_rms[90]


# ---------- bounded work, cleanup, names ----------
def test_busy_server_returns_429_instead_of_queueing(monkeypatch):
    monkeypatch.setattr(limits, "MAX_CONCURRENT", 1)
    entered, release = threading.Event(), threading.Event()
    stub = RestoreResult(wav=wav_bytes(np.zeros(100, np.float32), 8000), sample_rate=8000, channels=1, frames=100, subtype="PCM_16")

    def slow(*_args):
        entered.set()
        assert release.wait(10)
        return stub

    monkeypatch.setattr(app_main, "restore_wav", slow)
    first: dict = {}
    t = threading.Thread(target=lambda: first.update(r=post(b"x")))
    t.start()
    assert entered.wait(10)
    second = post(b"x")
    release.set()
    t.join(10)
    assert second.status_code == 429 and second.json()["code"] == "busy"
    assert first["r"].status_code == 200
    assert post(b"x").status_code == 200  # slot was released


def _temp_names():
    return {p.name for p in Path(tempfile.gettempdir()).iterdir() if p.name.startswith("tmp")}


def test_no_temp_files_left_after_success_or_failure():
    # 1.4 MB at 8 kHz is under the limits but over Starlette's 1 MiB in-memory spool, so it is spooled to disk.
    x = np.random.default_rng(5).normal(0, 0.02, 90 * 8000).astype(np.float32)
    big = wav_bytes(x, 8000, "PCM_16")
    assert len(big) > 1024 * 1024
    before = _temp_names()
    assert post(big, 0.1, 1.5, 50).status_code == 200
    assert post(big, 5.0, 4.0, 50).status_code == 422  # failure after the upload was spooled
    assert _temp_names() - before == set()


def test_output_filename_is_safe():
    _, noisy, sr = hiss_fixture(seconds=2.0)
    body = wav_bytes(noisy, sr)
    disposition = post(body, name='../../we ird;name".wav').headers["content-disposition"]
    assert re.fullmatch(r'attachment; filename="[A-Za-z0-9_-]+-restored\.wav"', disposition), disposition
    assert ".." not in disposition and "/" not in disposition
    assert post(body, name="___.wav").headers["content-disposition"] == 'attachment; filename="recording-restored.wav"'

# ---------- Reduction 0 is a true bypass ----------
_NATIVE = {"PCM_U8": "int16", "PCM_16": "int16", "PCM_24": "int32", "PCM_32": "int32", "FLOAT": "float32", "DOUBLE": "float64"}


@pytest.mark.parametrize("subtype", list(_NATIVE))
@pytest.mark.parametrize("channels", [1, 2])
def test_reduction_zero_returns_the_original_samples_exactly(subtype, channels, monkeypatch):
    sr, n = 16000, 16000
    rng = np.random.default_rng(21)
    src = np.clip(rng.normal(0, 0.3, (n, channels)), -1, 1)
    src[100] = 1.0  # full-scale and negative full-scale values must survive too
    src[101] = -1.0
    body = wav_bytes(src.astype(np.float64), sr, subtype)

    def must_not_run(*_a, **_k):
        raise AssertionError("the denoiser ran for Reduction 0")

    monkeypatch.setattr(restore_module.nr, "reduce_noise", must_not_run)
    r = post(body, 0.1, 0.9, 0)
    assert r.status_code == 200
    dtype = _NATIVE[subtype]
    before, sr_in = sf.read(io.BytesIO(body), dtype=dtype, always_2d=True)
    after, sr_out = sf.read(io.BytesIO(r.content), dtype=dtype, always_2d=True)
    assert sf.info(io.BytesIO(r.content)).subtype == subtype
    assert sr_out == sr_in == sr and after.shape == before.shape
    assert np.array_equal(after, before)  # every sample identical
    assert r.headers["x-reduction"] == "0"


def test_reduction_zero_still_validates_its_input(monkeypatch):
    monkeypatch.setattr(restore_module.nr, "reduce_noise", lambda *a, **k: 1 / 0)
    assert post(wav_bytes(np.zeros(32000, np.float32), 16000), 0.1, 0.9, 0).json()["code"] == "silent_noise_profile"
    _, noisy, sr = hiss_fixture(seconds=2.0)
    assert post(wav_bytes(noisy, sr), 0.9, 0.1, 0).json()["code"] == "invalid_noise_interval"
    assert post(wav_bytes(noisy, sr), 0.1, 0.9, 0).status_code == 200


# ---------- documented trade-off: sparse tonal content ----------
def tonal_fixture(seconds=4.0, sr=16000):
    """Twelve harmonics of 140 Hz, amplitude-modulated, after a 1 s noise-only lead-in.

    This is the fixture that first showed the effect: noisereduce smooths its mask over
    frequency and time, so sparse tonal content loses level even far above the hiss.
    """
    n = int(seconds * sr)
    t = np.arange(n) / sr
    voiced = sum(np.sin(2 * np.pi * 140 * k * t) / k for k in range(1, 13))
    envelope = np.where((t > 1.0) & (t < seconds - 0.5), np.sin(np.pi * 4 * (t - 1.0)) ** 2, 0.0)
    clean = voiced * envelope
    clean = clean / rms(clean[envelope > 0]) * 0.1
    noisy = clean + np.random.default_rng(7).normal(0, 0.02, n)
    return clean.astype(np.float32), noisy.astype(np.float32), sr


def test_sparse_tonal_content_trades_level_for_hiss_reduction(capsys):
    """Documented regression, not a quality target.

    Measured when written (this fixture only): the lead-in hiss falls as Reduction rises, and the
    level of the tonal content falls with it (best-fit gain on the clean reference about 0.66 at 50
    and 0.45 at 90). Distance to the clean reference therefore does NOT improve for this kind of
    signal; it is printed but deliberately not asserted. A recording can get less hiss and a worse
    match to its clean version at once, which is why Ghost and a gentler setting exist.
    """
    clean, noisy, sr = tonal_fixture()
    body = wav_bytes(noisy, sr, "FLOAT")
    speech = slice(int(1.2 * sr), int(3.4 * sr))
    lead, gain, err = {}, {}, {}
    for reduction in (20, 50, 90):
        out, _, _ = decode(post(body, 0.1, 0.9, reduction))
        out = out[:, 0]
        lead[reduction] = rms(out[:sr])
        gain[reduction] = float(np.dot(out[speech], clean[speech]) / np.dot(clean[speech], clean[speech]))
        err[reduction] = rms(out - clean)
    with capsys.disabled():
        print(f"\n[tonal] input error vs clean {rms(noisy - clean):.4f}")
        for k in (20, 50, 90):
            print(f"[tonal] reduction {k}: lead-in rms {lead[k]:.4f}, content gain {gain[k]:.3f}, error vs clean {err[k]:.4f}")
    assert lead[20] > lead[50] > lead[90]  # hiss falls as Reduction rises
    assert gain[20] > gain[50] > gain[90]  # and so does the level of the tonal content
    assert gain[90] < 0.7  # a large level drop at the top of the range, as documented above


# ---------- output-clip rejection ----------
def test_output_that_would_clip_is_rejected_for_integer_formats_only(monkeypatch):
    _, noisy, sr = hiss_fixture(seconds=2.0)
    monkeypatch.setattr(restore_module.nr, "reduce_noise", lambda y, **_k: y * 8.0)  # forces peaks past full scale
    integer = post(wav_bytes(noisy * 4, sr, "PCM_16"), 0.1, 0.9, 50)
    assert integer.status_code == 422 and integer.json()["code"] == "output_would_clip"
    floating = post(wav_bytes(noisy * 4, sr, "FLOAT"), 0.1, 0.9, 50)  # floats can hold values above 1.0
    assert floating.status_code == 200
    assert np.abs(decode(floating)[0]).max() > 1.0


# ---------- the concurrency limit, through the real processing path ----------
def test_no_more_than_the_limit_run_at_once_and_slots_are_released(monkeypatch):
    monkeypatch.setattr(limits, "MAX_CONCURRENT", 2)
    _, noisy, sr = hiss_fixture(seconds=2.0)
    body = wav_bytes(noisy, sr)
    lock = threading.Lock()
    state = {"inside": 0, "peak": 0}
    two_inside, release = threading.Event(), threading.Event()
    real = restore_module.nr.reduce_noise

    def gated(*args, **kwargs):
        with lock:
            state["inside"] += 1
            state["peak"] = max(state["peak"], state["inside"])
            if state["inside"] >= 2:
                two_inside.set()
        assert release.wait(20)
        try:
            return real(*args, **kwargs)
        finally:
            with lock:
                state["inside"] -= 1

    monkeypatch.setattr(restore_module.nr, "reduce_noise", gated)
    statuses: list[int] = []

    def one():
        statuses.append(post(body, 0.1, 0.9, 50).status_code)

    threads = [threading.Thread(target=one) for _ in range(5)]
    for t in threads[:2]:
        t.start()
    assert two_inside.wait(20)
    for t in threads[2:]:  # these arrive while both slots are busy
        t.start()
    for t in threads[2:]:
        t.join(20)
    assert sorted(statuses) == [429, 429, 429]
    release.set()
    for t in threads[:2]:
        t.join(30)
    assert sorted(statuses) == [200, 200, 429, 429, 429]
    assert state["peak"] == 2
    assert app_main._active == 0
    assert post(body, 0.1, 0.9, 50).status_code == 200  # a slot is free again


def test_reply_names_the_processor_that_ran():
    _, noisy, sr = hiss_fixture(seconds=2.0)
    body = wav_bytes(noisy, sr)
    assert post(body, 0.1, 0.9, 0).headers["x-processor"] == "bypass (Reduction 0, samples unchanged)"
    named = post(body, 0.1, 0.9, 50).headers["x-processor"]
    assert named.startswith("noisereduce ") and named.endswith(" stationary spectral gating")
