#!/usr/bin/env python3
"""Build the website www.rnaconfviewer.com from site.src.html.

    python scripts/build_site.py            # write
    python scripts/build_site.py --check    # write nothing; exit 1 if something is out of date

Run it after every change of site.src.html, of scripts/seo/ or of guide/ (a new version, a regenerated guide),
and commit what it writes: Cloudflare serves the repository as it is, without a build step.

site.src.html holds all pages as <section class="page" id="..."> in one file. The script writes

  index.html, download.html, ...   one page per section (served as /, /download, ...): PAGES below gives each its
                                   address, title and description
  assets/site.css, assets/site.js  the <style> and the <script>s of the source, shared by all pages
  the structured data (Schema.org JSON-LD) of every page; FAQPage from the questions of the FAQ section
  guide/*.html                     description, Open Graph tags and JSON-LD before </head>, links to the pages
                                   (the guide is written by RCV's packaging/make_docs.py, which knows nothing of
                                   these: run this script after it)
  llms.txt, llms-full.txt          description of RCV for language models, from the templates in scripts/seo/
  sitemap.xml                      the pages, <lastmod> from git
  _redirects                       the block of permanent redirects of other spellings (/download.html, /faq/)

Version, release date, installer names and citation are read from site.src.html (the download links, the News
box, "How to cite"): they are edited in one place. What cannot be read from the page is written here
(DESCRIPTION, FEATURES, KEYWORDS, BENCHMARK_VERSION, PAGES) and in the templates and is kept true by hand.

Links between pages are written as #id in the source and become /page or /page#id. The address the website had
until December 2026, https://www.rnaconfviewer.com/#id, still works: the home page forwards it (a small script
in its <head>, with the list of all ids).
"""
from __future__ import annotations

import html
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = 'site.src.html'
SITE = 'https://www.rnaconfviewer.com'
NAME = 'RCV: RNA Conformation Viewer'
REPO = 'https://github.com/PrinceWang2018/RCV'
STORE = 'https://apps.microsoft.com/detail/9mxr72rkws7q'
DEVELOPER = {'name': 'Zixiang Wang', 'url': 'https://github.com/PrinceWang2018'}
SOCIAL_IMAGE = ('/images/rcv_social.png', 1200, 630,
                'RCV, RNA Conformation Viewer: an RNA conformation in 3D with its linked 2D structure')
BENCHMARK_VERSION = '0.7.8'          # the RCV version of the CASP16 numbers in scripts/seo/llms*.txt.in
                                     # (engine 2.7.0: CASP16 run again, model 1 0.504, best of five 0.530)
BEGIN, END = '<!-- seo:begin (written by scripts/build_site.py; do not edit) -->', '<!-- seo:end -->'
R_BEGIN = '# pages:begin (written by scripts/build_site.py; do not edit)'
R_END = '# pages:end'
GENERATED = '<!-- Written by scripts/build_site.py from site.src.html: edit that file and run the script. -->'

DESCRIPTION = ('RCV (RNA Conformation Viewer) is free, open-source desktop software that predicts the 3D '
               'conformational ensemble of an RNA from its sequence, analyses how the RNA switches between '
               'conformations and produces publication figures. It runs on a laptop CPU, without a GPU, on '
               'Linux, Windows and macOS.')
