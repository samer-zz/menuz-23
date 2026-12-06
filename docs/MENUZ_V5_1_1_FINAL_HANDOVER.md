# وثيقة الإقفال الفني والتسليم النهائي — MENUZ v5.1.1

---

## 1. الملخص التنفيذي للإصدار النهائي

يُغلق إصدار **MENUZ v5.1.1** جميع الفجوات الفنية والأمنية المرصودة بعد إطلاق v5.1، مع استعادة قدرات v5.0 التفاعلية والمحافظة الكاملة على إضافات v5.1 (تطبيقات PWA المعزولة لكل جهة بأيقونات غير مقصوصة، الأحجام والنكهات والإضافات، إعادة الترتيب الذرية، ساعات الذروة حسب المنطقة الزمنية، والتقييمات السرية الخاصة بالسوبر أدمن)، دون أي تغيير تدميري على قاعدة البيانات أو البنية التحتية أو الخطط المجانية الحالية.

يرتكز الإقفال النهائي على أربعة محاور تشديد حرجة:
1. **البذر الذري للمنيو التجريبي والقوالب عبر نسخ الخادم (`seed_rich_showcase_menu_if_empty` + `pg_advisory_xact_lock`)**: منع التضارب المتزامن عبر نسخ Vercel Serverless المختلفة، ضمان فحص الجداول الخمسة والإدراج داخل معاملة PostgreSQL واحدة، والتراجع الكامل التلقائي عند أي خطأ دون المساس بأي بيانات قائمة.
2. **قائمة النطاقات الموثوقة الصارمة لتخزين الصور `opaque` (`public/sw.js` + `src/lib/offline-store.ts`)**: حظر تخزين استجابات `opaque` من نطاقات HTTPS عشوائية، وتوحيد قواعد التحقق حرفياً بين Service Worker والتسخين المسبق للصور، مع رفض الروابط الموقعة والاستجابات الخاصة (`private` / `no-store`) والملفات غير الصورية، وعزل كاش وسائط كل جهة (`60` لكل جهة و`80` للمشترك).
3. **التصفح بالمؤشر دون فقد أو تكرار بعد الحذف (`Keyset Cursor Pagination`)**: استبدال الإزاحة المتغيرة (`offset`) بمؤشر مركب مستقر `(created_at DESC, id DESC)` مع مزامنة فورية لـ `tailCursor` و`hasMore` و`totalCount` و`summary` عند حذف أي تقييم من أي صفحة محمّلة.
4. **توحيد لحظة القطع الزمني (`Unified Cutoff Timestamp`)**: حساب بداية الفترة الزمنية (`24h` / `7d` / `30d` / `all`) مرة واحدة فقط (`cutoffIso`) وتمريرها حرفياً لاستعلام الصفوف/العدد ولدالة `get_menu_feedback_stats(p_since)` مع حارس يمنع عرض أي إحصاءات منحرفة عند التوافق الخلفي.

> **حالة الإنتاج عند التسليم**: الفرع `main`، ونشر الإنتاج في Vercel، وقاعدة بيانات Supabase Production **لم يتم المساس بأيٍّ منها**. هذا التسليم جاهز للمراجعة والاعتماد البشري.

---

## 2. بيانات المستودع والفرع والـ Pull Request والالتزامات

- **المستودع**: `https://github.com/samer-zz/menuz-23`
- **Pull Request**: `#7` — `https://github.com/samer-zz/menuz-23/pull/7` (الحالة: `OPEN` — **غير مدمج**)
- **الفرع العامل**: `arena/e29ff9eb-menuz-23`
- **الفرع الأساسي للمقارنة والدمج لاحقاً**: `main` (`e440f850f3b7333638fa4076d8ef5a3f9b35a721`)
- **سجل التزامات الإصدار على الفرع قبل التزام الإقفال والتوثيق**:
  1. `bcbea85d24de7217cf7bc97524126d1224eb1306` — استعادة قدرات v5.0 التفاعلية والمحافظة على تحسينات v5.1.
  2. `30a36921dd4fc1829ab1d6f58e4a24bb3e3a8216` — التصفح الخادمي للتقييمات، موثوقية Background Sync، وتدقيق الهجرة 009.
  3. `bc357741b365f22c420c7a3dd7b17106a926b146` — القفل الذري `pg_advisory_xact_lock`، قائمة النطاقات الموثوقة لصور `opaque`، مؤشر التصفح بعد الحذف، وتوحيد `cutoffIso`.
  4. **الالتزام النهائي (إقفال التدقيق والتوثيق)**: أحدث التزام على رأس `arena/e29ff9eb-menuz-23` والمربوط في رأس وصف PR #7 وتقرير التسليم النهائي.
- **رابط Preview الثابت للفرع**:
  `https://menuz-23-git-arena-e29ff9eb-menuz-23-samer-z.vercel.app`

---

