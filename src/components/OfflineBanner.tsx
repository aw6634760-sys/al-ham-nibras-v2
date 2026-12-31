import React from 'react';
import {WifiOff} from 'lucide-react';

interface OfflineBannerProps {
  compact?: boolean;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({compact = false}) => {
  return (
    <div
      role="status"
      className={`rounded-xl border border-amber-200 bg-amber-50 text-amber-950 ${
        compact ? 'px-3 py-2' : 'px-4 py-3'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <WifiOff className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-xs sm:text-sm font-semibold leading-snug">
            Internet / Wi-Fi is offline. Connect to internet to check new papers (You can still view all saved results offline).
          </p>
          <p dir="rtl" className="font-urdu mt-1 text-xs text-amber-900/90 text-right">
            انٹرنیٹ / وائی فائی بند ہے۔ نئے پیپرز چیک کرنے کے لیے انٹرنیٹ کنیکٹ کریں (محفوظ شدہ رزلٹس آف لائن دیکھے جا سکتے ہیں)۔
          </p>
        </div>
      </div>
    </div>
  );
};
