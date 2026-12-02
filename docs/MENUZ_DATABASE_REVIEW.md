# مراجعة قاعدة البيانات والبنية المنطقية — MENUZ Database Review (v5.0)

- **المشروع**: `fmdfueuezjhnwwchoock` (`eu-west-1`)
- **الميجريشنز المطبقة على الإنتاج**: `001` حتى `007` (`007_disable_orders_audit_and_cleanup`).

---

## 1. ملخص تحديث MENUZ v5.0 على قاعدة البيانات (`007`)
تم تطبيق Migration `007_disable_orders_audit_and_cleanup.sql` بنجاح مع الحفاظ الكامل على جميع الجهات (`demo`, `indomito`, `alwaleed`) والمستخدمين والأقسام والأصناف والعروض والمحافظ والإشعارات واشتراكات الدفع:
1. **تنظيف السجلات التاريخية التي لم تعد مطلوبة:**
   - `order_feedback` (`4` -> `0`)
   - `orders` (`14` -> `0`)
   - `audit_logs` (`25` -> `0`)
2. **منع التخزين المستقبلي على مستوى الصلاحيات وPostgreSQL Triggers:**
   - سحب جميع الصلاحيات على `public.orders` و`public.order_feedback` و`public.audit_logs` من `public`, `anon`, `authenticated`.
   - سحب صلاحيات استدعاء `create_order_atomic` و`update_tenant_order_status`.
   - إضافة دالة وTrigger `menuz_reject_disabled_persistence()` (`BEFORE INSERT`) على الجداول الثلاثة لرفض أي إدراج عرضي مستقبلاً ومنع استهلاك مساحة قاعدة البيانات المجانية.
3. **استمرارية الجداول الأساسية والـ Analytics:**
   - تبقى جداول `tenants`, `profiles`, `categories`, `menu_items`, `offers`, `wallets`, `notifications`, `push_subscriptions`, `notification_push_deliveries`, `analytics_events` (`menu_scan`, `item_view`), `contact_messages`, `api_rate_limits`, `login_rate_limits` نشطة بالكامل.
   - يحافظ القيد `uq_push_tenant_endpoint UNIQUE (tenant_id, endpoint)` على دعم اشتراك نفس المتصفح في أكثر من جهة بشكل معزول تماماً.
