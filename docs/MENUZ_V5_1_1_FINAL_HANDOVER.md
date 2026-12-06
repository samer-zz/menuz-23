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

## 11. توثيق تطبيق `Migration 009` على قاعدة بيانات الإنتاج

> **حالة التنفيذ**: تم التطبيق بنجاح ذرياً لمرة واحدة على مشروع الإنتاج `fmdfueuezjhnwwchoock` بتاريخ `2026-12-06T01:46:28Z` (رقم الهجرة الرسمي في `supabase_migrations.schema_migrations`: **`20261206014628` — `menuz_v5_1_1_fixes`**).

### أ. الاعتماديات ومستوى الأمان
- **الاعتمادية المسبقة**: وجود الهجرات `001` حتى `008` مطبقة (آخر هجرة سابقة: `20261205031549` — `menuz_v5_1_features`).
- **مستوى المخاطرة**: منخفض — الهجرة إضافية بالكامل ولا تحذف بيانات أو أعمدة، وتحققت من عدم وجود كائنات معتمدة في `pg_depend` (`[]`) قبل استبدال تواقيع الدوال.
- **التوافق الخلفي وخطة التراجع**: المعاملات الجديدة في `submit_menu_feedback` (7 معاملات) و`reorder_tenant_entities` (4 معاملات) و`get_menu_feedback_stats` (6 معاملات) تحمل `DEFAULT NULL`، ما يجعلها متوافقة خلفياً مع النشر المستقر السابق (`dpl_FD3wfGxsNZ15F5E1jJR7WCpTqgjJ`) عند الحاجة إلى تفعيل **Vercel Instant Rollback** دون المساس بقاعدة البيانات.

---

## 12. خطة الاستجابة عند الطوارئ (Incident Response Plan)

- **في حال ظهور مشكلة في واجهة التطبيق أو مسارات Next.js**: استخدام ميزة **Instant Rollback** في لوحة Vercel لإعادة توجيه الإنتاج فوراً إلى النشر المستقر السابق المحتفظ به (`dpl_FD3wfGxsNZ15F5E1jJR7WCpTqgjJ` — `https://menuz-23-9qewdtkn9-samer-z.vercel.app`) خلال ثوانٍ دون أي تعارض مع دوال قاعدة البيانات.
- **في حال ظهور سلوك غير متوقع في كاش Service Worker لدى متصفح قديم**: زيادة ثابت `CACHE_VERSION` في `public/sw.js` ودفع إصلاح سريع لتنظيف الكاش القديم تلقائياً عند التفعيل.
- **قاعدة البيانات**: يُمنع تنفيذ أي SQL عكسي آلياً على الإنتاج؛ أي تعديل لاحق يتم حصراً عبر هجرة إضافية جديدة مراجَعة ومعتمدة.

---

## 13. Production Release & Go-Live Report (تقرير الإطلاق الرسمي للإنتاج — MENUZ v5.1.1)

### 13.1 بيانات الإصدار (Release Metadata)
| البند | القيمة الموثّقة |
|---|---|
| **الإصدار الرسمي** | **MENUZ v5.1.1 (`PRODUCTION RELEASE COMPLETED`)** |
| **المستودع** | `https://github.com/samer-zz/menuz-23` |
| **فرع التطوير (المصدر)** | `arena/e29ff9eb-menuz-23` |
| **الفرع المستهدف للإنتاج** | `main` |
| **رقم ورابط Pull Request** | **PR #7** — `https://github.com/samer-zz/menuz-23/pull/7` (`MERGED` — `2026-12-06T01:48:55Z`) |
| **Approved PR Head Commit SHA** | `bf0506432aa2f284380fb3d2853d9fa2409fd8fc` |
| **Production Merge Commit SHA (`main`)** | `cb2b015a41fdce820496865f103e7d81b514b3fb` |
| **Vercel Production Project** | `menuz-23` (`prj_rcabYKZfrwQuxQ46DqGJhgqNgXRw` — فريق `SAMER-Z` / `team_S2UALG5BTnU8j4QwtCoqUtf8`) |
| **Vercel Production Deployment ID** | `dpl_DjyWFs12XQeWfBe6N8WHwBQzdjvL` (`READY` / `PROMOTED` — زمن الجاهزية `56.1s`) |
| **Production URL الرسمي** | `https://menuz-23.vercel.app` (`aliasAssigned: true`, `verified: true`) |
| **Previous Stable Rollback Deployment** | `dpl_FD3wfGxsNZ15F5E1jJR7WCpTqgjJ` (`https://menuz-23-9qewdtkn9-samer-z.vercel.app`, Commit `e440f850f3b7333638fa4076d8ef5a3f9b35a721`, `isRollbackCandidate: true`) |