FEATURES = [
    'RNA 3D structure prediction from sequence: a ranked ensemble of validated all-atom conformations',
    'Templates from 3,964 experimental RNA chains of the PDB, built in; physics-based search without deep learning',
    'Opens NMR ensembles, MD snapshots, PDB and mmCIF files, AlphaFold Server results',
    'Linked interactive 3D and 2D structure views',
    'Conformational switching: populations of the 2D states, point-mutation scan, refolding pathways and barriers',
    'Effect of temperature, salt and ligand binding',
    'Comparison with SHAPE/DMS, SAXS, FRET and cryo-EM data',
    'Modified nucleotides (97 modifications) and Z-RNA identification',
    'RNA-protein docking against the conformations of an ensemble: helices rigid, loops re-sampled',
    'Per-nucleotide reliability of a model (pLDDT scale), reported for helices and loops apart',
    'Publication figures, multi-conformation panels, plots, transition videos, interactive HTML, methods text',
    'Command console, command-line tools, JavaScript and Python plugins',
    'Runs offline on a laptop CPU; no GPU, no account; no data leave the computer',
]
KEYWORDS = ['RNA 3D structure prediction', 'RNA conformational ensemble', 'RNA conformational switching',
            'riboswitch', 'RNA structure viewer', 'molecular visualization', 'modified nucleotides', 'Z-RNA',
            'RNA-protein docking', 'RNA-binding protein', 'splicing factor', 'bioinformatics', 'structural biology']

# The pages, in the order of the sitemap. id = the section in site.src.html; file None = index.html.
# {v} in a description is the current version. index False: not for search results (noindex, not in the sitemap).
PAGES = [
    {'id': 'home', 'path': '/', 'file': 'index.html', 'type': 'WebPage',
     'title': 'RCV: RNA Conformation Viewer – Conformation Switching Predicts Function',
     'description': None},           # the <meta name="description"> of site.src.html
    {'id': 'download', 'path': '/download', 'type': 'WebPage',
     'title': 'Download RCV for Windows, macOS and Linux – RNA Conformation Viewer',
     'description': 'Download RCV {v}, free open-source software for RNA 3D structure prediction and conformational '
                    'ensembles: installers for Windows (Microsoft Store or Setup.exe), macOS (Apple silicon, Intel) '
                    'and Linux (.deb, .rpm), checksums and system requirements.'},
    {'id': 'install', 'path': '/install', 'type': 'WebPage',
     'title': 'Install RCV on Linux, Windows and macOS – RNA Conformation Viewer',
     'description': 'How to install RCV (RNA Conformation Viewer) on Linux, Windows and macOS or from source with pip, '
                    'where it keeps its files, and how to update and uninstall it.'},
    {'id': 'tutorial', 'path': '/tutorial', 'type': 'WebPage',
     'title': 'RCV tutorial – predict, explore and present RNA conformations',
     'description': 'Step-by-step tutorial of RCV: predict an RNA 3D ensemble from sequence, open your own structures, '
                    'use the linked 2D and 3D views, analyse conformational switching and pathways, compare with '
                    'experimental data, and export figures and videos.'},
    {'id': 'benchmark', 'path': '/benchmark', 'type': 'WebPage',
     'title': 'RCV benchmark on CASP16: RNA 3D structure prediction vs AlphaFold 3',
     'description': 'RCV compared with AlphaFold 3, trRosettaRNA, Vfold and GuangzhouRNA on the 15 single-chain RNA '
                    'targets of the CASP16 blind test: TM-score, RMSD and base pairs, all scored with US-align.'},
    {'id': 'releases', 'path': '/releases', 'type': 'WebPage',
     'title': 'RCV release notes – what is new in each version',
     'description': 'What was added and changed in each version of RCV (RNA Conformation Viewer), the software for '
                    'RNA 3D conformational ensembles, from version {v} back.'},
    {'id': 'plugins', 'path': '/plugins', 'type': 'WebPage',
     'title': 'RCV plugins – extend the RNA Conformation Viewer',
     'description': 'Extend RCV with plugins: interface plugins in JavaScript and analysis plugins in Python that add '
                    'menu commands, panels and metrics. Where to put them and how to write one.'},
    {'id': 'faq', 'path': '/faq', 'type': 'FAQPage',
     'title': 'RCV FAQ – questions about the RNA Conformation Viewer',
     'description': 'Answers to common questions about RCV: whether it is free, which systems it runs on, whether it '
                    'needs a GPU, how accurate it is, how it differs from AlphaFold 3, file formats, privacy, citation '
                    'and updates.'},
    {'id': 'about', 'path': '/about', 'type': 'AboutPage',
     'title': 'About RCV – how it works, limitations, privacy, how to cite',
     'description': 'How RCV predicts RNA conformations from templates and physics without deep learning, its '
                    'limitations, its privacy statement, how to cite it, and who develops it.'},
    {'id': 'contact', 'path': '/contact', 'type': 'ContactPage',
     'title': 'Contact – RCV: RNA Conformation Viewer',
     'description': 'Where to report bugs, ask questions about RCV (RNA Conformation Viewer) and reach the developer.'},
    {'id': 'feedback', 'path': '/feedback', 'type': 'WebPage', 'index': False,
     'title': 'Feedback – RCV: RNA Conformation Viewer',
     'description': 'Send a comment or suggestion about RCV (RNA Conformation Viewer) to its developer.'},
    {'id': 'statistics', 'path': '/statistics', 'type': 'WebPage', 'index': False,
     'title': 'Statistics – RCV: RNA Conformation Viewer',
     'description': 'Visitors of the RCV website by country and month, and downloads of RCV by platform.'},
]
GUIDE = {    # file -> (address, name in the breadcrumb, description)
    'index.html': ('/guide/', 'User guide',
                   'User guide of RCV (RNA Conformation Viewer) {v}: installing, predicting RNA 3D conformational '
                   'ensembles from sequence, the 3D and 2D viewer, switch and pathway analysis, experimental data, '
                   'publication output, the command console and the .rcv file format.'),
    'plugins.html': ('/guide/plugins', 'Plugin developer guide',
                     'Plugin developer guide of RCV (RNA Conformation Viewer) {v}: interface plugins in JavaScript '
                     'and analysis plugins in Python, the ensemble object, testing and sharing.'),
    'changelog.html': ('/guide/changelog', 'What is new',
                       'Release notes of RCV (RNA Conformation Viewer), the software for RNA 3D conformational '
                       'ensembles: what was added, changed and fixed in every version up to {v}.'),
}


