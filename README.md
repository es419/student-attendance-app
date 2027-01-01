# נוכחות

אפליקציית PWA סטטית בעברית (RTL) למעקב נוכחות, שעות ושכר משוער, עם
סנכרון לחשבון Supabase ובוט Telegram נלווה. אין framework ואין שלב
build: קבצי ה־frontend מוגשים כמו שהם.

- **מפת מבנה וחוזים:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) —
  שכבות, קבצים, מפתחות נתונים, זרימת נתונים, העלאת גרסה ומה אסור לשבור.
- **גרסה נוכחית:** המקור הוא [`release.json`](release.json)
  (בעת כתיבה: 2.1.0, בנייה 36). היסטוריה מלאה ב־[CHANGELOG.md](CHANGELOG.md).
- **חיבור Telegram:** [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md).
- **ביצועים:** [PERFORMANCE.md](PERFORMANCE.md).

## מבנה בקצרה

| חלק | קבצים |
|---|---|
| מעטפת PWA | `index.html` (טוען 13 סקריפטים בסדר קבוע), `manifest.json`, `sw.js`, `release.json`/`release.js`, `fonts/`, `icon.svg` (+ `icon-*.png` גיבוי) |
| לוגיקה טהורה (UMD, בלי DOM/רשת) | `calc.js` (שעות ושכר), `planner.js` (תכנון), `records.js` (רשומות/סינון), `report.js` (PDF), `viewport.js` (גאומטריית מסך) |
| אפליקציה | `state.js` (הצהרות ה־state המשותף), `app.js` (מרכזי: Supabase, רינדור, ייצוא), `enhancements.js`, `planner-ui.js`, `updates.js`, `polish.js` — חולקים גלובלים (ראו `docs/ARCHITECTURE.md`) |
| עיצוב | `styles.css` + `polish.css` |
| ספריות מקומיות | `vendor/supabase.js` (נטען מיד), `vendor/xlsx.full.min.js` (עצל, רק בייצוא Excel) — בלי CDN |
| Backend | Supabase: Auth, `kv_store` (JSON לפי מפתח), `push_subscriptions`, `break_reminders`, טבלאות Telegram; Edge Function ב־`supabase/functions/attendance-telegram/`; מיגרציות ב־`supabase/migrations/` |
| בדיקות/CI | `tests/` (`node:test`), `scripts/browser-smoke.cjs` + `scripts/viewport-smoke.cjs` (Playwright), `.github/workflows/test.yml` |

הנתונים נשמרים ב־`kv_store` לפי מפתח: `settings` (כולל
`settings.workPlan`), `attendance:YYYY-MM` (ימים + היסטוריית שינויים עד
500 לחודש), `payslip:YYYY-MM` ו־`activeSession`. הבוט קורא וכותב אותם
מפתחות. פירוט מלא במסמך הארכיטקטורה.

## הרצה מקומית

```powershell
py -m http.server 8000
```

ואז לפתוח `http://localhost:8000`. שימו לב: התחברות ונתונים עובדים מול
פרויקט ה־Supabase החי; לבדיקות משתמשים בחשבון מדומה בלבד.

## בדיקות

```sh
npm test            # בדיקות לוגיקה ואמינות (node:test)
npm run test:browser  # Playwright Chromium, כולל עדכון Service Worker
npm run test:webkit   # Playwright WebKit במידות iPhone
```

בדיקות דפדפן דורשות תחילה `npm ci` ו־`npx playwright install chromium`
(או `webkit`). אפשר להגדיר `PLAYWRIGHT_CHROMIUM_EXECUTABLE` לדפדפן מותקן.
הבדיקות מכסות חישובי שכר (רגילות, 125%, 150%, תקרה, הפסקות, מחלה,
משמרת לילה/נשכחה), תכנון, רשומות, כשלי שמירה וניסיונות חוזרים, מעבר
חודש/חשבון, מחוות, פעולות בוט, Service Worker ו־viewport. הן רצות גם
ב־GitHub Actions בכל push ו־PR, יחד עם `npm run release:check`.
הן אינן מחליפות בדיקת iPhone אמיתי או חשבון Supabase חי.