---

### 13.2 قاعدة البيانات والنسخ الاحتياطي والهجرة (Database Migration & Integrity)
- **المشروع المستهدف**: Supabase Production `fmdfueuezjhnwwchoock` (`eu-west-1`، PostgreSQL `17.12.0.000`، جميع الخدمات السبع `ACTIVE_HEALTHY`).
- **مرجع النسخة الاحتياطية ونقطة التحقق قبل الهجرة (`Pre-Migration Baseline`)**:
  - الطابع الزمني المرجعي (UTC): `2026-12-06T01:44:07.377932Z`
  - موقع سجل المعاملات في PostgreSQL (`WAL LSN`): `2/59000BE0` (وبعد الهجرة: `2/5B0001A8`)
  - التحقق من عدم وجود كائنات معتمدة في `pg_depend` على الدوال المستبدلة: `[]` (صفر اعتماديات خارجية).
  - ملاحظة الخطة الحالية: يعمل المشروع على خطة Supabase الحالية التي تدار نسخها الفيزيائية عبر البنية السحابية للمشروع دون أداة لقطة فورية يدوية عبر API؛ لذا تم توثيق نقطة `WAL LSN` وجرد الأعداد وبصمات `SHA-256` الحتمية لكامل بيانات الجداول العشرة قبل التنفيذ وبعده لإثبات عدم المساس بأي سجل.
- **تنفيذ الهجرة `009`**:
  - الأداة الرسمية المستخدمة: `supabase.create_migration` (تطبيق ذري مع التراجع التلقائي عند أي خطأ).
  - النسخة المسجلة في `supabase_migrations.schema_migrations`: **`20261206014628` — `menuz_v5_1_1_fixes`**.
- **نتائج التحقق من المخطط والدوال والصلاحيات بعد الهجرة**:
  - العمود `public.menu_feedback.share_channel` (`text`, `YES` nullable) والقيد `chk_menu_feedback_share_channel` (`whatsapp` | `sms` | `general` | `NULL`) موجودان وفعالان.
  - الفهرسان `idx_menu_feedback_channel_created_desc` و`idx_menu_feedback_created_id_desc` (`created_at DESC, id DESC`) منشآن وفعالان.
  - الدوال الخمس مسجلة بتواقيعها النهائية الفريدة دون أي التباس (`SQLSTATE 42725` مستحيل):
    1. `submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz, text)` — `anon_exec: false`, `authenticated_exec: false`, `service_role_exec: true`.
    2. `get_menu_feedback_stats(uuid, integer, text, text, text, timestamptz)` — `anon_exec: false`, `authenticated_exec: true`, `service_role_exec: true` (مع حارس `42501` داخلي للسوبر أدمن و`service_role` فقط).
    3. `get_platform_analytics_summary(text)` — `anon_exec: false`, `authenticated_exec: true`, `service_role_exec: true` (مع حارس `42501` داخلي للسوبر أدمن و`service_role` فقط).
    4. `reorder_tenant_entities(uuid, text, uuid[], uuid)` — `anon_exec: false`, `authenticated_exec: true`, `service_role_exec: true` (مع عزل صارم للجهة والتصنيف).
    5. `seed_rich_showcase_menu_if_empty(uuid, boolean)` — `anon_exec: false`, `authenticated_exec: true`, `service_role_exec: true` (`pg_advisory_xact_lock` + `FOR UPDATE`؛ وأعاد فعلياً `skipped_existing` على جهة `demo` دون أي تعديل).
  - سياسات **RLS** مفعلة (`rls_enabled = true`) على جميع جداول `public` الـ 17 دون استثناء.
- **مطابقة سلامة البيانات قبل الهجرة وبعدها وبعد الإطلاق (`100% Bit-for-Bit Match`)**:

