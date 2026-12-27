import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Plus,
  LogOut,
  Star,
  MessageCircle,
  AlertTriangle,
  X,
  LocateFixed,
  Shield,
  Ban,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from './lib/supabase';
import {
  DAILY_STAR_LIMIT,
  DEFAULT_STAR_COLOR,
  MAX_SPOTLIGHT_HOURS,
  MAX_STAR_TITLE_LENGTH,
  ROLLING_WINDOW_MS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  XP_REWARDS,
  computeLevel,
  getRankForLevel,
  getNextStarAvailableText,
  getStarColorMeta,
  mergeStarRecord,
  pickRandomSkyCoords,
} from './lib/constants';
import SkyMap from './components/SkyMap';
import AuthModal from './components/AuthModal';
import ProfileModal from './components/ProfileModal';
import DropStarModal from './components/DropStarModal';
import StarPopover from './components/StarPopover';
import ChatDrawer from './components/ChatDrawer';
import SponsorBadge from './components/SponsorBadge';
import AdminModal from './components/AdminModal';
import UserProfileModal from './components/UserProfileModal';

function isMissingTableError(err) {
  if (!err) return false;
  const code = err.code || '';
  const msg = String(err.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|Could not find the table/i.test(msg)
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [profile, setProfile] = useState(null);
  const [profileChecked, setProfileChecked] = useState(false);

  const [stars, setStars] = useState([]);
  const [profilesById, setProfilesById] = useState({});
  const [connections, setConnections] = useState([]);
  const [recentOwnTimestamps, setRecentOwnTimestamps] = useState([]);
  const [recentSpotlightTimestamps, setRecentSpotlightTimestamps] = useState([]);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [schemaNotice, setSchemaNotice] = useState('');
  const [toast, setToast] = useState(null);

  const [authModal, setAuthModal] = useState({ open: false, mode: 'login' });
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [viewedProfileUserId, setViewedProfileUserId] = useState(null);
  const [dropModalCoords, setDropModalCoords] = useState(null);
  const [selectedStar, setSelectedStar] = useState(null);
  const [selectedAnchor, setSelectedAnchor] = useState(null);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState('notifications');
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [activeConnectionId, setActiveConnectionId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [highlightedStar, setHighlightedStar] = useState(null);

  const viewportCenterRef = useRef({
    x_pos: WORLD_WIDTH / 2,
    y_pos: WORLD_HEIGHT / 2,
  });
  const profileRef = useRef(null);
  const myStarCycleIndexRef = useRef(0);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const currentUserId = session?.user?.id || null;

  const showToast = useCallback((message, tone = 'neutral') => {
    setToast({ message, tone });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Helper to fetch and merge missing profiles
  const ensureProfilesLoaded = useCallback(async (userIds = []) => {
    if (!supabase) return;
    const unique = [...new Set(userIds.filter(Boolean))];
    if (unique.length === 0) return;

    let { data, error } = await supabase
      .from('profiles')
      .select('id, username, star_color, star_style, mood_tag, xp, level')
      .in('id', unique);

    // Fallback cleanly if older database schema does not yet have star_style
    if (error && /star_style/i.test(String(error.message || ''))) {
      const retry = await supabase
        .from('profiles')
        .select('id, username, star_color, mood_tag, xp, level')
        .in('id', unique);
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (isMissingTableError(error)) {
        setSchemaNotice('Run supabase/schema.sql in your Supabase SQL Editor to initialize tables.');
      }
      return;
    }

    if (data && data.length > 0) {
      setProfilesById((prev) => {
        const next = { ...prev };
        for (const p of data) next[p.id] = p;
        return next;
      });
    }
  }, []);

  // Fetch active stars
  const fetchStars = useCallback(async () => {
    if (!supabase) return;
    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from('stars')
      .select('*')
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: true });

    if (error) {
      if (isMissingTableError(error)) {
        setSchemaNotice('Run supabase/schema.sql in your Supabase SQL Editor to initialize tables.');
      }
      return;
    }

    const active = (data || []).reduce((acc, row) => mergeStarRecord(acc, row), []);
    setStars(active);
    ensureProfilesLoaded(active.map((s) => s.user_id));
  }, [ensureProfilesLoaded]);

  // Fetch current user's rolling 24h star timestamps
  const fetchOwnRecentStars = useCallback(async (uid) => {
    if (!supabase || !uid) {
      setRecentOwnTimestamps([]);
      return;
    }
    const sinceIso = new Date(Date.now() - ROLLING_WINDOW_MS).toISOString();
    const { data, error } = await supabase
      .from('stars')
      .select('created_at')
      .eq('user_id', uid)
      .gte('created_at', sinceIso);

    if (!error && data) {
      setRecentOwnTimestamps(data.map((r) => new Date(r.created_at).getTime()));
    }
  }, []);

  // Fetch connections for current user
  const fetchConnections = useCallback(
    async (uid) => {
      if (!supabase || !uid) {
        setConnections([]);
        return;
      }
      const { data, error } = await supabase
        .from('connections')
        .select('*')
        .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
        .order('updated_at', { ascending: false });

      if (error) {
        if (isMissingTableError(error)) {
          setSchemaNotice('Run supabase/schema.sql in your Supabase SQL Editor to initialize tables.');
        }
        return;
      }

      const list = data || [];
      setConnections(list);
      const ids = list.flatMap((c) => [c.sender_id, c.receiver_id]);
      ensureProfilesLoaded(ids);
    },
    [ensureProfilesLoaded]
  );

  // Fetch current user's profile
  const fetchProfile = useCallback(async (uid) => {
    if (!supabase || !uid) {
      setProfile(null);
      setProfileChecked(true);
      return;
    }
    setProfileChecked(false);
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        setSchemaNotice('Run supabase/schema.sql in your Supabase SQL Editor to initialize tables.');
      }
      setProfile(null);
      setProfileChecked(true);
      return;
    }

    if (data) {
      setProfile(data);
      setProfilesById((prev) => ({ ...prev, [data.id]: data }));
    } else {
      setProfile(null);
    }
    setProfileChecked(true);
  }, []);

  // Bootstrap Supabase Auth session
  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      setSchemaNotice('Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file to connect.');
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session || null);
      setAuthReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession || null);
    });

    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe();
    };
  }, []);

  // Load stars on mount (public sky)
  useEffect(() => {
    if (!supabase) return;
    fetchStars();
  }, [fetchStars]);

  // Load user-scoped state when auth changes
  useEffect(() => {
    if (!currentUserId) {
      setProfile(null);
      setProfileChecked(true);
      setConnections([]);
      setRecentOwnTimestamps([]);
      setChatDrawerOpen(false);
      setActiveConnectionId(null);
      return;
    }
    fetchStars();
    fetchProfile(currentUserId);
    fetchConnections(currentUserId);
    fetchOwnRecentStars(currentUserId);
    try {
      const raw = localStorage.getItem(`starlight_spotlights_${currentUserId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      const cutoff = Date.now() - ROLLING_WINDOW_MS;
      setRecentSpotlightTimestamps(
        Array.isArray(parsed) ? parsed.filter((t) => Number.isFinite(t) && t >= cutoff) : []
      );
    } catch {
      setRecentSpotlightTimestamps([]);
    }
  }, [currentUserId, fetchStars, fetchProfile, fetchConnections, fetchOwnRecentStars]);

  // Prompt profile creation on first login once profile check completes
  const isAdmin = Boolean(profile?.is_admin);
  const isBanned = Boolean(profile?.is_banned);
  const needsProfileSetup = Boolean(currentUserId && profileChecked && !profile && !schemaNotice);

  // Keep open report badge count fresh for admins
  useEffect(() => {
    if (!supabase || !isAdmin) {
      setOpenReportsCount(0);
      setAdminModalOpen(false);
      return;
    }
    let cancelled = false;
    supabase
      .from('reports')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open')
      .then(({ count, error }) => {
        if (!cancelled && !error && typeof count === 'number') {
          setOpenReportsCount(count);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  // Award XP and auto-update level = Math.floor(xp / 100) + 1
  const awardXp = useCallback(
    async (amount, { reason = '', silent = false } = {}) => {
      if (!supabase || !currentUserId || !amount) return;
      const current = profileRef.current;
      if (!current || current.is_banned) return;

      const prevXp = Number(current.xp) || 0;
      const prevLevel = Number(current.level) || computeLevel(prevXp);
      const nextXp = prevXp + amount;
      const nextLevel = computeLevel(nextXp);

      const optimistic = { ...current, xp: nextXp, level: nextLevel };
      profileRef.current = optimistic;
      setProfile(optimistic);
      setProfilesById((prev) => ({ ...prev, [currentUserId]: optimistic }));

      const { data, error } = await supabase
        .from('profiles')
        .update({ xp: nextXp, level: nextLevel })
        .eq('id', currentUserId)
        .select()
        .single();

      if (!error && data) {
        profileRef.current = data;
        setProfile(data);
        setProfilesById((prev) => ({ ...prev, [currentUserId]: data }));
      }

      if (nextLevel > prevLevel) {
        const nextRank = getRankForLevel(nextLevel);
        const prevRank = getRankForLevel(prevLevel);
        const rankMsg =
          nextRank.title !== prevRank.title
            ? ` · Rank up: ${nextRank.title}!`
            : ` · ${nextRank.title}`;
        showToast(`Lv. ${nextLevel}${rankMsg}`);
      } else if (!silent && reason) {
        showToast(`${reason} (+${amount} XP)`);
      }
    },
    [currentUserId, showToast]
  );

  // Realtime subscriptions for stars and connections
  useEffect(() => {
    if (!supabase) return;

    const starChannel = supabase
      .channel('sky-stars')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stars' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newStar = payload.new;
            if (newStar && new Date(newStar.expires_at).getTime() > Date.now()) {
              setStars((prev) => mergeStarRecord(prev, newStar));
              ensureProfilesLoaded([newStar.user_id]);
            }
            if (currentUserId && newStar?.user_id === currentUserId) {
              fetchOwnRecentStars(currentUserId);
            }
          } else if (payload.eventType === 'DELETE') {
            const oldId = payload.old?.id;
            if (oldId) {
              setStars((prev) => prev.filter((s) => s.id !== oldId));
              setSelectedStar((prev) => (prev?.id === oldId ? null : prev));
            }
            if (currentUserId) fetchOwnRecentStars(currentUserId);
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new;
            if (updated?.id) {
              setStars((prev) => mergeStarRecord(prev, updated));
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(starChannel);
    };
  }, [currentUserId, ensureProfilesLoaded, fetchOwnRecentStars]);

  useEffect(() => {
    if (!supabase || !currentUserId) return;

    const connChannel = supabase
      .channel(`connections:${currentUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'connections' },
        (payload) => {
          const record = payload.new || payload.old;
          if (!record) return;
          if (record.sender_id !== currentUserId && record.receiver_id !== currentUserId) return;

          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const updated = payload.new;
            setConnections((prev) => {
              const exists = prev.some((c) => c.id === updated.id);
              if (exists) return prev.map((c) => (c.id === updated.id ? updated : c));
              return [updated, ...prev];
            });
            ensureProfilesLoaded([updated.sender_id, updated.receiver_id]);

            if (
              payload.eventType === 'INSERT' &&
              updated.receiver_id === currentUserId &&
              updated.status === 'pending'
            ) {
              showToast('A new spark reached your sky.');
            } else if (
              payload.eventType === 'UPDATE' &&
              updated.status === 'accepted'
            ) {
              showToast('A new constellation line appeared.');
            }
          } else if (payload.eventType === 'DELETE') {
            setConnections((prev) => prev.filter((c) => c.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(connChannel);
    };
  }, [currentUserId, ensureProfilesLoaded, showToast]);

  // Filter out any stars that have crossed their 72h expiration since fetch
  const activeStars = useMemo(() => {
    return stars.filter((s) => {
      const expMs = new Date(s.expires_at).getTime();
      return Number.isFinite(expMs) && expMs > nowTick;
    });
  }, [stars, nowTick]);

  // Current user's active stars, sorted newest first for "My Star" cycling
  const myActiveStars = useMemo(() => {
    if (!currentUserId) return [];
    return activeStars
      .filter((s) => s.user_id === currentUserId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [activeStars, currentUserId]);

  // Rolling 24h quota calculation
  const validRecentTimestamps = useMemo(() => {
    const cutoff = nowTick - ROLLING_WINDOW_MS;
    return recentOwnTimestamps.filter((ts) => ts >= cutoff);
  }, [recentOwnTimestamps, nowTick]);

  const starsRemaining = Math.max(0, DAILY_STAR_LIMIT - validRecentTimestamps.length);
  const nextStarText = getNextStarAvailableText(validRecentTimestamps, nowTick);

  const currentLevel = Number(profile?.level) || computeLevel(profile?.xp ?? 0);
  const currentRank = getRankForLevel(currentLevel);
  const starDurationHours = currentRank.starDurationHours;
  const spotlightDurationHours = isAdmin
    ? MAX_SPOTLIGHT_HOURS
    : Math.min(MAX_SPOTLIGHT_HOURS, currentRank.spotlightDurationHours);
  const canSpotlight = isAdmin || currentRank.dailySpotlightLimit > 0;
  const validSpotlightTimestamps = useMemo(() => {
    const cutoff = nowTick - ROLLING_WINDOW_MS;
    return recentSpotlightTimestamps.filter((ts) => ts >= cutoff);
  }, [recentSpotlightTimestamps, nowTick]);
  const spotlightsRemaining = isAdmin
    ? Infinity
    : Math.max(0, currentRank.dailySpotlightLimit - validSpotlightTimestamps.length);

  const pendingIncomingCount = useMemo(() => {
    return connections.filter(
      (c) => c.status === 'pending' && c.receiver_id === currentUserId
    ).length;
  }, [connections, currentUserId]);

  const selectedConnection = useMemo(() => {
    if (!selectedStar || !currentUserId) return null;
    return (
      connections.find(
        (c) =>
          (c.sender_id === currentUserId && c.receiver_id === selectedStar.user_id) ||
          (c.receiver_id === currentUserId && c.sender_id === selectedStar.user_id)
      ) || null
    );
  }, [selectedStar, currentUserId, connections]);

  const openDropAt = useCallback(
    (coords) => {
      if (!currentUserId) {
        setAuthModal({ open: true, mode: 'login' });
        return;
      }
      if (isBanned) return;
      if (!profile) {
        setProfileModalOpen(true);
        return;
      }
      setSelectedStar(null);
      setDropModalCoords(coords);
    },
    [currentUserId, isBanned, profile]
  );

  const handleDropButtonClick = () => {
    if (!currentUserId) {
      setAuthModal({ open: true, mode: 'login' });
      return;
    }
    if (isBanned) return;
    if (!profile) {
      setProfileModalOpen(true);
      return;
    }
    const coords = pickRandomSkyCoords(activeStars);
    setSelectedStar(null);
    setDropModalCoords(coords);
    if (isAdmin || starsRemaining > 0) {
      setFocusRequest({ x_pos: coords.x_pos, y_pos: coords.y_pos, ts: Date.now() });
    }
  };

  const handleLocateMyStar = () => {
    if (!currentUserId) {
      setAuthModal({ open: true, mode: 'login' });
      return;
    }
    if (myActiveStars.length === 0) {
      showToast('No active stars yet — drop your first thought.');
      handleDropButtonClick();
      return;
    }

    const idx = myStarCycleIndexRef.current % myActiveStars.length;
    const target = myActiveStars[idx];
    myStarCycleIndexRef.current = (idx + 1) % myActiveStars.length;

    setDropModalCoords(null);
    setSelectedStar(null);
    setFocusRequest({
      x_pos: Number(target.x_pos),
      y_pos: Number(target.y_pos),
      zoom: 1.25,
      ts: Date.now(),
    });
    setHighlightedStar({
      id: target.id,
      startedAt: Date.now(),
      durationMs: 2800,
    });

    if (myActiveStars.length > 1) {
      showToast(`My Star ${idx + 1}/${myActiveStars.length}`);
    } else {
      showToast('Focused on your star.');
    }
  };

  const handleCreateStar = async ({ title, content, x_pos, y_pos }) => {
    if (!supabase || !currentUserId) throw new Error('Please sign in first.');
    if (isBanned) throw new Error('Your account has been suspended.');
    const expiresAt = new Date(Date.now() + starDurationHours * 60 * 60 * 1000).toISOString();
    const cleanTitle = title ? String(title).trim().slice(0, MAX_STAR_TITLE_LENGTH) : null;

    const parsedX = Number(x_pos);
    const parsedY = Number(y_pos);
    const finalCoords =
      Number.isFinite(parsedX) && Number.isFinite(parsedY)
        ? { x_pos: Math.round(parsedX), y_pos: Math.round(parsedY) }
        : pickRandomSkyCoords(activeStars);

    const payload = {
      user_id: currentUserId,
      title: cleanTitle || null,
      content,
      x_pos: finalCoords.x_pos,
      y_pos: finalCoords.y_pos,
      expires_at: expiresAt,
    };

    let { data, error } = await supabase
      .from('stars')
      .insert(payload)
      .select()
      .single();

    // Graceful retry if stars.title column has not been migrated yet
    if (error && /title/i.test(String(error.message || ''))) {
      const legacyPayload = {
        user_id: currentUserId,
        content,
        x_pos: finalCoords.x_pos,
        y_pos: finalCoords.y_pos,
        expires_at: expiresAt,
      };
      const retry = await supabase.from('stars').insert(legacyPayload).select().single();
      data = retry.data ? { ...retry.data, title: cleanTitle || null } : null;
      error = retry.error;
    }

    if (error) throw error;
    if (data) {
      const normalized = {
        ...data,
        x_pos: Number(data.x_pos),
        y_pos: Number(data.y_pos),
      };
      setStars((prev) => mergeStarRecord(prev, normalized));
      setRecentOwnTimestamps((prev) => [...prev, new Date(data.created_at).getTime()]);
      myStarCycleIndexRef.current = 0;
      setFocusRequest({ x_pos: normalized.x_pos, y_pos: normalized.y_pos, ts: Date.now() });
      setHighlightedStar({ id: normalized.id, startedAt: Date.now(), durationMs: 2600 });
      await awardXp(XP_REWARDS.DROP_STAR, { reason: 'Your star is glowing in the sky' });
    }
  };

  const handleSpotlightStar = async (star) => {
    if (!supabase || !currentUserId || !star) return;
    if (isBanned) throw new Error('Your account has been suspended.');
    if (!canSpotlight) {
      throw new Error('Spotlight unlocks at Lv. 3 (Wanderer).');
    }
    if (!isAdmin && spotlightsRemaining <= 0) {
      throw new Error('You have used all your Spotlight boosts for today.');
    }

    const durationHours = Math.min(MAX_SPOTLIGHT_HOURS, Math.max(1, spotlightDurationHours));
    const featuredUntil = new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString();

    const { data, error } = await supabase
      .from('stars')
      .update({ featured_until: featuredUntil })
      .eq('id', star.id)
      .select()
      .single();

    if (error) {
      if (/featured_until/i.test(String(error.message || ''))) {
        throw new Error('Re-run supabase/schema.sql in SQL Editor to enable Spotlight.');
      }
      throw error;
    }

    if (data) {
      setStars((prev) => mergeStarRecord(prev, data));
      setSelectedStar((prev) => (prev?.id === data.id ? { ...prev, ...data } : prev));
      setFocusRequest({ x_pos: Number(data.x_pos), y_pos: Number(data.y_pos), ts: Date.now() });
      setHighlightedStar({ id: data.id, startedAt: Date.now(), durationMs: 2800 });

      if (!isAdmin) {
        const nextTs = [...validSpotlightTimestamps, Date.now()];
        setRecentSpotlightTimestamps(nextTs);
        try {
          localStorage.setItem(`starlight_spotlights_${currentUserId}`, JSON.stringify(nextTs));
        } catch {
          // ignore storage quota errors
        }
      }
      showToast(`Star spotlighted for ${durationHours}h.`);
    }
  };

  const handleDeleteStar = async (starId, { byAdmin = false } = {}) => {
    if (!supabase || !starId) return;
    const { error } = await supabase.from('stars').delete().eq('id', starId);
    if (error) throw error;
    setStars((prev) => prev.filter((s) => s.id !== starId));
    setSelectedStar(null);
    if (currentUserId) fetchOwnRecentStars(currentUserId);
    showToast(byAdmin ? 'Star deleted by admin.' : 'Your star faded gently.');
  };

  const handleDirectReplyAdmin = async (star) => {
    if (!supabase || !currentUserId || !isAdmin || !star) return;
    const targetUserId = star.user_id;
    if (!targetUserId || targetUserId === currentUserId) return;

    // Look for an existing connection in either direction between admin and star author
    let conn =
      connections.find(
        (c) =>
          (c.sender_id === currentUserId && c.receiver_id === targetUserId) ||
          (c.receiver_id === currentUserId && c.sender_id === targetUserId)
      ) || null;

    if (!conn) {
      const { data: existingRows } = await supabase
        .from('connections')
        .select('*')
        .or(
          `and(sender_id.eq.${currentUserId},receiver_id.eq.${targetUserId}),and(sender_id.eq.${targetUserId},receiver_id.eq.${currentUserId})`
        )
        .limit(1);
      conn = existingRows?.[0] || null;
    }

    if (conn) {
      if (conn.status !== 'accepted') {
        const { data: updated, error: updErr } = await supabase
          .from('connections')
          .update({ status: 'accepted', star_id: conn.star_id || star.id })
          .eq('id', conn.id)
          .select()
          .single();
        if (updErr) throw updErr;
        conn = updated;
        setConnections((prev) =>
          prev.some((c) => c.id === conn.id)
            ? prev.map((c) => (c.id === conn.id ? conn : c))
            : [conn, ...prev]
        );
      }
    } else {
      const { data: inserted, error: insErr } = await supabase
        .from('connections')
        .insert({
          sender_id: currentUserId,
          receiver_id: targetUserId,
          star_id: star.id,
          reply_message: 'Direct admin reply',
          status: 'accepted',
        })
        .select()
        .single();
      if (insErr) throw insErr;
      conn = inserted;
      setConnections((prev) =>
        prev.some((c) => c.id === conn.id) ? prev : [conn, ...prev]
      );
    }

    await ensureProfilesLoaded([targetUserId]);
    setSelectedStar(null);
    setAdminModalOpen(false);
    setDrawerMode('chats');
    setActiveConnectionId(conn.id);
    setChatDrawerOpen(true);
    showToast('Direct conversation opened.');
  };

  const handleSendSpark = async ({ star, replyMessage }) => {
    if (!supabase || !currentUserId) throw new Error('Sign in to send a spark.');
    if (isBanned) throw new Error('Your account has been suspended.');
    const { data, error } = await supabase
      .from('connections')
      .insert({
        sender_id: currentUserId,
        receiver_id: star.user_id,
        star_id: star.id,
        reply_message: replyMessage,
        status: 'pending',
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error('You already have a signal or constellation with this person.');
      }
      throw error;
    }

    if (data) {
      setConnections((prev) => [data, ...prev]);
      ensureProfilesLoaded([data.receiver_id]);
      showToast('Spark sent into the night.');
    }
  };

  const handleAcceptConnection = async (connectionId) => {
    if (!supabase) return;
    if (isBanned) throw new Error('Your account has been suspended.');
    const { data, error } = await supabase
      .from('connections')
      .update({ status: 'accepted' })
      .eq('id', connectionId)
      .select()
      .single();

    if (error) throw error;
    if (data) {
      setConnections((prev) => prev.map((c) => (c.id === data.id ? data : c)));
      await awardXp(XP_REWARDS.ACCEPT_CONSTELLATION, { reason: 'Constellation formed' });
    }
  };

  const handleDeclineConnection = async (connectionId) => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('connections')
      .update({ status: 'declined' })
      .eq('id', connectionId)
      .select()
      .single();

    if (error) throw error;
    if (data) {
      setConnections((prev) => prev.map((c) => (c.id === data.id ? data : c)));
      showToast('Signal dismissed.');
    }
  };

  const handleReportStar = async ({ star, reason }) => {
    if (!supabase || !currentUserId || !star) return;
    const { error } = await supabase.from('reports').insert({
      reporter_id: currentUserId,
      reported_user_id: star.user_id,
      star_id: star.id,
      reason,
      status: 'open',
    });
    if (error) throw error;
    if (isAdmin) setOpenReportsCount((prev) => prev + 1);
    showToast('Report submitted for review.');
  };

  const handleBlockReport = async ({ connectionId, reportedUserId }) => {
    if (!supabase || !currentUserId) return;
    await supabase
      .from('connections')
      .update({ status: 'blocked' })
      .eq('id', connectionId);

    await supabase.from('reports').insert({
      reporter_id: currentUserId,
      reported_user_id: reportedUserId,
      connection_id: connectionId,
      reason: 'User triggered Block / Report from chat header',
      status: 'open',
    });

    setConnections((prev) =>
      prev.map((c) => (c.id === connectionId ? { ...c, status: 'blocked' } : c))
    );
    if (isAdmin) setOpenReportsCount((prev) => prev + 1);
    showToast('Blocked and report logged.');
  };

  const handleFocusUserStar = (userId) => {
    const target = [...activeStars].reverse().find((s) => s.user_id === userId);
    if (!target) {
      showToast('Their stars have faded for now.');
      return;
    }
    setFocusRequest({ x_pos: target.x_pos, y_pos: target.y_pos, zoom: 1.25, ts: Date.now() });
    setSelectedStar(target);
    setSelectedAnchor(null);
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSelectedStar(null);
    setDropModalCoords(null);
    setChatDrawerOpen(false);
    showToast('Signed out.');
  };

  const myStarColor = profile?.star_color || DEFAULT_STAR_COLOR;
  const myColorMeta = getStarColorMeta(myStarColor);

  // Clean minimalist suspended state when is_banned === true
  if (authReady && currentUserId && isBanned) {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#090a0f] p-6">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(244, 63, 94, 0.08), rgba(9, 10, 15, 0) 58%)',
          }}
        />
        <div className="glass-panel animate-gentle-in relative z-10 w-full max-w-sm rounded-2xl p-7 text-center">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-rose-400/20 bg-rose-500/10">
            <Ban className="h-5 w-5 text-rose-200/90" />
          </div>
          <h1 className="font-serif text-2xl font-normal tracking-wide text-slate-100">
            Your account has been suspended
          </h1>
          <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
            Posting stars, sending sparks, and messaging are disabled for @{profile?.username || 'your account'}.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-6 inline-flex items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.12] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#090a0f]">
      {/* Interactive Full-Screen Night Sky */}
      <SkyMap
        stars={activeStars}
        connections={connections}
        profilesById={profilesById}
        currentUserId={currentUserId}
        currentUserColor={myStarColor}
        selectedStarId={selectedStar?.id || null}
        highlightedStar={highlightedStar}
        pendingDropCoords={dropModalCoords}
        focusRequest={focusRequest}
        onStarClick={(star, screenPos) => {
          setDropModalCoords(null);
          setSelectedStar(star);
          setSelectedAnchor(screenPos);
          ensureProfilesLoaded([star.user_id]);
        }}
        onEmptyClick={(coords) => {
          if (selectedStar) {
            setSelectedStar(null);
            return;
          }
          openDropAt(coords);
        }}
        onViewportCenterChange={(center) => {
          viewportCenterRef.current = center;
        }}
      />

      {/* Minimal Top HUD */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4">
        <div className="pointer-events-auto glass-pill flex items-center gap-2.5 rounded-full px-3.5 py-2">
          <Sparkles className="h-3.5 w-3.5 text-indigo-200" />
          <span className="font-serif text-base leading-none tracking-wide text-slate-100">
            Starlight Map
          </span>
          <span className="hidden h-3 w-px bg-white/10 sm:block" />
          <span className="hidden text-[11px] tabular-nums text-slate-400 sm:inline">
            {activeStars.length} {activeStars.length === 1 ? 'star' : 'stars'}
          </span>
        </div>

        <nav className="pointer-events-auto flex items-center gap-2">
          {authReady && currentUserId ? (
            <>
              <div className="glass-pill hidden items-center rounded-full px-3 py-2 text-[11px] text-slate-300/90 md:flex">
                {isAdmin ? (
                  <span className="font-medium text-indigo-200">Unlimited (Admin)</span>
                ) : (
                  <>
                    <span>Stars left today:</span>
                    <span className="ml-1.5 font-medium tabular-nums text-slate-100">
                      {starsRemaining}/{DAILY_STAR_LIMIT}
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={handleLocateMyStar}
                title={
                  myActiveStars.length > 1
                    ? 'Cycle through your active stars'
                    : myActiveStars.length === 1
                    ? 'Focus on your star'
                    : 'No active stars yet — click to drop one'
                }
                className="glass-pill flex h-8.5 items-center gap-1.5 rounded-full px-3 text-xs text-slate-200 transition hover:bg-white/8 cursor-pointer"
              >
                <LocateFixed className="h-3.5 w-3.5" style={{ color: myStarColor }} />
                <span className="hidden sm:inline">My Star</span>
                {myActiveStars.length > 1 && (
                  <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-slate-200/90">
                    {myActiveStars.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleDropButtonClick}
                className="flex items-center gap-1.5 rounded-full bg-slate-100 px-3.5 py-2 text-xs font-medium text-[#090a0f] shadow-lg shadow-black/30 transition hover:bg-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Drop a Star</span>
                <span className="sm:hidden">
                  {isAdmin ? '∞' : `${starsRemaining}/${DAILY_STAR_LIMIT}`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (chatDrawerOpen && drawerMode === 'notifications') {
                    setChatDrawerOpen(false);
                  } else {
                    setDrawerMode('notifications');
                    setActiveConnectionId(null);
                    setChatDrawerOpen(true);
                    setSelectedStar(null);
                  }
                }}
                aria-label="Notifications"
                className="glass-pill relative flex h-8.5 items-center gap-1.5 rounded-full px-3 text-xs text-slate-200 transition hover:bg-white/8 cursor-pointer"
              >
                <Star className="h-3.5 w-3.5 text-amber-200" />
                <span className="hidden sm:inline">Notifications</span>
                {pendingIncomingCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-300 px-1 text-[9px] font-bold text-[#090a0f]">
                    {pendingIncomingCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (chatDrawerOpen && drawerMode === 'chats') {
                    setChatDrawerOpen(false);
                  } else {
                    setDrawerMode('chats');
                    setChatDrawerOpen(true);
                    setSelectedStar(null);
                  }
                }}
                aria-label="Chats"
                className="glass-pill relative flex h-8.5 items-center gap-1.5 rounded-full px-3 text-xs text-slate-200 transition hover:bg-white/8 cursor-pointer"
              >
                <MessageCircle className="h-3.5 w-3.5 text-indigo-200" />
                <span className="hidden sm:inline">Chats</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setViewedProfileUserId(currentUserId);
                  setSelectedStar(null);
                  setChatDrawerOpen(false);
                }}
                aria-label="My profile"
                className="glass-pill relative flex h-8.5 items-center gap-1.5 rounded-full px-3 text-xs text-slate-200 transition hover:bg-white/8 cursor-pointer"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: profile?.star_color || DEFAULT_STAR_COLOR,
                    boxShadow: `0 0 8px ${profile?.star_color || DEFAULT_STAR_COLOR}`,
                  }}
                />
                <span className="hidden sm:inline">Profile</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setAdminModalOpen(true);
                    setSelectedStar(null);
                    setChatDrawerOpen(false);
                  }}
                  aria-label="Admin moderation panel"
                  className="glass-pill relative flex h-8.5 items-center gap-1.5 rounded-full px-3 text-xs text-indigo-100 transition hover:bg-white/8 cursor-pointer"
                >
                  <Shield className="h-3.5 w-3.5 text-indigo-200" />
                  <span className="hidden sm:inline">Admin</span>
                  {openReportsCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-amber-200 shadow-[0_0_8px_rgba(253,230,138,0.85)]" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                title={profile ? `@${profile.username}` : 'Profile'}
                aria-label="Edit profile"
                className="glass-pill flex h-8.5 w-8.5 items-center justify-center rounded-full transition hover:bg-white/8 cursor-pointer"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: myStarColor,
                    boxShadow: `0 0 10px 2px ${myColorMeta.glow}`,
                  }}
                />
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="glass-pill flex h-8.5 w-8.5 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/8 hover:text-slate-100 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setAuthModal({ open: true, mode: 'login' })}
                className="glass-pill rounded-full px-3.5 py-2 text-xs text-slate-200 transition hover:bg-white/8 cursor-pointer"
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => setAuthModal({ open: true, mode: 'signup' })}
                className="rounded-full bg-slate-100 px-3.5 py-2 text-xs font-medium text-[#090a0f] transition hover:bg-white cursor-pointer"
              >
                Join Sky
              </button>
            </>
          )}
        </nav>
      </header>

      {/* Whisper-quiet bottom hint */}
      {!selectedStar && !dropModalCoords && !chatDrawerOpen && !schemaNotice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-10 hidden justify-center lg:flex">
          <p className="rounded-full border border-white/[0.06] bg-[#090a0f]/45 px-3.5 py-1.5 text-[11px] tracking-wide text-slate-400/80 backdrop-blur-md">
            Drag to drift · Scroll to zoom · Click the sky to drop a star
          </p>
        </div>
      )}

      {/* Subtle corner sponsor placeholder */}
      <SponsorBadge hideOnMobile={Boolean(selectedStar || chatDrawerOpen)} />

      {/* Database setup notice (shown only if Supabase env is missing or tables not yet created) */}
      {schemaNotice && (
        <div className="fixed inset-x-4 bottom-20 z-30 mx-auto max-w-md sm:bottom-6">
          <div className="glass-panel flex items-start gap-2.5 rounded-xl border border-amber-200/20 px-3.5 py-2.5 text-xs text-amber-100/90">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-200" />
            <span className="flex-1 leading-relaxed">{schemaNotice}</span>
            <button
              type="button"
              onClick={() => setSchemaNotice('')}
              aria-label="Dismiss notice"
              className="rounded-full p-0.5 text-amber-200/70 hover:text-amber-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle toast feedback */}
      {toast && (
        <div className="pointer-events-none fixed top-18 left-1/2 z-50 -translate-x-1/2">
          <div className="glass-pill animate-gentle-in rounded-full px-4 py-1.5 text-xs text-slate-100">
            {toast.message}
          </div>
        </div>
      )}

      {/* Selected star popover */}
      <StarPopover
        star={selectedStar}
        anchor={selectedAnchor}
        authorProfile={selectedStar ? profilesById[selectedStar.user_id] : null}
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        spotlightDurationHours={spotlightDurationHours}
        spotlightsRemaining={spotlightsRemaining}
        canSpotlight={canSpotlight}
        connection={selectedConnection}
        onClose={() => setSelectedStar(null)}
        onSendSpark={handleSendSpark}
        onAcceptConnection={handleAcceptConnection}
        onDeclineConnection={handleDeclineConnection}
        onOpenChat={(conn) => {
          setSelectedStar(null);
          setDrawerMode('chats');
          setActiveConnectionId(conn.id);
          setChatDrawerOpen(true);
        }}
        onDeleteStar={handleDeleteStar}
        onSpotlightStar={handleSpotlightStar}
        onAdminDeleteStar={(starId) => handleDeleteStar(starId, { byAdmin: true })}
        onDirectReplyAdmin={handleDirectReplyAdmin}
        onReportStar={handleReportStar}
        onOpenUserProfile={(uid) => setViewedProfileUserId(uid)}
        onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
      />

      {/* Notifications & Chats drawer + 1-on-1 Realtime Chat */}
      <ChatDrawer
        isOpen={chatDrawerOpen}
        mode={drawerMode}
        currentUserId={currentUserId}
        connections={connections}
        profilesById={profilesById}
        activeConnectionId={activeConnectionId}
        onSelectConnection={setActiveConnectionId}
        onClose={() => setChatDrawerOpen(false)}
        onAcceptConnection={handleAcceptConnection}
        onDeclineConnection={handleDeclineConnection}
        onBlockReport={handleBlockReport}
        onFocusUserStar={handleFocusUserStar}
        onOpenUserProfile={(uid) => setViewedProfileUserId(uid)}
        onMessageSent={() => awardXp(XP_REWARDS.SEND_MESSAGE, { silent: true })}
      />

      {/* Admin moderation panel (strictly hidden from non-admins) */}
      {isAdmin && (
        <AdminModal
          isOpen={adminModalOpen}
          isAdmin={isAdmin}
          currentUserId={currentUserId}
          onClose={() => setAdminModalOpen(false)}
          onStarDeleted={(starId) => {
            setStars((prev) => prev.filter((s) => s.id !== starId));
            setSelectedStar((prev) => (prev?.id === starId ? null : prev));
            showToast('Star removed by moderator.');
          }}
          onUserBanChanged={(userId, banned, username) => {
            setProfilesById((prev) =>
              prev[userId] ? { ...prev, [userId]: { ...prev[userId], is_banned: banned } } : prev
            );
            const label = username ? `@${username}` : 'User';
            showToast(banned ? `${label} suspended.` : `${label} has been unbanned.`);
          }}
          onProfileUpdated={(updated) => {
            if (!updated?.id) return;
            setProfilesById((prev) => ({
              ...prev,
              [updated.id]: { ...(prev[updated.id] || {}), ...updated },
            }));
            if (updated.id === currentUserId) {
              setProfile((prev) => {
                const next = { ...(prev || {}), ...updated };
                profileRef.current = next;
                return next;
              });
            }
          }}
          onOpenReportsCountChange={setOpenReportsCount}
          onToast={showToast}
        />
      )}

      {/* Drop a Star Modal */}
      <DropStarModal
        isOpen={Boolean(dropModalCoords)}
        coords={dropModalCoords}
        starColor={myStarColor}
        starsRemaining={starsRemaining}
        starDurationHours={starDurationHours}
        isAdmin={isAdmin}
        nextStarText={nextStarText}
        onClose={() => setDropModalCoords(null)}
        onSubmit={handleCreateStar}
      />

      {/* Auth Modal */}
      <AuthModal
        isOpen={authModal.open}
        initialMode={authModal.mode}
        onClose={() => setAuthModal((prev) => ({ ...prev, open: false }))}
        onSuccess={(newSession) => {
          setSession(newSession);
        }}
      />

      {/* First-time or Edit Profile Modal */}
      <ProfileModal
        isOpen={needsProfileSetup || profileModalOpen}
        userId={currentUserId}
        existingProfile={profile}
        isFirstTime={needsProfileSetup}
        onClose={() => setProfileModalOpen(false)}
        onViewPublicProfile={(uid) => setViewedProfileUserId(uid)}
        onSaved={(saved) => {
          setProfile(saved);
          setProfilesById((prev) => ({ ...prev, [saved.id]: saved }));
          showToast(needsProfileSetup ? 'Welcome under the stars.' : 'Profile updated.');
        }}
      />

      {/* Public User Profile Panel */}
      <UserProfileModal
        isOpen={Boolean(viewedProfileUserId)}
        userId={viewedProfileUserId}
        currentUserId={currentUserId}
        activeStars={activeStars}
        onClose={() => setViewedProfileUserId(null)}
        onFocusStar={(star) => {
          setChatDrawerOpen(false);
          setFocusRequest({
            x_pos: Number(star.x_pos),
            y_pos: Number(star.y_pos),
            zoom: 1.25,
            ts: Date.now(),
          });
          setHighlightedStar({
            id: star.id,
            startedAt: Date.now(),
            durationMs: 2800,
          });
          setSelectedStar(star);
          setSelectedAnchor(null);
        }}
        onProfileSaved={(saved) => {
          if (!saved?.id) return;
          setProfilesById((prev) => ({
            ...prev,
            [saved.id]: { ...(prev[saved.id] || {}), ...saved },
          }));
          if (saved.id === currentUserId) {
            setProfile((prev) => {
              const next = { ...(prev || {}), ...saved };
              profileRef.current = next;
              return next;
            });
          }
          showToast('Public profile updated.');
        }}
      />
    </div>
  );
}