## 3. قائمة جميع الملفات المعدلة والمضافة في PR #7 (مقارنةً بـ `main`)

| الحالة | المسار | الغرض الفني |
|---|---|---|
| `A` | `supabase/migrations/009_menuz_v5_1_1_fixes.sql` | الهجرة الإضافية القابلة لإعادة التشغيل: عمود وفهرس `share_channel`، فهرس المؤشر `idx_menu_feedback_created_id_desc`، دوال `submit_menu_feedback` (7 معاملات)، `get_menu_feedback_stats` (6 معاملات مع `p_since`)، `get_platform_analytics_summary`، `reorder_tenant_entities` (4 معاملات)، و`seed_rich_showcase_menu_if_empty` المحمية بـ `pg_advisory_xact_lock`. |
| `A` | `src/lib/demo-seed.ts` | عميل TypeScript للبذر الذري يستدعي حصراً `seed_rich_showcase_menu_if_empty` ويُرجع `seeded` / `skipped_existing` / `failed`. |
| `M` | `src/app/api/demo/ensure/route.ts` | مسار تهيئة/استعادة المنيو التجريبي `/m/demo` باستخدام البذر الذري (`isPlatformDemo: true`) مع حماية CSRF وRate Limit وصلاحيات السوبر أدمن عند التعطيل/الإنشاء. |
| `M` | `src/app/api/admin/tenants/route.ts` | إنشاء وتعديل الجهات مع دعم `seedDemoTemplate` عبر `isPlatformDemo: false` (أقسام وأصناف فقط دون حقن محافظ أو عروض تجريبية). |
| `M` | `public/sw.js` | Service Worker لإصدار `menuz-v5.1.1`: قائمة `TRUSTED_PUBLIC_IMAGE_HOSTS`، مسار `menus-media` العام، حظر `opaque` غير الموثوق والروابط الموقعة والملفات غير الصورية، وعزل الكاش، وموثوقية Background Sync. |
| `M` | `src/lib/offline-store.ts` | تخزين أوفلاين (IndexedDB + مرآة LocalStorage)، طوابير المزامنة بتوقيت انتهاء ومصنّف أخطاء مطابق لـ SW، وتسخين صور المنيو المسبق (`prewarmTenantImageCache`) بقواعد مطابقة حرفياً لـ `public/sw.js` وعدم الالتفاف على `Cache-Control: private` عبر `no-cors`. |
| `A` | `src/lib/menu-feedback-service.ts` | خدمة التقييمات الموحدة: تحليل المعاملات، حساب `resolveFeedbackPeriodCutoff` مرة واحدة، التصفح بالمؤشر `(created_at DESC, id DESC)`، وحارس منع انحراف الإحصاءات (`stats_cutoff_mismatch`). |
| `A` | `src/lib/menu-feedback-pagination-client.ts` | دوال مزامنة حالة التصفح والمؤشر (`deriveFeedbackTailCursor`, `applyFetchedFeedbackPageState`, `applyDeletedFeedbackState`) لضمان عدم فقد أو تكرار أي سجل بعد الحذف. |
| `M` | `src/app/api/menu-feedback/route.ts` | واجهة API للتقييمات: إرسال عام مقنن بـ Rate Limit + نفس الأصل، وقراءة/حذف حصري للسوبر أدمن مع إرجاع حالة المؤشر والإحصاءات الموحدة بعد الحذف. |
| `M` | `src/app/admin/page.tsx` | تحميل الصفحة الأولى والإحصاءات الخادمية الكاملة للسوبر أدمن عبر `queryPaginatedFeedbackAndStats`. |
| `M` | `src/components/admin/super-admin-client.tsx` | لوحة السوبر أدمن: فلاتر التقييمات الخادمية، التحميل المتدرج بالمؤشر، والحذف المحمي من التداخل المتزامن وتبديل الفلاتر أثناء الطلب. |
| `M` | `src/app/api/menu/reorder/route.ts` | التحقق الصارم من ملكية الجهة ووحدة القسم قبل استدعاء `reorder_tenant_entities`. |
| `M` | `src/app/api/analytics/event/route.ts` | تسجيل أحداث المسح وعرض الأصناف وتثبيت PWA وإرسال الطلب الإحصائي مع Rate Limit fail-closed وحجم أقصى 4KB. |
| `M` | `src/components/dashboard/analytics-charts.tsx` | مخططات التحليلات وساعات الذروة الدقيقة حسب المنطقة الزمنية للجهة. |
| `M` | `src/components/marketing/landing-view.tsx` | الواجهة التسويقية والمعاينة التفاعلية الحية لمنيو العرض. |
| `M` | `src/components/menu/public-menu-client.tsx` | واجهة المنيو العام للعملاء (أنماط العرض، الخيارات والنكهات، السلة، المحافظ وإثبات التحويل المحلي، الفاتورة النظيفة، العمل أوفلاين). |
| `M` | `src/components/menu/thank-you-feedback-modal.tsx` | نافذة التقييم البسيطة بعد مشاركة الفاتورة مع تمرير `shareChannel` ودعم الحفظ أوفلاين. |
| `M` | `src/components/pwa/install-button.tsx` | زر تثبيت PWA المستقل لكل جهة مع التقاط مبكر لحدث `beforeinstallprompt`. |
| `M` | `src/lib/utils.ts` | دوال مساعدة آمنة للهاتف وتنسيق الفاتورة النظيفة شامل حساب المحفظة المختارة. |
| `M` | `src/types/database.ts` | تعريفات TypeScript المحدثة (`FeedbackCursor`, `FeedbackPaginationMeta`, `FeedbackSummaryStats`, `MenuFeedback`). |
| `A` | `tests/v5-1-1-final-review.test.mjs` | اختبارات المراجعة النهائية الشاملة (PostgreSQL 17 متعدد الجلسات، PGlite 001..009، المؤشر والحذف المتتابع >1,000 صف، توحيد الحدود الزمنية، كاش الصور وعزل الجهات، وBackground Sync). |
| `A` | `tests/v5-1-1-regression.test.mjs` | اختبارات عدم التراجع لإصلاحات v5.1.1 وعقود واجهة المنيو وPWA. |
| `M` | `tests/v5-1-features.test.mjs` | اختبارات ميزات v5.1 الأساسية. |
| `M` | `package.json` / `package-lock.json` | إضافة حزم الاختبار فقط ضمن `devDependencies` (`@electric-sql/pglite`, `embedded-postgres`, `pg`). |
| `A` | `docs/MENUZ_V5_1_1_FINAL_HANDOVER.md` | وثيقة الإقفال الفني والتسليم النهائي الشاملة. |

