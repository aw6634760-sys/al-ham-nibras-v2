import React from 'react';
import {ExternalLink} from 'lucide-react';

const YOUTUBE_EMBED_URL = 'https://www.youtube.com/embed/d7aE-2KBmnA';
const YOUTUBE_SHORTS_URL = 'https://youtube.com/shorts/d7aE-2KBmnA';

export const VideoGuideTab: React.FC = () => {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col items-center py-4 sm:py-6 text-center">
      <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
        App Tutorial Guide (<span className="font-urdu">ویڈیو گائیڈ</span>)
      </h1>
      <p className="mt-2 max-w-md text-sm text-slate-600">
        Watch this complete step-by-step video to learn how to use Arham Nibras.
      </p>

      <div className="mt-6 w-full max-w-[360px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-md">
        <div className="relative w-full aspect-[9/16]">
          <iframe
            src={YOUTUBE_EMBED_URL}
            title="App Tutorial Guide"
            className="absolute inset-0 h-full w-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      </div>

      <a
        href={YOUTUBE_SHORTS_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 py-2.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 min-h-[44px]"
      >
        <span>Open in YouTube App</span>
        <ExternalLink className="h-4 w-4 shrink-0" />
      </a>
    </section>
  );
};
