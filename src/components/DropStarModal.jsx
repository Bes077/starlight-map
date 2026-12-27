import React, { useEffect, useState } from 'react';
import { X, Sparkles, Loader2, AlertCircle, Clock } from 'lucide-react';
import {
  DAILY_STAR_LIMIT,
  MAX_THOUGHT_LENGTH,
  MAX_STAR_TITLE_LENGTH,
  getStarColorMeta,
  DEFAULT_STAR_COLOR,
} from '../lib/constants';

export default function DropStarModal({
  isOpen,
  coords,
  starColor = DEFAULT_STAR_COLOR,
  starsRemaining = DAILY_STAR_LIMIT,
  starDurationHours = 24,
  isAdmin = false,
  nextStarText = null,
  onClose,
  onSubmit,
}) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setTitle('');
      setContent('');
      setError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const colorMeta = getStarColorMeta(starColor);
  const limitReached = !isAdmin && starsRemaining <= 0;
  const charsLeft = MAX_THOUGHT_LENGTH - content.length;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (limitReached) {
      setError(nextStarText || `You have used all ${DAILY_STAR_LIMIT} stars for the last 24 hours.`);
      return;
    }

    const trimmed = content.trim();
    if (!trimmed) {
      setError('Write a brief thought before placing your star.');
      return;
    }
    const cleanTitle = title.trim().slice(0, MAX_STAR_TITLE_LENGTH);

    setLoading(true);
    try {
      await onSubmit?.({
        title: cleanTitle || null,
        content: trimmed,
        x_pos: coords?.x_pos,
        y_pos: coords?.y_pos,
      });
      setTitle('');
      setContent('');
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Could not drop your star right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="glass-panel animate-gentle-in relative w-full max-w-md rounded-2xl p-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 rounded-full p-1.5 text-slate-400 transition hover:bg-white/6 hover:text-slate-100 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center gap-3">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#080911]">
            <span
              className="absolute inset-1.5 rounded-full blur-sm"
              style={{ backgroundColor: colorMeta.glow }}
            />
            <span
              className="relative h-2.5 w-2.5 rounded-full bg-white"
              style={{ boxShadow: `0 0 10px 2px ${starColor}` }}
            />
          </div>
          <div>
            <h2 className="font-serif text-xl font-normal tracking-wide text-slate-100">
              Drop a star
            </h2>
            <p className="text-[11px] tabular-nums text-slate-400">
              Fades in {starDurationHours}h · ({Math.round(coords?.x_pos ?? 0)},{' '}
              {Math.round(coords?.y_pos ?? 0)})
            </p>
          </div>
        </div>

        {limitReached ? (
          <div className="rounded-xl border border-amber-200/15 bg-amber-300/[0.05] p-4 text-center">
            <Clock className="mx-auto mb-2 h-5 w-5 text-amber-200/80" />
            <p className="text-sm text-slate-200">
              You&apos;ve placed all {DAILY_STAR_LIMIT} stars for today.
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {nextStarText || 'Check back in a little while as your oldest star clears.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-full border border-white/12 px-4 py-1.5 text-xs text-slate-200 transition hover:bg-white/8 cursor-pointer"
            >
              Back to sky
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="star-title-input"
                  className="text-[11px] font-medium tracking-wide text-slate-300/80"
                >
                  Star Name <span className="text-slate-500">(optional)</span>
                </label>
                <span className="text-[10px] tabular-nums text-slate-500">
                  {title.length}/{MAX_STAR_TITLE_LENGTH}
                </span>
              </div>
              <input
                id="star-title-input"
                type="text"
                maxLength={MAX_STAR_TITLE_LENGTH}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Midnight Echo"
                className="glass-input w-full rounded-xl px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <div>
              <textarea
                autoFocus
                rows={4}
                maxLength={MAX_THOUGHT_LENGTH}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Leave a quiet thought for whoever drifts by tonight..."
                className="glass-input w-full resize-none rounded-xl px-3.5 py-3 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500"
              />
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">
                  {isAdmin ? (
                    <span className="font-medium text-indigo-200/90">Unlimited (Admin)</span>
                  ) : (
                    <>
                      Stars left today:{' '}
                      <span className="font-medium tabular-nums text-slate-200">
                        {starsRemaining}/{DAILY_STAR_LIMIT}
                      </span>
                    </>
                  )}
                </span>
                <span
                  className={`tabular-nums ${
                    charsLeft <= 25 ? 'text-amber-200' : 'text-slate-500'
                  }`}
                >
                  {content.length}/{MAX_THOUGHT_LENGTH}
                </span>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-3.5 py-2 text-xs text-slate-400 transition hover:bg-white/5 hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !content.trim()}
                className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-4 py-2 text-xs font-medium text-[#090a0f] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Place Star</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
