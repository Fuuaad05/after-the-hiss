"""Production entry point: `python -m app` from the backend directory (or the container's /app).

Environment:
  PORT                     port to listen on (default 8000; most hosts set this)
  HOST                     interface (default 0.0.0.0 so a container or host proxy can reach it)
  DEAD_AIR_MAX_CONCURRENT  restorations allowed at once (default 2; extra requests get HTTP 429)
  DEAD_AIR_STATIC_DIR      built frontend directory (default ../frontend/dist)

One worker process on purpose: the concurrency limit is counted in-process, so several
workers would each allow their own quota.
"""
import os

import uvicorn


def main() -> None:
    uvicorn.run(
        "app.main:app",
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8000")),
        workers=1,
        access_log=False,  # no per-request lines with client addresses
        proxy_headers=True,
        forwarded_allow_ips="*",
        timeout_keep_alive=5,
    )


if __name__ == "__main__":
    main()
