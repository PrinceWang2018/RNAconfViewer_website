#!/usr/bin/env python3
"""Look at the built website on this computer: python scripts/serve.py [port], then http://localhost:8000/

Serves the repository like Cloudflare does for the pages: /download is download.html, /guide/plugins is
guide/plugins.html. The source with all pages as tabs is at /site.src.html. Not served here: the redirects of
_redirects, the headers of _headers, the feedback form and the owner's pages (for those: `npx wrangler dev`).
"""
import http.server
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        local = Path(super().translate_path(path))
        if not local.exists() and local.with_suffix('.html').is_file():
            return str(local.with_suffix('.html'))
        return str(local)


if __name__ == '__main__':
    os.chdir(ROOT)
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f'http://localhost:{port}/   (Ctrl+C to stop)')
    http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
