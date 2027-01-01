# Backend (Supabase) — מה יש בריפו, מה חסר, ואיך משחזרים

המסמך הזה מתעד את צד השרת של נוכחות+ כפי שהוא נראה מהריפו, כדי שאפשר יהיה
לשחזר את ה־backend בפרויקט Supabase חדש בלי לנחש. הוא נכתב מתוך קריאת הקוד
והמיגרציות בלבד; **שום דבר כאן לא הורץ על הפרויקט החי** במסגרת ה־PR שהוסיף אותו.

## טבלאות

| טבלה | נוצרת ב־ | שימוש |
|---|---|---|
| `kv_store` | `migrations/20260928_core_tables_schema.sql` | מסמך JSON לכל (משתמש, מפתח): `settings`, `attendance:YYYY-MM`, `payslip:YYYY-MM`, `activeSession`, `capWarningState`. כתיבה ב־upsert עם `onConflict: 'user_id,key'`. |
| `push_subscriptions` | `migrations/20260928_core_tables_schema.sql` | מנויי Web Push: `endpoint`, `p256dh`, `auth` לכל משתמש/מכשיר. upsert עם `onConflict: 'user_id,endpoint'`. |
| `break_reminders` | `migrations/20260928_core_tables_schema.sql` | תזכורות מתוזמנות: `fire_at`, `message`, `sent` (ברירת מחדל `false`). האפליקציה והבוט מכניסים שורות ומוחקים לפי `id` כש־`sent = false`. |
| `telegram_links`, `telegram_link_codes` | `migrations/20260918_add_telegram_companion.sql` | חיבור חשבון Telegram למשתמש, קודי חיבור חד־פעמיים של 12 תווים. |
| `telegram_link_attempts` | `migrations/20270101_telegram_link_rate_limit.sql` | מונה ניסיונות `/link` כושלים לפי צ׳אט + פונקציות `telegram_link_blocked_until`/`telegram_record_link_failure`. RLS בלי policies — service role בלבד. |

`migrations/20260929_core_tables_rls.sql` לא יוצר טבלאות — הוא רק מפעיל RLS
ויוצר policies בשם `*_own_rows` על שלוש טבלאות הליבה. לכן מיגרציית הסכמה
מתוארכת יום אחד לפניו (`20260928`): על DB ריק, `supabase db push` מריץ לפי סדר
שמות, ובלי הסדר הזה קובץ ה־RLS היה נופל על טבלאות שעדיין לא קיימות.

האפליקציה בדפדפן מתחברת עם המפתח הציבורי (publishable), אז **RLS הוא ההגנה
היחידה** בין משתמשים: בכל טבלה policy ל־`authenticated` עם
`auth.uid() = user_id` לקריאה ולכתיבה. פונקציות Edge והשולח של התזכורות
עובדים עם service role ועוקפים RLS.

## מה חסר בריפו: cron + שולח ה־push

זה הפער העיקרי. בריפו **אין** שום דבר שמפעיל את `break_reminders`:

- אין `pg_cron` / `cron.schedule` בשום מיגרציה, ואין Edge Function ששולחת
  Web Push. התיקייה `functions/` מכילה רק את `attendance-telegram`.
- `app.js` (סביב שורה 422) מעיר שהאזהרה על תקרת שעות "משתמשת באותה טבלת
  `break_reminders` + cron/Edge Function" — אבל אותה פונקציה לא נמצאת בריפו.
  כנראה היא קיימת רק בפרויקט החי (פונקציה שלא הועלתה ל־Git, ו־cron שמוגדר
  בדשבורד), או שהיא לא קיימת והתזכורות פשוט לא נשלחות.
- אין בריפו מפתח VAPID פרטי (ובצדק — אסור שיהיה ב־Git). ב־`app.js` נמצא רק
  המפתח הציבורי, שאיתו הדפדפן נרשם ל־push.

מה שהשולח החסר אמור לעשות, לפי החוזה שהקוד הקיים מניח:

1. לרוץ במחזוריות (למשל כל דקה) ולשלוף שורות עם `sent = false` ו־
   `fire_at <= now()` מ־`break_reminders`.
2. לכל שורה, לשלוף את מנויי ה־`push_subscriptions` של אותו `user_id`
   ולשלוח Web Push חתום ב־VAPID לכל `endpoint` עם המפתחות `p256dh`/`auth`.
3. ה־payload חייב להיות JSON בצורה ש־`sw.js` מצפה לה:
   `{"title": "נוכחות+", "body": "<message>"}`.
4. לסמן `sent = true` אחרי שליחה, ולמחוק מנויים שהחזירו 404/410 (מכשיר
   שהתנתק), אחרת הם יצטברו וייכשלו בכל פעם.

עד שהשולח הזה ייכתב וייכנס לריפו (פונקציית Edge + תזמון, למשל `pg_cron` +
`pg_net` שקוראים לה, או cron חיצוני), שחזור מלא של ה־backend מהריפו בלבד
אינו אפשרי: הטבלאות והבוט כן, התראות ה־push לא.

## שחזור backend בפרויקט חדש

1. צור פרויקט Supabase חדש. ב־Authentication הפעל את ספק Email/Password
   (האפליקציה משתמשת ב־`signUp`/`signInWithPassword`/`resetPasswordForEmail`).
   הגדרת אישור מייל בפרויקט החי לא מתועדת בריפו — בדוק אותה בדשבורד לפני
   שמחליטים. לשחזור סיסמה: ב־Authentication → URL Configuration הגדר
   Site URL לכתובת האפליקציה והוסף את אותה כתובת ל־Redirect URLs
   (למשל `https://es419.github.io/student-attendance-app/`), אחרת קישור
   האיפוס לא יחזור לאפליקציה.
