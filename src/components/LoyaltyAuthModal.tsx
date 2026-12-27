import { useEffect, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, KeyRound, Phone, RefreshCw, X } from 'lucide-react';
import type { Language, LoyaltyMemberProfile } from '../types/menu';
import {
  LoyaltyClientError,
  startLoyaltyOtp,
  verifyLoyaltyOtp,
} from '../lib/loyaltyClient';
import { maskSaudiPhone, normalizeSaudiPhone, toWesternDigits } from '../lib/formatters';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';

interface LoyaltyAuthModalProps {
  open: boolean;
  lang: Language;
  onSuccess: (member: LoyaltyMemberProfile) => void;
  onOpenPrivacy?: () => void;
  onClose: () => void;
}

function formatLoyaltyError(err: unknown, lang: Language): string {
  const code = err instanceof LoyaltyClientError ? err.code : err instanceof Error ? err.message : '';
  const retry = err instanceof LoyaltyClientError ? err.retryAfterSec : undefined;

  switch (code) {
    case 'INVALID_SAUDI_PHONE':
      return lang === 'ar'
        ? 'يرجى إدخال رقم جوال سعودي صحيح من 10 أرقام يبدأ بـ 05 (مثال: 0551234567).'
        : 'Please enter a valid 10-digit Saudi mobile number starting with 05.';
    case 'OTP_COOLDOWN':
      return lang === 'ar'
        ? `تم إرسال رمز قبل قليل. يرجى الانتظار ${retry ?? 60} ثانية قبل إعادة الإرسال.`
        : `A code was just sent. Please wait ${retry ?? 60} seconds before trying again.`;
    case 'OTP_DAILY_LIMIT':
    case 'TOO_MANY_OTP_REQUESTS':
      return lang === 'ar'
        ? 'وصلت للحد الأقصى من رموز التحقق مؤقتاً. يرجى المحاولة لاحقاً.'
        : 'Too many verification code requests. Please try again later.';
    case 'TAWKED_NOT_CONFIGURED':
      return lang === 'ar'
        ? 'خدمة التحقق عبر الرسائل غير مفعّلة بعد على الخادم. يرجى إضافة مفتاح TAWKED_API_KEY في إعدادات Vercel.'
        : 'SMS verification is not configured yet. Please set TAWKED_API_KEY in server settings.';
    case 'TAWKED_TEST_NUMBER_RESTRICTED':
      return lang === 'ar'
        ? 'النظام يعمل حالياً بمفتاح التجربة من توكيد ولا يرسل إلا لرقم المالك المسجل. للعملاء، فعّل المفتاح الفعلي (tk_live_).'
        : 'Tawked is currently running in test mode and only sends to the owner phone. Switch to a live API key for all customers.';
    case 'TAWKED_INSUFFICIENT_BALANCE':
      return lang === 'ar'
        ? 'تعذّر إرسال رمز التحقق مؤقتاً (رصيد رسائل توكيد غير كافٍ).'
        : 'Unable to send verification SMS right now (insufficient SMS balance).';
    case 'INCORRECT_OTP_CODE':
    case 'INVALID_OTP_CODE':
      return lang === 'ar'
        ? 'رمز التحقق غير صحيح. تأكد من الأرقام الواردة في الرسالة وحاول مرة أخرى.'
        : 'Incorrect verification code. Please check the SMS and try again.';
    case 'VERIFICATION_EXPIRED':
    case 'INVALID_VERIFICATION_SESSION':
      return lang === 'ar'
        ? 'انتهت صلاحية رمز التحقق. يرجى طلب رمز جديد.'
        : 'Verification code expired. Please request a new code.';
    case 'TOO_MANY_OTP_ATTEMPTS':
      return lang === 'ar'
        ? 'محاولات كثيرة خاطئة. يرجى طلب رمز جديد بعد قليل.'
        : 'Too many incorrect attempts. Please request a new code shortly.';
    default:
      return lang === 'ar'
        ? 'تعذّر إتمام التحقق حالياً، يرجى المحاولة مرة أخرى.'
        : 'Verification could not be completed right now. Please try again.';
  }
}