---

## 4. تفصيل الإصلاحات الأربعة وطريقة عملها

### أ. Demo Seed — الحماية الذرية العابرة للنسخ (`seed_rich_showcase_menu_if_empty`)
- **آلية العمل**:
  1. تتحقق الدالة أولاً من أن المستدعي إما `auth.role() = 'service_role'` أو مستخدم موثّق يحقق `public.is_super_admin()` (دون استخدام `current_user` الذي يساوي مالك الدالة داخل `SECURITY DEFINER`).
  2. تشتق مفتاح قفل 64-بت حتمي من `p_tenant_id` (`md5('menuz_demo_seed:' || p_tenant_id::text)`) وتنفذ `pg_advisory_xact_lock(v_lock_key)` متبوعاً بـ `PERFORM 1 FROM public.tenants WHERE id = p_tenant_id FOR UPDATE`.
  3. بعد اكتساب القفل، تفحص الجداول الخمسة (`categories`, `menu_items`, `offers`, `wallets`, `notifications`). وجود أي صف ولو وحيد في أي جدول يُعيد فوراً `{"ok": true, "status": "skipped_existing", "seeded": false, "skippedExisting": true}` دون لمس أي بيانات.
  4. داخل كتلة `BEGIN ... EXCEPTION` ذرية واحدة:
     - عند `p_is_platform_demo = false` (إنشاء جهة عميل فعلية مع قالب أولي): تُدرج `3` أقسام و`6` أصناف فقط، ولا تحقن أرقام محافظ تجريبية أو عروضاً أو إشعارات تجريبية في حساب العميل الحقيقي.
     - عند `p_is_platform_demo = true` (تهيئة `/m/demo`): تُدرج `3` أقسام، `6` أصناف (شاملة الأحجام والنكهات والإضافات)، `2` عروض (`discount_text`)، `2` محافظ، و`1` إشعار ترحيبي.
     - أي خطأ في أي خطوة يتراجع تلقائياً عن كل الإدراجات بنسبة 100% ويُرجع `status: "failed"` مع اسم الخطوة (`failedStep`).

