// The Worker of www.rnaconfviewer.com. Everything is static (index.html, guide/, images/, _redirects) and is
// served by Cloudflare's static assets directly; only these addresses reach this script
// (run_worker_first in wrangler.jsonc):
//
//   POST /api/feedback     a comment from the Feedback tab -> D1 database FEEDBACK_DB   (feedback.js)
//   GET, POST /api/likes   the thumbs-up button of the home page -> the same database   (likes.js)
//   /admin/feedback        the comments, for the site owner (password)                  (admin.js)
//   /admin/stats           download counts and visitor numbers, for the site owner      (admin.js)
//
// Every address under /admin/ asks for the password, so the files in admin/ (admin/stats.json) are never
// served as plain static files.

import * as feedback from './feedback.js';
import * as likes from './likes.js';
import * as admin from './admin.js';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const context = { request, env, ctx };
    if (pathname === '/api/feedback') {
      return request.method === 'POST' ? feedback.onRequestPost(context) : feedback.onRequest(context);
    }
    if (pathname === '/api/likes') return likes.onRequest(context);
    if (pathname === '/admin' || pathname.startsWith('/admin/')) return admin.onRequest(context);
    return env.ASSETS.fetch(request);
  },
};