def stop(message):
    sys.exit('build_site: ' + message)


def esc(text):
    return html.escape(text, quote=True)


# ---------------------------------------------------------------------------------------------- the source
class Source:
    def __init__(self):
        s = (ROOT / SOURCE).read_text(encoding='utf-8')
        self.text = s
        self.css = self._one(r'<style>\n(.*?)</style>', s, 'the <style> of the page')
        self.description = html.unescape(self._one(r'<meta name="description" content="([^"]*)">', s, 'the description'))
        self.keywords = self._one(r'<meta name="keywords" content="([^"]*)">', s, 'the keywords')
        self.masthead = self._one(r'(<header class="masthead">.*?</header>)', s, 'the masthead')
        self.nav = self._one(r'(<nav class="tabs".*?</nav>)', s, 'the navigation')
        self.footer = self._one(r'(<footer>.*?</footer>)', s, 'the footer')
        self.sections = dict(re.findall(r'(?s)<section id="([\w-]+)" class="page">(.*?)</section>', s))
        tail = s[s.index('</footer>'):]
        tail = re.sub(r'(?s)<!-- build:source-only.*?<!-- /build:source-only -->', '', tail)
        self.js = '\n'.join(x.strip('\n') for x in re.findall(r'(?s)<script>(.*?)</script>', tail)) + '\n'
        ids = {p['id'] for p in PAGES}
        if set(self.sections) != ids:
            stop(f'sections of {SOURCE} and PAGES differ: {sorted(set(self.sections) ^ ids)}')
        nav = re.findall(r'href="#([\w-]+)"', self.nav)
        if set(nav) != ids:
            stop(f'the navigation of {SOURCE} and PAGES differ: {sorted(set(nav) ^ ids)}')
        # where every id lives
        self.home_of = {}
        for p in PAGES:
            self.home_of[p['id']] = p
            for i in re.findall(r'\bid="([^"]+)"', self.sections[p['id']]):
                if i in self.home_of:
                    stop(f'id "{i}" is used twice in {SOURCE}')
                self.home_of[i] = p

    @staticmethod
    def _one(pattern, s, what):
        m = re.findall(pattern, s, re.S)
        if len(m) != 1:
            stop(f'{what} was not found exactly once in {SOURCE}')
        return m[0]

    def address(self, anchor, here=None):
        """The address of #anchor seen from page `here` (None: from another site or folder)."""
        p = self.home_of.get(anchor)
        if p is None:
            return None
        if anchor == p['id']:
            return p['path']
        return ('' if here is not None and p is here else p['path']) + '#' + anchor

    def links(self, text, here):
        def one(m):
            a = self.address(m.group(1), here)
            if a is None:
                stop(f'href="#{m.group(1)}" in {SOURCE} points to no id')
            return f'href="{a}"'
        return re.sub(r'href="#([\w-]+)"', one, text)

    def facts(self):
        """Version, date, files and citation as the page states them."""
        s = self.text
        versions = re.findall(r'rnaconfviewer\.com/download/v(\d+\.\d+\.\d+)/', s)
        version = max(set(versions), key=versions.count)
        files = sorted(set(re.findall(rf'{re.escape(SITE)}/download/v{re.escape(version)}/(RCV-[^"\']+)', s)))
        m = re.search(rf'<dt>(\d{{4}}-\d{{2}}-\d{{2}})</dt>\s*<dd>RCV {re.escape(version)}\b', s)
        if not m:
            stop(f'no News entry "<dt>date</dt><dd>RCV {version}" in {SOURCE} (the release date is read there)')
        # "How to cite": the citation as the page gives it, and its address (the Zenodo record of a version, or
        # the DOI of all versions as long as Zenodo has not archived the newest release)
        c = re.search(r'<pre><code>(Wang Z\. RCV: RNA Conformation Viewer[^<]*?Zenodo\.)\s*(https://[^\s<]+)</code></pre>', s)
        if not c:
            stop(f'the citation in the "How to cite" part of {SOURCE} was not recognised')
        citation, cite_url = text_of(c.group(1)), c.group(2)
        d = re.search(r'10\.5281/zenodo\.\d+', s[s.index('id="cite"'):])
        v = re.search(r'version ([\d.]+)', citation)
        return {'version': version, 'date': m.group(1), 'files': files, 'citation': citation, 'cite_url': cite_url,
                'cite_version': v.group(1) if v else '', 'doi': d.group(0) if d else '',
                'benchmark_version': BENCHMARK_VERSION}

    def faq(self):
        """[(question, answer as text, answer as text with the links spelled out)] of the FAQ section."""
        page = self.home_of['faq']
        out = []
        for q, a in re.findall(r'(?s)<h3 id="q-[\w-]+">(.*?)</h3>\s*<div class="answer">(.*?)</div>', self.sections['faq']):
            def spelled(m):
                href, label = m.group(1), text_of(m.group(2))
                if href.startswith('#'):
                    href = SITE + self.address(href[1:])
                elif not href.startswith('http'):
                    href = SITE + '/' + href
                return f'{label} ({href})'
            long = text_of(re.sub(r'(?s)<a href="([^"]+)"[^>]*>(.*?)</a>', spelled, a))
            plain = text_of(re.sub(r'(?s)<span class="see">.*?</span>', '', a))
            out.append((text_of(q), plain, long))
        if len(out) != self.sections['faq'].count('<h3'):
            stop('a question of the FAQ section is not an <h3 id="q-..."> followed by <div class="answer">')
        return out