### ب. Trusted Image Host Allowlist — حماية تخزين الصور وعزل الجهات
- **آلية العمل**:
  - **تطابق تام** بين `classifyPublicImageTarget` (`public/sw.js`) و`isSafePrewarmImageUrl` (`src/lib/offline-store.ts`):
    - صور نفس الأصل العامة (`/branding/*`, `/icons/*`, `/_next/image`, وامتدادات الصور العامة بعيداً عن `/api/`, `/admin`, `/dashboard`, `/login`, `/auth`, `/_next/data/`): مسموحة كاستجابة مرئية فقط (`allowOpaque: false`).
    - مسار الوسائط العام في Supabase (`https://<ref>.supabase.co/storage/v1/object/public/menus-media/<file>`): مسموح مع استثناء صارم لـ `/sign/` و`/authenticated/` وأي مفاتيح توقيع/توكن في الاستعلام وأي امتدادات ملفات نصية/برمجية.
    - النطاقات الخارجية المعتمدة فقط: `images.unsplash.com` و`plus.unsplash.com` عبر HTTPS والمنفذ الافتراضي `443` فقط.
    - أي نطاق HTTPS خارجي آخر: **مرفوض تماماً** لتخزين `opaque` أو التسخين المسبق.
  - **فحص الاستجابات**:
    - الاستجابات المرئية (`basic` / `cors`) يُشترط لها `status === 200` + `Content-Type: image/*` صريح + عدم احتواء `Cache-Control` على `private` أو `no-store`. وفي التسخين المسبق، إذا رُفضت استجابة مرئية بسبب `private`/`no-store`/حالة خطأ، يُمنع الالتفاف عليها عبر `mode: "no-cors"`.
    - عزل الكاش: وسائط كل جهة تُحفظ في `menuz-tenant-media-<tenantId>` بسقف `60` عنصراً، والصور المشتركة في `menuz-v5.1.1-shared-images` بسقف `80` عنصراً.

### ج. Feedback Cursor Pagination — التصفح دون فقد أو تكرار بعد الحذف
- **آلية العمل**:
  - يعتمد الاستعلام ترتيباً كلياً حتمياً `(created_at DESC, id DESC)` مدعوماً بالفهرس المركب `idx_menu_feedback_created_id_desc`.
  - تُحمَّل الصفحات التالية بشرط المؤشر `created_at < cursorCreatedAt OR (created_at = cursorCreatedAt AND id < cursorId)` مع جلب `pageSize + 1` صف لتحديد `hasMore` بدقة دون الاعتماد على `OFFSET`.
  - عند حذف أي تقييم في واجهة السوبر أدمن: يُمنع النقر المزدوج المتزامن على نفس المعرف (`deletingIdsRef`)، ويُحسب `remainingTailCursor` للعناصر المتبقية، ويُرسل مع طلب `DELETE` بحيث يعيد الخادم `summary` و`totalCount` و`hasMore` المحدثة بعد الحذف، وتُحدَّث الحالة عبر دالة تحديث وظيفية تحترم رقم تسلسل الفلتر النشط (`filterEpoch`).

### د. Unified Cutoff Timestamp — توحيد حدود الفترات الزمنية
- **آلية العمل**:
  - تُحسب `unifiedCutoffIso` مرة واحدة عبر `resolveFeedbackPeriodCutoff(period, nowMs)` عند تحميل الصفحة الأولى للفلتر، وتُعاد ضمن `pagination.cutoffIso` لتثبيت نافذة التصفح والحذف، وتُمرَّر في الوقت ذاته إلى `.gte("created_at", unifiedCutoffIso)` وإلى `get_menu_feedback_stats(..., p_since => unifiedCutoffIso)`.
  - إذا استُخدم التوافق الخلفي مع دالة خماسية قديمة واختلف `summary.total_count` عن `exactCount` بسبب انحراف `now()`، يُحجب الملخص المنحرف تلقائياً (`summary: null, statsAvailable: false, statsUnavailableReason: "stats_cutoff_mismatch"`) فلا تُعرض أبداً أرقام متضاربة.

---

## 5. نتائج مراجعة SQL وتدقيق الهجرة `009_menuz_v5_1_1_fixes.sql`

تم فحص الهجرة `009` سطراً بسطر وتنفيذها فعلياً بعد سلسلة الهجرات الكاملة `001..008`:

1. **عدم التدمير (Zero Destructive DDL)**: لا تحتوي الهجرة على أي `DROP TABLE` أو `DROP COLUMN` أو `TRUNCATE` أو `DELETE`. الإضافات هي عمود اختياري `share_channel text` مع قيد `chk_menu_feedback_share_channel` وفهرسين (`idx_menu_feedback_channel_created_desc` و`idx_menu_feedback_created_id_desc`).
2. **سلامة استبدال التواقيع وفحص الاعتماديات**: قبل حذف التواقيع القديمة (`submit_menu_feedback` سداسية المعاملات، `reorder_tenant_entities` ثلاثية المعاملات، أو `get_menu_feedback_stats` خماسية المعاملات)، تفحص كتلة `DO $$` جدول `pg_depend` وتُطلق استثناءً صريحاً إن وُجد أي كائن يعتمد عليها؛ كما أُجري استعلام قراءة فقط سابقاً على `pg_depend` في قاعدة البيانات وأثبت عدم وجود أي كائنات معتمدة (`dependents: []`).
3. **قابلية إعادة التشغيل (Idempotency)**: تم تشغيل `009_menuz_v5_1_1_fixes.sql` مرتين متتاليتين على قاعدة اختبارية نظيفة دون أي خطأ أو تعارض قيود أو ازدواجية دوال (`proame` وحيدة لكل دالة في `pg_proc`).
4. **مراجعة `SECURITY DEFINER` والصلاحيات (`GRANT` / `REVOKE`)**:
   - جميع الدوال الخمس تُعلن `set search_path = public` صراحةً لمنع اختطاف مسار البحث.
   - لا تستخدم أي دالة `current_user` للتحقق من الصلاحيات.
   - `submit_menu_feedback`: مسحوبة من `public, anon, authenticated` وممنوحة حصراً لـ `service_role`، مع تحقق داخلي `coalesce(auth.role(), '') <> 'service_role'`.
   - `get_menu_feedback_stats` و`get_platform_analytics_summary` و`seed_rich_showcase_menu_if_empty`: مسحوبة من `public, anon`، وتتحقق داخلياً من `service_role` أو `public.is_super_admin()`؛ أي محاولة استدعاء من `client_admin` تُرفض برمز SQLSTATE `42501`.
   - `reorder_tenant_entities`: تتحقق من ملكية الجهة (`is_super_admin()` أو `my_tenant_id() = p_tenant_id`) ومن انتماء جميع العناصر لنفس الجهة ونفس القسم (`p_category_id`) أو كونها `is_featured = true`.