2. חבר את ה־CLI והרץ את המיגרציות לפי הסדר:
   `supabase link --project-ref <ref>` ואז `supabase db push`.
   זה יוצר את טבלאות Telegram, את שלוש טבלאות הליבה, ואת כל ה־RLS.
3. ודא בדשבורד (Authentication → Policies) ש־RLS מופעל על כל חמש הטבלאות
   ושה־policies הן `auth.uid() = user_id`. אל תסתמך רק על כך שהמיגרציה רצה.
4. פרוס את בוט ה־Telegram לפי `TELEGRAM_SETUP.md` בשורש הריפו: secrets בשם
   `TELEGRAM_BOT_TOKEN` ו־`TELEGRAM_WEBHOOK_SECRET`, פריסה עם
   `--no-verify-jwt` (גם מוגדר ב־`config.toml`), וחיבור webhook.
   `SUPABASE_URL` ו־`SUPABASE_SERVICE_ROLE_KEY` מוזרקים לפונקציה אוטומטית.
5. עדכן בראש `app.js` את כתובת הפרויקט והמפתח הציבורי לערכים של הפרויקט
   החדש (הם מקודדים בקובץ, לא בקובץ הגדרות נפרד).
6. ל־push: צור זוג מפתחות VAPID חדש, שים את הציבורי ב־`app.js` במקום הקיים,
   את הפרטי רק כ־secret של פונקציית השולח, וכתוב/פרוס את השולח + ה־cron
   לפי המפרט בסעיף הקודם. שים לב: החלפת מפתח VAPID מבטלת מנויים קיימים —
   כל מכשיר יצטרך להירשם מחדש להתראות. אם משחזרים לאותו פרויקט חי, חובה
   להשתמש בזוג המפתחות הקיים, שהפרטי שלו לא נמצא בריפו.

## הרצה על הפרויקט החי (לא נעשה ב־PR הזה)

המיגרציה החדשה אידמפוטנטית: `create table if not exists`, הפעלת RLS, ו־
policies שנוצרות רק אם לטבלה אין שום policy (כדי לא לגעת ב־policies הקיימות
בחי). לכן הרצה על החי אמורה להיות כמעט ללא שינוי — אבל לפני שמריצים:

- בדוק `supabase migration list` מול החי: אם מיגרציות הורצו ידנית ב־SQL
  editor, ההיסטוריה לא תשקף זאת, ו־`db push` עלול לנסות להריץ אותן שוב או
  לסרב בגלל סדר תאריכים (`20260928` מוקדם ממיגרציות שכבר נרשמו). במקרה כזה
  מריצים ב־SQL editor ומתקנים היסטוריה עם `supabase migration repair`, או
  `db push --include-all` אחרי בדיקה.
- השווה את הסכמה החיה להנחות למטה (Table Editor או
  `information_schema.columns`), במיוחד טיפוסי `id` ו־`value`.
- גבֵּה את הפרויקט לפני כל שינוי סכמה, גם אידמפוטנטי.

## הנחות על הסכמה שלא אומתו מול החי

העמודות נגזרו מהשימוש ב־`app.js` וב־`functions/attendance-telegram/index.ts`,
לא מה־DB החי:

- `kv_store.value` הוא `jsonb` (הקוד שומר/קורא אובייקטים). אם בחי הוא `text`
  עם JSON מקודד, המיגרציה לא תשנה טבלה קיימת, אבל שחזור מאפס ייצור `jsonb`
  — וזה מה שהקוד מצפה לו.
- `break_reminders.id` הוא `uuid` (בפונקציית ה־Edge הוא מוגדר `reminderId?: string`).
  אם בחי הוא `bigint identity`, הקוד עדיין יעבוד על שחזור עם `uuid`, אבל
  ערכי `reminderId` ישנים ב־`activeSession` לא יתאימו לשורות חדשות.
- ל־`kv_store` ול־`push_subscriptions` נוסף `id uuid` כמפתח ראשי, אף שהקוד
  לא קורא אותו (ה־upsert נשען על ה־unique של `(user_id, key)` /
  `(user_id, endpoint)`). ייתכן שבחי המפתח הראשי הוא הצירוף עצמו.
- `created_at` ב־`push_subscriptions` וב־`break_reminders` הוא תוספת תיעודית;
  הקוד לא כותב ולא קורא אותו. אין `updated_at` ב־`push_subscriptions`, כי
  ה־upsert לא שולח אותו והוא לא היה מתעדכן בלי trigger.
- מפתחות זרים ל־`auth.users(id)` עם `on delete cascade`, כמו במיגרציית
  Telegram. אם בחי אין FK, שחזור מאפס יהיה מחמיר יותר (מחיקת משתמש תמחק
  גם את הנתונים שלו) — בדרך כלל זו ההתנהגות הרצויה.
- ה־grants ל־`authenticated`/`service_role` נוספו כי בפרויקט חדש, בלי
  הרשאות טבלה, ה־Data API חסום גם כש־RLS תקין. אם בחי ההרשאות שונות
  (למשל גם `anon`), המיגרציה לא מסירה הרשאות קיימות.
