import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import type { Language } from '../types/menu';
import { usePWAInstall } from '../lib/usePWAInstall';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';

interface PWAInstallButtonProps {
  lang: Language;
}

export function PWAInstallButton({ lang }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useBodyScrollLock(showIOSGuide);
  useEscapeKey(showIOSGuide, () => setShowIOSGuide(false));

  // Automatically hide once installed as a standalone PWA
  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label={lang === 'ar' ? 'تثبيت التطبيق' : 'Install App'}
        title={lang === 'ar' ? 'تثبيت التطبيق' : 'Install App'}
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold bg-[#FAFAFA] hover:bg-[#F3F3F5] text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{lang === 'ar' ? 'تثبيت التطبيق' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label={lang === 'ar' ? 'إضافة للشاشة الرئيسية' : 'Add to Home Screen'}
          title={lang === 'ar' ? 'إضافة للشاشة الرئيسية' : 'Add to Home Screen'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-2 text-xs font-semibold bg-[#FAFAFA] hover:bg-[#F3F3F5] text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Share className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{lang === 'ar' ? 'إضافة للشاشة' : 'Add to Home'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
            onClick={() => setShowIOSGuide(false)}
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'ar' ? 'تثبيت قيشا بايتز على الآيفون' : 'Install on iPhone'}
          >
            <div
              className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] p-5 sm:p-6 space-y-4 overscroll-contain"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-bold text-[#111113]">
                  {lang === 'ar'
                    ? 'تفعيل إشعارات الآيفون وتثبيت المنيو'
                    : 'Install & Enable iPhone Alerts'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                  className="w-8 h-8 rounded-full bg-[#FAFAFA] border border-[#E6E6E8] flex items-center justify-center text-[#111113] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-[#5C5C62] leading-relaxed">
                {lang === 'ar'
                  ? 'لتصلك إشعارات جاهزية طلبك على الآيفون حتى بعد الخروج من المتصفح أو إقفال الشاشة:'
                  : 'To receive pickup notifications on iPhone even after leaving Safari or locking your screen:'}
              </p>

              <ol className="space-y-2.5 text-xs text-[#111113] bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl p-3.5">
                <li className="flex items-start gap-2">
                  <span className="font-mono-num font-bold w-5 h-5 rounded-md bg-[#111113] text-white flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    {lang === 'ar' ? (
                      <>
                        اضغط على زر <strong>المشاركة (Share)</strong> أسفل متصفح سفاري.
                      </>
                    ) : (
                      <>
                        Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono-num font-bold w-5 h-5 rounded-md bg-[#111113] text-white flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    {lang === 'ar' ? (
                      <>
                        اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                      </>
                    ) : (
                      <>
                        Scroll down and tap <strong>Add to Home Screen</strong>.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono-num font-bold w-5 h-5 rounded-md bg-[#111113] text-white flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>
                    {lang === 'ar'
                      ? 'افتح أيقونة قيشا بايتز من الشاشة الرئيسية وفعّل التنبيهات.'
                      : "Open Geesha's Bite from your Home Screen and allow notifications."}
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
              >
                {lang === 'ar' ? 'حسناً' : 'Got it'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
