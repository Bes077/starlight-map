import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ArrowLeft,
  Send,
  Check,
  Sparkles,
  ShieldAlert,
  Loader2,
  MessageCircle,
  Flag,
  Star,
} from 'lucide-react';
import {
  DEFAULT_STAR_COLOR,
  computeLevel,
  getRankForLevel,
  formatClockTime,
  formatRelativeTime,
  getStarColorMeta,
} from '../lib/constants';
import { supabase } from '../lib/supabase';

export default function ChatDrawer({
  isOpen,
  mode = 'notifications', // 'notifications' | 'chats'
  currentUserId,
  connections = [],
  profilesById = {},
  activeConnectionId = null,
  onSelectConnection,
  onClose,
  onAcceptConnection,
  onDeclineConnection,
  onBlockReport,
  onFocusUserStar,
  onOpenUserProfile,
  onMessageSent,
}) {
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [actionBusy, setActionBusy] = useState(null);
  const endRef = useRef(null);

  const activeConnection = connections.find(
    (c) => c.id === activeConnectionId && c.status === 'accepted'
  );
  const otherUserId = activeConnection
    ? activeConnection.sender_id === currentUserId
      ? activeConnection.receiver_id
      : activeConnection.sender_id
    : null;
  const otherProfile = otherUserId ? profilesById[otherUserId] : null;

  const incoming = connections.filter(
    (c) => c.status === 'pending' && c.receiver_id === currentUserId
  );
  const outgoing = connections.filter(
    (c) => c.status === 'pending' && c.sender_id === currentUserId
  );
  const accepted = connections.filter((c) => c.status === 'accepted');

  useEffect(() => {
    if (!isOpen || !activeConnection?.id || !supabase) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    const connId = activeConnection.id;

    const loadMessages = async () => {
      setLoadingMsgs(true);
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('connection_id', connId)
        .order('created_at', { ascending: true });
      if (!cancelled) {
        if (!error && data) setMessages(data);
        setLoadingMsgs(false);
      }
    };

    loadMessages();

    const channel = supabase
      .channel(`messages:${connId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `connection_id=eq.${connId}`,
        },
        (payload) => {
          const incomingMsg = payload.new;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incomingMsg.id)) return prev;
            return [...prev, incomingMsg];
          });
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [isOpen, activeConnection?.id]);

  useEffect(() => {
    setMenuOpen(false);
    setConfirmBlock(false);
    setSendError('');
  }, [activeConnectionId, isOpen]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConnectionId]);

  if (!isOpen) return null;

  const handleSend = async (e) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || !activeConnection?.id || !currentUserId || !supabase) return;

    setSending(true);
    setSendError('');
    setDraft('');
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({
          connection_id: activeConnection.id,
          sender_id: currentUserId,
          content: clean,
        })
        .select()
        .single();
      if (error) throw error;
      if (data) {
        setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
        onMessageSent?.(data);
      }
    } catch (err) {
      setDraft(clean);
      setSendError(err?.message || 'Message could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const handleConnectionDecision = async (fn, id) => {
    setActionBusy(id);
    try {
      await fn?.(id);
    } finally {
      setActionBusy(null);
    }
  };

  const handleConfirmBlock = async () => {
    if (!activeConnection || !otherUserId) return;
    setActionBusy(activeConnection.id);
    try {
      await onBlockReport?.({
        connectionId: activeConnection.id,
        reportedUserId: otherUserId,
      });
      setConfirmBlock(false);
      setMenuOpen(false);
      onSelectConnection?.(null);
    } finally {
      setActionBusy(null);
    }
  };

  const otherColor = otherProfile?.star_color || DEFAULT_STAR_COLOR;
  const otherColorMeta = getStarColorMeta(otherColor);
  const otherLevel = Number(otherProfile?.level) || computeLevel(otherProfile?.xp ?? 0);
  const otherRank = getRankForLevel(otherLevel);

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col p-3 sm:p-4">
      <div className="glass-panel animate-slide-in-right flex h-full w-full flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-4 py-3.5">
          {activeConnection ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectConnection?.(null)}
                aria-label="Back to chats"
                className="rounded-full p-1 text-slate-400 transition hover:bg-white/6 hover:text-slate-100 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => onFocusUserStar?.(otherUserId)}
                  className="shrink-0 transition hover:scale-110 cursor-pointer"
                  title="Locate their star in the sky"
                  aria-label="Locate their star in the sky"
                >
                  <span
                    className="block h-2.5 w-2.5 rounded-full"
                    style={{
                      backgroundColor: otherColor,
                      boxShadow: `0 0 10px 2px ${otherColorMeta.glow}`,
                    }}
                  />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile?.(otherUserId)}
                      className="truncate text-sm font-medium text-slate-100 underline-offset-4 transition hover:text-white hover:underline cursor-pointer"
                      title="View public profile"
                    >
                      @{otherProfile?.username || 'traveler'}
                    </button>
                    <span
                      className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium tabular-nums"
                      style={{ color: otherRank.badgeColor }}
                    >
                      Lv.{otherLevel} · {otherRank.title}
                    </span>
                  </div>
                  {otherProfile?.mood_tag && (
                    <p className="truncate text-[10px] text-slate-400">{otherProfile.mood_tag}</p>
                  )}
                </div>
              </div>
            </div>
          ) : mode === 'chats' ? (
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-indigo-200" />
              <h2 className="font-serif text-lg font-normal tracking-wide text-slate-100">
                Chats
              </h2>
              {accepted.length > 0 && (
                <span className="rounded-full bg-indigo-200/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-indigo-200">
                  {accepted.length}
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-amber-200" />
              <h2 className="font-serif text-lg font-normal tracking-wide text-slate-100">
                Notifications
              </h2>
              {incoming.length > 0 && (
                <span className="rounded-full bg-amber-200/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-200">
                  {incoming.length}
                </span>
              )}
            </div>
          )}

          <div className="relative flex items-center gap-1">
            {activeConnection && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen((prev) => !prev);
                  setConfirmBlock(false);
                }}
                title="Block / Report"
                aria-label="Block or report"
                className="rounded-full p-1.5 text-slate-400 transition hover:bg-white/6 hover:text-rose-200 cursor-pointer"
              >
                <ShieldAlert className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="rounded-full p-1.5 text-slate-400 transition hover:bg-white/6 hover:text-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            {menuOpen && activeConnection && (
              <div className="glass-panel absolute top-10 right-0 z-10 w-56 rounded-xl p-3">
                {!confirmBlock ? (
                  <>
                    <p className="mb-2 text-[11px] leading-relaxed text-slate-400">
                      Feeling uncomfortable? You can close this constellation and send a quiet report.
                    </p>
                    <button
                      type="button"
                      onClick={() => setConfirmBlock(true)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>Block / Report</span>
                    </button>
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] text-rose-100">
                      Block @{otherProfile?.username || 'traveler'} and log a report?
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={actionBusy === activeConnection.id}
                        onClick={handleConfirmBlock}
                        className="flex flex-1 items-center justify-center rounded-lg bg-rose-500/80 px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-rose-500 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBlock(false)}
                        className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/6 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Body */}
        {activeConnection ? (
          <>
            <div className="sky-scroll flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
              {activeConnection.reply_message && (
                <div className="mb-3 rounded-xl border border-white/6 bg-white/[0.025] px-3 py-2.5">
                  <p className="mb-1 text-[10px] tracking-wide text-slate-500 uppercase">
                    Opening spark
                  </p>
                  <p className="text-xs leading-relaxed text-slate-300/90">
                    &ldquo;{activeConnection.reply_message}&rdquo;
                  </p>
                </div>
              )}

              {loadingMsgs ? (
                <div className="flex h-32 items-center justify-center">
                  <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                </div>
              ) : messages.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="font-serif text-base text-slate-300/90">A line connects you now.</p>
                  <p className="mt-1 text-[11px] text-slate-500">Say something quiet to begin.</p>
                </div>
              ) : (
                messages.map((msg) => {
                  const mine = msg.sender_id === currentUserId;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
                          mine
                            ? 'rounded-br-sm bg-slate-100/92 text-[#090a0f]'
                            : 'rounded-bl-sm border border-white/10 bg-white/[0.05] text-slate-100'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      </div>
                      <span className="mt-1 px-1 text-[10px] text-slate-500">
                        {formatClockTime(msg.created_at)}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={endRef} />
            </div>

            {sendError && (
              <p className="border-t border-rose-400/15 bg-rose-500/10 px-4 py-1.5 text-[11px] text-rose-200">
                {sendError}
              </p>
            )}

            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 border-t border-white/8 px-3.5 py-3"
            >
              <input
                type="text"
                maxLength={1000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a message..."
                className="glass-input flex-1 rounded-full px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[#090a0f] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </button>
            </form>
          </>
        ) : mode === 'chats' ? (
          <div className="sky-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
            <section>
              <h3 className="mb-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                Constellations
              </h3>
              {accepted.length === 0 ? (
                <p className="rounded-xl border border-white/6 bg-white/[0.015] px-3 py-6 text-center text-xs text-slate-500">
                  No active chats yet. Accept a spark from your star notifications to begin.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {accepted.map((conn) => {
                    const targetId =
                      conn.sender_id === currentUserId ? conn.receiver_id : conn.sender_id;
                    const p = profilesById[targetId];
                    const cHex = p?.star_color || DEFAULT_STAR_COLOR;
                    const cMeta = getStarColorMeta(cHex);
                    return (
                      <button
                        key={conn.id}
                        type="button"
                        onClick={() => onSelectConnection?.(conn.id)}
                        className="flex w-full items-center justify-between rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5 text-left transition hover:border-white/18 hover:bg-white/[0.06] cursor-pointer"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: cHex,
                              boxShadow: `0 0 10px 2px ${cMeta.glow}`,
                            }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenUserProfile?.(targetId);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    onOpenUserProfile?.(targetId);
                                  }
                                }}
                                className="truncate text-xs font-medium text-slate-100 underline-offset-4 transition hover:text-white hover:underline cursor-pointer"
                                title="View public profile"
                              >
                                @{p?.username || 'traveler'}
                              </span>
                              {(() => {
                                const lv = Number(p?.level) || computeLevel(p?.xp ?? 0);
                                const rk = getRankForLevel(lv);
                                return (
                                  <span
                                    className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium tabular-nums"
                                    style={{ color: rk.badgeColor }}
                                  >
                                    Lv.{lv} · {rk.title}
                                  </span>
                                );
                              })()}
                            </div>
                            {p?.mood_tag && (
                              <p className="truncate text-[10px] text-slate-400">{p.mood_tag}</p>
                            )}
                          </div>
                        </div>
                        <MessageCircle className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="sky-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
            {/* Incoming requests */}
            <section>
              <h3 className="mb-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                Incoming Sparks
              </h3>
              {incoming.length === 0 ? (
                <p className="rounded-xl border border-white/6 bg-white/[0.015] px-3 py-3 text-xs text-slate-500">
                  No incoming notifications right now.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {incoming.map((conn) => {
                    const p = profilesById[conn.sender_id];
                    const cHex = p?.star_color || DEFAULT_STAR_COLOR;
                    const cMeta = getStarColorMeta(cHex);
                    const busy = actionBusy === conn.id;
                    return (
                      <div
                        key={conn.id}
                        className="rounded-xl border border-white/8 bg-white/[0.03] p-3"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: cHex,
                                boxShadow: `0 0 8px 1px ${cMeta.glow}`,
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => onOpenUserProfile?.(conn.sender_id)}
                              className="truncate text-xs font-medium text-slate-100 underline-offset-4 transition hover:text-white hover:underline cursor-pointer"
                              title="View public profile"
                            >
                              @{p?.username || 'traveler'}
                            </button>
                            {(() => {
                              const lv = Number(p?.level) || computeLevel(p?.xp ?? 0);
                              const rk = getRankForLevel(lv);
                              return (
                                <span
                                  className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium tabular-nums"
                                  style={{ color: rk.badgeColor }}
                                >
                                  Lv.{lv} · {rk.title}
                                </span>
                              );
                            })()}
                          </div>
                          <span className="shrink-0 text-[10px] text-slate-500">
                            {formatRelativeTime(conn.created_at)}
                          </span>
                        </div>
                        {conn.reply_message && (
                          <p className="mb-2.5 text-xs leading-relaxed text-slate-300/90">
                            &ldquo;{conn.reply_message}&rdquo;
                          </p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleConnectionDecision(onAcceptConnection, conn.id)}
                            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-medium text-[#090a0f] transition hover:bg-white cursor-pointer"
                          >
                            {busy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            <span>Accept</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleConnectionDecision(onDeclineConnection, conn.id)}
                            className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:bg-white/6 cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Outgoing signals */}
            {outgoing.length > 0 && (
              <section>
                <h3 className="mb-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                  Sent Signals
                </h3>
                <div className="space-y-1.5">
                  {outgoing.map((conn) => {
                    const p = profilesById[conn.receiver_id];
                    const cHex = p?.star_color || DEFAULT_STAR_COLOR;
                    return (
                      <div
                        key={conn.id}
                        className="flex items-center justify-between rounded-xl border border-white/6 bg-white/[0.015] px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full opacity-75"
                            style={{ backgroundColor: cHex }}
                          />
                          <span className="truncate text-xs text-slate-300">
                            @{p?.username || 'traveler'}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-500">pending</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
