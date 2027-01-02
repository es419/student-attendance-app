# ארכיטקטורת נוכחות — מפה ותיעוד

מסמך זה מתאר את המבנה הקיים של `es419/student-attendance-app` כפי שהוא,
כדי ששינוי עתידי ייעשה בלי לשבור נתונים חיים, עדכון גרסה או חוזים מול
Supabase ו־Telegram. הוא אינו תוכנית שכתוב: אין כאן framework, אין bundler
ואין שלב build ל־frontend.

מקור האמת למספר הגרסה הוא [`release.json`](../release.json)
(בעת כתיבת המסמך: 2.2.14, בנייה 51). היסטוריית שינויים נמצאת
ב־[`CHANGELOG.md`](../CHANGELOG.md).

## תמונה כללית

```text
┌──────────────────────────── דפדפן / PWA מותקנת ────────────────────────────┐
│ index.html ── טוען CSS ו־13 סקריפטים בסדר קבוע (בלי מודולים, בלי bundler) │
│                                                                             │
│ לוגיקה טהורה (UMD):  calc.js · planner.js · records.js · report.js        │
│                      viewport.js                                            │
│ שכבת אפליקציה:       state.js (הצהרות state משותף) + app.js (מרכזי)       │
│                      enhancements.js + planner-ui.js + updates.js +        │
│                      polish.js  (חולקים גלובלים; ראו חוזה state.js)         │
│ מעטפת offline:       sw.js + manifest.json + release.js                     │
│ ספריות מקומיות:      vendor/supabase.js (נטען מיד) · XLSX (נטען בעצלתיים) │
└──────────────┬──────────────────────────────────────────────┬───────────────┘
               │ מפתח ציבורי + RLS                            │ webhook
               ▼                                              ▼
┌────────────────────────────── Supabase ─────────────────────────────────────┐
│ Auth · kv_store (JSON לפי מפתח, לפי user_id)                                │
│ push_subscriptions · break_reminders                                        │
│ telegram_links · telegram_link_codes                                        │
│ Edge Function: supabase/functions/attendance-telegram/index.ts (בוט)        │
└─────────────────────────────────────────────────────────────────────────────┘
```

האפליקציה היא PWA סטטית (למשל GitHub Pages): קבצי ה־frontend מוגשים כמו
שהם. כל הנתונים האישיים נמצאים ב־Supabase תחת חשבון המשתמש; אין שרת
אפליקציה משלנו מלבד ה־Edge Function של הבוט.

## שכבות וקבצים

### מעטפת וטעינה

| קובץ | תפקיד |
|---|---|
| `index.html` | מבנה המסך וטעינת כל הנכסים. טוען 13 סקריפטים בסדר קבוע (ראו למטה) ושני קבצי CSS. כתובות נכסים רבות נושאות `?v=<version>-b<build>` שמסונכרן על ידי סקריפט הגרסה. |
| `manifest.json` | הגדרות PWA: שם, אייקונים, `standalone`, RTL/עברית וקיצורי `?action=clockin` / `?action=clockout` (רק מסמנים כפתור; האישור נשאר בלחיצה ארוכה). |
| `sw.js` | Service Worker: precache של מעטפת הגרסה (`APP_SHELL`), ניווט cache-first, `release.json` תמיד `no-store`, והצגת התראות push. עדכון ממתין לאישור משתמש — ראו "עדכון גרסה". |
| `release.json` | **מקור האמת היחיד** לגרסה, בנייה, תאריך ורשימת שינויים. |
| `release.js` | נוצר אוטומטית מ־`release.json` (`window.AttendanceRelease`, קפוא). לא עורכים ידנית. |
| `scripts/release.cjs` | מסנכרן מ־`release.json` את `release.js`, `package.json`, `package-lock.json`, כתובות הנכסים ב־`index.html` ושם המטמון ב־`sw.js`. `--check` נכשל אם משהו לא מסונכרן. |
| `fonts/` | Heebo מקומי (עברית + לטינית) ורישיון OFL. בלי CDN, זמין offline. |
| `icon-*.png` | אייקון האפליקציה (PNG: 180 ל־iOS, 192/512 להתקנה ולתוך האפליקציה; אלה חלק ממעטפת ה־precache). `icon-1024.png` נשמר כקובץ מקור ברזולוציה גבוהה ליצירת גדלים עתידיים — הוא אינו מוזכר ב־manifest ואינו חלק מה־precache, ואין למחוק אותו בלי לוודא שיש מקור אחר. |