---

## 6. نتائج اختبارات PostgreSQL الحقيقية

تم تنفيذ مستويين من اختبارات قواعد البيانات الفعلية ضمن `npm test`:

1. **PostgreSQL 17.12 الأصلي متعدد العمليات (`embedded-postgres` + `pg.Client`)**:
   - فتح جلستي اتصال TCP مستقلتين والتحقق من اختلاف معرفات عمليات الخادم (`pg_backend_pid()`).
   - تشغيل `seedRichShowcaseMenuIfEmpty` بالتوازي على نفس `tenant_id` مع تأخير متعمّد داخل معاملة الجلسة الأولى (`SELECT pg_sleep(0.35)` قبل `COMMIT`).
   - رصد انتظار الجلسة الثانية فعلياً في جدول `pg_locks` (`locktype = 'advisory'`, الجلسة 1 `granted = true`, الجلسة 2 `granted = false`).
   - التحقق من أن الجلسة 1 تُرجع `seeded` والجلسة 2 تنتظر انتهاء التزام الجلسة 1 ثم تُرجع `skipped_existing`، وأن الأعداد النهائية: `3` أقسام، `6` أصناف، `2` عروض، `2` محافظ، `1` إشعار.
   - حقن فشل عبر Trigger على كل جدول من الجداول الخمسة (`categories`, `menu_items`, `offers`, `wallets`, `notifications`) والتأكد من بقاء الرصيد `0` في جميع الجداول الخمسة بعد كل فشل، ثم نجاح البذر النظيف بترتيب `[1, 2, 3]`.
   - اختبار البيانات الجزئية الموجودة مسبقاً في كل جدول منفرداً، واختبار `p_is_platform_demo = false` (`3` أقسام و`6` أصناف فقط، و`0` عروض/محافظ/إشعارات).
2. **محرك PostgreSQL المدمج (`PGlite` مع `pgcrypto`)**:
   - تطبيق الهجرات `001..009` بالترتيب الكامل ثم إعادة تطبيق `009`.
   - اختبار عزل RLS وصلاحيات الأدوار (`anon`, `authenticated` كـ `client_admin`, `authenticated` كـ `super_admin`, و`service_role`).
   - اختبار مجموعات تقييمات بحجم `320` و`640` و`1,260` و`1,040` صفاً مع حذف متتابع من مواضع مختلفة (أول الصفحة 1، حد الصفحة 1/2، وآخر الصفحة 2) والتحقق من تطابق الـ `1,037` معرفاً المتبقية دون فقد أو تكرار، وتطابق حدود الزمن الدقيقة (`-1ms`, `0ms`, `+20ms` مع تأخير `120ms`).

---

## 7. نتائج الفحص الثابت والاختبارات الآلية والبناء الفعلي

تم تنفيذ الأوامر المطلوبة فعلياً على الفرع النظيف، وكانت النتائج:

| الأمر | رمز الخروج | النتيجة الفعلية |
|---|---|---|
| `npm ci` | `0` | تثبيت نظيف لـ `442` حزمة من `package-lock.json` دون أخطاء. |
| `npm run typecheck` | `0` | `tsc --noEmit` — صفر أخطاء TypeScript. |
| `npm run lint` | `0` | `next lint` — `✔ No ESLint warnings or errors`. |
| `npm test` | `0` | `node --test tests/*.test.mjs` — **`38 / 38` ناجحة (`pass 38`, `fail 0`)** خلال `~14.1s`. |
| `npm run build` | `0` | `next build` (Next.js `15.5.29`) — نجاح التجميع وفحص الأنواع وتوليد جميع المسارات الـ `30/30`. |
| فحص حزمة الإنتاج | `0` | خلوّ `src/` و`.next/server/` تماماً من أي إشارة إلى `embedded-postgres` أو `@electric-sql/pglite`. |

