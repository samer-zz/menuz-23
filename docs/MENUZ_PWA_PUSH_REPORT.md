# تقرير تطبيق الويب التقدمي وإشعارات الويب (MENUZ v5.0 — Multi-Tenant PWA & Push Isolation)

**التاريخ:** 2026-11-20  
**الحالة:**
- Manifest المعزول بمعرّف `tenant.id` + SW v6 (`menuz-pwa-v6`) + IndexedDB Offline (`menuz_offline_v1`): `COMPLETED & VERIFIED`
- عزل اشتراكات وإرسال Web Push لكل جهة (`tenant_id`) على حدة: `COMPLETED & VERIFIED`

---

## 1. استقلالية تثبيت كل منيو كتطبيق PWA مستقل (`/api/manifest/[slug]`, `install-button.tsx`)
- **معرّف ونطاق مستقل لكل جهة:**
  - `id`: `/pwa/${tenant.id}` (يعتمد على `tenants.id` الثابت UUID لضمان عدم التصادم بين الجهات حتى عند تعديل الـ `slug` أو تثبيت أكثر من منيو على نفس الجهاز).
  - `scope`: `/m/${slug}` و`start_url`: `/m/${slug}?source=pwa&tid=${tenant.id}`.
  - أيقونات مستقلّة مقاس `192x192` و`512x512` (`any` و`maskable`) و`180x180` لأجهزة Apple، مستخرجة ومقصوصة آمنياً عبر `/api/manifest/[slug]/icon`.
- **تمييز حالة التثبيت في الواجهة:**
  - لا يُخفي `PwaInstallButton` زر التثبيت إلا إذا كان المستخدم يتصفح بالفعل من داخل التطبيق المستقل التابع **لنفس الجهة الحالية** (`isRunningStandaloneForTenant(tenantSlug)`).
- **القيود الواقعية للمتصفحات وأنظمة التشغيل (بشفافية):**
  - على **Android / Chrome / Edge**: تدعم المعايير تثبيت أكثر من PWA على نفس الأصل عند اختلاف `manifest.id` و`scope`؛ غير أن بعض متصفحات الهاتف قد تُظهر التثبيت عبر قائمة المتصفح (`⋮`) عند زيارة جهة ثانية مباشرة بعد تثبيت جهة أولى إذا قيّد المتصفح حدث `beforeinstallprompt`.
  - على **iOS / Safari**: لا يوجد حدث `beforeinstallprompt` برمجي في WebKit؛ لذا يوفّر زر التثبيت إرشادات «إضافة إلى الشاشة الرئيسية» (Add to Home Screen)، ويُفتح كل اختصار على مساره المستقل مع دعم Web Push بعد التثبيت في iOS 16.4+.

## 2. عزل Service Worker والتخزين دون اتصال (`public/sw.js` + `src/lib/offline-store.ts`)
- **عزل الكاش لكل جهة:**
  - صفحات المنيو: `menuz-tenant-pages-v6-${slug}`
  - صور المنيو: `menuz-tenant-images-v6-${slug}` (بحد أقصى 80 صورة لكل دلو)
  - تنظيف الكاش لا يحذف بيانات الجهات الأخرى ولا الكاشات الخارجية.
- **قاعدة IndexedDB (`menuz_offline_v1`):**
  - تحفظ بيانات كل جهة (`tenant`, `categories`, `items`, `offers`, `wallets`, `notifications`) وسلة المشتريات وتفضيل العرض (`cards` / `list` / `classic`) بشكل معزول بمفتاح `tenantId` مع بديل احتياطي عبر `localStorage`.
  - لا يتم تخزين أي مسارات حساسة (`/api/`, `/admin`, `/dashboard`, `/login`, `/auth`) أو مفاتيح جلسات أبداً.

## 3. عزل إشعارات الويب (Web Push) والـ Realtime لكل جهة (`/api/push/subscribe`, `web-push-dispatch.ts`)
- **فحص الاشتراك لكل جهة (`GET /api/push/subscribe`):** لا يفترض وجود اشتراك عام في المتصفح أنه اشتراك في الجهة الحالية، بل يتحقق في جدول `push_subscriptions` عن `(tenant_id, endpoint)`.
- **مشاركة نفس المتصفح لأكثر من جهة:** يربط القيد الفريد `(tenant_id, endpoint)` الاشتراك بكل مطعم على حدة.
- **إلغاء الاشتراك الآمن (`DELETE /api/push/subscribe`):** يحذف ربط `tenant_id` الحالي فقط ويُعيد `remainingTenantsCount`. لا يُنفّذ المتصفح `pushSubscription.unsubscribe()` إلا عندما يكون `remainingTenantsCount === 0` كي لا تنقطع إشعارات الجهات الأخرى على نفس الجهاز.
- **الإرسال والتوجيه (`web-push-dispatch.ts` + `public/sw.js`):** يحمل الإشعار `tag: "menuz-tenant-${tenantId}"` وعنوان/أيقونة الجهة ورابط `/m/${slug}` لتوجيه النقر للجهة المعنية فقط.
