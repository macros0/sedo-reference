"""Bounded retries for read-only SourceCraft requests from GitHub Actions."""
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError


def _is_timeout(error):
    if isinstance(error, HTTPError):
        return error.code in (408, 504)
    if isinstance(error, URLError):
        return isinstance(error.reason, TimeoutError)
    if isinstance(error, subprocess.CalledProcessError):
        # Git may time out before subprocess.run reaches its own deadline.
        message = (error.stderr or "").lower()
        return "timed out" in message or "timeout was reached" in message
    return isinstance(error, (TimeoutError, subprocess.TimeoutExpired))


def retry_timeout(label, read):
    delays = (5, 15)
    for attempt in range(len(delays) + 1):
        try:
            return read()
        except (TimeoutError, URLError, subprocess.TimeoutExpired, subprocess.CalledProcessError) as error:
            if attempt == len(delays) or not _is_timeout(error):
                raise
            delay = delays[attempt]
            print(f"SourceCraft {label} timed out. Retrying in {delay}s "
                  f"(attempt {attempt + 2}/{len(delays) + 1}).", file=sys.stderr, flush=True)
            time.sleep(delay)
