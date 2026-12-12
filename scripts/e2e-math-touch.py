#!/usr/bin/env python3
"""Real-browser regression for the formula editor: phone (touch emulation + IME events) AND computer (hardware keyboard).
Needs `vite --port 5188` running. Chromium only: it cannot replace a check on a real Android phone (see docs)."""
import sys
from playwright.sync_api import sync_playwright
B = 'http://127.0.0.1:5188'
fails = []
def check(name, got, want):
    ok = got == want; print(('PASS' if ok else 'FAIL'), name, '->', repr(got), '' if ok else f'(want {want!r})')
    if not ok: fails.append(name)
def nav(pg, p):
    pg.evaluate("p=>{history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate'))}", p); pg.wait_for_timeout(1200)
def lx(pg): return pg.evaluate("document.querySelector('math-field')?.getValue('latex')")
def clear(pg): pg.evaluate("document.querySelector('math-field').setValue('')")
def ime(cdp, mode, text):
    if mode == 'plain':
        for ch in text: cdp.send('Input.insertText', {'text': ch})
    elif mode == 'word':   # predictive keyboard: letters(+digits) are a composing word, committed by the next operator
        w = ''
        for ch in text:
            if ch.isalpha() or (w and ch.isdigit()):
                w += ch; cdp.send('Input.imeSetComposition', {'text': w, 'selectionStart': len(w), 'selectionEnd': len(w)})
            else:
                if w: cdp.send('Input.insertText', {'text': w}); w = ''
                cdp.send('Input.insertText', {'text': ch})
        if w: cdp.send('Input.insertText', {'text': w})
    elif mode == 'all':    # worst case: everything stays in one composing string
        w = ''
        for ch in text:
            w += ch; cdp.send('Input.imeSetComposition', {'text': w, 'selectionStart': len(w), 'selectionEnd': len(w)})
        cdp.send('Input.insertText', {'text': w})
def bs(cdp, n=1):
    for _ in range(n):
        for t in ('keyDown', 'keyUp'): cdp.send('Input.dispatchKeyEvent', {'type': t, 'key': 'Backspace', 'code': 'Backspace', 'windowsVirtualKeyCode': 8})
        cdp.send('Input.insertText', {'text': ''}) if False else None
CASES = [('x4', 'x4'), ('x-4', 'x-4'), ('2x-4', '2x-4'), ('x4-3', 'x4-3'), ('3x-4=2', '3x-4=2'), ('x^2', 'x^2'), ('(x+1)', '(x+1)'),
         ('x4--4', 'x4--4'), ('44', '44'), ('1/2', r'\frac12')]
with sync_playwright() as p:
    b = p.chromium.launch()
    # ---- phone
    ctx = b.new_context(**p.devices['Pixel 7'], locale='he-IL'); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); cdp = ctx.new_cdp_session(pg)
    pg.goto(B + '/?demo=student'); pg.wait_for_timeout(1500); nav(pg, '/student/assignments/a2')
    pg.locator('button[title^="נוסחה"]').first.click(); pg.wait_for_timeout(1500)
    ph = pg.locator('textarea[class*=phoneInput]')
    check('phone: uses hidden field', ph.count(), 1)
    for mode in ('plain', 'word', 'all'):
        for text, want in CASES:
            clear(pg); ph.focus(); ime(cdp, mode, text); pg.wait_for_timeout(120); check(f'phone/{mode}: {text}', lx(pg), want)
    for mode in ('plain', 'word'):
        clear(pg); ph.focus(); ime(cdp, mode, 'x4-3'); pg.wait_for_timeout(50); bs(cdp, 2); ime(cdp, mode, '+5'); pg.wait_for_timeout(120)
        check(f'phone/{mode}: delete 2 then replace', lx(pg), 'x4+5')
        clear(pg); ph.focus(); ime(cdp, mode, '12'); pg.wait_for_timeout(900); ime(cdp, mode, '3'); pg.wait_for_timeout(100)   # after the idle refill
        check(f'phone/{mode}: typing after idle refill', lx(pg), '123')
        clear(pg); ph.focus(); ime(cdp, mode, 'a'); bs(cdp, 6); pg.wait_for_timeout(100); ime(cdp, mode, 'b'); pg.wait_for_timeout(100)
        check(f'phone/{mode}: Backspace on an empty formula then type', lx(pg), 'b')
    # palette keys while the phone keyboard is the input (power, fraction, brackets), then insert into the text
    clear(pg); ph.focus(); ime(cdp, 'plain', 'x'); pg.locator('button[title="חזקה"]').click(); ime(cdp, 'plain', '2'); pg.wait_for_timeout(100)
    check('phone: palette power then digit', lx(pg), 'x^2')
    pg.get_by_role('button', name='הוספה').first.click() if pg.get_by_role('button', name='הוספה').count() else None
    pg.wait_for_timeout(300)
    ta = pg.locator('textarea').first
    check('phone: formula lands in the answer as $…$', '$x^2$' in ta.input_value(), True)
    # text -> formula -> text switching keeps the surrounding text
    ta.fill(''); ta.focus(); cdp.send('Input.insertText', {'text': 'ans '})
    pg.locator('button[title^="נוסחה"]').first.click(); pg.wait_for_timeout(1200)
    ime(cdp, 'plain', 'y-1'); pg.get_by_role('button', name='הוספה').first.click(); pg.wait_for_timeout(300)
    cdp.send('Input.insertText', {'text': ' ok'}); pg.wait_for_timeout(100)
    check('phone: text + formula + text', ta.input_value().strip(), 'ans $y-1$ ok')
    check('phone: no page errors', errs, [])
    ctx.close()
    # ---- computer: hardware keyboard, unchanged behaviour
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='he-IL'); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + '/?demo=student'); pg.wait_for_timeout(1500); nav(pg, '/student/assignments/a2')
    pg.locator('button[title^="נוסחה"]').first.click(); pg.wait_for_timeout(1500)
    check('desktop: no hidden phone field', pg.locator('textarea[class*=phoneInput]').count(), 0)
    for text, want in CASES:
        clear(pg); pg.evaluate("document.querySelector('math-field').focus()"); pg.keyboard.type(text, delay=15); pg.wait_for_timeout(100); check(f'desktop: {text}', lx(pg), want)
    clear(pg); pg.evaluate("document.querySelector('math-field').focus()"); pg.keyboard.type('x4-3'); pg.keyboard.press('Backspace'); pg.keyboard.press('Backspace'); pg.keyboard.type('+5')
    check('desktop: delete + replace', lx(pg), 'x4+5')
    check('desktop: no page errors', errs, [])
    ctx.close(); b.close()
print('\nFAILED:' if fails else '\nALL PASS', fails if fails else '')
sys.exit(1 if fails else 0)