סדר טעינת הסקריפטים ב־`index.html` הוא חוזה, לא פרט קוסמטי:

```text
vendor/supabase.js → calc.js → planner.js → state.js → planner-ui.js →
release.js → records.js → report.js → enhancements.js → updates.js →
viewport.js → app.js → polish.js
```

חלק מהקבצים מגדירים פונקציות שייקראו רק אחרי ש־`app.js` נטען ומאתחל
את המצב. שינוי סדר, או הפיכה ל־`type="module"` / `defer`, עלול לשבור
את האתחול בשקט. הסדר נאכף בבדיקה `tests/load-order.test.js`.

### חוזה הגלובלים (`state.js`)

הסקריפטים הקלאסיים חולקים scope גלובלי אחד, בלי מודולים. ההצהרות של
ה־state המשותף והמשתנה מרוכזות ב־`state.js`, שנטען לפני `planner-ui.js`,
`enhancements.js` ו־`app.js` — כך כל הצהרה מאותחלת לפני כל צרכן, והצרכנים
קוראים/כותבים רק בתוך פונקציות ומטפלי אירועים, לא בזמן טעינה:

- מצב ליבה: `settings`, `currentDate`, `monthData`, `payslipActual`,
  `viewMode`, `activeTab`, `payslipOpen`, `activeSession`, `currentUserId`.
- דגלי עסוק שחוצים קבצים: `shiftActionBusy`, `settingsSaving`
  (נקראים ב־`isUpdateSafe` של `enhancements.js`).
- מצב עורך/סינון/טיוטות ומחוון שמירה (הוצהר בעבר ב־`enhancements.js`):
  `shiftSearch`, `shiftFilter`, `salaryDetailsOpen`, `entryOriginalDate`,
  `entryEntrySnapshot`, `historyBusy`, `reportBusy`, `entrySaving`,
  `settingsDirty`, `payslipDirty`, `payslipDraft`, `savePending`,
  `lastSaveState`, `lastSavedAt`.
- מצב מתכנן: `plannerOpen` (הוצהר בעבר ב־`planner-ui.js`).

`state.js` מכיל הצהרות בלבד — בלי DOM, רשת, אחסון או לוגיקה — עם אותם
ערכי ברירת מחדל כמו קודם. הצהרה כפולה של שם מ־`state.js` בקובץ אחר היא
`SyntaxError` שמפיל את כל העמוד; `tests/load-order.test.js` בודק שכל שם
מוצהר פעם אחת בלבד, ב־`state.js`.

מה **לא** עבר ל־`state.js`, במכוון: `monthChangeBusy`, `insightsRequestId`
ו־`foregroundRefreshPromise` נשארים ב־`app.js`, כי `tests/reliability.test.js`
מחלץ מקטעי `app.js` ב־`node:vm` בעיגון על ההצהרות האלה. קבועים ועזרים
(`HE_MONTHS`, `TAG_LABELS`, `monthKey`, `$`, `DEFAULT_SETTINGS` וכדומה)
נשארים ב־`app.js` — הם אינם state משתנה. `updates.js` ו־`polish.js` הם
IIFE סגורים: `updates.js` נוגע רק ב־`window.AttendanceRelease`,
ב־`window.isUpdateSafe` וב־`showToast` (עם בדיקת `typeof`), ו־`polish.js`
אינו קורא או כותב גלובלים של האפליקציה.

### לוגיקה טהורה (UMD, בלי DOM ובלי רשת)

הקבצים האלה נטענים גם בדפדפן (כגלובל) וגם ב־Node לבדיקות
(`module.exports`). זו הדרך היחידה שבה בדיקות היחידה נוגעות בלוגיקה.

| קובץ | גלובל | תפקיד |
|---|---|---|
| `calc.js` | `AttendanceCalc` | חישובי שעות ושכר: רגילות/125%/150%, תקרה, הפסקות (כולל מכסה פטורה), מחלה, משמרת חוצת חצות. משמרת מעל 16 שעות נחשבת "נשכחה" ואינה מנוחשת. כולל עזרי `settingsSnapshot`/`settingsForMonth` (הגדרות קפואות לחודש). |
| `planner.js` | `AttendancePlanner` | תכנון ימי עבודה: יעד חודשי, שעות שבועיות, חריגים לפי תאריך, ושעת יציאה צפויה. התכנון אינו רישום נוכחות ואינו נכנס לשכר או לייצוא. |
| `records.js` | `AttendanceRecords` | עזרי רשומות: שיבוט, השוואה קנונית, עיצוב שעות (עשרוני/שעון), חיפוש וסינון משמרות. |
| `report.js` | `AttendanceReport` | בניית PDF חודשי מתמונות JPEG שנוצרות בדפדפן (שמירה על עיצוב עברית/RTL). בלי שירות חיצוני. |
| `viewport.js` | `AttendanceViewport` | חוזה גאומטריית המסך של המעטפת (כולל טיפול ב־iOS standalone). אסור "לתקן" גובה לפי גובה מסך, `100lvh` או ניחוש דגם אייפון. |