def text_of(fragment):
    t = html.unescape(re.sub(r'<[^>]+>', '', fragment))
    return re.sub(r'\s+', ' ', t).strip()


def lastmod(*paths):
    """Date of the last change of the files: today when one is modified and not committed, else the last commit."""
    try:
        dirty = subprocess.run(['git', 'status', '--porcelain', '--', *paths], cwd=ROOT, capture_output=True, text=True)
        if dirty.returncode == 0 and not dirty.stdout.strip():
            out = subprocess.run(['git', 'log', '-1', '--format=%cs', '--', *paths], cwd=ROOT, capture_output=True,
                                 text=True).stdout.strip()
            if out:
                return out
    except OSError:
        pass
    return date.today().isoformat()


# ---------------------------------------------------------------------------------------- structured data
def jsonld(graph):
    text = json.dumps({'@context': 'https://schema.org', '@graph': graph}, indent=1, ensure_ascii=False)
    return '<script type="application/ld+json">\n' + text.replace('</', '<\\/') + '\n</script>'


def nodes(f):
    """The developer, the site, the software and its source code: the same nodes on every page."""
    person = {'@type': 'Person', '@id': SITE + '/#developer', **DEVELOPER}
    website = {'@type': 'WebSite', '@id': SITE + '/#website', 'url': SITE + '/', 'name': NAME,
               'alternateName': ['RCV', 'RNA Conformation Viewer'], 'description': DESCRIPTION, 'inLanguage': 'en',
               'publisher': {'@id': SITE + '/#developer'}}
    v = f['version']
    software = {
        '@type': 'SoftwareApplication', '@id': SITE + '/#software',
        'name': 'RCV', 'alternateName': ['RNA Conformation Viewer', NAME, 'RNAconformer', 'RNAconfSwitch',
                                         'RNAconformer Viewer'],
        'description': DESCRIPTION, 'url': SITE + '/', 'mainEntityOfPage': SITE + '/',
        'applicationCategory': 'Science',
        'applicationSubCategory': 'Bioinformatics, RNA structure prediction, molecular visualization',
        'operatingSystem': 'Windows 10, Windows 11, macOS 14 or later, Linux (64-bit)',
        'softwareVersion': v, 'datePublished': f['date'],
        'downloadUrl': [f'{SITE}/download/v{v}/{name}' for name in f['files']],
        'installUrl': STORE,
        'releaseNotes': SITE + '/releases', 'softwareHelp': {'@type': 'CreativeWork', 'url': SITE + '/guide/'},
        'memoryRequirements': '4 GB',
        'processorRequirements': '2 cores, x86-64 or Apple silicon; no GPU needed for prediction',
        'softwareRequirements': 'None: the installers include Python, the prediction engine and ViennaRNA',
        'featureList': FEATURES, 'keywords': ', '.join(KEYWORDS),
        'isAccessibleForFree': True, 'license': 'https://www.gnu.org/licenses/gpl-3.0.html',
        'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD', 'availability': 'https://schema.org/InStock'},
        'author': {'@id': SITE + '/#developer'}, 'publisher': {'@id': SITE + '/#developer'},
        'image': SITE + '/images/rcv_viewer.png',
        'screenshot': [{'@type': 'ImageObject', 'url': f'{SITE}/images/{n}', 'caption': c} for n, c in (
            ('rcv_viewer.png', 'RCV main window: HIV-1 TAR ensemble with the sequence bar, the linked 2D structure '
                               'window and the Switch tab'),
            ('rcv_pathway.png', 'RCV Pathway tab: how one tRNA conformation turns into another'))],
        'identifier': {'@type': 'PropertyValue', 'propertyID': 'DOI', 'value': f['doi'], 'url': 'https://doi.org/' + f['doi']},
        'citation': {'@type': 'CreativeWork', 'url': f['cite_url'], 'name': f['citation']},
        'sameAs': [REPO, f['cite_url'], STORE],
        # Bioschemas: the profile that life-science registries (bio.tools, ELIXIR) read
        'conformsTo': {'@type': 'CreativeWork', '@id': 'https://bioschemas.org/profiles/ComputationalTool/1.0-RELEASE'},
    }
    code = {'@type': 'SoftwareSourceCode', '@id': SITE + '/#source', 'name': 'RCV source code',
            'codeRepository': REPO, 'programmingLanguage': ['Python', 'JavaScript'],
            'license': 'https://www.gnu.org/licenses/gpl-3.0.html', 'version': v,
            'targetProduct': {'@id': SITE + '/#software'}, 'author': {'@id': SITE + '/#developer'}}
    return person, website, software, code


