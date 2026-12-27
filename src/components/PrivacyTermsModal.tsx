import { ShieldCheck, X } from 'lucide-react';
import type { Language } from '../types/menu';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';

interface PrivacyTermsModalProps {
  open: boolean;
  lang: Language;
  contactPhone?: string;
  onClose: () => void;
}

export function PrivacyTermsModal({
  open,
  lang,
  contactPhone,
  onClose,
}: PrivacyTermsModalProps) {
  useBodyScrollLock(open);
  useEscapeKey(open, onClose);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'سياسة الخصوصية والشروط' : 'Privacy Policy & Terms'}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] overflow-hidden max-h-[88dvh] flex flex-col overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E6E6E8] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#111113] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#111113] leading-tight">
                {lang === 'ar' ? 'سياسة الخصوصية والشروط' : 'Privacy Policy & Terms'}
              </h2>
              <p className="text-xs text-[#52525B] mt-0.5">
                {lang === 'ar' ? 'قيشا بايتز · Geesha\'s Bite' : "Geesha's Bite"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="w-9 h-9 rounded-full bg-[#FAFAFA] text-[#111113] border border-[#E6E6E8] flex items-center justify-center hover:bg-[#111113] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-sm text-[#27272A] leading-relaxed">
          {lang === 'ar' ? (
            <>
              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">1. استخدام رقم الجوال ورسالة التحقق (SMS)</h3>
                <p>
                  نجمع رقم جوالك والاسم فقط لتأكيد طلباتك، إشعارك بجاهزية الطلب عند الشباك، وتسجيل أختام
                  برنامج ولاء قيشا سيجنتشر (اشترِ 5 واحصل على السادس مجانًا). يُستخدم رمز التحقق (OTP) عبر
                  رسائل SMS للتحقق من ملكية الرقم ومنع إساءة الاستخدام.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">2. حماية بياناتك وعدم الإزعاج</h3>
                <p>
                  لا نبيع رقم جوالك ولا نشاركه مع أي جهات إعلانية، ولا نرسل رسائل تسويقية مزعجة. تُشارك
                  البيانات الضرورية تقنياً فقط مع مزوّد رسائل التحقق لإيصال رمز الدخول.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">3. شروط الطلب والولاء</h3>
                <p>
                  جميع الأسعار بالريال السعودي، والدفع عند الاستلام من الشباك. تُضاف أختام الولاء
                  تلقائيًا على صنف «قيشا سيجنتشر» فقط بعد تأكيد تسليم الطلب، ولا تُجمع العروض الترويجية مع
                  المكافأة المجانية إلا إذا ذُكر خلاف ذلك.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">4. تعديل أو حذف بياناتك</h3>
                <p>
                  يمكنك طلب تعديل اسمك أو حذف سجل الولاء ورقم الجوال في أي وقت عبر التواصل معنا عند
                  الشباك{contactPhone ? ` أو على الرقم ${contactPhone}` : ' أو عبر قنوات التواصل في أسفل الصفحة'}.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">1. Mobile Number & SMS OTP Usage</h3>
                <p>
                  We collect your mobile number and optional name solely to confirm your orders, alert you
                  when your order is ready at the window, and track your GEESHA&apos;S SIGNATURE loyalty stamps
                  (Buy 5, Get the 6th FREE). SMS verification codes (OTP) are used strictly to verify number
                  ownership and secure your loyalty balance.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">2. Privacy & Zero Spam</h3>
                <p>
                  We never sell or rent your mobile number to third parties and never send unsolicited
                  marketing spam. Your number is transmitted to our SMS verification provider solely to
                  deliver your one-time login code.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">3. Ordering & Loyalty Terms</h3>
                <p>
                  All prices are in Saudi Riyals (SAR) and payment is collected at the pickup window.
                  Loyalty stamps apply exclusively to GEESHA&apos;S SIGNATURE and are credited automatically
                  once pickup is confirmed. Promotional discounts cannot be combined with a free loyalty
                  reward unless stated otherwise.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-bold text-[#111113]">4. Data Deletion & Support</h3>
                <p>
                  You may request updating your name or deleting your loyalty profile and mobile number at
                  any time at the pickup window{contactPhone ? ` or by contacting ${contactPhone}` : ' or via the contact details at the bottom of the menu'}.
                </p>
              </section>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#E6E6E8] bg-[#FAFAFA] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
          >
            {lang === 'ar' ? 'فهمت · إغلاق' : 'Got It · Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