**כלל:** לא מוסיפים ל־`calc.js` (ולשאר הטהורים) DOM, רשת, `localStorage`
או תלות בגלובלים של האפליקציה. אם חישוב צריך נתון חדש — מעבירים אותו
כפרמטר.

### שכבת האפליקציה (תלויה בגלובלים)

| קובץ | תפקיד |
|---|---|
| `state.js` | חוזה ה־state המשותף: הצהרות בלבד של המצב המשתנה ש־`app.js`, `enhancements.js` ו־`planner-ui.js` חולקים (ראו "חוזה הגלובלים" למעלה). נטען לפני שלושתם. |
| `app.js` (~2,950 שורות) | לב האפליקציה: התחברות Supabase, קריאה/כתיבה של `kv_store`, רינדור מסכים ב־`innerHTML`, פעולות משמרת, הגדרות וייצוא. רוב הפונקציות שהקבצים האחרים משתמשים בהן מוגדרות כאן כגלובלים; ה־state המשותף מוצהר ב־`state.js`. |
| `enhancements.js` | תוספות ממשק מעל `app.js`: חיווי שמירה/סנכרון, חיפוש וסינון, היסטוריית שינויים, השוואת תלוש, שכפול יום ועוד. קורא וכותב את ה־state מ־`state.js` ופונקציות מ־`app.js`. |
| `planner-ui.js` | טופס תכנון ימי העבודה בהגדרות ורמז שעת היציאה במשמרת פעילה. משתמש ב־`AttendancePlanner` ובגלובלים (`settings`, `monthData`, `activeSession`). |
| `updates.js` | צד הלקוח של עדכון גרסה: רישום ה־Service Worker, באנר "עדכון מוכן", בדיקת עדכונים ידנית, ושליחת `SKIP_WAITING` רק באישור משתמש וכשאין טיוטה פתוחה. |
| `polish.js` | תנועה/אנימציות בלבד. לא קורא ולא כותב נתוני נוכחות; מכבד `prefers-reduced-motion`. |
| `styles.css` (~4,070 שורות) | כל העיצוב העיקרי. קובץ ותיק עם שכבות היסטוריות; שינוי סדר כללים יכול לשנות מראה במסכים אחרים. |
| `polish.css` | שכבת ליטוש נוספת מעל `styles.css`. נטען עם `?v=<version>-b<build>` כמו שאר נכסי המעטפת. |

### ספריות צד שלישי

| קובץ | תפקיד |
|---|---|
| `vendor/supabase.js` | לקוח Supabase מקומי (בלי CDN), חלק ממעטפת ה־precache. |
| `vendor/xlsx.full.min.js` | ייצוא Excel. **נטען בעצלתיים** רק בעת ייצוא, ואינו חלק ממעטפת ההתחלה או ה־precache. לא להעביר אותו למסלול הטעינה הראשי. |
| `vendor/*.LICENSE.txt` | רישיונות הספריות. |

### Backend — Supabase

| נתיב | תפקיד |
|---|---|
| `supabase/migrations/20260918_add_telegram_companion.sql` | טבלאות `telegram_links` ו־`telegram_link_codes` + RLS שלהן. |
| `supabase/migrations/20260928_core_tables_schema.sql` | יצירה אידמפוטנטית של טבלאות הליבה `kv_store`, `push_subscriptions`, `break_reminders` (כולל unique ומפתחות זרים) והפעלת RLS. |
| `supabase/migrations/20260929_core_tables_rls.sql` | הפעלת RLS ומדיניות "שורה של המשתמש בלבד" על `kv_store`, `push_subscriptions`, `break_reminders`. אידמפוטנטי. |
| `supabase/migrations/20270101_telegram_link_rate_limit.sql` | טבלת `telegram_link_attempts` + פונקציות rate limit לניסיונות `/link` כושלים (service role בלבד, בלי policies). אידמפוטנטי; מיזוג לא מריץ אותה — צריך הרצה ידנית + פריסה מחדש של הבוט. |
| `supabase/functions/attendance-telegram/index.ts` | בוט Telegram כ־Edge Function (Deno/TypeScript). קורא וכותב אותם מפתחות `kv_store` כמו האפליקציה. |
| `supabase/config.toml` | הגדרת פרויקט Supabase מקומית. |
| `TELEGRAM_SETUP.md`, `setup-telegram-webhook.ps1` | הוראות/סקריפט חיבור הבוט. |

