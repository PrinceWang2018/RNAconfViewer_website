#!/usr/bin/env python3
"""Look at the built website on this computer: python scripts/serve.py [port], then http://localhost:8000/

Serves the repository like Cloudflare does for the pages: /download is download.html, /guide/plugins is
guide/plugins.html. The source with all pages as tabs is at /site.src.html. Not served here: the redirects of
_redirects, the headers of _headers, the feedback form and the owner's pages (for those: `npx wrangler dev`).
The likes of the home page (/api/likes) are counted in memory, with the answers of worker/likes.js, so that the
button can be tried; the number starts at LIKES_START (default 0) and is gone when the server stops.
"""
import http.server
import json
import os
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIKES = {'count': int(os.environ.get('LIKES_START', '0')), 'requests': 0}
LOCK = threading.Lock()
MAX_BATCH = 100


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        local = Path(super().translate_path(path))
        if not local.exists() and local.with_suffix('.html').is_file():
            return str(local.with_suffix('.html'))
        return str(local)

    def _json(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    def do_GET(self):
        if self.path.split('?')[0] == '/api/likes':
            return self._json(200, {'ok': True, 'count': LIKES['count']})
        if self.path.split('?')[0] == '/api/likes-requests':       # for tests of the page: how many POSTs came
            return self._json(200, dict(LIKES))
        return super().do_GET()

    def do_POST(self):
        if self.path.split('?')[0] != '/api/likes':
            return self._json(404, {'ok': False, 'error': 'Only the likes are answered here; for the rest: npx wrangler dev.'})
        if 'application/json' not in (self.headers.get('Content-Type') or ''):
            return self._json(415, {'ok': False, 'error': 'Send JSON.'})
        try:
            data = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
            n = 1 if 'n' not in data else int(float(data['n']))
        except (ValueError, TypeError, AttributeError):
            return self._json(400, {'ok': False, 'error': 'The request could not be read.'})
        if n < 1:
            return self._json(400, {'ok': False, 'error': 'n is the number of likes: 1 or more.'})
        n = min(n, MAX_BATCH)
        with LOCK:
            LIKES['count'] += n
            LIKES['requests'] += 1
            count = LIKES['count']
        return self._json(200, {'ok': True, 'count': count, 'added': n})


if __name__ == '__main__':
    os.chdir(ROOT)
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f'http://localhost:{port}/   (Ctrl+C to stop)')
    http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