export function LoyaltyAuthModal({
  open,
  lang,
  onSuccess,
  onOpenPrivacy,
  onClose,
}: LoyaltyAuthModalProps) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [verificationId, setVerificationId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useBodyScrollLock(open);
  useEscapeKey(open, onClose);

  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setBusy(false);
      return;
    }
  }, [open]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  if (!open) return null;

  const handleSendOtp = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);

    const normalized = normalizeSaudiPhone(phoneInput);
    if (!normalized) {
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى إدخال رقم جوال سعودي صحيح من 10 أرقام يبدأ بـ 05 (مثال: 0551234567).'
          : 'Please enter a valid 10-digit Saudi mobile number starting with 05.'
      );
      return;
    }

    setBusy(true);
    try {
      const result = await startLoyaltyOtp(normalized, lang);
      setVerifiedPhone(result.phone);
      setVerificationId(result.verificationId);
      setOtpCode('');
      setCooldown(result.cooldownSec);
      setStep('otp');
    } catch (err) {
      setErrorMsg(formatLoyaltyError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanCode = toWesternDigits(otpCode).replace(/\s+/g, '');
    if (!/^\d{4,8}$/.test(cleanCode)) {
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى إدخال رمز التحقق المكون من أرقام كما وصلك في الرسالة.'
          : 'Please enter the numeric verification code sent to your phone.'
      );
      return;
    }

    setBusy(true);
    try {
      const member = await verifyLoyaltyOtp(verificationId, cleanCode, nameInput.trim() || undefined);
      setStep('phone');
      setOtpCode('');
      setVerificationId('');
      onSuccess(member);
      onClose();
    } catch (err) {
      setErrorMsg(formatLoyaltyError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'تسجيل الدخول لنظام الولاء' : 'Loyalty Sign In'}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] overflow-hidden max-h-[92dvh] flex flex-col overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E6E6E8] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#111113] text-white flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#111113] leading-tight">
                {lang === 'ar' ? 'ولاء قيشا سيجنتشر' : "GEESHA'S SIGNATURE Loyalty"}
              </h2>
              <p className="text-[11px] text-[#5C5C62] mt-0.5">
                {lang === 'ar'
                  ? 'اشترِ 5 واحصل على السادس مجانًا'
                  : 'Buy 5, Get the 6th FREE'}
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

        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* Program Summary Strip */}
          <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] p-3.5 text-xs text-[#3F3F46] space-y-1.5 leading-relaxed">
            <div className="font-bold text-[#111113] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا'
                  : "GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE"}
              </span>
            </div>
            <p className="text-[#5C5C62]">
              {lang === 'ar'
                ? 'سجّل دخولك برقم جوالك عبر رسالة تحقق سريعة (SMS) لتُضاف أختام قيشا سيجنتشر تلقائيًا عند تأكيد تسليم كل طلب.'
                : "Sign in with a quick SMS code so GEESHA'S SIGNATURE stamps are credited automatically when pickup is confirmed."}
            </p>
          </div>

          {step === 'phone' ? (
            <form onSubmit={handleSendOtp} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#3F3F46] mb-1.5">
                  {lang === 'ar' ? 'رقم الجوال السعودي *' : 'Saudi Mobile Number *'}
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    required
                    autoComplete="tel"
                    maxLength={20}
                    value={phoneInput}
                    onChange={(e) => {
                      setPhoneInput(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="05XXXXXXXX"
                    className="w-full ps-10 pe-3.5 py-2.5 text-sm font-mono-num bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-xl focus:outline-none text-[#111113]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3F3F46] mb-1.5">
                  {lang === 'ar' ? 'الاسم (اختياري)' : 'Your Name (optional)'}
                </label>
                <input
                  type="text"
                  maxLength={60}
                  autoComplete="name"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: محمد' : 'e.g. Alex'}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-xl focus:outline-none text-[#111113]"
                />
              </div>

              {errorMsg && (
                <div role="alert" className="p-3 rounded-xl bg-[#111113] text-white text-xs leading-relaxed">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 px-5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
              >
                {busy
                  ? lang === 'ar'
                    ? 'جارٍ إرسال رمز التحقق...'
                    : 'Sending code...'
                  : lang === 'ar'
                  ? 'إرسال رمز التحقق (SMS)'
                  : 'Send SMS Verification Code'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl px-3.5 py-2.5">
                <div className="text-[#5C5C62]">
                  <span>{lang === 'ar' ? 'تم إرسال الرمز إلى ' : 'Code sent to '}</span>
                  <bdi dir="ltr" className="font-mono-num font-bold text-[#111113]">
                    {maskSaudiPhone(verifiedPhone)}
                  </bdi>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('phone');
                    setErrorMsg(null);
                  }}
                  className="font-semibold text-[#111113] underline underline-offset-2 hover:opacity-75 cursor-pointer shrink-0"
                >
                  {lang === 'ar' ? 'تغيير الرقم' : 'Change'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3F3F46] mb-1.5">
                  {lang === 'ar' ? 'أدخل رمز التحقق' : 'Enter Verification Code'}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    autoComplete="one-time-code"
                    maxLength={8}
                    autoFocus
                    value={otpCode}
                    onChange={(e) => {
                      setOtpCode(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="••••••"
                    className="w-full ps-10 pe-4 py-3 text-center text-lg tracking-[0.35em] font-mono-num font-bold bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-xl focus:outline-none text-[#111113]"
                  />
                </div>
              </div>

              {errorMsg && (
                <div role="alert" className="p-3 rounded-xl bg-[#111113] text-white text-xs leading-relaxed">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 px-5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
              >
                {busy
                  ? lang === 'ar'
                    ? 'جارٍ التحقق...'
                    : 'Verifying...'
                  : lang === 'ar'
                  ? 'تأكيد وتسجيل الدخول'
                  : 'Verify & Sign In'}
              </button>

              <div className="flex items-center justify-center">
                <button
                  type="button"
                  disabled={busy || cooldown > 0}
                  onClick={() => void handleSendOtp()}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C5C62] hover:text-[#111113] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {cooldown > 0
                      ? lang === 'ar'
                        ? `إعادة إرسال الرمز بعد ${cooldown} ثانية`
                        : `Resend code in ${cooldown}s`
                      : lang === 'ar'
                      ? 'إعادة إرسال الرمز'
                      : 'Resend Code'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Concise Privacy & SMS OTP usage reassurance + Privacy Policy link */}
          <div className="pt-3 border-t border-[#F0F0F2] text-center text-xs text-[#52525B] leading-relaxed">
            <span>
              {lang === 'ar'
                ? 'نستخدم رقم جوالك فقط لرمز التحقق (SMS) ومتابعة طلباتك وأختام قيشا سيجنتشر دون أي رسائل دعائية. '
                : "Your mobile number is used strictly for SMS OTP verification, order updates, and GEESHA'S SIGNATURE stamps — never for spam. "}
            </span>
            {onOpenPrivacy && (
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="font-semibold text-[#111113] underline underline-offset-2 hover:opacity-75 cursor-pointer"
              >
                {lang === 'ar' ? 'سياسة الخصوصية والشروط' : 'Privacy Policy & Terms'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