| الجدول | العدد قبل `009` | العدد بعد الإطلاق | بصمة `SHA-256` قبل `009` وبعده | المطابقة |
|---|---:|---:|---|---|
| `tenants` | 4 | 4 | `f3ef44ad5f783f0ed2d53c517d11b24f61028a366a2f6f65545262a1752ad30a` | مطابقة 100% |
| `profiles` | 5 | 5 | `b4f22ccf212ef4546a36db02b979c82da50e97c04a18af276d8639b06362fdc5` | مطابقة 100% |
| `categories` | 8 | 8 | `98d0b38d8cf9a714cd12088a95a75c4405d71428a59f3b5aec04d291093adfd3` | مطابقة 100% |
| `menu_items` | 29 | 29 | `82c6499b9be7a206a8d5bc9ed7a1879d17760b4bb5b055b7d16de9ff8859aa4d` | مطابقة 100% |
| `offers` | 4 | 4 | `84a8366f5ac042978f41b086436a551fc7539777c3318171a8bb1a705e8791cd` | مطابقة 100% |
| `wallets` | 4 | 4 | `b80cedd08b55ad6e348c60d8fdcea4623127e42db29b9d67340581f6fece818e` | مطابقة 100% |
| `notifications` | 3 | 3 | `9241e082406a845fda0d83f890e928cc7abe9dac57fddc73601f79faaa460aba` | مطابقة 100% |
| `push_subscriptions` | 5 | 5 | 5 سجلات نشطة محفوظة بالكامل دون أي تعديل | مطابقة 100% |
| `menu_feedback` | 1 | 1 | `c3d38213fdb04737b576be8500528207403def520c87a6b850826f6e9276719c` | مطابقة 100% |
| `contact_messages` | 1 | 1 | `7604901eccd956fe29fa3a6cf0f104f9317d9cf95ee0172d8fe17ad4fb50fd8a` | مطابقة 100% |

---

### 13.3 نتائج اختبارات البناء والفحوص الحية بعد الإطلاق (Test, Smoke & Stability Results)

#### أ. اختبارات ما قبل الإطلاق وبناء Vercel Production
- `npm ci` -> `exit 0` (`442` حزمة مفحوصة؛ `embedded-postgres` في `devDependencies` فقط وخارج حزمة الإنتاج).
- `npm run typecheck` (`tsc --noEmit`) -> `exit 0` (صفر أخطاء).
- `npm run lint` (`next lint`) -> `exit 0` (`No ESLint warnings or errors`).
- `npm test` -> `exit 0` (**`38/38` اختباراً ناجحاً** على PostgreSQL 17 الحقيقي + PGlite + Service Worker VM + مصالحة الترقيم والفاتورة).
- `npm run build` (محلياً وعلى Vercel Production `dpl_DjyWFs12XQeWfBe6N8WHwBQzdjvL`) -> `exit 0` (`30/30` مساراً ثابتاً وديناميكياً دون أخطاء، `Middleware 95.3 kB`).

#### ب. فحوص الدخان الحية على `https://menuz-23.vercel.app` (Live Production Smoke Tests)
1. **الصحة والجاهزية (`/api/health`)**: أعاد `200 OK` بالحمل الحي `{"ok":true,"service":"menuz-platform","tenants":4,"timestamp":"2026-12-06T01:51:18.934Z"}`.
2. **الصفحات العامة والتسويقية (`/`, `/services`, `/contact`, `/offline`, `/login`)**: تعمل جميعها بالعربية واتجاه RTL الصحيح مع المعاينة التفاعلية الحية وهوية شركة سامرز للحلول الذكية.
3. **منيوهات جميع الجهات النشطة الأربع في الإنتاج (`4/4`)**:
   - `https://menuz-23.vercel.app/m/demo` ("مينوز التجريبي"): عرض سليم لكامل الأصناف الـ `15`، التصنيفات الـ `3`، العرضين النشطين، أنماط العرض الثلاثة (`بطاقات` / `قائمة` / `كلاسيكي`)، الأحجام (`اختر الحجم`)، النكهات (`اختر النكهة`)، وحالة نفاد الصنف (`غير متوفر`).
   - `https://menuz-23.vercel.app/m/indomito` ("إندوميتو"): عرض سليم لكامل الأصناف الـ `13` والتصنيفات الـ `4` والأصناف المميزة.
   - `https://menuz-23.vercel.app/m/alwaleed` ("الوليد للوجبات السريعة"): عرض سليم لتصنيفه وصنفه النشط وهويته اللونية دون مساس.
   - `https://menuz-23.vercel.app/m/frieszone` ("فرايز زون"): عرض سليم لحالة المنيو الفارغ (`الكل (0)`) وهويته البصرية دون إدخال أي بيانات تجريبية أو وهمية.