---

## 8. نتائج فحص Preview واختبار الواجهات

### أ. ما تم التحقق منه فعلياً (`PASS`)
1. **حالة Vercel Preview عبر واجهة Vercel الرسمية**:
   - البناء المرتبط بالفرع `arena/e29ff9eb-menuz-23` وصل إلى الحالة **`READY`** على بيئة `preview` (`target: null`، غير مرفّع للإنتاج)، ومربوط بالاسم البديل `menuz-23-git-arena-e29ff9eb-menuz-23-samer-z.vercel.app`.
2. **اختبار خادم الإنتاج المبني محلياً (`next start` على `127.0.0.1`)**:
   - الصفحة الرئيسية `/` والصفحات التسويقية (`/about`, `/services`, `/faq`, `/contact`, `/login`, `/offline`) وملفا `/sw.js` و`/manifest.webmanifest` تُرجع جميعها `200 OK`.
   - التحقق من اتجاه اللغة العربية `<html lang="ar" dir="rtl">` وترويسات الأمان (`X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Referrer-Policy`).
   - التحقق من إرجاع المسارات الملغاة `/api/orders` و`/api/feedback` للحالة `410 Gone`، وإرجاع `/api/menu-feedback` للحالة `401` لغير المسجلين، وإرجاع `/api/admin/tenants` للحالة `403` عند اختلاف الأصل (`Origin`), وإعادة توجيه `/admin` و`/dashboard` (`307`) لغير المصادقين.

### ب. ما تعذّر تنفيذه مباشرةً من داخل بيئة العزل (`BLOCKED`)
- **فتح رابط `https://menuz-23-git-arena-e29ff9eb-menuz-23-samer-z.vercel.app` وتجربة التصفح المرئي التفاعلي (الهاتف/سطح المكتب/DevTools) مباشرةً عبر متصفح حقيقي من داخل الحاوية**:
  - **السبب الفني الدقيق**: جدار الحماية للشبكة الصادرة في بيئة العزل يسمح فقط بالنطاقات (`github.com`, `api.github.com`, `codeload.github.com`, `registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`) ولا يسمح بالاتصال الصادر المباشر إلى `*.vercel.app`، كما لا يتوفر ثنائي متصفح Chromium مثبت داخل الحاوية.
  - **التصنيف**: `BLOCKED` (يتطلب فحصاً بصرياً بشرياً سريعاً على الهاتف وسطح المكتب عبر رابط الـ Preview الجاهز قبل الضغط على زر Merge).

---

## 9. نتائج مراجعة الأمان والاعتماديات

1. **المصادقة وعزل الجهات وRLS**: جميع عمليات الإدارة تتحقق من الجلسة عبر `supabase.auth.getUser()` ومن الدور في جدول `profiles`، مع عزل صارم لكل `tenant_id` في قواعد RLS ودوال RPC ومسارات الرفع `/api/media/upload`.
2. **Same-Origin وCSRF**: جميع مسارات التعديل (`POST` / `PATCH` / `DELETE`) محمية بـ `verifySameOrigin(request)`.
3. **Rate Limiting وسياسة Fail-Closed**: جميع المسارات الحساسة والعامة تستخدم `enforceRateLimit` المبني على قاعدة البيانات، وتُغلَق بأمان (`503`) عند تعذّر التحقق بدلاً من السماح المفتوح.
4. **عدم تسريب الأسرار**: مفتاح `SUPABASE_SERVICE_ROLE_KEY` ومفتاح `VAPID_PRIVATE_KEY` و`CRON_SECRET` محصورة في الخادم فقط ولا تدخل في أي شيفرة عميل أو سجلات.
5. **فحص ثغرات الاعتماديات (`npm audit`)**:
   - في اعتماديات التشغيل (`npm audit --omit=dev`): ظهرت إشعارات مرتبطة بإصداري `next@15.5.29` (حزمة `postcss` داخلية؛ الإصلاح الآلي يتطلب كسر التوافق إلى `next@16.5.0`) و`zod` v3 (`GHSA-mrhx-c7xc-m3w5`؛ الإصلاح الآلي يتطلب كسر التوافق إلى `zod@4`).
   - **تقييم الأثر والتخفيف القائم**: لا يمرر المشروع أي ملفات CSS من مدخلات المستخدم إلى PostCSS (تُترجم ملفات المشروع الثابتة فقط وقت البناء)، كما أن جميع مسارات الـ API العامة تفرض سقف حجم صارم للطلب (`4096` بايت أو حدود الحقول والصفوف) قبل استدعاء `zod`، مما يحجب استغلال استنزاف الذاكرة دون الحاجة لترقيات كاسرة غير متوافقة.
   - في اعتماديات التطوير فقط (`devDependencies`): إشعارا `cross-spawn` (خاص بملفات `.bat` على Windows) و`minimatch` داخل أدوات الاختبار/ESLint فقط ولا يدخلان إطلاقاً في بناء الإنتاج.

