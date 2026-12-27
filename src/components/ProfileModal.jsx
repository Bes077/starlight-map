import React, { useEffect, useState } from 'react';
import { X, Loader2, AlertCircle, Check, Lock, Palette, Eye } from 'lucide-react';
import {
  STAR_COLORS,
  STAR_STYLES,
  DEFAULT_STAR_COLOR,
  DEFAULT_STAR_STYLE,
  getLevelProgress,
  getRankForLevel,
  getEffectiveStarStyle,
  getStarColorMeta,
  normalizeHexColor,
} from '../lib/constants';
import { supabase } from '../lib/supabase';
import StarPreviewGlyph from './StarPreviewGlyph';

export default function ProfileModal({
  isOpen,
  userId,
  existingProfile = null,
  isFirstTime = false,
  onClose,
  onSaved,
  onViewPublicProfile,
}) {
  const [username, setUsername] = useState('');
  const [starColor, setStarColor] = useState(DEFAULT_STAR_COLOR);
  const [hexDraft, setHexDraft] = useState(DEFAULT_STAR_COLOR);
  const [starStyle, setStarStyle] = useState(DEFAULT_STAR_STYLE);
  const [moodTag, setMoodTag] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const userLevel = Number(existingProfile?.level) || getLevelProgress(existingProfile?.xp ?? 0).level;
  const rank = getRankForLevel(userLevel);
  const progress = getLevelProgress(existingProfile?.xp ?? 0);

  useEffect(() => {
    if (!isOpen) return;
    const lv = Number(existingProfile?.level) || getLevelProgress(existingProfile?.xp ?? 0).level;
    const initialColor = normalizeHexColor(existingProfile?.star_color) || DEFAULT_STAR_COLOR;
    setUsername(existingProfile?.username || '');
    setStarColor(initialColor);
    setHexDraft(initialColor);
    setStarStyle(getEffectiveStarStyle(existingProfile?.star_style, lv));
    setMoodTag(existingProfile?.mood_tag || '');
    setError('');
  }, [isOpen, existingProfile]);

  if (!isOpen) return null;

  const selectedColorMeta = getStarColorMeta(starColor);
  const activeStyleId = getEffectiveStarStyle(starStyle, userLevel);
  const isCustomColor = Boolean(selectedColorMeta.isCustom);

  const selectColor = (hex) => {
    const normalized = normalizeHexColor(hex);
    if (!normalized) return;
    setStarColor(normalized);
    setHexDraft(normalized);
  };

  const handleHexChange = (e) => {
    const raw = e.target.value;
    setHexDraft(raw);
    const valid = normalizeHexColor(raw);
    if (valid && (raw.trim().replace(/^#/, '').length === 6 || raw.trim().replace(/^#/, '').length === 3)) {
      setStarColor(valid);
    }
  };

  const handleHexBlur = () => {
    const valid = normalizeHexColor(hexDraft);
    if (valid) {
      setStarColor(valid);
      setHexDraft(valid);
    } else {
      setHexDraft(starColor);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanUsername = username.trim().replace(/^@/, '');
    if (cleanUsername.length < 2 || cleanUsername.length > 24) {
      setError('Username should be between 2 and 24 characters.');
      return;
    }
    if (!/^[a-zA-Z0-9_.-]+$/.test(cleanUsername)) {
      setError('Use only letters, numbers, underscores, dots, or hyphens.');
      return;
    }
    const finalColor = normalizeHexColor(starColor) || DEFAULT_STAR_COLOR;
    const cleanMood = moodTag.trim().slice(0, 32);

    if (!supabase || !userId) {
      setError('Please sign in first.');
      return;
    }

    setLoading(true);
    try {
      const baseFields = {
        username: cleanUsername,
        star_color: finalColor,
        star_style: activeStyleId,
        mood_tag: cleanMood || null,
      };

      let { data, error: upsertErr } = existingProfile
        ? await supabase
            .from('profiles')
            .update(baseFields)
            .eq('id', userId)
            .select()
            .single()
        : await supabase
            .from('profiles')
            .insert({ id: userId, ...baseFields })
            .select()
            .single();

      // Graceful fallback if star_style column has not been migrated yet
      if (upsertErr && /star_style/i.test(String(upsertErr.message || ''))) {
        const legacyFields = {
          username: cleanUsername,
          star_color: finalColor,
          mood_tag: cleanMood || null,
        };
        const retry = existingProfile
          ? await supabase.from('profiles').update(legacyFields).eq('id', userId).select().single()
          : await supabase.from('profiles').insert({ id: userId, ...legacyFields }).select().single();
        data = retry.data ? { ...retry.data, star_style: activeStyleId } : null;
        upsertErr = retry.error;
      }

      if (upsertErr) {
        if (upsertErr.code === '23505') {
          throw new Error('That username is already shining in the sky. Try another.');
        }
        if (/star_color_check/i.test(String(upsertErr.message || ''))) {
          throw new Error('Re-run supabase/schema.sql in SQL Editor to allow custom hex colors.');
        }
        throw upsertErr;
      }

      onSaved?.(data);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Could not save your profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (!isFirstTime && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="glass-panel sky-scroll animate-gentle-in relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl p-6 sm:p-7">
        {!isFirstTime && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute top-4 right-4 rounded-full p-1.5 text-slate-400 transition hover:bg-white/6 hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <div className="mb-4">
          <h2 className="font-serif text-2xl font-normal tracking-wide text-slate-100">
            {isFirstTime ? 'Choose your light' : 'Your star identity'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Pick any hue and unlock sharper star silhouettes as your light grows.
          </p>
        </div>

        {/* Live star preview & Rank / XP progress */}
        <div className="mb-5 rounded-xl border border-white/6 bg-[#07080d]/75 px-4 py-3">
          <div className="flex items-center gap-3.5">
            <StarPreviewGlyph
              color={starColor}
              glow={selectedColorMeta.glow}
              styleId={activeStyleId}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate text-sm font-medium text-slate-100">
                  {username.trim() ? `@${username.trim().replace(/^@/, '')}` : '@wanderer'}
                </p>
                <span
                  className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium tabular-nums"
                  style={{ color: rank.badgeColor }}
                >
                  Lv.{userLevel} · {rank.title}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-400">
                {moodTag.trim() ||
                  `${selectedColorMeta.label} · ${
                    STAR_STYLES.find((s) => s.id === activeStyleId)?.label || 'Classic'
                  }`}
              </p>
            </div>
          </div>

          {!isFirstTime && (
            <div className="mt-3 border-t border-white/6 pt-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10px] tracking-wide text-slate-400">
                <span>
                  <span className="font-medium" style={{ color: rank.badgeColor }}>
                    Lv. {progress.level} · {rank.title}
                  </span>{' '}
                  •{' '}
                  <span className="tabular-nums text-slate-300">
                    {progress.xp} / {progress.levelCeil} XP
                  </span>
                </span>
                <span className="tabular-nums text-slate-500">{Math.round(progress.pct)}%</span>
              </div>
              <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/8">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(progress.inLevelXp > 0 ? 4 : 0, progress.pct)}%`,
                    backgroundColor: starColor,
                    boxShadow: `0 0 8px ${selectedColorMeta.glow}`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="profile-username"
              className="mb-1.5 block text-[11px] font-medium tracking-wide text-slate-300/80"
            >
              Username
            </label>
            <input
              id="profile-username"
              type="text"
              required
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="quiet.comet"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
            />
          </div>

          {/* Preset colors + Full Custom Color Picker */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium tracking-wide text-slate-300/80">
                Star color
              </span>
              {isCustomColor && (
                <span className="text-[10px] tabular-nums text-slate-400">
                  Custom · {starColor}
                </span>
              )}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {STAR_COLORS.map((color) => {
                const locked = userLevel < (color.minLevel || 1);
                const active = color.hex.toUpperCase() === starColor.toUpperCase();
                return (
                  <button
                    key={color.id}
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      if (!locked) selectColor(color.hex);
                    }}
                    title={
                      locked ? `${color.label} — unlocks at Lv. ${color.minLevel}` : color.label
                    }
                    aria-label={
                      locked ? `${color.label}, locked until level ${color.minLevel}` : color.label
                    }
                    className={`group relative flex h-10 items-center justify-center rounded-xl border transition ${
                      locked
                        ? 'cursor-not-allowed border-white/6 bg-white/[0.01] opacity-50'
                        : active
                        ? 'cursor-pointer border-white/40 bg-white/[0.09]'
                        : 'cursor-pointer border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span
                      className="h-4 w-4 rounded-full transition-transform group-hover:scale-110"
                      style={{
                        backgroundColor: color.hex,
                        boxShadow: active ? `0 0 12px 2px ${color.glow}` : `0 0 6px 0px ${color.glow}`,
                      }}
                    />
                    {locked && (
                      <span className="absolute inset-x-0 -bottom-0.5 flex items-center justify-center gap-0.5 rounded-b-xl bg-[#090a0f]/80 py-0.5 text-[7.5px] font-medium tabular-nums text-slate-300">
                        <Lock className="h-2 w-2" />
                        {color.minLevel}
                      </span>
                    )}
                    {active && !locked && (
                      <Check className="absolute top-0.5 right-0.5 h-2.5 w-2.5 text-white/90" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Custom Color Picker + Hex Input */}
            <div className="mt-2.5 flex items-center gap-2">
              <label
                className={`relative flex flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                  isCustomColor
                    ? 'border-white/35 bg-white/[0.07] text-slate-100'
                    : 'border-white/8 bg-white/[0.025] text-slate-300 hover:border-white/20 hover:bg-white/[0.05]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Palette className="h-3.5 w-3.5 text-slate-300/85" />
                  <span>Custom color</span>
                </span>
                <span
                  className="h-4 w-4 rounded-full border border-white/25 shadow-sm"
                  style={{
                    backgroundColor: starColor,
                    boxShadow: `0 0 10px ${selectedColorMeta.glow}`,
                  }}
                />
                <input
                  type="color"
                  aria-label="Pick any custom star color"
                  value={starColor}
                  onChange={(e) => selectColor(e.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>

              <input
                type="text"
                aria-label="Hex color code"
                maxLength={7}
                value={hexDraft}
                onChange={handleHexChange}
                onBlur={handleHexBlur}
                placeholder="#7DF9FF"
                className="glass-input w-24 rounded-xl px-2.5 py-2 text-center font-mono text-xs uppercase tracking-wider text-slate-100 placeholder:text-slate-500"
              />
            </div>
          </div>

          {/* Unlockable Star Style selector */}
          <div>
            <span className="mb-2 block text-[11px] font-medium tracking-wide text-slate-300/80">
              Star style
            </span>
            <div className="grid grid-cols-4 gap-2">
              {STAR_STYLES.map((style) => {
                const locked = !rank.unlockedStyles.includes(style.id);
                const active = activeStyleId === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      if (!locked) setStarStyle(style.id);
                    }}
                    title={
                      locked ? `${style.label} — unlocks at Lv. ${style.minLevel}` : style.hint
                    }
                    className={`relative flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition ${
                      locked
                        ? 'cursor-not-allowed border-white/6 bg-white/[0.012] opacity-55'
                        : active
                        ? 'cursor-pointer border-white/35 bg-white/[0.08]'
                        : 'cursor-pointer border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                    }`}
                  >
                    <StarPreviewGlyph
                      color={starColor}
                      glow={selectedColorMeta.glow}
                      styleId={style.id}
                      size="sm"
                    />
                    <span className="text-[11px] font-medium text-slate-200">{style.label}</span>
                    {locked ? (
                      <span className="inline-flex items-center gap-0.5 text-[9.5px] tabular-nums text-slate-400">
                        <Lock className="h-2.5 w-2.5" />
                        Lv. {style.minLevel}
                      </span>
                    ) : (
                      <span className="text-[9.5px] text-slate-500">
                        {active ? 'Active' : 'Unlocked'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="profile-mood"
                className="text-[11px] font-medium tracking-wide text-slate-300/80"
              >
                Mood tag <span className="text-slate-500">(optional)</span>
              </label>
              <span className="text-[10px] tabular-nums text-slate-500">{moodTag.length}/32</span>
            </div>
            <input
              id="profile-mood"
              type="text"
              maxLength={32}
              value={moodTag}
              onChange={(e) => setMoodTag(e.target.value)}
              placeholder="listening to rain, wide awake…"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-[#090a0f] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{isFirstTime ? 'Enter Starlight Map' : 'Save Changes'}</span>
          </button>

          {!isFirstTime && existingProfile && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onViewPublicProfile?.(userId);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-slate-300 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>View Public Profile</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