def slim(software):
    return {k: software[k] for k in ('@type', '@id', 'name', 'alternateName', 'url', 'applicationCategory',
                                     'operatingSystem', 'softwareVersion', 'offers')}


def breadcrumb(items):
    return {'@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': k + 1, 'name': n, 'item': u} for k, (n, u) in enumerate(items)]}


def page_data(src, f, p, description):
    person, website, software, code = nodes(f)
    url = SITE + p['path']
    page = {'@type': p['type'], '@id': url + '#webpage', 'url': url, 'name': p['title'], 'description': description,
            'isPartOf': {'@id': SITE + '/#website'}, 'about': {'@id': SITE + '/#software'}, 'inLanguage': 'en',
            'primaryImageOfPage': {'@type': 'ImageObject', 'url': SITE + SOCIAL_IMAGE[0]}}
    if p['id'] == 'home':
        page['mainEntity'] = {'@id': SITE + '/#software'}
        return [website, page, software, code, person]
    if p['id'] == 'faq':
        page['mainEntity'] = [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}}
                              for q, a, _long in src.faq()]
    label = re.search(rf'href="#{p["id"]}">([^<]*)<', src.nav).group(1)
    trail = breadcrumb([('RCV', SITE + '/'), (html.unescape(label), url)])
    return [page, trail, software if p['id'] == 'download' else slim(software), website, person]