---

## 10. تأكيد المحافظة على مزايا المنصة السابقة (Non-Regression)

تم التحقق عبر الاختبارات الآلية وبناء المسارات ومراجعة الكود من سلامة المزايا الـ 18 كاملةً دون حذف أو إضعاف:
1. الصفحة الرئيسية والواجهة التسويقية والمعاينة الحية التفاعلية.
2. المنيو العام وعرض التصنيفات والبحث والفلاتر.
3. أنماط عرض المنيو الثلاثة (بطاقات، قائمة، كلاسيكي).
4. الأصناف والأحجام (`variants`) والنكهات والإضافات (`modifier_groups`).
5. السلة وتحديث الكميات وحفظ حالة الطلب واستعادتها.
6. الفاتورة النظيفة للعميل ومشاركة الطلب عبر WhatsApp وSMS دون عبارات تقنية مزعجة.
7. المحافظ الإلكترونية وبيانات التحويل وإرفاق إثبات التحويل محلياً دون رفعه للخادم.
8. إدارة المنيو (إضافة/تعديل/حذف الأقسام والأصناف والعروض والمحافظ والإشعارات).
9. إعادة الترتيب الذرية للتصنيفات والأصناف والعناصر المميزة مع عزل الجهات والأقسام.
10. الإشعارات الفورية وعزل اشتراكات الدفع حسب الجهة.
11. التقييمات السرية المحصورة بالسوبر أدمن فقط (`403` لمدير الجهة وعدم ظهورها في `/dashboard`).
12. التحليلات والإحصاءات وساعات الذروة المحسوبة بالمنطقة الزمنية للجهة.
13. PWA المستقل لكل جهة وأيقوناته غير المقصوصة (`fit: contain`) والـ Manifest الشبكي أولاً.
14. وضع عدم الاتصال (Offline Mode) وحفظ السلة ولقطة المنيو.
15. المزامنة الخلفية (Background Sync) وإعادة المحاولة عند انقطاع الشبكة أو `429`/`500`/`503`.
16. تحديث كاش Service Worker (`menuz-v5.1.1`) وتنظيف الإصدارات الأقدم.
17. حماية مسارات الإدارة وواجهات API وصلاحيات المستخدمين وإلغاء تخزين الطلبات (`410 Gone`).
18. العزل التام للبيانات والكاش والاشتراكات بين كل جهة وأخرى.

---

## 11. متطلبات وخطوات تطبيق `Migration 009` مستقبلاً (بعد الموافقة)

> **تنبيه**: لم يتم تطبيق `supabase/migrations/009_menuz_v5_1_1_fixes.sql` على قاعدة بيانات الإنتاج التزاماً بالقيود الصارمة.

### أ. الاعتماديات والمخاطر
- **الاعتمادية المسبقة**: وجود الهجرات `001` حتى `008` مطبقة (متحقق فعلياً في الإنتاج؛ آخر هجرة مطبقة هي `menuz_v5_1_features`).
- **مستوى المخاطرة**: منخفض — الهجرة إضافية بالكامل ولا تحذف بيانات أو أعمدة، وتتضمن فحص `pg_depend` قبل استبدال تواقيع الدوال.
- **ملاحظة حول التراجع (Rollback)**: نظراً لأن الهجرة تضيف عموداً وفهارس وتستبدل توقيعي `submit_menu_feedback` (من 6 إلى 7 معاملات مع قيمة افتراضية `NULL`) و`reorder_tenant_entities` (من 3 إلى 4 معاملات مع قيمة افتراضية `NULL`)، فهي **متوافقة خلفياً مع الكود الأقدم** (لأن المعاملات الجديدة تحمل `DEFAULT NULL`)، لكنها ليست "قابلة للتراجع التلقائي الذاتي" بعد التزامها دون تنفيذ نص SQL عكسي يدوي إذا رُغب في إزالة الدوال الجديدة.

### ب. فحص ما قبل التطبيق (Pre-Check — قراءة فقط)
```sql
SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;
SELECT proname, oidvectortypes(proargtypes) AS args
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND proname IN (
    'submit_menu_feedback',
    'get_menu_feedback_stats',
    'get_platform_analytics_summary',
    'reorder_tenant_entities',
    'seed_rich_showcase_menu_if_empty'
  );
```

### ج. خطوة التطبيق عند الإطلاق المعتمد
- تطبيق محتوى الملف `supabase/migrations/009_menuz_v5_1_1_fixes.sql` كمعاملة واحدة عبر Supabase SQL Editor أو `supabase db push` / أداة الهجرة المعتمدة **مباشرةً قبل دمج PR #7** (أو بالتزامن معه؛ علماً أن الهجرة متوافقة خلفياً مع نسخة الإنتاج الحالية بفضل `DEFAULT NULL`).