### בדיקות ו־CI

| נתיב | תפקיד |
|---|---|
| `tests/*.test.js` | בדיקות `node:test` (147): חישוב, תכנון, רשומות, אמינות שמירה/מעבר חודש, מחוות, פעולות בוט, עקביות אפליקציה–בוט (`telegram-consistency.test.js`), Service Worker, viewport. |
| `tests/fixtures/supabase-mock.js` | חשבון/לקוח Supabase מדומה לבדיקות דפדפן. בדיקות לא נוגעות בחשבון חי. |
| `scripts/browser-smoke.cjs` | בדיקת Playwright (Chromium), כולל עדכון Service Worker אמיתי מול חשבון מדומה. `npm run test:browser`. |
| `scripts/viewport-smoke.cjs` | בדיקת WebKit במידות iPhone. `npm run test:webkit`. אינה תחליף ל־PWA אמיתי באייפון. |
| `browser-smoke.cjs` (שורש) | נקודת כניסה דקה לבדיקת הדפדפן. |
| `.github/workflows/test.yml` | CI בכל push ו־PR: `release:check` + `npm test`, ואז Playwright Chromium ו־WebKit. הערה: ל־GitHub App של Muse אין הרשאת workflows, ולכן שינויי workflow (למשל הרשאות `contents: read`, Node 24) דורשים עריכה ידנית או מתן ההרשאה. |
| `package.json` | סקריפטים בלבד + Playwright כ־devDependency. אין תלויות runtime ואין build. |

מסמכים נוספים: `README.md` (כניסה), `CHANGELOG.md` (היסטוריה),
`PERFORMANCE.md` (הערות ביצועים), `TELEGRAM_SETUP.md` (חיבור בוט).

## מודל הנתונים

### `kv_store` — JSON לפי מפתח

הטבלה מחזיקה שורה לכל `(user_id, key)` עם ערך JSON. אלה המפתחות
שהאפליקציה והבוט חולקים — **שם או צורת מפתח הם חוזה עם נתונים חיים**:

| מפתח | תוכן | מי כותב |
|---|---|---|
| `settings` | הגדרות משתמש: שכר, הפסקות, מראה, ו־`settings.workPlan` (תכנון ימי עבודה). | אפליקציה |
| `attendance:YYYY-MM` | חודש נוכחות: `days` (רישום לכל תאריך: כניסה/יציאה/הפסקות/הערה/תגית/מחלה), `history` — עד 500 שינויי אחרונים לחודש, כולל מחיקות, לשחזור מבוקר — ו־`settingsSnapshot` (ראו חוזה למטה; חסר בחודשים שנוצרו לפניו). | אפליקציה + בוט |
| `payslip:YYYY-MM` | נתוני תלוש בפועל להשוואה מול הצפי לאותו חודש. | אפליקציה |
| `activeSession` | משמרת פעילה: תאריך, שעת כניסה והפסקות. נמחק/מתאפס בסיום משמרת. | אפליקציה + בוט |

הערות חוזה:

- רישום אחד ליום. רישום קיים חוסם כניסה מהירה נוספת באותו יום, גם בבוט;
  שינוי נעשה בעריכת היום.
- עריכה היא קריאה־שינוי־כתיבה של כל ערך המפתח. בתוך טאב אחד העריכות
  עוברות בתור וקוראות תחילה את העדכני מהשרת, אבל כתיבה בו־זמנית ממכשירים
  שונים (או מהבוט) **אינה טרנזקציה אטומית** — האחרון שכותב עלול לדרוס.
  אין לשנות זאת "בדרך אגב" בלי תכנון מיגרציה.
- כשל קריאה אינו חודש ריק: קריאות קריטיות הן strict, ותשובות מאוחרות
  לחשבון/חודש שכבר לא מוצגים נזנחות.
