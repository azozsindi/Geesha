import { useMemo, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';
import type { Language, PromoBoardConfig, PromoTickerSpeed } from '../types/menu';
import {
  KEPT_CAMPAIGN_TAGLINE,
  LAUNCH_CAMPAIGN_LABEL,
  formatSar,
  getActiveLaunchDiscountPercent,
  getKeptSignaturePrice,
  isKeptPriceModeActive,
} from '../lib/pricing';

interface PromoTickerBarProps {
  lang: Language;
  promoBoard?: PromoBoardConfig | null;
  forceShow?: boolean;
  dismissible?: boolean;
  onDismiss?: () => void;
  onClickOffer?: () => void;
}

const SPEED_DURATION_SEC: Record<PromoTickerSpeed, number> = {
  slow: 36,
  normal: 24,
  fast: 15,
};

function buildTickerMessages(lang: Language, promoBoard?: PromoBoardConfig | null): string[] {
  if (!promoBoard) return [];

  // Mode 1: Permanent "We Kept It" ("ثبّتناه") campaign
  if (isKeptPriceModeActive(promoBoard)) {
    const keptPrice = formatSar(getKeptSignaturePrice(promoBoard));
    return lang === 'ar'
      ? [
          KEPT_CAMPAIGN_TAGLINE.ar,
          KEPT_CAMPAIGN_TAGLINE.en,
          `كوب قيشا الآن ${keptPrice} ر.س بسعر دائم`,
        ]
      : [
          KEPT_CAMPAIGN_TAGLINE.en,
          KEPT_CAMPAIGN_TAGLINE.ar,
          `Signature Cup is now ${keptPrice} SAR permanently`,
        ];
  }

  // Mode 2: Active Grand Opening real menu-wide discount
  const launchPct = getActiveLaunchDiscountPercent(promoBoard);
  if (launchPct > 0) {
    return lang === 'ar'
      ? [
          `${LAUNCH_CAMPAIGN_LABEL.ar} — خصم ${launchPct}% بمناسبة الافتتاح على كامل المنيو`,
          'ولاء كوب قيشا · اشترِ 5 أكواب والسادس مجاناً',
        ]
      : [
          `${LAUNCH_CAMPAIGN_LABEL.en} — ${launchPct}% off the entire menu for our grand opening`,
          'Signature Cup Loyalty · Buy 5 cups, get the 6th FREE',
        ];
  }

  const rawCustom =
    lang === 'ar'
      ? (promoBoard.tickerTextAr || '').trim() || (promoBoard.tickerTextEn || '').trim()
      : (promoBoard.tickerTextEn || '').trim() || (promoBoard.tickerTextAr || '').trim();

  if (rawCustom) {
    return rawCustom
      .split(/[·•|/\n]+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  // Fallback: auto-derive moving messages from active offer slides
  return (promoBoard.slides ?? [])
    .filter((s) => s.active)
    .map((s) => {
      const eyebrow =
        lang === 'ar'
          ? (s.eyebrowAr || s.eyebrowEn || '').trim()
          : (s.eyebrowEn || s.eyebrowAr || '').trim();
      const title =
        lang === 'ar'
          ? (s.titleAr || s.titleEn || '').trim()
          : (s.titleEn || s.titleAr || '').trim();
      const highlight =
        lang === 'ar'
          ? (s.highlightAr || s.highlightEn || '').trim()
          : (s.highlightEn || s.highlightAr || '').trim();
      return [eyebrow, title, highlight].filter(Boolean).join(' — ');
    })
    .filter(Boolean);
}

export function PromoTickerBar({
  lang,
  promoBoard,
  forceShow = false,
  dismissible = false,
  onDismiss,
  onClickOffer,
}: PromoTickerBarProps) {
  const [touchPaused, setTouchPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);

  const messages = useMemo(() => buildTickerMessages(lang, promoBoard), [lang, promoBoard]);

  if (!promoBoard) return null;
  const hasActivePricingCampaign =
    isKeptPriceModeActive(promoBoard) || getActiveLaunchDiscountPercent(promoBoard) > 0;
  if (!forceShow && !hasActivePricingCampaign && !promoBoard.enabled) return null;
  if (!forceShow && !hasActivePricingCampaign && promoBoard.tickerEnabled === false) return null;
  if (messages.length === 0) return null;

  const durationSec = SPEED_DURATION_SEC[promoBoard.tickerSpeed ?? 'normal'] ?? 24;
  const isPaused = touchPaused || userPaused;

  // Duplicate enough items so a single seamless half-track always exceeds wide viewports
  const repeatedTrack =
    messages.length === 1
      ? [messages[0], messages[0], messages[0], messages[0]]
      : messages.length === 2
      ? [...messages, ...messages]
      : messages;

  return (
    <div
      role="region"
      aria-label={lang === 'ar' ? 'شريط العروض المتحرك' : 'Offers announcement bar'}
      onTouchStart={() => setTouchPaused(true)}
      onTouchEnd={() => setTouchPaused(false)}
      onTouchCancel={() => setTouchPaused(false)}
      className="bg-[#111113] text-white border-b border-white/10 h-9 flex items-center relative overflow-hidden"
    >
      {/* Explicit Pause/Play button for effortless mobile & accessibility control */}
      <button
        type="button"
        onClick={() => setUserPaused((prev) => !prev)}
        aria-pressed={userPaused}
        aria-label={
          userPaused
            ? lang === 'ar'
              ? 'تشغيل شريط العروض'
              : 'Resume offers ticker'
            : lang === 'ar'
            ? 'إيقاف شريط العروض مؤقتاً'
            : 'Pause offers ticker'
        }
        className="h-9 w-9 shrink-0 inline-flex items-center justify-center bg-[#111113] text-[#D4D4D8] hover:text-white transition-colors border-e border-white/10 cursor-pointer z-10"
      >
        {userPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
      </button>

      {/* Seamless Scrolling Track (dir="ltr" container ensures mathematical -50% seamless loop in both languages) */}
      <div
        dir="ltr"
        className="geesha-marquee-container flex-1 overflow-hidden h-full flex items-center"
      >
        <div
          className={`geesha-marquee-track ${
            lang === 'ar' ? 'geesha-marquee-track-rtl' : ''
          }`}
          style={{
            animationDuration: `${durationSec}s`,
            animationPlayState: isPaused ? 'paused' : 'running',
          }}
        >
          {[0, 1].map((halfIndex) => (
            <div
              key={halfIndex}
              aria-hidden={halfIndex === 1}
              className="flex items-center shrink-0"
            >
              {repeatedTrack.map((msg, idx) => (
                <button
                  key={`${halfIndex}-${idx}`}
                  type="button"
                  tabIndex={halfIndex === 1 ? -1 : 0}
                  onClick={onClickOffer}
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  className="inline-flex items-center gap-4 px-4 text-xs font-medium text-[#FAFAFA] hover:text-[#E8C98F] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{msg}</span>
                  <span aria-hidden="true" className="text-[#E8C98F] font-bold">
                    ·
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Optional Dismiss Button */}
      {dismissible && onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={lang === 'ar' ? 'إغلاق شريط العروض' : 'Dismiss offers bar'}
          className="h-9 w-9 shrink-0 inline-flex items-center justify-center bg-[#111113] text-[#D4D4D8] hover:text-white transition-colors border-s border-white/10 cursor-pointer z-10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
