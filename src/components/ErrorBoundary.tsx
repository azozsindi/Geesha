import React from 'react';
import { OFFICIAL_LOGO_PATH } from '../types/menu';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyDetail = this.state.errorMessage;
    try {
      const parsed = JSON.parse(this.state.errorMessage);
      if (parsed?.error) {
        friendlyDetail = parsed.error;
      }
    } catch {
      // Plain error string
    }

    const isQuota = friendlyDetail.toLowerCase().includes('quota exceeded');

    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-[#E6E6E8] rounded-xl p-8 text-center">
          <img
            src={OFFICIAL_LOGO_PATH}
            alt="قيشا بايتز | Geesha's Bite"
            referrerPolicy="no-referrer"
            className="h-14 mx-auto object-contain mb-6 mix-blend-multiply brightness-[1.09] contrast-[1.32]"
          />
          <h1 className="text-xl font-bold text-[#111113] mb-2">
            حدث خطأ أثناء الاتصال بالنظام / Connection Notice
          </h1>
          <p className="text-sm text-[#5C5C62] mb-5 leading-relaxed">
            {isQuota
              ? 'تم الوصول إلى الحد اليومي المجاني لقراءة قاعدة البيانات (Quota exceeded). يُعاد تصفير الحد تلقائياً في اليوم التالي.'
              : friendlyDetail}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-6 py-2.5 bg-[#111113] text-white text-sm font-medium rounded-lg hover:bg-[#2A2A2F] transition-colors cursor-pointer"
          >
            إعادة المحاولة / Reload
          </button>
        </div>
      </div>
    );
  }
}