- שעת כניסה/הפסקה/יציאה נקבעת ברגע הלחיצה, לא בסיום בקשת הרשת.
- שחזור מהיסטוריה מסרב לדרוס שינוי שנעשה מאז פתיחת ההיסטוריה.
- **`settingsSnapshot` — הגדרות קפואות לחודש:** כשרשומת חודש נוצרת לראשונה
  (המפתח לא היה קיים בשרת), הכותב — `mutateMonth` באפליקציה או יציאת
  משמרת בבוט — שומר בתוכה עותק של ההגדרות הרלוונטיות לשכר שהיו בתוקף אז:
  `hourlyRate`, `regularHours`, `sickDayHours`, `ot125Hours`, `monthlyCap`,
  `freeBreakMinutes`, `deductions`, `additions` (הרשימה ב־
  `SETTINGS_SNAPSHOT_FIELDS` ב־`calc.js`, משוכפלת בבוט ונאכפת בבדיקת
  העקביות). מראה, תזכורות, `capWarnHours` ותכנון ימי עבודה אינם קפואים.
  ה־snapshot **אינו מתעדכן לעולם**: שינוי הגדרות באמצע חודש חל מהחודש הבא
  שייווצר, לא על החודש הנוכחי. רשומה קיימת בלי snapshot (חודש שנוצר לפני
  התכונה) **אינה מקבלת snapshot בדיעבד** גם בעריכות מאוחרות — כל חישוב
  שלה נופל להגדרות הנוכחיות, בדיוק כמו קודם. שדה חסר/פגום בתוך snapshot
  נופל להגדרה הנוכחית של אותו שדה בלבד (`AttendanceCalc.settingsForMonth`;
  כולל ערכים מספריים פגומים — מחרוזת/שלילי/אפס בתעריף או בתקרה — בעוד
  אפס לגיטימי כמו שעות מחלה נשאר אפס). באותו אופן `normalizeSettings`
  באפליקציה מתקן כל שדה מספרי פגום בהגדרות הנוכחיות לברירת המחדל שלו.
  כל סיכום וייצוא (מסך, תלוש, Excel לחודש ולכל ההיסטוריה, PDF, סיכום
  בוט) מחשב חודש דרך ההגדרות האפקטיביות שלו. חודש עבר שמוזן לראשונה
  בדיעבד מקבל את ההגדרות של רגע ההזנה — אין דרך לדעת מה היה בתוקף אז.

### טבלאות נוספות

| טבלה | תפקיד |
|---|---|
| `push_subscriptions` | מנויי Web Push של המשתמש (לתזכורות). |
| `break_reminders` | תזכורות הפסקה מתוזמנות למשמרת פעילה. |
| `telegram_links` | קישור `user_id` ↔ `chat_id` של Telegram. |
| `telegram_link_codes` | קוד חיבור חד־פעמי (12 תווים) עם תפוגה של 10 דקות, נוצר מהגדרות האפליקציה. |
| `telegram_link_attempts` | מונה ניסיונות `/link` כושלים לפי `chat_id` ל־rate limit של הבוט. RLS בלי policies — רק service role. |

### אבטחה ו־RLS

- האפליקציה מתחברת עם המפתח **הציבורי** של Supabase, ולכן
  **RLS הוא ההגנה היחידה** על נתוני השכר. המדיניות בכל הטבלאות:
  `auth.uid() = user_id` למשתמש מחובר בלבד.
- ה־Edge Function והתזכורות רצים עם service role שעוקף RLS — לכן קוד
  הבוט חייב לסנן לפי `user_id` בעצמו בכל גישה.
- ביציאה מהחשבון נמחק ה־snapshot המקומי של נתוני השכר. לא להחליש זאת.
- סודות (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, service role)
  חיים רק ב־Supabase Secrets. לעולם לא בקוד, לא ב־Git, לא במסמכים.
- `index.html` נושא CSP ב־`<meta>`: סקריפטים רק מהמקור עצמו + hash של שני
  הסקריפטים ה־inline הקיימים (בלי `unsafe-inline`/`unsafe-eval` לסקריפטים),
  `connect-src` רק לפרויקט ה־Supabase הזה (`https` + `wss`), ו־`object-src
  'none'`. `style-src` עדיין כולל `unsafe-inline` בגלל style attributes
  ב־HTML וב־HTML שהאפליקציה מייצרת (רוחבי פסים וכדומה). עריכת סקריפט inline
  מחייבת עדכון hash — `tests/security-hardening.test.js` נכשל אם שכחו.
