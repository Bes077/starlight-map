import React, { useState } from 'react';
import { X } from 'lucide-react';

export default function SponsorBadge({ hideOnMobile = false }) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <aside
      aria-label="Sponsor slot"
      className={`glass-pill fixed bottom-4 left-4 z-20 w-[204px] rounded-xl px-3.5 py-2.5 sm:bottom-6 sm:left-6 sm:w-[236px] ${
        hideOnMobile ? 'hidden sm:block' : 'block'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[9px] font-medium tracking-[0.16em] text-slate-500 uppercase">
            Quiet Sponsor
          </p>
          <p className="mt-1 text-[11px] leading-snug text-slate-300/85">
            Keeping the night sky calm &amp; uncluttered.
          </p>
          <p className="mt-1 text-[10px] text-slate-500">
            Ad placeholder slot
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Close sponsor slot"
          className="rounded-full p-0.5 text-slate-500 transition hover:bg-white/8 hover:text-slate-200 cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </aside>
  );
}
