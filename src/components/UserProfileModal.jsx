import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Sparkles,
  Compass,
  Telescope,
  Orbit,
  Star,
  Link2,
  Sun,
  Shield,
  Loader2,
  Clock,
  Lock,
  Check,
  Pencil,
  AlertCircle,
  Camera,
  Trash2,
  ZoomIn,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  BADGES,
  DEFAULT_STAR_COLOR,
  MAX_BIO_LENGTH,
  MAX_SHOWCASE_BADGES,
  computeLevel,
  formatJoinDate,
  formatTimeLeft,
  getEffectiveStarStyle,
  getRankForLevel,
  getStarColorMeta,
  getUnlockedBadges,
  hexToRgba,
  isStarFeatured,
} from '../lib/constants';
import StarPreviewGlyph from './StarPreviewGlyph';

const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB giriş limiti (kırpıldıktan sonra ~100 KB olarak yüklenir)
const CROP_VIEW_SIZE = 240; // Kırpma penceresindeki yuvarlak alanın piksel boyutu
const OUTPUT_SIZE = 512; // Supabase'e kaydedilecek net avatar çözünürlüğü

function BadgeIcon({ name, className, style }) {
  switch (name) {
    case 'compass':
      return <Compass className={className} style={style} />;
    case 'telescope':
      return <Telescope className={className} style={style} />;
    case 'orbit':
      return <Orbit className={className} style={style} />;
    case 'star':
      return <Star className={className} style={style} />;
    case 'link':
      return <Link2 className={className} style={style} />;
    case 'sun':
      return <Sun className={className} style={style} />;
    case 'shield':
      return <Shield className={className} style={style} />;
    default:
      return <Sparkles className={className} style={style} />;
  }
}