- שחזור סיסמה: "שכחתי סיסמה" במסך ההתחברות קורא ל־`resetPasswordForEmail`
  עם `redirectTo` חזרה לאפליקציה והודעה שלא חושפת אם החשבון קיים; חזרה
  מהקישור (`PASSWORD_RECOVERY`) מציגה קביעת סיסמה חדשה (`updateUser`) לפני
  פתיחת האפליקציה. כתובת החזרה חייבת להיות מאושרת בדשבורד Supabase
  (Authentication → URL Configuration → Redirect URLs), אחרת Supabase
  יחזור ל־Site URL המוגדר שם.

## זרימת נתונים

### טעינה ראשונית

1. התחברות (Supabase Auth). אם קיים snapshot מקומי ב־`localStorage`
   (לפי משתמש וחודש), המסך מרונדר ממנו מיד.
2. בקשה אחת ל־`kv_store` מביאה `settings`, את חודש הנוכחות הנוכחי ואת
   `activeSession`; התוצאה מרעננת את המסך ואת ה־snapshot.
3. בלי snapshot, מסך הטעינה נשאר רק עד סיום הבקשה הראשונית. יש שכבת
   loading חוסמת אחת בלבד, בלי timeout מלאכותי.
4. רינדור הוא בניית HTML (`innerHTML`) מתוך המצב הגלובלי; פעולות משמרת
   מחליפות רק את כרטיס המשמרת, ורשימת המשמרות נבנית בעצלתיים.

### עריכה ושמירה

1. פעולת משתמש (כניסה/הפסקה/יציאה/עריכת יום/הגדרות/תכנון/תלוש) נכנסת
   לתור העריכות של הטאב.
2. נקרא הערך העדכני של המפתח מהשרת, השינוי מוחל עליו, ונרשם אירוע
   ב־`history` (בחודשי נוכחות, עד 500).
3. הכתיבה חזרה ל־`kv_store`; הצלחה מוצגת רק אחרי אישור מהשרת. כשל משאיר
   טיוטה/משמרת פעילה ומאפשר ניסיון חוזר — בלי הודעת הצלחה שגויה.
4. ה־snapshot המקומי מתעדכן בהתאם.

מעבר חודש מחליף נתונים רק אחרי טעינה מוצלחת של החודש החדש
(`attendance:YYYY-MM` + `payslip:YYYY-MM`).

### ייצוא

- Excel: `vendor/xlsx.full.min.js` נטען בעצלתיים בעת הייצוא בלבד. כל חודש
  בייצוא (כולל כל ההיסטוריה) מחושב לפי `settingsSnapshot` שלו כשקיים,
  ואחרת לפי ההגדרות הנוכחיות.
- PDF: נבנה במכשיר (`report.js`) מכל החודש, גם כשמופעל סינון במסך,
  ואינו נשלח לשירות חיצוני.

### Telegram

1. המשתמש יוצר קוד חד־פעמי של 12 תווים בהגדרות (אותו אלפבית בן 32 תווים
   באפליקציה ובבוט); הבוט מקשר `chat_id` לחשבון דרך
   `telegram_link_codes` → `telegram_links`. ניסיונות `/link` כושלים
   מוגבלים ל־5 בחלון של 15 דקות לכל צ׳אט, ואז חסימה של 15 דקות
   (`telegram_link_attempts`, ראו מיגרציית ה־rate limit); עד שהמיגרציה
   מורצת על החי הבוט רושם לוג וממשיך בלי הגבלה, כדי שסדר הפריסה לא ישבור
   חיבור.
2. ה־webhook מגיע ל־Edge Function **ללא JWT verification**, אבל עם
   `secret_token` של Telegram. בלי `TELEGRAM_WEBHOOK_SECRET` הפונקציה
   מסרבת לכל בקשה (fail-closed) — לא להפוך זאת ל־fail-open.
3. פעולות הבוט (כניסה, יציאה, הפסקה/חזרה, סטטוס, סיכום יום וחודש)
   קוראות וכותבות אותם מפתחות `kv_store` (`activeSession`,
   `attendance:YYYY-MM`, `settings`) עם אותם כללי רישום־אחד־ליום
   ומשמרת־נשכחה, ורושמות היסטוריה.
4. **שינוי קוד בוט ב־GitHub אינו פורס אותו.** אחרי שינוי ב־
   `supabase/functions/attendance-telegram/` חייבים לפרוס מחדש את
   הפונקציה ב־Supabase, אחרת האפליקציה והבוט יתנהגו אחרת על אותם נתונים.

### לוגיקה משותפת אפליקציה–בוט (מקור אמת)

