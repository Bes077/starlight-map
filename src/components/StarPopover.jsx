import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Send,
  Clock,
  MessageCircle,
  Check,
  Trash2,
  Loader2,
  AlertCircle,
  Flag,
  Shield,
} from 'lucide-react';
import {
  formatTimeLeft,
  formatRelativeTime,
  formatFeaturedTimeLeft,
  isStarFeatured,
  getRemainingRawRatio,
  getStarColorMeta,
  hexToRgba,
  computeLevel,
  getRankForLevel,
  DEFAULT_STAR_COLOR,
} from '../lib/constants';

export default function StarPopover({
  star,
  anchor = null,
  authorProfile = null,
  currentUserId = null,
  isAdmin = false,
  spotlightDurationHours = 0,
  spotlightsRemaining = 0,
  canSpotlight = false,
  connection = null,
  onClose,
  onSendSpark,
  onAcceptConnection,
  onDeclineConnection,
  onOpenChat,
  onDeleteStar,
  onSpotlightStar,
  onAdminDeleteStar,
  onDirectReplyAdmin,
  onReportStar,
  onOpenUserProfile,
  onRequireAuth,
}) {
  const [replyText, setReplyText] = useState('');
  const [showSparkForm, setShowSparkForm] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setReplyText('');
    setShowSparkForm(false);
    setShowReportForm(false);
    setReportReason('');
    setError('');
  }, [star?.id]);

  if (!star) return null;

  const isOwn = Boolean(currentUserId && star.user_id === currentUserId);
  const colorHex = authorProfile?.star_color || DEFAULT_STAR_COLOR;
  const colorMeta = getStarColorMeta(colorHex);
  const authorLevel = Number(authorProfile?.level) || computeLevel(authorProfile?.xp ?? 0);
  const authorRank = getRankForLevel(authorLevel);
  const featured = isStarFeatured(star);
  const featuredLabel = featured ? formatFeaturedTimeLeft(star.featured_until) : '';
  const lifePct = Math.round(getRemainingRawRatio(star.expires_at, Date.now(), star.created_at) * 100);
  const timeLeftLabel = formatTimeLeft(star.expires_at);
  const postedAgo = formatRelativeTime(star.created_at);

  const isPendingSent = connection?.status === 'pending' && connection.sender_id === currentUserId;
  const isPendingReceived =
    connection?.status === 'pending' && connection.receiver_id === currentUserId;
  const isAccepted = connection?.status === 'accepted';
  const isBlockedOrDeclined =
    connection?.status === 'blocked' || connection?.status === 'declined';

  // Position cleanly within viewport on desktop, anchored near star (or bottom-center if no anchor)
  let popoverStyle = {};
  let hasDesktopAnchor = false;
  if (anchor && typeof window !== 'undefined' && window.innerWidth >= 640) {
    hasDesktopAnchor = true;
    const cardW = 320;
    const cardH = 260;
    const margin = 16;
    let left = anchor.x + 22;
    let top = anchor.y - 36;
    if (left + cardW > window.innerWidth - margin) {
      left = anchor.x - cardW - 22;
    }
    left = Math.max(margin, Math.min(window.innerWidth - cardW - margin, left));
    top = Math.max(76, Math.min(window.innerHeight - cardH - margin, top));
    popoverStyle = { left, top };
  }

  const handleSparkSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!currentUserId) {
      onRequireAuth?.();
      return;
    }
    const clean = replyText.trim();
    if (!clean) {
      setError('Write a brief spark or reply to send a signal.');
      return;
    }
    setLoading(true);
    try {
      await onSendSpark?.({ star, replyMessage: clean });
      setShowSparkForm(false);
      setReplyText('');
    } catch (err) {
      setError(err?.message || 'Could not send spark.');
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (fn) => {
    setError('');
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      setError(err?.message || 'Action failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`fixed inset-x-4 bottom-6 z-40 sm:w-80 ${
        hasDesktopAnchor ? 'sm:inset-auto' : 'sm:inset-x-auto sm:bottom-6 sm:left-1/2 sm:-translate-x-1/2'
      }`}
      style={popoverStyle}
    >
      <div className="glass-panel animate-gentle-in relative rounded-2xl p-5">
        <div className="absolute top-3.5 right-3.5 flex items-center gap-0.5">
          {!isOwn && currentUserId && (
            <button
              type="button"
              onClick={() => {
                setShowReportForm((prev) => !prev);
                setShowSparkForm(false);
                setError('');
              }}
              title="Report star"
              aria-label="Report star"
              className="rounded-full p-1 text-slate-500 transition hover:bg-white/6 hover:text-rose-200 cursor-pointer"
            >
              <Flag className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close star details"
            className="rounded-full p-1 text-slate-400 transition hover:bg-white/6 hover:text-slate-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Author header */}
        <div className="mb-3 flex items-center gap-2.5 pr-12">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full bg-white"
            style={{
              backgroundColor: colorHex,
              boxShadow: `0 0 12px 2px ${colorMeta.glow}`,
            }}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenUserProfile?.(star.user_id)}
                className="truncate text-sm font-medium text-slate-100 underline-offset-4 transition hover:text-white hover:underline cursor-pointer"
                title="View public profile"
              >
                @{authorProfile?.username || 'traveler'}
              </button>
              <span
                className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums"
                style={{ color: authorRank.badgeColor }}
              >
                Lv.{authorLevel} · {authorRank.title}
              </span>
              {isOwn && (
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-slate-400">
                  you
                </span>
              )}
            </div>
            {authorProfile?.mood_tag && (
              <p className="truncate text-[11px] text-slate-400">{authorProfile.mood_tag}</p>
            )}
          </div>
        </div>

        {/* Featured glowing badge */}
        {featured && featuredLabel && (
          <div
            className="mb-2.5 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium"
            style={{
              borderColor: hexToRgba(colorHex, 0.42),
              backgroundColor: hexToRgba(colorHex, 0.14),
              color: colorHex,
              boxShadow: `0 0 12px ${hexToRgba(colorHex, 0.22)}`,
            }}
          >
            <Sparkles className="h-2.5 w-2.5 animate-subtle-pulse" />
            <span>{featuredLabel}</span>
          </div>
        )}

        {/* Optional Star Name / Title */}
        {star.title && (
          <h3
            className="mb-1 font-serif text-base font-medium tracking-wide"
            style={{ color: colorHex }}
          >
            {star.title}
          </h3>
        )}

        {/* Thought */}
        <p className="mb-4 whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-100/95">
          {star.content}
        </p>

        {/* Decay meter & time left */}
        <div className="mb-4">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-slate-400/80" />
              {timeLeftLabel}
            </span>
            <span className="text-slate-500">{postedAgo}</span>
          </div>
          <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/8">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.max(4, lifePct)}%`,
                backgroundColor: colorHex,
                opacity: 0.78,
              }}
            />
          </div>
        </div>

        {error && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
            <span>{error}</span>
          </div>
        )}

        {/* Action area */}
        {showReportForm && !isOwn ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              setLoading(true);
              try {
                await onReportStar?.({
                  star,
                  reason: reportReason.trim() || 'Inappropriate or harmful star content',
                });
                setShowReportForm(false);
                setReportReason('');
              } catch (err) {
                setError(err?.message || 'Could not submit report.');
              } finally {
                setLoading(false);
              }
            }}
            className="space-y-2 border-t border-white/6 pt-3"
          >
            <p className="text-[11px] text-slate-300">Report this star to moderators</p>
            <input
              type="text"
              maxLength={200}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Brief reason (optional)..."
              className="glass-input w-full rounded-xl px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowReportForm(false)}
                className="rounded-lg px-2.5 py-1.5 text-[11px] text-slate-400 transition hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/20 px-3 py-1.5 text-[11px] font-medium text-rose-100 transition hover:bg-rose-500/30 disabled:opacity-50 cursor-pointer"
              >
                {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Flag className="h-3 w-3" />}
                <span>Submit Report</span>
              </button>
            </div>
          </form>
        ) : isOwn ? (
          <div className="space-y-2.5 border-t border-white/6 pt-3">
            {canSpotlight && !featured && (
              <button
                type="button"
                disabled={loading || (!isAdmin && spotlightsRemaining <= 0)}
                onClick={() => handleAction(() => onSpotlightStar?.(star))}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                style={{
                  borderColor: hexToRgba(colorHex, 0.35),
                  backgroundColor: hexToRgba(colorHex, 0.1),
                  color: colorHex,
                }}
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {!isAdmin && spotlightsRemaining <= 0
                    ? 'Spotlight used today'
                    : isAdmin
                    ? `Spotlight (${spotlightDurationHours}h)`
                    : `Spotlight (${spotlightDurationHours}h) · ${spotlightsRemaining} left`}
                </span>
              </button>
            )}

            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-500">
                {featured ? 'Currently shining in Spotlight' : 'Your glowing thought'}
              </span>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleAction(() => onDeleteStar?.(star.id))}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-200 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                <span>Let fade</span>
              </button>
            </div>
          </div>
        ) : isAccepted ? (
          <button
            type="button"
            onClick={() => onOpenChat?.(connection)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.07] px-3 py-2 text-xs font-medium text-slate-100 transition hover:bg-white/[0.12] cursor-pointer"
          >
            <MessageCircle className="h-3.5 w-3.5" style={{ color: colorHex }} />
            <span>Open Constellation</span>
          </button>
        ) : isPendingReceived ? (
          <div className="space-y-2 border-t border-white/6 pt-3">
            <p className="text-[11px] text-slate-400">They sent a signal your way.</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleAction(() => onAcceptConnection?.(connection.id))}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-[#090a0f] transition hover:bg-white cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Accept</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleAction(() => onDeclineConnection?.(connection.id))}
                className="rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300 transition hover:bg-white/6 cursor-pointer"
              >
                Decline
              </button>
            </div>
          </div>
        ) : isPendingSent ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-400">
            <Sparkles className="h-3 w-3 animate-subtle-pulse" style={{ color: colorHex }} />
            <span>Signal sent · waiting quietly</span>
          </div>
        ) : isBlockedOrDeclined ? (
          <p className="text-center text-[11px] text-slate-500">
            Connection closed.
          </p>
        ) : showSparkForm ? (
          <form onSubmit={handleSparkSubmit} className="space-y-2 border-t border-white/6 pt-3">
            <textarea
              autoFocus
              rows={2}
              maxLength={280}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write a single spark to connect..."
              className="glass-input w-full resize-none rounded-xl px-3 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowSparkForm(false)}
                className="rounded-lg px-2.5 py-1.5 text-[11px] text-slate-400 transition hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !replyText.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-[11px] font-medium text-[#090a0f] transition hover:bg-white disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Send className="h-3 w-3" />
                )}
                <span>Send Spark</span>
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (!currentUserId) {
                onRequireAuth?.();
                return;
              }
              setShowSparkForm(true);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 text-xs font-medium text-slate-100 transition hover:border-white/25 hover:bg-white/[0.1] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: colorHex }} />
            <span>Spark / Reply</span>
          </button>
        )}

        {/* Admin quick controls directly on the sky map */}
        {isAdmin && !isOwn && (
          <div className="mt-3 border-t border-white/6 pt-3">
            <p className="mb-2 flex items-center gap-1 text-[9.5px] font-medium tracking-[0.14em] text-indigo-200/75 uppercase">
              <Shield className="h-2.5 w-2.5" />
              <span>Admin Controls</span>
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleAction(() => onDirectReplyAdmin?.(star))}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-indigo-300/25 bg-indigo-300/10 px-2.5 py-1.5 text-[11px] font-medium text-indigo-100 transition hover:bg-indigo-300/20 disabled:opacity-50 cursor-pointer"
              >
                <MessageCircle className="h-3 w-3" />
                <span>Direct Reply (Admin)</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleAction(() => (onAdminDeleteStar || onDeleteStar)?.(star.id))}
                title="Delete star immediately"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
