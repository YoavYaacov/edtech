# תקן תצוגה לשיעורונים ("הבנתי")

מפרט קצר לשיעורון חדש שתומך בהגדרות התצוגה והנגישות של המשתמש. מתווסף על [`../lesson-package-format.md`](../lesson-package-format.md). קובץ התחלה: [`lesson-template.html`](lesson-template.html).

## איך זה עובד
1. השיעורון מצהיר: `<meta name="hevanti-display" content="1">` ב־`<head>`. **בלי ההצהרה השיעורון מוצג בדיוק כפי שנכתב** (שיעורונים ישנים לא משתנים).
2. האפליקציה מוסיפה ל־`<html>` מאפיינים ומשתני CSS, וטוענת גיליון בסיס עם משתנים (`--hv-*`). שינוי הגדרה בזמן הצפייה מתעדכן מיד, בלי טעינה מחדש.
3. התקשורת היא בערוץ ה־`postMessage` המאומת הקיים (אסימון + חלון). אין הרשאות נוספות ל־sandbox.

## חוקים לכותב (או ל־AI שמייצר)
- **גופן:** האפליקציה טוענת בכל שיעורון (גם בלי ההצהרה) את Rubik המקומי שלה (משקלים 300–900, עברית ולטינית) ואת גופן הקוד. לא מטמיעים גופן בשיעורון ולא מקשרים ל־Google Fonts או ל־CDN (ה־CSP חוסם). ב־`body`: `font-family: var(--hv-font, "Rubik", "Segoe UI", Arial, sans-serif)`, או לא להגדיר גופן בכלל. כפתורים ושדות יורשים אוטומטית; אם מגדירים `font` לכפתור, רק `font: inherit`. קוד (`code`, `pre`, `kbd`, `samp`): `var(--hv-font-code)` (מוגדר אוטומטית). לא להשתמש ב־`* { font-family: … }`, כי זה דורס גם את גופן הקוד. פירוט: סעיף "גופנים" למטה.
- **צבעים:** רק `var(--hv-bg | --hv-surface | --hv-sunken | --hv-text | --hv-muted | --hv-border | --hv-primary | --hv-on-primary | --hv-ok | --hv-warn | --hv-bad | --hv-focus)`. אין צבעי טקסט או רקע קשיחים.
- **גדלים:** `rem`/`em` בלבד לטקסט, ריווחים ומיכלים (לא `px`), כדי שגודל הגופן יעבוד. אין `100vh` — `var(--hv-vh)`.
- **שרטוטים, גרפים, תרשימים, אוטומטים:** בתוך `<figure>` (רקע `--hv-figure-bg` בהיר קבוע) ובצבעי **`--hv-c1`…`--hv-c6`** (זהים בכל מצב). כך משמעות הצבע (למשל "כחול = עולה") לא משתנה במצב כהה. אל תסתמכו על צבע בלבד: הוסיפו תווית, סגנון קו או סימון. לכל SVG: `role="img"` ו־`aria-label`.
- **אנימציה:** הכול ב־CSS (`transition`/`animation`) — היא מצומצמת אוטומטית כשהוגדרה "הפחתת אנימציות". אנימציה ב־JS: בדקו `Hevanti.display.get().motion`.
- **נוסחאות/קנבס:** אם מציירים ידנית, צרו מחדש ב־`Hevanti.display.onChange`.
- **מובייל:** אין גלישה אופקית ב־320px; כפתורים בגובה ≥ 2.75rem.
- **נגישות:** ניגודיות טקסט ≥ 4.5:1 לפי המשתנים (הם מאומתים; צבעים משלכם — לא). פוקוס גלוי (ברירת המחדל מוגדרת). כותרות לפי סדר.

## מה האפליקציה מעבירה (`Hevanti.display.get()`)
`{ theme: 'light'|'dark', font: 1..4, contrast: bool, soft: bool, reading: bool, motion: bool }`
מאפיינים על `<html>`: `data-hv-theme`, `data-hv-font`, `data-hv-contrast="high"`, `data-hv-soft="on"`, `data-hv-reading="relaxed"`, `data-hv-motion="reduce"`. משתנים: `--hv-font-scale` (1 / 1.125 / 1.25 / 1.5), `--hv-lh`.

## גופנים
- `buildSrcdoc` מזריק לכל שיעורון `<style id="hv-fonts">` לפני הסגנונות של השיעורון: `@font-face` ל־`"Rubik"` (קובצי woff2 מ־`src/assets/fonts/rubik`, רישיון OFL, מוטמעים כ־`data:` — ה־CSP `font-src data:` לא השתנה), והמשתנים `--hv-font` ו־`--hv-font-code`.
- ברירות מחדל ב־`:where()` (משקל אפס), כך שסגנון של השיעורון גובר: `html` → `var(--hv-font)`; `button, input, select, textarea, optgroup` → `font-family: inherit`; `code, pre, kbd, samp` → `var(--hv-font-code)`.
- שיעורון שמגדיר במפורש גופן אחר (למשל `system-ui` או `Noto Sans Hebrew`) יוצג בגופן שבחר. כדי לקבל Rubik: `var(--hv-font)` או `"Rubik"`.
- `--hv-font` = `"Rubik", "Segoe UI", "Arial Hebrew", Arial, sans-serif`; `--hv-font-code` = `"Cascadia Code", Consolas, "SFMono-Regular", Menlo, "Courier New", monospace` (כמו באפליקציה).

## פרומפט מוכן ל־AI (להדביק בתחילת הבקשה)
> צור שיעורון "הבנתי" כקובץ HTML בודד לפי `lesson-package-format.md` ו־`LESSON_DISPLAY_STANDARD.md`, והתחל מ־`lesson-template.html`. כלול `<meta name="hevanti-display" content="1">`. השתמש רק במשתני `--hv-*` לצבעים וב־rem לגדלים. גופן: `var(--hv-font)` ל־body וקוד ב־`var(--hv-font-code)`; אל תטמיע גופן ואל תקשר ל־Google Fonts (האפליקציה מספקת Rubik). שרטוטים וגרפים בתוך `<figure>` בצבעי `--hv-c1..c6` בלבד, עם תווית וטקסט חלופי. אין משאבים חיצוניים, אין `localStorage`, אין `100vh`. בדוק שהשיעורון קריא ללא שבירה במצב כהה, בגודל גופן "ענק", ב־320px, ובניגודיות גבוהה.

## מגבלות
- נבדק אוטומטית: הצהרה → גיליון בסיס ומאפיינים; בלי הצהרה → ללא שינוי; הודעות עם אסימון שגוי נדחות; אין טעינה מחדש של שיעורון בשינוי הגדרה. **לא נבדק:** שיעורון אמיתי ארוך בקורא מסך ובמכשירים.
- שיעורונים קיימים (שני שיעורוני הדוגמה) לא מומרים ולא נמחקו.
- הכלי `hevanti-lesson-builder` (skill נפרד) עדיין אינו מפיק את ההצהרה; נדרש עדכון שלו בנפרד.