הבוט רץ כ־Edge Function ב־Deno ואינו מייבא את קוד הדפדפן, ולכן כללי
המשמרת **משוכפלים בכוונה** בשני הצדדים. אין מודול משותף ואין build
שמאחד אותם; במקום איחוד מסוכן, `tests/telegram-consistency.test.js`
קורא את הקבצים כטקסט ונכשל ב־CI כשהעותקים נפרדים.

| כלל | מקור האמת | העתק בבוט |
|---|---|---|
| חישובי משמרת/שכר, `MAX_SHIFT_MINUTES` (16 שעות), `timeToMinutes`/`minutesBetween`, דקות הפסקה, חריגת הפסקה מעבר למכסה הפטורה, יום מחלה | `calc.js` | `index.ts`: אותם קבועים ופונקציות (`breakMinutes`, `dayHours`) |
| ברירות מחדל של הגדרות (`DEFAULT_SETTINGS`) | `app.js` | תת־קבוצה שהבוט צריך: שכר/שעות/תקרה/הפסקה ותזכורות יציאה |
| תזכורת הפסקה (10 דקות לפני סוף המכסה הפטורה) והודעות תזכורת נוכחות | `app.js` | `scheduleBreakReminder` / `ATTENDANCE_REMINDER_MESSAGES` בבוט |

**הכלל:** שינוי כלל משמרת, קבוע זמן או ברירת מחדל משותפת נעשה
**בשני הצדדים באותו PR** — `calc.js`/`app.js` וגם
`supabase/functions/attendance-telegram/index.ts` — ואחרי מיזוג פורסים
מחדש את ה־Edge Function (ראו סעיף Telegram למעלה), אחרת הבוט ימשיך
להתנהג לפי הכלל הישן על אותם נתונים. אם בדיקת העקביות נכשלת, לא
"מתקנים" אותה בהחלשתה: מיישרים את הצד שנשאר מאחור, או מעדכנים את
רשימת ההבדלים הידועים בבדיקה ובמסמך הזה יחד.

הבדלים ידועים ומכוונים כיום (מתועדים גם בבדיקה, בלי שינוי לוגיקה):

- לאפליקציה בלבד: `capWarnHours` ומראה (`themeMode`, `accentColor`,
  `hoursFormat`) — הבוט לא קורא אותם. ניכויים/תוספות (`deductions`,
  `additions`) משותפים מאז ה־snapshot החודשי: חודש שהבוט יוצר חייב להקפיא
  את אותם ערכי ברירת מחדל שהאפליקציה הייתה מקפיאה. לבוט בלבד: ברירת
  מחדל `checkInReminderTime` שאינה בשימוש כיום (תזכורות כניסה מושבתות
  באפליקציה).
- `dayHours` בבוט מחזיר סך שעות בלבד (לסיכום חודש); פיצול
  רגיל/125%/150% ושכר קיימים רק ב־`calc.js`.
- משמרת נשכחת: `calc.js` משווה זמן שחלף במילישניות לפי שעון המכשיר,
  הבוט בדקות שלמות לפי `Asia/Jerusalem`. יציאה באותה דקה: האפליקציה
  בודקת `minutesBetween(checkIn, checkOut) === 0`, הבוט `elapsed < 1`.
- תזכורת יציאה: אם שעת היעד כבר עברה, האפליקציה עדיין יכולה לתזמן את
  תזכורת החזרה, הבוט לא מתזמן אף אחת מהן. האפליקציה גם מאמתת את צורת
  `HH:MM` (`parseClockTime`, נפילה ל־16:00), הבוט נופל ל־`"16:00"` רק
  כשהערך חסר.
- דקות הפסקה: `calc.js` סובל `breaks` חסר ומשתמש ב־`||`, הבוט מניח
  ש־`breaks` קיים ומשתמש ב־`??`.

## איך מעלים גרסה

1. עורכים רק את `release.json` (גרסה/בנייה/תאריך/הערות) ומעדכנים
   `CHANGELOG.md`.
2. מריצים:

   ```sh
   npm run release:build   # מסנכרן release.js, package*, index.html, sw.js
   npm run release:check
   npm test
   npm run test:browser    # דורש npm ci + npx playwright install chromium
   ```

3. ממזגים ל־`main`; האתר הסטטי מתעדכן מהריפו. CI מריץ את אותן בדיקות
   + WebKit בכל push ו־PR.
