#!/usr/bin/env python3
"""Browser sweep of every main screen in demo mode (no backend). Fails on uncaught page errors, error boundaries,
blank pages and "not found". Usage:  npx vite --port 5188 &  python3 scripts/e2e-demo-sweep.py [http://127.0.0.1:5188]"""
import re, sys
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5188'
TEACHER = ['/teacher', '/teacher/students', '/teacher/courses', '/teacher/courses/c1', '/teacher/classes', '/teacher/classes/k1', '/teacher/questions',
  '/teacher/questions/new', '/teacher/questions/import', '/teacher/lessons', '/teacher/assignments', '/teacher/assignments/new', '/teacher/review']
TEACHER += [f'/teacher/assignments/{a}' for a in ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8']]
TEACHER += [f'/teacher/assignments/{a}/review' for a in ['a1', 'a2', 'a6', 'a7', 'a8']]
STUDENT = ['/student', '/student/subjects', '/student/library', '/student/board'] + [f'/student/assignments/{a}' for a in ['a1', 'a2', 'a4', 'a5', 'a6', 'a7', 'a8']]   # a3 is a draft: not visible to students (correct)
BAD = re.compile(r'משהו השתבש|לא נמצא|Something went wrong|ReferenceError|TypeError')
fails = []
def go(pg, path):
    pg.evaluate("p=>{window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate'))}", path); pg.wait_for_timeout(700)
def sweep(p, entry, paths, vp):
    b = p.chromium.launch(); pg = b.new_context(viewport=vp, locale='he-IL').new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + entry); pg.wait_for_timeout(1500)
    for path in paths:
        errs.clear(); go(pg, path)
        body = pg.inner_text('body'); bad = BAD.search(body)
        if errs or bad or len(body.strip()) < 40: fails.append((entry, vp['width'], path, errs[:2], bad.group(0) if bad else ''))
    b.close()
with sync_playwright() as p:
    for vp in ({'width': 1280, 'height': 900}, {'width': 390, 'height': 800}):
        sweep(p, '/?demo=1', TEACHER, vp); sweep(p, '/?demo=student', STUDENT, vp)
print('screens x viewports checked:', 2 * (len(TEACHER) + len(STUDENT)))
for f in fails: print('FAIL', f)
sys.exit(1 if fails else 0)
