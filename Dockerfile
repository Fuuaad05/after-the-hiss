# After the Hiss: one production service (FastAPI serves the built frontend and /api).
#
#   docker build -t after-the-hiss .
#   docker run --rm -p 8000:8000 after-the-hiss          # then open http://127.0.0.1:8000/
#
# Hosts that assign a port set $PORT; the app listens on it (default 8000).
# Dependencies are pinned by frontend/package-lock.json and backend/requirements.txt; base images by digest
# (resolved 4 Dec 2026). To move to newer bases, change the digests deliberately.

# ---- 1. Build the frontend (static files only; Node is not in the final image)
FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- 2. Runtime
FROM python:3.13-slim-bookworm@sha256:f0fa218d5b06f9b9235024fa061cde2cb141f726de52134471053d2d9b5324a3
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOST=0.0.0.0 \
    PORT=8000 \
    DEAD_AIR_MAX_CONCURRENT=2 \
    DEAD_AIR_STATIC_DIR=/app/static \
    MPLCONFIGDIR=/tmp/matplotlib
WORKDIR /app
COPY backend/requirements.txt ./
# The SoundFile wheel bundles libsndfile for Linux x86_64/arm64, so no apt packages are needed;
# the import check fails the build if that ever stops being true.
RUN pip install -r requirements.txt \
 && python -c "import soundfile, noisereduce, numpy, scipy; print('libsndfile', soundfile.__libsndfile_version__)"
COPY backend/app ./app
COPY --from=web /web/dist ./static
# Run as an unprivileged user. Uploads are spooled to /tmp only for the length of a request.
RUN useradd --system --uid 10001 --no-create-home hiss
USER 10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/health' % os.environ.get('PORT', '8000'), timeout=4)"
CMD ["python", "-m", "app"]