4. במכשיר: ה־Service Worker החדש מוריד את **כל** מעטפת הגרסה
   (`APP_SHELL`) ב־precache. אם נכס אחד נכשל, המטמון החדש נמחק והגרסה
   הישנה נשארת פעילה. העדכון ממתין (`waiting`) עד שהמשתמש לוחץ
   "עדכן עכשיו"; טיוטה פתוחה (טופס יום/תכנון/הגדרות/תלוש) חוסמת טעינה
   מחדש, וטאב אחר לא נטען מחדש בכוח. נשמרות עד שתי מעטפות קודמות
   לטאבים שלא אישרו עדיין.
5. אם השתנה קוד הבוט — פורסים מחדש את ה־Edge Function בנפרד (ראו למעלה).
   אם השתנתה סכמה — מיגרציה חדשה ב־`supabase/migrations/` והרצה ידנית
   בפרויקט; מיזוג ל־GitHub לא מריץ מיגרציות.

לא עורכים ידנית את `release.js`, את `?v=` ב־`index.html` או את
`CACHE_NAME` ב־`sw.js` — אלה נגזרים מ־`release.json`. הוספת נכס חדש
למעטפת מחייבת הוספה ל־`APP_SHELL` ב־`sw.js`, אחרת הוא לא יהיה זמין
offline ועלול לשבור את שלמות העדכון.

## מה לא לגעת בו בלי תכנון מפורש

- **נתונים חיים:** שמות מפתחות `kv_store` וצורת ה־JSON שלהם, כולל
  `history` ו־`settings.workPlan`. שינוי צורה = מיגרציית נתונים + תאימות
  לאחור לאפליקציה ולבוט, לא רק שינוי קוד.
- **RLS:** לא להשבית, לא להרחיב מדיניות, לא להוסיף גישת `anon`.
  המפתח הציבורי חשוף בדפדפן מטבעו.
- **עדכון SW מבוקר:** לא להוסיף `skipWaiting` אוטומטי, לא להחליף HTML
  מאחורי הגב, לא להסיר את חסימת הטיוטות. משתמש באמצע עריכה לא מאבד אותה
  בגלל גרסה חדשה.
- **`calc.js` טהור:** בלי DOM/רשת/גלובלים. חישוב שכר שגוי הוא באג בנתוני
  כסף אמיתיים; כל שינוי חישוב מחייב בדיקת יחידה.
- **בלי framework/bundler:** לא להכניס React/Vite/webpack וכדומה כשינוי
  צדדי. המעבר, אם יוחלט, הוא פרויקט נפרד עם תוכנית מעבר ל־SW ולנתונים.
- **סדר סקריפטים וגלובלים:** ה־state המשותף מוצהר ב־`state.js` ונטען
  לפני הצרכנים; הפונקציות המשותפות עדיין ב־`app.js`. לא להצהיר מחדש שם
  מ־`state.js` בקובץ אחר, ולא להזיז את `monthChangeBusy` /
  `insightsRequestId` / `foregroundRefreshPromise` מ־`app.js` בלי לעדכן
  את עיגוני ה־`vm` ב־`tests/reliability.test.js`. הוצאת פונקציה לקובץ
  חדש מחייבת בדיקת סדר טעינה ובדיקת דפדפן.
- **חוזה viewport:** לא לגזור גובה מ־`screen.height`/`100lvh`/דגם מכשיר.
- **סודות וטוקנים:** לא בקוד, לא במסמכים, לא בצילומי מסך.
- **בדיקות מול חשבון חי:** בדיקות משתמשות בחשבון מדומה בלבד. לא מריצים
  ניסויים על נתוני השכר האמיתיים.

## חוב מבני ידוע (לתכנון שלבים הבאים)

- `app.js` מרכז רשת ורינדור בקובץ אחד גדול. ה־state המשותף מוצהר
  ב־`state.js`, אבל הפונקציות המשותפות עדיין גלובלים מ־`app.js` בלי
  גבול מודולרי, ושלוש הצהרות נשארו ב־`app.js` בגלל עיגוני בדיקות `vm`.
- `styles.css` גדול ורב־שכבתי, ו־`polish.css`/`polish.js` מוסיפים שכבה נוספת.
- כתיבה בו־זמנית ממכשירים/בוט אינה אטומית (קריאה־שינוי־כתיבה של JSON).
- שחזור פרויקט Supabase מאפס דורש הרצת המיגרציות לפי סדר; מיזוג
  ל־GitHub אינו מריץ אותן.
- הבדיקות אינן מחליפות בדיקת iPhone אמיתי (PWA מותקנת) או בדיקה מול
  חשבון Supabase חי.