# ------------------------------------------------------------------------------------------------- pages
def social(title, description, url, kind):
    image, w, h, alt = SOCIAL_IMAGE
    return '\n'.join([
        f'<meta property="og:type" content="{kind}">',
        f'<meta property="og:site_name" content="{esc(NAME)}">',
        '<meta property="og:locale" content="en_US">',
        f'<meta property="og:title" content="{esc(title)}">',
        f'<meta property="og:description" content="{esc(description)}">',
        f'<meta property="og:url" content="{url}">',
        f'<meta property="og:image" content="{SITE}{image}">',
        f'<meta property="og:image:width" content="{w}">',
        f'<meta property="og:image:height" content="{h}">',
        f'<meta property="og:image:alt" content="{esc(alt)}">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{esc(title)}">',
        f'<meta name="twitter:description" content="{esc(description)}">',
        f'<meta name="twitter:image" content="{SITE}{image}">'])


def moved_script(src):
    """Home page: forward the addresses of the one-page website (/#download, /#t-pull) to the pages."""
    home = src.home_of['home']
    table = {i: src.address(i) for i, p in sorted(src.home_of.items()) if p is not home}
    return ('<script>\n// The website was one page until December 2026: forward its addresses (/#download, /#t-pull).\n'
            '(function () { var moved = ' + json.dumps(table, separators=(',', ':')) + ';\n'
            '  var to = moved[decodeURIComponent(location.hash.slice(1))]; if (to) location.replace(to); })();\n</script>')