export default function UserProfileModal({
  isOpen,
  userId,
  currentUserId = null,
  activeStars = [],
  onClose,
  onFocusStar,
  onProfileSaved,
}) {
  const [profile, setProfile] = useState(null);
  const [stats, setStats] = useState({
    active_stars: 0,
    total_stars: 0,
    constellations: 0,
    has_featured: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [editing, setEditing] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [showcaseDraft, setShowcaseDraft] = useState([]);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Kırpma (Crop) state'leri
  const [cropSrc, setCropSrc] = useState(null);
  const [cropNaturalSize, setCropNaturalSize] = useState({ w: 1, h: 1 });
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const cropImgRef = useRef(null);

  const fileInputRef = useRef(null);
  const isOwn = Boolean(currentUserId && userId && currentUserId === userId);

  const userActiveStars = useMemo(() => {
    if (!userId) return [];
    const nowMs = Date.now();
    return activeStars
      .filter((s) => s.user_id === userId && new Date(s.expires_at).getTime() > nowMs)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [activeStars, userId]);

  const loadUserProfile = useCallback(async () => {
    if (!supabase || !userId) return;
    setLoading(true);
    setError('');
    try {
      let { data: prof, error: profErr } = await supabase
        .from('profiles')
        .select('id, username, star_color, star_style, mood_tag, bio, showcase_badges, avatar_url, is_admin, xp, level, created_at')
        .eq('id', userId)
        .maybeSingle();

      if (profErr && /avatar_url|bio|showcase_badges|star_style/i.test(String(profErr.message || ''))) {
        const retry = await supabase
          .from('profiles')
          .select('id, username, star_color, mood_tag, is_admin, xp, level, created_at')
          .eq('id', userId)
          .maybeSingle();
        prof = retry.data;
        profErr = retry.error;
      }
      if (profErr) throw profErr;

      setProfile(prof);
      setBioDraft(prof?.bio || '');
      setShowcaseDraft(Array.isArray(prof?.showcase_badges) ? prof.showcase_badges.slice(0, MAX_SHOWCASE_BADGES) : []);

      const { data: rpcStats, error: rpcErr } = await supabase.rpc('get_public_user_stats', {
        target_user_id: userId,
      });

      if (!rpcErr && rpcStats) {
        setStats({
          active_stars: Number(rpcStats.active_stars) || 0,
          total_stars: Number(rpcStats.total_stars) || 0,
          constellations: Number(rpcStats.constellations) || 0,
          has_featured: Boolean(rpcStats.has_featured),
        });
      } else {
        const nowIso = new Date().toISOString();
        const [activeRes, totalRes] = await Promise.all([
          supabase
            .from('stars')
            .select('id, featured_until')
            .eq('user_id', userId)
            .gt('expires_at', nowIso),
          supabase
            .from('stars')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId),
        ]);
        const activeRows = activeRes.data || [];
        const hasFeatured = activeRows.some((s) => isStarFeatured(s));
        setStats({
          active_stars: activeRows.length,
          total_stars: typeof totalRes.count === 'number' ? totalRes.count : activeRows.length,
          constellations: 0,
          has_featured: hasFeatured,
        });
      }
    } catch (err) {
      setError(err?.message || 'Could not load profile.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (isOpen && userId) {
      setEditing(false);
      setCropSrc(null);
      loadUserProfile();
    }
  }, [isOpen, userId, loadUserProfile]);

  const unlockedBadges = useMemo(() => getUnlockedBadges(profile, stats), [profile, stats]);
  const unlockedIdSet = useMemo(() => new Set(unlockedBadges.map((b) => b.id)), [unlockedBadges]);

  const showcasedBadges = useMemo(() => {
    const chosenIds = Array.isArray(profile?.showcase_badges) ? profile.showcase_badges : [];
    const valid = chosenIds
      .map((id) => unlockedBadges.find((b) => b.id === id))
      .filter(Boolean)
      .slice(0, MAX_SHOWCASE_BADGES);
    if (valid.length === 0 && !editing) {
      return unlockedBadges.slice(0, MAX_SHOWCASE_BADGES);
    }
    return valid;
  }, [profile?.showcase_badges, unlockedBadges, editing]);

  // Sürükleme sınırlarını hesapla (fotoğraf dairenin dışına boşluk bırakmasın)
  const clampOffset = useCallback(
    (x, y, zoom, natW, natH) => {
      const baseScale = Math.max(CROP_VIEW_SIZE / natW, CROP_VIEW_SIZE / natH);
      const dispW = natW * baseScale * zoom;
      const dispH = natH * baseScale * zoom;
      const maxX = Math.max(0, (dispW - CROP_VIEW_SIZE) / 2);
      const maxY = Math.max(0, (dispH - CROP_VIEW_SIZE) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, x)),
        y: Math.max(-maxY, Math.min(maxY, y)),
      };
    },
    []
  );

  const handleCloseCrop = useCallback(() => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
    setCropZoom(1);
    setCropOffset({ x: 0, y: 0 });
  }, [cropSrc]);

  if (!isOpen || !userId) return null;

  const colorHex = profile?.star_color || DEFAULT_STAR_COLOR;
  const colorMeta = getStarColorMeta(colorHex);
  const xp = Number(profile?.xp) || 0;
  const level = Number(profile?.level) || computeLevel(xp);
  const rank = getRankForLevel(level);
  const styleId = getEffectiveStarStyle(profile?.star_style, level);
  const joinLabel = formatJoinDate(profile?.created_at);

  // 1) Fotoğraf seçildiğinde doğrudan yüklemek yerine kırpma penceresini aç
  const handleAvatarSelected = (e) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file || !isOwn) return;

    if (!file.type.startsWith('image/')) {
      setError('Lütfen bir resim dosyası seçin (JPG, PNG, WebP veya GIF).');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError('Resim boyutu 10 MB sınırından küçük olmalıdır.');
      return;
    }

    setError('');
    const objectUrl = URL.createObjectURL(file);
    setCropSrc(objectUrl);
    setCropZoom(1);
    setCropOffset({ x: 0, y: 0 });
  };

  // Kırpma resmi yüklendiğinde gerçek boyutlarını al
  const handleCropImageLoad = (e) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    if (naturalWidth && naturalHeight) {
      setCropNaturalSize({ w: naturalWidth, h: naturalHeight });
      setCropOffset({ x: 0, y: 0 });
    }
  };

  // Fare / dokunmatik sürükleme
  const handleCropPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: cropOffset.x,
      originY: cropOffset.y,
    };
  };

  const handleCropPointerMove = (e) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setCropOffset(
      clampOffset(
        dragRef.current.originX + dx,
        dragRef.current.originY + dy,
        cropZoom,
        cropNaturalSize.w,
        cropNaturalSize.h
      )
    );
  };

  const handleCropPointerUp = () => {
    dragRef.current.active = false;
  };

  const handleZoomChange = (e) => {
    const nextZoom = Number(e.target.value);
    setCropZoom(nextZoom);
    setCropOffset((prev) =>
      clampOffset(prev.x, prev.y, nextZoom, cropNaturalSize.w, cropNaturalSize.h)
    );
  };

  // 2) Kırpılmış alanı Canvas ile 512x512 WebP/JPEG'e çevirip Supabase'e yükle
  const handleConfirmCropUpload = async () => {
    if (!supabase || !isOwn || !cropImgRef.current) return;
    setUploadingAvatar(true);
    setError('');
    try {
      const img = cropImgRef.current;
      const natW = cropNaturalSize.w;
      const natH = cropNaturalSize.h;
      const baseScale = Math.max(CROP_VIEW_SIZE / natW, CROP_VIEW_SIZE / natH);
      const dispScale = baseScale * cropZoom;

      const srcSize = CROP_VIEW_SIZE / dispScale;
      const srcCenterX = natW / 2 - cropOffset.x / dispScale;
      const srcCenterY = natH / 2 - cropOffset.y / dispScale;
      const sx = Math.max(0, Math.min(natW - srcSize, srcCenterX - srcSize / 2));
      const sy = Math.max(0, Math.min(natH - srcSize, srcCenterY - srcSize / 2));

      const canvas = document.createElement('canvas');
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

      const blob = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', 0.88)
      );
      if (!blob) throw new Error('Resim işlenemedi.');

      const filePath = `${userId}/avatar-${Date.now()}.webp`;

      const { error: uploadErr } = await supabase.storage
        .from('avatars')
        .upload(filePath, blob, {
          contentType: 'image/webp',
          cacheControl: '3600',
          upsert: true,
        });

      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(filePath);
      const publicUrl = urlData?.publicUrl;
      if (!publicUrl) throw new Error('Could not get public URL for avatar.');

      const { data: updated, error: updErr } = await supabase
        .from('profiles')
        .update({ avatar_url: publicUrl })
        .eq('id', userId)
        .select()
        .single();

      if (updErr) {
        if (/avatar_url/i.test(String(updErr.message || ''))) {
          throw new Error('Önce Supabase SQL Editor üzerinden avatar_url sütununu eklemelisiniz.');
        }
        throw updErr;
      }

      if (updated) {
        setProfile(updated);
        onProfileSaved?.(updated);
      }
      handleCloseCrop();
    } catch (err) {
      setError(err?.message || 'Profil fotoğrafı yüklenemedi.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!supabase || !isOwn || !profile?.avatar_url) return;
    setUploadingAvatar(true);
    setError('');
    try {
      const { data: updated, error: updErr } = await supabase
        .from('profiles')
        .update({ avatar_url: null })
        .eq('id', userId)
        .select()
        .single();

      if (updErr) throw updErr;
      if (updated) {
        setProfile(updated);
        onProfileSaved?.(updated);
      }
    } catch (err) {
      setError(err?.message || 'Could not remove avatar.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const toggleBadgeSelection = (badgeId) => {
    if (!unlockedIdSet.has(badgeId)) return;
    setShowcaseDraft((prev) => {
      if (prev.includes(badgeId)) return prev.filter((id) => id !== badgeId);
      if (prev.length >= MAX_SHOWCASE_BADGES) {
        return [...prev.slice(1), badgeId];
      }
      return [...prev, badgeId];
    });
  };

  const handleSavePublicProfile = async (e) => {
    e.preventDefault();
    if (!supabase || !isOwn) return;
    setSaving(true);
    setError('');
    try {
      const cleanBio = bioDraft.trim().slice(0, MAX_BIO_LENGTH) || null;
      const cleanShowcase = showcaseDraft
        .filter((id) => unlockedIdSet.has(id))
        .slice(0, MAX_SHOWCASE_BADGES);

      const { data, error: updErr } = await supabase
        .from('profiles')
        .update({
          bio: cleanBio,
          showcase_badges: cleanShowcase,
        })
        .eq('id', userId)
        .select()
        .single();

      if (updErr) {
        if (/bio|showcase_badges/i.test(String(updErr.message || ''))) {
          throw new Error('Re-run supabase/schema.sql in SQL Editor to save bio & showcase badges.');
        }
        throw updErr;
      }

      if (data) {
        setProfile(data);
        onProfileSaved?.(data);
      }
      setEditing(false);
    } catch (err) {
      setError(err?.message || 'Could not save public profile.');
    } finally {
      setSaving(false);
    }
  };

  const cropBaseScale = Math.max(
    CROP_VIEW_SIZE / cropNaturalSize.w,
    CROP_VIEW_SIZE / cropNaturalSize.h
  );
  const cropDisplayW = cropNaturalSize.w * cropBaseScale * cropZoom;
  const cropDisplayH = cropNaturalSize.h * cropBaseScale * cropZoom;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (cropSrc) handleCloseCrop();
          else onClose?.();
        }
      }}
    >
      <div className="glass-panel sky-scroll animate-gentle-in relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-6">
        <button
          type="button"
          onClick={() => {
            if (cropSrc) handleCloseCrop();
            else onClose?.();
          }}
          aria-label="Close"
          className="absolute top-4 right-4 rounded-full p-1.5 text-slate-400 transition hover:bg-white/6 hover:text-slate-100 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        {/* KIRPMA (CROP) EKRANI */}
        {cropSrc ? (
          <div className="space-y-4">
            <div className="pr-7">
              <h2 className="text-base font-medium text-slate-100">Profil Fotoğrafını Ayarla</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Fotoğrafı sürükleyerek hizala ve aşağıdaki çubukla yakınlaştır.
              </p>
            </div>

            <div className="flex justify-center py-2">
              <div
                onPointerDown={handleCropPointerDown}
                onPointerMove={handleCropPointerMove}
                onPointerUp={handleCropPointerUp}
                onPointerCancel={handleCropPointerUp}
                className="relative touch-none overflow-hidden rounded-full border-2 bg-[#07080d] cursor-grab active:cursor-grabbing select-none"
                style={{
                  width: CROP_VIEW_SIZE,
                  height: CROP_VIEW_SIZE,
                  borderColor: colorHex,
                  boxShadow: `0 0 28px ${hexToRgba(colorHex, 0.28)}`,
                }}
              >
                <img
                  ref={cropImgRef}
                  src={cropSrc}
                  alt="Avatar preview"
                  draggable={false}
                  onLoad={handleCropImageLoad}
                  className="pointer-events-none absolute top-1/2 left-1/2 max-w-none select-none"
                  style={{
                    width: cropDisplayW,
                    height: cropDisplayH,
                    transform: `translate(calc(-50% + ${cropOffset.x}px), calc(-50% + ${cropOffset.y}px))`,
                  }}
                />
              </div>
            </div>

            <div className="flex items-center gap-3 px-2">
              <ZoomIn className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                type="range"
                min="1"
                max="3"
                step="0.02"
                value={cropZoom}
                onChange={handleZoomChange}
                className="h-1.5 w-full accent-indigo-300 cursor-pointer"
              />
              <span className="w-9 text-right text-[11px] tabular-nums text-slate-400">
                {Math.round(cropZoom * 100)}%
              </span>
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
                disabled={uploadingAvatar}
                onClick={handleCloseCrop}
                className="rounded-lg px-3 py-1.5 text-xs text-slate-400 transition hover:text-slate-200 cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={handleConfirmCropUpload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-1.5 text-xs font-medium text-[#090a0f] transition hover:bg-white disabled:opacity-50 cursor-pointer"
              >
                {uploadingAvatar && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Kaydet ve Yükle</span>
              </button>
            </div>
          </div>
        ) : loading && !profile ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
          </div>
        ) : !profile ? (
          <div className="py-12 text-center">
            <p className="text-sm text-slate-300">Profile could not be found.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Header */}
            <div className="flex items-start gap-4 pr-7">
              <div className="relative shrink-0">
                {profile.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt={`@${profile.username}`}
                    className="h-16 w-16 rounded-full border-2 object-cover"
                    style={{
                      borderColor: colorHex,
                      boxShadow: `0 0 18px ${hexToRgba(colorHex, 0.35)}`,
                    }}
                  />
                ) : (
                  <StarPreviewGlyph
                    color={colorHex}
                    glow={colorMeta.glow}
                    styleId={styleId}
                    size="xl"
                  />
                )}

                {isOwn && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarSelected}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => fileInputRef.current?.click()}
                      title="Profil fotoğrafını değiştir"
                      aria-label="Change avatar"
                      className="absolute -right-1 -bottom-1 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-[#0d1018] text-slate-200 shadow-lg transition hover:bg-white/15 disabled:opacity-50 cursor-pointer"
                    >
                      {uploadingAvatar ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Camera className="h-3 w-3" />
                      )}
                    </button>
                  </>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="truncate text-lg font-medium text-slate-100">
                    @{profile.username}
                  </h2>
                  {profile.is_admin && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-indigo-300/25 bg-indigo-300/12 px-1.5 py-0.5 text-[9.5px] font-medium tracking-wide text-indigo-100 uppercase">
                      <Shield className="h-2.5 w-2.5" />
                      Admin
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-medium tabular-nums"
                    style={{ color: rank.badgeColor }}
                  >
                    Lv. {level} · {rank.title}
                  </span>
                  {joinLabel && <span className="text-slate-500">{joinLabel}</span>}
                </div>

                {profile.mood_tag && (
                  <p className="mt-1.5 text-[11.5px] text-slate-400">{profile.mood_tag}</p>
                )}

                {!editing && showcasedBadges.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {showcasedBadges.map((badge) => (
                      <span
                        key={badge.id}
                        title={badge.requirement}
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          borderColor: hexToRgba(badge.color, 0.3),
                          backgroundColor: hexToRgba(badge.color, 0.1),
                          color: badge.color,
                        }}
                      >
                        <BadgeIcon name={badge.icon} className="h-2.5 w-2.5" />
                        <span>{badge.label}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Bio + Own Profile Quick Edit */}
            {editing && isOwn ? (
              <form
                onSubmit={handleSavePublicProfile}
                className="space-y-3 rounded-xl border border-white/8 bg-[#07080d]/65 p-3.5"
              >
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="public-bio-input"
                      className="text-[10.5px] font-medium tracking-wide text-slate-300/80"
                    >
                      Bio
                    </label>
                    <span className="text-[10px] tabular-nums text-slate-500">
                      {bioDraft.length}/{MAX_BIO_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="public-bio-input"
                    rows={2}
                    maxLength={MAX_BIO_LENGTH}
                    value={bioDraft}
                    onChange={(e) => setBioDraft(e.target.value)}
                    placeholder="A short line about what keeps you looking up..."
                    className="glass-input w-full resize-none rounded-xl px-3 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <p className="mb-1.5 text-[10.5px] text-slate-400">
                    Showcase badges ({showcaseDraft.length}/{MAX_SHOWCASE_BADGES} selected)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {unlockedBadges.length === 0 ? (
                      <span className="text-[11px] text-slate-500">
                        Unlock badges by dropping stars and forming constellations.
                      </span>
                    ) : (
                      unlockedBadges.map((badge) => {
                        const picked = showcaseDraft.includes(badge.id);
                        return (
                          <button
                            key={badge.id}
                            type="button"
                            onClick={() => toggleBadgeSelection(badge.id)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition cursor-pointer ${
                              picked
                                ? 'border-white/35 bg-white/[0.12] text-white'
                                : 'border-white/10 bg-white/[0.025] text-slate-400 hover:bg-white/[0.06]'
                            }`}
                          >
                            {picked ? (
                              <Check className="h-2.5 w-2.5" style={{ color: badge.color }} />
                            ) : (
                              <BadgeIcon
                                name={badge.icon}
                                className="h-2.5 w-2.5"
                                style={{ color: badge.color }}
                              />
                            )}
                            <span>{badge.label}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div>
                    {profile.avatar_url && (
                      <button
                        type="button"
                        disabled={uploadingAvatar}
                        onClick={handleRemoveAvatar}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] text-rose-300/90 transition hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Remove photo</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setBioDraft(profile.bio || '');
                        setShowcaseDraft(Array.isArray(profile.showcase_badges) ? profile.showcase_badges : []);
                      }}
                      className="rounded-lg px-2.5 py-1.5 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-[11px] font-medium text-[#090a0f] transition hover:bg-white disabled:opacity-50 cursor-pointer"
                    >
                      {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="flex items-start justify-between gap-3 rounded-xl border border-white/6 bg-white/[0.02] px-3.5 py-2.5">
                <p className="text-xs leading-relaxed text-slate-300/90">
                  {profile.bio ? (
                    profile.bio
                  ) : (
                    <span className="italic text-slate-500">
                      {isOwn ? 'No bio yet. Add a quiet line about yourself.' : 'No bio added yet.'}
                    </span>
                  )}
                </p>
                {isOwn && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[10.5px] text-slate-300 transition hover:bg-white/[0.09] cursor-pointer"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    <span>Edit</span>
                  </button>
                )}
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                <span>{error}</span>
              </div>
            )}

            {/* Public Stats Strip */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: 'Active Stars', value: stats.active_stars },
                { label: 'Total Stars', value: stats.total_stars },
                { label: 'Constellations', value: stats.constellations },
                { label: 'Level / XP', value: `Lv.${level} · ${xp}` },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-white/6 bg-[#07080d]/60 px-2.5 py-2 text-center"
                >
                  <p className="text-[9px] font-medium tracking-[0.12em] text-slate-500 uppercase">
                    {item.label}
                  </p>
                  <p className="mt-1 text-xs font-medium tabular-nums text-slate-100">
                    {item.value}
                  </p>
                </div>
              ))}
            </div>

            {/* All Badges Grid */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                  Badges
                </h3>
                <span className="text-[10px] tabular-nums text-slate-500">
                  {unlockedBadges.length}/{BADGES.length} unlocked
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {BADGES.map((badge) => {
                  const unlocked = unlockedIdSet.has(badge.id);
                  return (
                    <div
                      key={badge.id}
                      title={`${badge.label} — ${badge.requirement}`}
                      className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-center transition ${
                        unlocked
                          ? 'border-white/10 bg-white/[0.03]'
                          : 'border-white/[0.04] bg-white/[0.01] opacity-40'
                      }`}
                    >
                      <div
                        className="flex h-6 w-6 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: unlocked
                            ? hexToRgba(badge.color, 0.14)
                            : 'rgba(255,255,255,0.04)',
                        }}
                      >
                        {unlocked ? (
                          <BadgeIcon
                            name={badge.icon}
                            className="h-3 w-3"
                            style={{ color: badge.color }}
                          />
                        ) : (
                          <Lock className="h-2.5 w-2.5 text-slate-500" />
                        )}
                      </div>
                      <span className="truncate text-[10px] font-medium text-slate-200">
                        {badge.label}
                      </span>
                      <span className="truncate text-[9px] text-slate-500">
                        {badge.requirement}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Active Stars Preview */}
            <section>
              <h3 className="mb-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                Active Stars
              </h3>
              {userActiveStars.length === 0 ? (
                <p className="rounded-xl border border-white/6 bg-white/[0.015] px-3 py-3 text-center text-xs text-slate-500">
                  No active stars shining right now.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {userActiveStars.map((star) => {
                    const featured = isStarFeatured(star);
                    return (
                      <button
                        key={star.id}
                        type="button"
                        onClick={() => {
                          onFocusStar?.(star);
                          onClose?.();
                        }}
                        className="flex w-full items-start justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5 text-left transition hover:border-white/18 hover:bg-white/[0.06] cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {featured && (
                              <Sparkles
                                className="h-2.5 w-2.5 shrink-0 animate-subtle-pulse"
                                style={{ color: colorHex }}
                              />
                            )}
                            {star.title && (
                              <span
                                className="truncate text-xs font-medium"
                                style={{ color: colorHex }}
                              >
                                {star.title}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-300/90">
                            {star.content}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-slate-500">
                          <Clock className="h-2.5 w-2.5" />
                          {formatTimeLeft(star.expires_at).replace(/^Fading in /, '')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
