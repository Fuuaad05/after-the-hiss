"""Validation and stationary spectral-gating restoration.

Input: a seekable WAV file object, a noise interval (seconds) and a Reduction
setting (0-100). Output: WAV bytes with the source sample rate, channel count,
frame count and sample subtype.

Reduction maps linearly to noisereduce's `prop_decrease` (reduction / 100), with
stationary=True and the noise interval as `y_noise`; other parameters are the
library defaults. The value is a setting, not a measured percentage or dB.

Reduction 0 is a true bypass: after all validation the denoiser is skipped and the
original samples are written back unchanged.

Nothing here writes files or logs audio. Output is built in memory.
"""
from __future__ import annotations

import io
import math
from dataclasses import dataclass
from typing import BinaryIO

import noisereduce as nr
import numpy as np
import soundfile as sf

from . import limits


class ProcessingError(Exception):
    """A request problem reported to the client as {code, message}."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass(frozen=True)
class RestoreResult:
    wav: bytes
    sample_rate: int
    channels: int
    frames: int
    subtype: str


def parse_finite(name: str, raw: object) -> float:
    try:
        value = float(raw)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        raise ProcessingError(422, "invalid_setting", f"{name} must be a number.") from None
    if not math.isfinite(value):
        raise ProcessingError(422, "invalid_setting", f"{name} must be a finite number.")
    return value


def validate_reduction(reduction: float) -> float:
    if not (limits.REDUCTION_MIN <= reduction <= limits.REDUCTION_MAX):
        raise ProcessingError(
            422,
            "invalid_reduction",
            f"Reduction must be between {limits.REDUCTION_MIN:g} and {limits.REDUCTION_MAX:g}.",
        )
    return reduction


def _open_info(fileobj: BinaryIO) -> sf.SoundFile:
    try:
        fileobj.seek(0)
        return sf.SoundFile(fileobj)
    except Exception:
        raise ProcessingError(
            415, "invalid_audio", "This file could not be read as audio. It may be corrupt or not a WAV file."
        ) from None


# Native sample type per WAV subtype. Reading and writing in the native type keeps the
# samples bit-exact; a float round trip through libsndfile's scaling would not be.
_NATIVE_DTYPE = {
    "PCM_U8": "int16",  # libsndfile widens 8-bit to 16-bit and narrows it back exactly
    "PCM_16": "int16",
    "PCM_24": "int32",  # left-justified in 32 bits
    "PCM_32": "int32",
    "FLOAT": "float32",
    "DOUBLE": "float64",
}


def _bypass(fileobj: BinaryIO, sr: int, channels: int, frames: int, subtype: str) -> RestoreResult:
    fileobj.seek(0)
    with sf.SoundFile(fileobj) as snd:
        raw = snd.read(frames=frames, dtype=_NATIVE_DTYPE[subtype], always_2d=True)
    if raw.shape != (frames, channels):
        raise ProcessingError(415, "invalid_audio", "The audio data in this file is shorter than its header says.")
    buf = io.BytesIO()
    sf.write(buf, raw, sr, subtype=subtype, format="WAV")
    return RestoreResult(wav=buf.getvalue(), sample_rate=sr, channels=channels, frames=frames, subtype=subtype)


def restore_wav(fileobj: BinaryIO, noise_start: float, noise_end: float, reduction: float) -> RestoreResult:
    validate_reduction(reduction)

    snd = _open_info(fileobj)
    with snd:
        if snd.format != "WAV":
            raise ProcessingError(415, "unsupported_format", f"Only WAV files are supported (this file is {snd.format}).")
        if snd.subtype not in limits.SUPPORTED_SUBTYPES:
            raise ProcessingError(415, "unsupported_subtype", f"WAV sample format {snd.subtype} is not supported.")
        sr = int(snd.samplerate)
        channels = int(snd.channels)
        frames = int(snd.frames)
        subtype = snd.subtype
        if channels < 1 or channels > limits.MAX_CHANNELS:
            raise ProcessingError(422, "unsupported_channels", f"Only 1 or {limits.MAX_CHANNELS} channels are supported (this file has {channels}).")
        if sr < limits.MIN_SAMPLE_RATE or sr > limits.MAX_SAMPLE_RATE:
            raise ProcessingError(
                422,
                "unsupported_sample_rate",
                f"Sample rate must be {limits.MIN_SAMPLE_RATE} to {limits.MAX_SAMPLE_RATE} Hz (this file is {sr} Hz).",
            )
        if frames <= 0:
            raise ProcessingError(422, "empty_audio", "The recording contains no audio.")
        duration = frames / sr
        if duration > limits.MAX_DURATION_S:
            raise ProcessingError(
                422,
                "too_long",
                f"Recordings can be at most {limits.MAX_DURATION_S:g} s (this one is {duration:.1f} s).",
            )

        # Interval is checked against the header before decoding all samples.
        if not (0.0 <= noise_start < noise_end <= duration + 1e-9):
            raise ProcessingError(
                422,
                "invalid_noise_interval",
                f"The noise interval must satisfy 0 <= start < end <= {duration:.3f} s.",
            )
        s0 = int(round(noise_start * sr))
        s1 = min(frames, int(round(noise_end * sr)))
        min_samples = int(math.ceil(limits.MIN_NOISE_S * sr))
        if s1 - s0 < min_samples:
            raise ProcessingError(
                422,
                "noise_interval_too_short",
                f"Choose at least {limits.MIN_NOISE_S:g} s of noise (you chose {(s1 - s0) / sr:.3f} s).",
            )

        try:
            data = snd.read(frames=frames, dtype="float32", always_2d=True)
        except Exception:
            raise ProcessingError(415, "invalid_audio", "The audio data in this file is damaged.") from None

    if data.shape != (frames, channels):
        raise ProcessingError(415, "invalid_audio", "The audio data in this file is shorter than its header says.")
    if not np.isfinite(data).all():
        raise ProcessingError(422, "non_finite_samples", "The recording contains NaN or infinite sample values.")

    profile = data[s0:s1]
    if not np.any(profile):
        raise ProcessingError(
            422,
            "silent_noise_profile",
            "The selected noise interval is digital silence, so there is no hiss to learn from. Choose a moment that contains the noise.",
        )

    if reduction == 0:
        # True bypass: validation has passed, so return the original samples untouched.
        return _bypass(fileobj, sr, channels, frames, subtype)

    out = np.empty_like(data)
    for c in range(channels):
        restored = nr.reduce_noise(
            y=np.ascontiguousarray(data[:, c]),
            sr=sr,
            y_noise=np.ascontiguousarray(profile[:, c]),
            stationary=True,
            prop_decrease=reduction / 100.0,
        )
        if restored.shape != (frames,):
            raise ProcessingError(500, "internal_error", "Processing changed the length of the audio.")
        out[:, c] = restored

    if not np.isfinite(out).all():
        raise ProcessingError(500, "internal_error", "Processing produced invalid sample values.")
    if subtype != "FLOAT" and subtype != "DOUBLE" and float(np.max(np.abs(out))) > 1.0:
        # Writing would clip silently. Refuse rather than alter the audio.
        raise ProcessingError(422, "output_would_clip", "The result would exceed full scale for this file's sample format.")

    buf = io.BytesIO()
    sf.write(buf, out, sr, subtype=subtype, format="WAV")
    return RestoreResult(wav=buf.getvalue(), sample_rate=sr, channels=channels, frames=frames, subtype=subtype)