## התנהגות שחשוב לא לשבור

- משמרת חוצת חצות (למשל 22:00–06:00) נשמרת ומחושבת נכון. משמרת פתוחה
  מעל 16 שעות נחשבת "נשכחה": לא מנחשים שעת יציאה, מבקשים להזין או לבטל.
- רישום אחד ליום; רישום קיים חוסם כניסה מהירה נוספת, באפליקציה ובבוט.
  החתמת יציאה משמרת הערות ותגיות ומסרבת לדרוס רישום אחר.
- שעת כניסה/הפסקה/יציאה נקבעת ברגע הלחיצה, לא בסיום בקשת הרשת.
- עריכות באותו טאב עוברות בתור וקוראות תחילה את העדכני מהשרת; הצלחה
  מוצגת רק אחרי כתיבה מאושרת, וכשל משאיר טיוטה/משמרת פעילה לניסיון חוזר.
  כתיבה בו־זמנית ממכשירים שונים עדיין אינה טרנזקציה אטומית.
- מעבר חודש מחליף נתונים רק אחרי טעינה מוצלחת; תשובות מאוחרות לחשבון או
  חודש אחרים נזנחות. מחיקת יום ניתנת לביטול לכמה שניות, וגם מההיסטוריה.
- טעינה: אם קיים snapshot מקומי, המסך מוצג מיד והסנכרון ברקע; אחרת
  מסך הטעינה נשאר רק עד הבקשה הראשונית ל־Supabase. שכבת loading אחת.
- תכנון ימי העבודה (`settings.workPlan`) אינו רישום נוכחות ואינו נכנס
  לשכר או לייצוא; הוא רק קובע שעת יציאה צפויה במשמרת פעילה.
- דוח PDF חודשי נבנה במכשיר בלבד וכולל את כל החודש גם תחת סינון.

## עדכוני גרסה

`release.json` הוא מקור הגרסה, הבנייה והשינויים. אחרי עריכתו:

```sh
npm run release:build
npm run release:check
npm test
npm run test:browser
```

הבנייה מסנכרנת את `package.json`, קובץ הנעילה, `release.js`, כתובות
הנכסים ב־`index.html` ושם המטמון ב־`sw.js` — לא עורכים אותם ידנית.
ה־Service Worker מוריד את מעטפת הגרסה החדשה בשלמותה וממתין לאישור
"עדכן עכשיו"; טיוטה פתוחה חוסמת טעינה מחדש, ואם ההורדה נכשלת הגרסה
הישנה נשארת פעילה.

## Telegram companion

הבוט תומך בכניסה, יציאה, הפסקה/חזרה, סטטוס, סיכום יום ודוח חודש, על
אותו חשבון ואותם נתונים. החיבור נעשה בקוד חד־פעמי מהגדרות האפליקציה;
התקנה מלאה ב־[TELEGRAM_SETUP.md](TELEGRAM_SETUP.md).

שינוי קוד הבוט ב־GitHub **אינו פורס** את ה־Edge Function — אחרי שינוי
ב־`supabase/functions/attendance-telegram/` חייבים לפרוס מחדש ב־Supabase.
לא שומרים Bot Token בקוד או ב־Git.

## אבטחה

- האפליקציה מתחברת עם המפתח הציבורי של Supabase, ולכן **RLS הוא ההגנה
  היחידה על הנתונים**. המדיניות נמצאת ב־
  `supabase/migrations/20260929_core_tables_rls.sql` (ל־`kv_store`,
  `push_subscriptions`, `break_reminders`) ובמיגרציית Telegram.
  בדקו בדשבורד שהיא מופעלת; המיגרציות אינן יוצרות את טבלאות הליבה.
- ה־webhook של Telegram סגור כברירת מחדל: בלי `TELEGRAM_WEBHOOK_SECRET`
  הפונקציה מסרבת לכל בקשה.
- ביציאה מהחשבון נמחק ה־snapshot המקומי של נתוני השכר.
