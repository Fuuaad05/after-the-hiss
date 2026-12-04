"""Single source of truth for processing limits.

Other modules read these as `limits.NAME` at call time so tests can lower them.
The client may fetch them from GET /api/limits.
"""
import os

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MULTIPART_OVERHEAD = 64 * 1024  # allowance for multipart boundaries and form fields
MAX_DURATION_S = 90.0
MIN_SAMPLE_RATE = 8000
MAX_SAMPLE_RATE = 48000
MAX_CHANNELS = 2
MIN_NOISE_S = 0.25
REDUCTION_MIN = 0.0
REDUCTION_MAX = 100.0

# CPU-bound restorations allowed at once. Extra requests get HTTP 429 (no queue).
MAX_CONCURRENT = int(os.environ.get("DEAD_AIR_MAX_CONCURRENT", "2"))

# WAV subtypes accepted. The output keeps the source subtype.
SUPPORTED_SUBTYPES = ("PCM_U8", "PCM_16", "PCM_24", "PCM_32", "FLOAT", "DOUBLE")