### د. التحقق بعد التطبيق (Post-Migration Check)
```sql
-- التأكد من تسجيل الدوال الخمس بالتواقيع الصحيحة ووجود الفهرس الجديد
SELECT proname, oidvectortypes(proargtypes) AS args
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND proname IN (
    'submit_menu_feedback',
    'get_menu_feedback_stats',
    'get_platform_analytics_summary',
    'reorder_tenant_entities',
    'seed_rich_showcase_menu_if_empty'
  );

SELECT indexname FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'menu_feedback';
```

---

## 12. خطوات النشر بعد الموافقة (دون تنفيذها الآن)

1. مراجعة واعتماد **PR #7** بصرياً وفنياً عبر رابط الـ Preview (`https://menuz-23-git-arena-e29ff9eb-menuz-23-samer-z.vercel.app`).
2. أخذ نسخة احتياطية/لقطة اعتيادية لقاعدة بيانات Supabase (أو التحقق من نقطة الاستعادة اليومية).
3. تطبيق ملف الهجرة `supabase/migrations/009_menuz_v5_1_1_fixes.sql` على مشروع Supabase Production وتنفيذ استعلام التحقق أعلاه.
4. دمج **PR #7** إلى الفرع `main` لتشغيل نشر الإنتاج التلقائي على Vercel.
5. مراقبة اكتمال بناء الإنتاج في Vercel حتى الوصول إلى `READY`.

---

## 13. خطوات التحقق بعد النشر وخطة الاستجابة عند الطوارئ

### أ. قائمة فحص ما بعد النشر (Smoke Checklist)
1. فتح الصفحة الرئيسية `/` والتأكد من عمل المعاينة التفاعلية الحية وسرعة الاستجابة.
2. فتح `/m/demo` من الهاتف المحمول، تجربة اختيار حجم/نكهة/إضافة، إضافة للسلة، عرض الفاتورة ومشاركتها، وظهور نافذة التقييم.
3. قطع الاتصال بالشبكة مؤقتاً على الهاتف بعد زيارة `/m/demo` والتأكد من استمرار ظهور الأصناف والصور المسموح بها وعمل السلة دون أخطاء.
4. الدخول بحساب السوبر أدمن إلى `/admin`، فتح تبويب التقييمات، تجربة الفلاتر (`24h`, `7d`, قناة المشاركة)، والتأكد من تطابق الأرقام الإحصائية وعمل زر "تحميل المزيد".

### ب. خطة الاستجابة عند ظهور مشكلة (Incident Response Plan)
- **في حال ظهور مشكلة في واجهة التطبيق أو مسارات Next.js**: استخدام ميزة **Instant Rollback** في لوحة Vercel لإعادة توجيه الإنتاج فوراً إلى النشر السابق المستقر (`dpl_FD3wfGxsNZ15F5E1jJR7WCpTqgjJ`) خلال ثوانٍ؛ وبما أن دوال الهجرة `009` تحمل معاملات افتراضية (`DEFAULT NULL`) ولم تحذف أي أعمدة، فإن النشر السابق يعمل معها بأمان تام دون انقطاع.
- **في حال ظهور سلوك غير متوقع في كاش Service Worker لدى متصفح قديم**: زيادة ثابت `CACHE_VERSION` في `public/sw.js` ودفع إصلاح سريع لتنظيف الكاش القديم تلقائياً عند التفعيل.

---

## 14. القيود والاختبارات التي تعذّر تنفيذها من داخل بيئة العزل

1. **التصفح البصري المباشر لرابط `*.vercel.app` عبر متصفح خارجي من داخل الحاوية (`BLOCKED`)**: بسبب قيد جدار الحماية للشبكة الصادرة في بيئة الوكيل وعدم وجود متصفح Chromium مثبت محلياً. تم تعويض الشق الخادمي والمنطقي عبر التحقق من جاهزية البناء في Vercel API وتشغيل خادم `next start` محلياً واختبار استجاباته وترويساته وشيفرة Service Worker فعلياً.
2. **اختبار الهجرة `009` على Supabase Production (`NOT RUN` — محظور عمداً بموجب القيود الإلزامية)**: تم تنفيذها واختبارها بالكامل على محركي PostgreSQL 17 مستقل وPGlite معزولين.

---

## 15. النقاط المتبقية التي تتطلب قراراً وموافقة بشرية

1. إجراء جولة معاينة بصرية سريعة من هاتف حقيقي وسطح مكتب على رابط Preview الجاهز (`https://menuz-23-git-arena-e29ff9eb-menuz-23-samer-z.vercel.app`).
2. الموافقة على تطبيق `supabase/migrations/009_menuz_v5_1_1_fixes.sql` على Supabase Production.
3. الموافقة على دمج **PR #7** في الفرع `main` لإطلاق الإصدار في الإنتاج.
