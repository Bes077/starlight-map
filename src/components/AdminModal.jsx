import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  Shield,
  ShieldOff,
  CheckCircle2,
  XCircle,
  Trash2,
  Ban,
  Undo2,
  Loader2,
  RefreshCw,
  AlertCircle,
  Search,
  Sparkles,
  Users,
  Plus,
  Minus,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  DEFAULT_STAR_COLOR,
  computeLevel,
  formatRelativeTime,
  getStarColorMeta,
} from '../lib/constants';

export default function AdminModal({
  isOpen,
  isAdmin = false,
  currentUserId = null,
  onClose,
  onStarDeleted,
  onUserBanChanged,
  onProfileUpdated,
  onOpenReportsCountChange,
  onToast,
}) {
  const [reports, setReports] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [activeStarsCount, setActiveStarsCount] = useState(0);
  const [starsMap, setStarsMap] = useState({});
  const [filter, setFilter] = useState('open');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState(null);

  const loadAllData = useCallback(async () => {
    if (!supabase || !isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const nowIso = new Date().toISOString();

      const [reportsRes, starsCountRes, usersRes] = await Promise.all([
        supabase.from('reports').select('*').order('created_at', { ascending: false }),
        supabase
          .from('stars')
          .select('id', { count: 'exact', head: true })
          .gt('expires_at', nowIso),
        supabase
          .from('profiles')
          .select('id, username, star_color, is_admin, is_banned, xp, level, created_at, updated_at')
          .order('username', { ascending: true }),
      ]);

      if (reportsRes.error) throw reportsRes.error;
      const reportRows = reportsRes.data || [];
      setReports(reportRows);
      onOpenReportsCountChange?.(
        reportRows.filter((r) => (r.status || 'open') === 'open').length
      );

      if (!starsCountRes.error && typeof starsCountRes.count === 'number') {
        setActiveStarsCount(starsCountRes.count);
      }

      // Safe fallback if older database schema does not yet have profiles.updated_at
      let profileRows = usersRes.data;
      let profileErr = usersRes.error;
      if (profileErr && /updated_at/i.test(String(profileErr.message || ''))) {
        const retry = await supabase
          .from('profiles')
          .select('id, username, star_color, is_admin, is_banned, xp, level, created_at')
          .order('username', { ascending: true });
        profileRows = retry.data;
        profileErr = retry.error;
      }
      if (profileErr) throw profileErr;
      setAllUsers(profileRows || []);

      const starIds = [...new Set(reportRows.map((r) => r.star_id).filter(Boolean))];
      if (starIds.length > 0) {
        const { data: sRows } = await supabase
          .from('stars')
          .select('id, content, expires_at, created_at')
          .in('id', starIds);
        const sMap = {};
        if (sRows) {
          for (const s of sRows) sMap[s.id] = s;
        }
        setStarsMap(sMap);
      } else {
        setStarsMap({});
      }
    } catch (err) {
      setError(err?.message || 'Could not load admin data. Verify schema.sql has been run.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, onOpenReportsCountChange]);

  useEffect(() => {
    if (isOpen && isAdmin) {
      loadAllData();
    }
  }, [isOpen, isAdmin, loadAllData]);

  const profilesMap = useMemo(() => {
    const map = {};
    for (const u of allUsers) map[u.id] = u;
    return map;
  }, [allUsers]);

  const bannedUsers = useMemo(
    () => allUsers.filter((u) => Boolean(u.is_banned)),
    [allUsers]
  );

  const openTotal = useMemo(
    () => reports.filter((r) => (r.status || 'open') === 'open').length,
    [reports]
  );

  const visibleReports = useMemo(
    () =>
      reports.filter((r) => {
        const st = r.status || 'open';
        return filter === 'open' ? st === 'open' : true;
      }),
    [reports, filter]
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().replace(/^@/, '').toLowerCase();
    if (!q) return allUsers;
    return allUsers.filter((u) => String(u.username || '').toLowerCase().includes(q));
  }, [allUsers, searchQuery]);

  if (!isOpen || !isAdmin) return null;

  const patchLocalUser = (userId, patch) => {
    setAllUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...patch } : u)));
  };

  const updateReportStatus = async (reportId, status) => {
    if (!supabase) return;
    setBusyKey(`${reportId}:${status}`);
    setError('');
    try {
      const { error: updErr } = await supabase
        .from('reports')
        .update({ status })
        .eq('id', reportId);
      if (updErr) throw updErr;
      setReports((prev) => {
        const next = prev.map((r) => (r.id === reportId ? { ...r, status } : r));
        onOpenReportsCountChange?.(next.filter((r) => (r.status || 'open') === 'open').length);
        return next;
      });
    } catch (err) {
      setError(err?.message || 'Could not update report status.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteStar = async (report) => {
    if (!supabase || !report.star_id) return;
    setBusyKey(`${report.id}:delete`);
    setError('');
    try {
      const { error: delErr } = await supabase.from('stars').delete().eq('id', report.star_id);
      if (delErr) throw delErr;
      setStarsMap((prev) => {
        const next = { ...prev };
        delete next[report.star_id];
        return next;
      });
      setActiveStarsCount((c) => Math.max(0, c - 1));
      onStarDeleted?.(report.star_id);
    } catch (err) {
      setError(err?.message || 'Could not delete the star.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSetBan = async ({ targetId, nextBanned, busyId }) => {
    if (!supabase || !targetId) return;
    if (targetId === currentUserId) {
      setError('You cannot suspend your own account.');
      return;
    }
    setBusyKey(busyId);
    setError('');
    try {
      const { error: banErr } = await supabase
        .from('profiles')
        .update({ is_banned: nextBanned })
        .eq('id', targetId);
      if (banErr) throw banErr;

      const existing = profilesMap[targetId];
      const patch = { is_banned: nextBanned, updated_at: new Date().toISOString() };
      patchLocalUser(targetId, patch);
      onUserBanChanged?.(targetId, nextBanned, existing?.username);
    } catch (err) {
      setError(err?.message || 'Could not update ban status.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdjustXp = async (user, delta) => {
    if (!supabase || !user?.id) return;
    const prevXp = Number(user.xp) || 0;
    const nextXp = Math.max(0, prevXp + delta);
    const nextLevel = computeLevel(nextXp);
    setBusyKey(`xp:${user.id}:${delta}`);
    setError('');
    try {
      const { error: xpErr } = await supabase
        .from('profiles')
        .update({ xp: nextXp, level: nextLevel })
        .eq('id', user.id);
      if (xpErr) throw xpErr;

      const updated = { ...user, xp: nextXp, level: nextLevel };
      patchLocalUser(user.id, { xp: nextXp, level: nextLevel });
      onProfileUpdated?.(updated);
      onToast?.(`@${user.username} → ${nextXp} XP (Lv.${nextLevel})`);
    } catch (err) {
      setError(err?.message || 'Could not update XP.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleAdmin = async (user) => {
    if (!supabase || !user?.id) return;
    if (user.id === currentUserId) {
      setError('You cannot remove your own admin access.');
      return;
    }
    const nextAdmin = !Boolean(user.is_admin);
    setBusyKey(`admin:${user.id}`);
    setError('');
    try {
      const { error: admErr } = await supabase
        .from('profiles')
        .update({ is_admin: nextAdmin })
        .eq('id', user.id);
      if (admErr) throw admErr;

      const updated = { ...user, is_admin: nextAdmin };
      patchLocalUser(user.id, { is_admin: nextAdmin });
      onProfileUpdated?.(updated);
      onToast?.(
        nextAdmin
          ? `@${user.username} granted admin access.`
          : `@${user.username} removed from admins.`
      );
    } catch (err) {
      setError(err?.message || 'Could not update admin status.');
    } finally {
      setBusyKey(null);
    }
  };

  const stats = [
    { label: 'Total Users', value: allUsers.length, tone: 'text-slate-100' },
    { label: 'Active Stars', value: activeStarsCount, tone: 'text-indigo-200' },
    {
      label: 'Open Reports',
      value: openTotal,
      tone: openTotal > 0 ? 'text-amber-200' : 'text-slate-300',
    },
    {
      label: 'Banned Users',
      value: bannedUsers.length,
      tone: bannedUsers.length > 0 ? 'text-rose-200' : 'text-slate-300',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/55 p-3 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="glass-panel animate-slide-in-right flex h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-indigo-200" />
            <div>
              <h2 className="font-serif text-xl leading-none font-normal tracking-wide text-slate-100">
                Admin Suite
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Moderation, suspensions &amp; traveler management
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin suite"
            className="rounded-full p-1.5 text-slate-400 transition hover:bg-white/6 hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Compact Top Stats Strip */}
        <div className="grid grid-cols-2 gap-2 border-b border-white/6 bg-white/[0.015] px-5 py-3 sm:grid-cols-4">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-white/6 bg-[#07080d]/55 px-3 py-2"
            >
              <p className="text-[9.5px] font-medium tracking-[0.12em] text-slate-500 uppercase">
                {stat.label}
              </p>
              <p className={`mt-0.5 text-base font-medium tabular-nums ${stat.tone}`}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* 4 Tabs + Manual Refresh */}
        <div className="flex items-center justify-between gap-2 border-b border-white/6 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'open', label: 'Open', count: openTotal },
              { id: 'all', label: 'All', count: reports.length },
              { id: 'banned', label: 'Banned Users', count: bannedUsers.length },
              { id: 'users', label: 'Users', count: allUsers.length },
            ].map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition cursor-pointer ${
                    active
                      ? 'bg-slate-100 text-[#090a0f]'
                      : 'text-slate-400 hover:bg-white/6 hover:text-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] leading-none tabular-nums ${
                      active
                        ? 'bg-[#090a0f]/15 text-[#090a0f]'
                        : tab.id === 'banned' && tab.count > 0
                        ? 'bg-rose-500/20 text-rose-200'
                        : 'bg-white/8 text-slate-300'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={loadAllData}
            disabled={loading}
            title="Refresh all admin data"
            aria-label="Refresh all admin data"
            className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] p-1.5 text-slate-400 transition hover:bg-white/8 hover:text-slate-100 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
            <span>{error}</span>
          </div>
        )}

        {/* Tab Body */}
        <div className="sky-scroll flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {filter === 'users' ? (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by @username..."
                  className="glass-input w-full rounded-xl py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500"
                />
              </div>

              {loading && allUsers.length === 0 ? (
                <div className="flex h-40 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-14 text-center">
                  <Users className="mx-auto mb-2 h-5 w-5 text-slate-600" />
                  <p className="text-xs text-slate-400">No users matched your search.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredUsers.map((user) => {
                    const isSelf = user.id === currentUserId;
                    const cHex = user.star_color || DEFAULT_STAR_COLOR;
                    const cMeta = getStarColorMeta(cHex);
                    const xp = Number(user.xp) || 0;
                    const level = Number(user.level) || computeLevel(xp);
                    const isUserAdmin = Boolean(user.is_admin);
                    const isUserBanned = Boolean(user.is_banned);

                    return (
                      <article
                        key={user.id}
                        className="rounded-xl border border-white/8 bg-white/[0.025] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: cHex,
                                boxShadow: `0 0 10px 2px ${cMeta.glow}`,
                              }}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-slate-100">
                                  @{user.username || 'unknown'}
                                </span>
                                <span className="rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-slate-300/90">
                                  Lv.{level}
                                </span>
                                {isSelf && (
                                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] text-slate-400">
                                    You
                                  </span>
                                )}
                                {isUserAdmin && (
                                  <span className="rounded-full border border-indigo-300/25 bg-indigo-300/12 px-1.5 py-0.5 text-[9px] font-medium tracking-wide text-indigo-100 uppercase">
                                    Admin
                                  </span>
                                )}
                                {isUserBanned && (
                                  <span className="rounded-full border border-rose-400/25 bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-medium tracking-wide text-rose-200 uppercase">
                                    Banned
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[10.5px] tabular-nums text-slate-500">
                                {xp} XP
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/6 pt-2.5">
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() => handleAdjustXp(user, 50)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                          >
                            {busyKey === `xp:${user.id}:50` ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Plus className="h-3 w-3 text-emerald-200" />
                            )}
                            <span>50 XP</span>
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(busyKey) || xp <= 0}
                            onClick={() => handleAdjustXp(user, -50)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
                          >
                            {busyKey === `xp:${user.id}:-50` ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Minus className="h-3 w-3 text-slate-400" />
                            )}
                            <span>50 XP</span>
                          </button>

                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(busyKey)}
                                onClick={() => handleToggleAdmin(user)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] transition disabled:opacity-50 cursor-pointer ${
                                  isUserAdmin
                                    ? 'border-amber-200/25 bg-amber-300/10 text-amber-100 hover:bg-amber-300/20'
                                    : 'border-indigo-300/25 bg-indigo-300/10 text-indigo-100 hover:bg-indigo-300/20'
                                }`}
                              >
                                {busyKey === `admin:${user.id}` ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : isUserAdmin ? (
                                  <ShieldOff className="h-3 w-3" />
                                ) : (
                                  <Sparkles className="h-3 w-3" />
                                )}
                                <span>{isUserAdmin ? 'Remove Admin' : 'Make Admin'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(busyKey)}
                                onClick={() =>
                                  handleSetBan({
                                    targetId: user.id,
                                    nextBanned: !isUserBanned,
                                    busyId: `user-ban:${user.id}`,
                                  })
                                }
                                className={`ml-auto inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 cursor-pointer ${
                                  isUserBanned
                                    ? 'border-indigo-300/25 bg-indigo-300/10 text-indigo-100 hover:bg-indigo-300/20'
                                    : 'border-rose-400/25 bg-rose-500/12 text-rose-200 hover:bg-rose-500/22'
                                }`}
                              >
                                {busyKey === `user-ban:${user.id}` ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : isUserBanned ? (
                                  <Undo2 className="h-3 w-3" />
                                ) : (
                                  <Ban className="h-3 w-3" />
                                )}
                                <span>{isUserBanned ? 'Unban' : 'Ban'}</span>
                              </button>
                            </>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : filter === 'banned' ? (
            loading && allUsers.length === 0 ? (
              <div className="flex h-40 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
              </div>
            ) : bannedUsers.length === 0 ? (
              <div className="py-16 text-center">
                <p className="font-serif text-lg text-slate-300/90">
                  No suspended users right now.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Everyone under the sky is currently active.
                </p>
              </div>
            ) : (
              bannedUsers.map((user) => {
                const cHex = user.star_color || DEFAULT_STAR_COLOR;
                const cMeta = getStarColorMeta(cHex);
                const level = Number(user.level) || computeLevel(user.xp ?? 0);
                const busy = busyKey === `unban:${user.id}`;
                const timestamp = user.updated_at || user.created_at;

                return (
                  <div
                    key={user.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.025] px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: cHex,
                          boxShadow: `0 0 10px 2px ${cMeta.glow}`,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-slate-100">
                            @{user.username || 'unknown'}
                          </span>
                          <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-slate-300/85">
                            Lv.{level}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          {user.xp ?? 0} XP
                          {timestamp ? ` · ${formatRelativeTime(timestamp)}` : ''}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() =>
                        handleSetBan({
                          targetId: user.id,
                          nextBanned: false,
                          busyId: `unban:${user.id}`,
                        })
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-300/25 bg-indigo-300/10 px-3 py-1.5 text-[11px] font-medium text-indigo-100 transition hover:bg-indigo-300/20 disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Undo2 className="h-3 w-3" />
                      )}
                      <span>Unban User</span>
                    </button>
                  </div>
                );
              })
            )
          ) : loading && reports.length === 0 ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            </div>
          ) : visibleReports.length === 0 ? (
            <div className="py-16 text-center">
              <p className="font-serif text-lg text-slate-300/90">The sky is peaceful.</p>
              <p className="mt-1 text-xs text-slate-500">
                {filter === 'open' ? 'No open reports waiting for review.' : 'No reports logged yet.'}
              </p>
            </div>
          ) : (
            visibleReports.map((report) => {
              const reporter = profilesMap[report.reporter_id];
              const reported = profilesMap[report.reported_user_id];
              const linkedStar = report.star_id ? starsMap[report.star_id] : null;
              const status = report.status || 'open';
              const isBanned = Boolean(reported?.is_banned);
              const isSelfReported = report.reported_user_id === currentUserId;

              return (
                <article
                  key={report.id}
                  className="rounded-xl border border-white/8 bg-white/[0.025] p-3.5"
                >
                  {/* Meta header */}
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-400">
                          @{reporter?.username || 'unknown'}
                        </span>
                        <span className="text-slate-600">→</span>
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-100">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: reported?.star_color || DEFAULT_STAR_COLOR }}
                          />
                          @{reported?.username || 'unknown'}
                        </span>
                        {isBanned && (
                          <span className="rounded-full border border-rose-400/25 bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-medium tracking-wide text-rose-200 uppercase">
                            Banned
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {formatRelativeTime(report.created_at)}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] capitalize ${
                        status === 'open'
                          ? 'border-amber-200/25 bg-amber-300/10 text-amber-100'
                          : status === 'reviewed'
                          ? 'border-emerald-300/25 bg-emerald-400/10 text-emerald-100'
                          : 'border-white/10 bg-white/[0.04] text-slate-400'
                      }`}
                    >
                      {status}
                    </span>
                  </div>

                  {/* Reason */}
                  <p className="mb-2.5 text-xs leading-relaxed text-slate-300/90">
                    {report.reason || 'No reason provided.'}
                  </p>

                  {/* Linked star content */}
                  {report.star_id && (
                    <div className="mb-3 rounded-lg border border-white/6 bg-[#07080d]/70 px-3 py-2">
                      <p className="mb-0.5 text-[9px] tracking-[0.14em] text-slate-500 uppercase">
                        Reported star
                      </p>
                      {linkedStar ? (
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200/90">
                          &ldquo;{linkedStar.content}&rdquo;
                        </p>
                      ) : (
                        <p className="text-[11px] italic text-slate-500">
                          Star already removed or faded.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-white/6 pt-2.5">
                    {status !== 'reviewed' && (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => updateReportStatus(report.id, 'reviewed')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300/20 bg-emerald-400/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-100 transition hover:bg-emerald-400/20 disabled:opacity-50 cursor-pointer"
                      >
                        {busyKey === `${report.id}:reviewed` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        <span>Mark Reviewed</span>
                      </button>
                    )}

                    {status !== 'dismissed' && (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => updateReportStatus(report.id, 'dismissed')}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                      >
                        {busyKey === `${report.id}:dismissed` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        <span>Dismiss</span>
                      </button>
                    )}

                    {linkedStar && (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleDeleteStar(report)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/20 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
                      >
                        {busyKey === `${report.id}:delete` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                        <span>Delete Star</span>
                      </button>
                    )}

                    {!reported?.is_admin && !isSelfReported && (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          handleSetBan({
                            targetId: report.reported_user_id,
                            nextBanned: !isBanned,
                            busyId: `${report.id}:ban`,
                          })
                        }
                        className={`ml-auto inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-50 cursor-pointer ${
                          isBanned
                            ? 'border-indigo-300/25 bg-indigo-300/10 text-indigo-100 hover:bg-indigo-300/20'
                            : 'border-rose-400/25 bg-rose-500/12 text-rose-200 hover:bg-rose-500/22'
                        }`}
                      >
                        {busyKey === `${report.id}:ban` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : isBanned ? (
                          <Undo2 className="h-3 w-3" />
                        ) : (
                          <Ban className="h-3 w-3" />
                        )}
                        <span>{isBanned ? 'Unban User' : 'Ban User'}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
