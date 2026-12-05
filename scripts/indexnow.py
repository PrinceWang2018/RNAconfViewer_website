#!/usr/bin/env python3
"""Tell the search engines of IndexNow (Bing, Yandex, Naver, Seznam and others) which pages have changed.

    python scripts/indexnow.py --all               # every page of sitemap.xml
    python scripts/indexnow.py --since REVISION    # the pages whose files changed since that commit
    ... --dry-run                                  # print what would be sent, send nothing

Run by .github/workflows/indexnow.yml after a push that changes a page. The key is the name of the file
<32 hex digits>.txt in the root of the website, which contains the same 32 digits: a search engine fetches
https://www.rnaconfviewer.com/<key>.txt to see that the sender owns the site. The key is not a secret.
Google does not take part in IndexNow; it reads sitemap.xml.
"""
import argparse
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = 'www.rnaconfviewer.com'
ENDPOINT = 'https://api.indexnow.org/indexnow'


def page_of(path):
    """Address of the page a file of the repository is served as, or None."""
    if not path.endswith('.html') or path in ('404.html', 'site.src.html'):
        return None
    stem = path[:-len('.html')]
    if stem == 'index' or stem.endswith('/index'):
        stem = stem[:-len('index')]
    return f'https://{HOST}/{stem}'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--since', default='')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--wait', type=int, default=0, help='seconds to wait until the key file is on the website')
    a = ap.parse_args()
    keys = [p.stem for p in ROOT.glob('*.txt') if re.fullmatch(r'[0-9a-f]{32}', p.stem) and p.read_text().strip() == p.stem]
    if len(keys) != 1:
        sys.exit(f'indexnow: expected one key file <32 hex digits>.txt in the root, found {len(keys)}')
    key = keys[0]
    listed = re.findall(r'<loc>([^<]+)</loc>', (ROOT / 'sitemap.xml').read_text())
    urls = listed
    if a.since and not a.all:
        diff = subprocess.run(['git', 'diff', '--name-only', a.since, 'HEAD'], cwd=ROOT, capture_output=True, text=True)
        if diff.returncode == 0:
            changed = {page_of(f) for f in diff.stdout.split()}
            urls = [u for u in listed if u in changed]
        else:
            print(f'indexnow: no difference to {a.since} available, sending every page')
    if not urls:
        print('indexnow: no page of the sitemap has changed')
        return 0
    body = {'host': HOST, 'key': key, 'keyLocation': f'https://{HOST}/{key}.txt', 'urlList': urls}
    print(json.dumps(body, indent=1))
    if a.dry_run:
        return 0
    deadline = time.time() + a.wait
    while True:                                      # the push must be published before the engines look
        try:
            with urllib.request.urlopen(urllib.request.Request(body['keyLocation'], headers={'User-Agent': 'rcv-website-indexnow'}), timeout=30) as r:
                if r.read().decode().strip() == key:
                    break
        except (urllib.error.URLError, OSError):
            pass
        if time.time() >= deadline:
            sys.exit(f"indexnow: {body['keyLocation']} is not on the website (yet); nothing sent")
        time.sleep(20)
    req = urllib.request.Request(ENDPOINT, data=json.dumps(body).encode(), method='POST',
                                 headers={'Content-Type': 'application/json; charset=utf-8', 'User-Agent': 'rcv-website-indexnow'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            print('indexnow:', r.status, r.reason, f'({len(urls)} addresses)')
    except urllib.error.HTTPError as e:
        sys.exit(f'indexnow: {e.code} {e.reason}: {e.read().decode(errors="replace")[:300]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