4. **ملفات Manifest المعزولة لكل جهة وService Worker**:
   - `/api/manifest/demo`, `/api/manifest/indomito`, `/api/manifest/alwaleed`, `/api/manifest/frieszone` تعيد جميعها `id: "/pwa/{tenantId}"` و`scope: "/m/{slug}"` وأيقونات `192x192` و`512x512` (`any` + `maskable`) المستقلة لكل مطعم.
   - `https://menuz-23.vercel.app/sw.js` يخدم فعلياً الإصدار **`CACHE_VERSION = "menuz-v5.1.1"`** مع قائمة `TRUSTED_PUBLIC_IMAGE_HOSTS` وقواعد `classifyPublicImageTarget` و`isCacheableImageResponse` المحدثة.
5. **حماية الإدارة والواجهات السرية**:
   - زيارة `/admin` و`/dashboard` بدون جلسة تعيد التوجيه فوراً إلى `/login?redirect=%2Fadmin` و`/login?redirect=%2Fdashboard`.
   - طلبات القراءة غير المصرحة إلى `/api/menu-feedback` و`/api/analytics/summary` تُرفض فوراً (`401 Unauthorized`).
   - لم يتم إرسال أي طلبات وهمية أو إشعارات تجريبية إلى أرقام المطاعم الحقيقية حفاظاً على سلامة العمليات التشغيلية للعملاء.

#### ج. مراقبة الاستقرار بعد الإطلاق (Post-Release Stability Monitoring)
- **صحة خدمات Supabase Production (`fmdfueuezjhnwwchoock`)**: جميع الخدمات (`auth`, `db`, `rest`, `realtime`, `storage`, `pg_bouncer`, `pooler`) في حالة **`ACTIVE_HEALTHY`** (`error: null`).
- **مؤشرات محرك PostgreSQL (`pg_stat_database` & `pg_stat_activity` عند `2026-12-06T01:52:42Z`)**:
  - `deadlocks: 0` | `conflicts: 0` | `temp_files: 0` | `active_lock_waits: 0` | `recent_rate_limit_blocks_15m: 0` | `active_login_lockouts: 0`.
- **شفافية الفحوص ذات القيود البيئية**:
  - *التفاعل البصري الحي داخل جلسة متصفح مسجّلة الدخول في `/admin` و`/dashboard` على النطاق العام*: لا تتوفر بيانات دخول بشرية لحساب المدير داخل بيئة الوكيل (التزاماً بسياسة عدم طلب أو تخزين كلمات المرور)، كما لا يتوفر متصفح Chromium رسومي داخل الحاوية؛ وتم التحقق من شق الحماية والتوجيه حيّاً على `https://menuz-23.vercel.app`، ومن شق الصلاحيات والدوال والإحصائيات حيّاً على قاعدة بيانات الإنتاج `fmdfueuezjhnwwchoock`، ومن منطق الواجهة والترقيم عبر حزمة الاختبارات الآلية (`38/38`).
  - *تدفق سجلات استدعاء الدوال اللحظية في Vercel Runtime*: موصل Vercel المتاح يوفّر سجلات البناء والنشر الكاملة (`get_deployment_events` — مفحوصة بالكامل ونظيفة) وأحداث النطاقات (`list_user_events`) دون أداة بث سجلات استدعاء وقت التشغيل المباشر؛ وتم التحقق من سلامة وقت التشغيل الفعلي عبر الاستدعاءات الحية الناجحة لـ `/api/health` و`/api/manifest/[slug]` وSSR لجميع الجهات النشطة ومؤشرات صحة قاعدة البيانات.

---

### 13.4 الروابط الرسمية المباشرة (Direct Links)
1. **رابط المنصة الرسمي في الإنتاج (Production URL)**: https://menuz-23.vercel.app
2. **رابط المنيو التجريبي الحي (`/m/demo`)**: https://menuz-23.vercel.app/m/demo
3. **رابط نموذج لمطعم فعلي نشط (`/m/indomito`)**: https://menuz-23.vercel.app/m/indomito
4. **رابط فحص الصحة الحي (`/api/health`)**: https://menuz-23.vercel.app/api/health
5. **رابط Pull Request المدمج (PR #7)**: https://github.com/samer-zz/menuz-23/pull/7
6. **رابط نشر الإنتاج في Vercel (`dpl_DjyWFs12XQeWfBe6N8WHwBQzdjvL`)**: https://vercel.com/samer-z/menuz-23/DjyWFs12XQeWfBe6N8WHwBQzdjvL