def build_page(src, f, p):
    home = p['id'] == 'home'
    description = (src.description if p['description'] is None else p['description']).replace('{v}', f['version'])
    url = SITE + p['path']
    indexed = p.get('index', True)
    body = src.sections[p['id']]
    if not home:      # the heading of the section is the heading of the page
        body, n = re.subn(r'<h2>(.*?)</h2>', r'<h1 class="page-title">\1</h1>', body, count=1, flags=re.S)
        if n != 1:
            stop(f'section "{p["id"]}" has no <h2>')
    if body.count('<h1') != 1:
        stop(f'page "{p["id"]}" must have exactly one <h1>')
    nav = src.nav.replace(f'<a href="#{p["id"]}">', f'<a href="#{p["id"]}" class="active" aria-current="page">')
    head = [
        '<!DOCTYPE html>', GENERATED, '<html lang="en">', '<head>', '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f'<title>{esc(p["title"])}</title>',
        f'<meta name="description" content="{esc(description)}">',
        *([f'<meta name="keywords" content="{src.keywords}">'] if home else []),
        '<meta name="author" content="Zixiang Wang">',
        '<meta name="robots" content="' + ('index, follow, max-image-preview:large, max-snippet:-1' if indexed
                                           else 'noindex, follow') + '">',
        f'<link rel="canonical" href="{url}">',
        '<link rel="icon" href="/favicon.ico">',
        '<link rel="sitemap" type="application/xml" href="/sitemap.xml">',
        '<link rel="alternate" type="text/plain" href="/llms.txt" title="RCV described for language models (llms.txt)">',
        '<link rel="stylesheet" href="/assets/site.css">',
        social(p['title'] if not home else NAME, description, url, 'website'),
        *([moved_script(src)] if home else []),
        jsonld(page_data(src, f, p, description)),
        '</head>', '<body>', '',
    ]
    parts = [src.masthead, '', nav, '', '<main class="wrap">', '',
             f'<section id="{p["id"]}" class="page active">{body}</section>', '', '</main>', '', src.footer, '',
             '<script src="/assets/site.js" defer></script>', '</body>', '</html>', '']
    return '\n'.join(head) + src.links('\n'.join(parts), p)


# ------------------------------------------------------------------------------------------------- guide
def replace_block(text, block, where):
    """Put block between the markers; without markers yet, insert it (with them) before `where`."""
    new = f'{BEGIN}\n{block}\n{END}'
    old = re.search(r'<!-- seo:begin[^>]*-->', text)
    if old:
        return text[:old.start()] + new + text[text.index(END) + len(END):]
    if where not in text:
        stop(f'{where!r} not found')
    return text.replace(where, new + '\n' + where, 1)


def build_guide(src, f, name):
    path, crumb, desc = GUIDE[name]
    desc = desc.replace('{v}', f['version'])
    s = (ROOT / 'guide' / name).read_text(encoding='utf-8')
    title = html.unescape(re.search(r'<title>(.*?)</title>', s, re.S).group(1))
    s, n = re.subn(r'<meta name="description" content="[^"]*">',
                   lambda _m: f'<meta name="description" content="{esc(desc)}">', s, count=1)
    if n != 1:
        stop(f'guide/{name} has no <meta name="description">')
    # links to the pages of the website: ../#download (written by make_docs.py) -> ../download
    def page_link(m):
        a = src.address(m.group(2))
        return m.group(0) if a is None else f'href="{m.group(1)}{a.lstrip("/")}"'
    s = re.sub(r'href="(\.\./|https://www\.rnaconfviewer\.com/)#([\w-]+)"', page_link, s)
    person, website, software, _code = nodes(f)
    url = SITE + path
    crumbs = [('RCV', SITE + '/'), ('User guide', SITE + '/guide/')] + ([] if name == 'index.html' else [(crumb, url)])
    article = {'@type': 'TechArticle', '@id': url + '#article', 'headline': title, 'description': desc, 'url': url,
               'mainEntityOfPage': url, 'inLanguage': 'en', 'isPartOf': {'@id': SITE + '/#website'},
               'about': {'@id': SITE + '/#software'}, 'author': {'@id': SITE + '/#developer'},
               'publisher': {'@id': SITE + '/#developer'}, 'dateModified': f['date']}
    tags = '\n'.join(['<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">',
                      social(title, desc, url, 'article'),
                      jsonld([article, breadcrumb(crumbs), slim(software), website, person])])
    return replace_block(s, tags, '</head>')


# ---------------------------------------------------------------------------------- text files, redirects
def build_text(src, f, name):
    s = (ROOT / 'scripts' / 'seo' / (name + '.in')).read_text(encoding='utf-8')
    values = dict(f, faq='\n'.join(f'- {q} {long}' for q, _a, long in src.faq()))
    for k, v in values.items():
        if isinstance(v, str):
            s = s.replace('{{' + k + '}}', v)
    left = re.findall(r'\{\{\w+\}\}', s)
    if left:
        stop(f'unknown placeholder(s) in scripts/seo/{name}.in: {sorted(set(left))}')
    return s


def build_sitemap():
    rows = [(p['path'], (p.get('file') or p['id'] + '.html',)) for p in PAGES if p.get('index', True)]
    rows += [(GUIDE[n][0], ('guide/' + n,)) for n in GUIDE]
    body = '\n'.join(f'  <url><loc>{SITE}{u}</loc><lastmod>{lastmod(*files)}</lastmod></url>' for u, files in rows)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            + body + '\n</urlset>\n')


def build_redirects():
    s = (ROOT / '_redirects').read_text(encoding='utf-8')
    if R_BEGIN not in s or R_END not in s:
        stop(f'_redirects has no "{R_BEGIN}" ... "{R_END}" block')
    rows = [('/index.html', '/'), ('/index', '/')]
    for p in PAGES[1:]:
        rows += [(p['path'] + '.html', p['path']), (p['path'] + '/', p['path'])]
    rows += [('/guide', '/guide/'), ('/guide/index.html', '/guide/'), ('/guide/index', '/guide/')]
    for n in GUIDE:
        if n != 'index.html':
            rows += [(GUIDE[n][0] + '.html', GUIDE[n][0]), (GUIDE[n][0] + '/', GUIDE[n][0])]
    block = '\n'.join(f'{a:<24}{b:<20}301' for a, b in rows)
    a, b = s.index(R_BEGIN) + len(R_BEGIN), s.index(R_END)
    return s[:a] + '\n' + block + '\n' + s[b:]


def main():
    check = '--check' in sys.argv[1:]
    src = Source()
    f = src.facts()
    out = {'assets/site.css': src.css, 'assets/site.js': src.js}
    for p in PAGES:
        out[p.get('file') or p['id'] + '.html'] = build_page(src, f, p)
    for name in GUIDE:
        out['guide/' + name] = build_guide(src, f, name)
    out['llms.txt'] = build_text(src, f, 'llms.txt')
    out['llms-full.txt'] = build_text(src, f, 'llms-full.txt')
    out['_redirects'] = build_redirects()
    changed = []

    def put(name, text):
        p = ROOT / name
        if not p.exists() or p.read_text(encoding='utf-8') != text:
            changed.append(name)
            if not check:
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(text, encoding='utf-8')
    for name, text in out.items():
        put(name, text)
    put('sitemap.xml', build_sitemap())      # last: its dates depend on whether the pages above have just changed
    print(f"RCV {f['version']} ({f['date']}), {len(f['files'])} download files; {len(PAGES)} pages, "
          f"{len(src.faq())} questions; citation: {f['citation']} {f['cite_url']}")
    if f['cite_version'] and f['cite_version'] != f['version']:
        print(f"note: the citation on the page is of version {f['cite_version']}, the downloads are {f['version']}")
    if not f['cite_version']:
        print('note: the citation names no version (the DOI of all versions): put the Zenodo record of '
              f"{f['version']} into \"How to cite\" of {SOURCE}, cite/RCV.bib and cite/RCV.ris when Zenodo has made it")
    print(('out of date: ' if check else 'written: ') + (', '.join(changed) or 'nothing, all up to date'))
    return 1 if check and changed else 0


if __name__ == '__main__':
    sys.exit(main())
