// 5 base pastel star colors + 2 unlockable bonus colors
export const STAR_COLORS = [
  { id: 'moonlit-blue', label: 'Moonlit Blue', hex: '#dbeafe', glow: 'rgba(147, 197, 253, 0.72)', minLevel: 1 },
  { id: 'warm-amber', label: 'Starlight Gold', hex: '#fde68a', glow: 'rgba(253, 224, 71, 0.68)', minLevel: 1 },
  { id: 'nebula-lilac', label: 'Nebula Lilac', hex: '#f5d0fe', glow: 'rgba(232, 121, 249, 0.62)', minLevel: 1 },
  { id: 'aurora-mint', label: 'Aurora Mint', hex: '#bbf7d0', glow: 'rgba(110, 231, 183, 0.62)', minLevel: 1 },
  { id: 'peach-dusk', label: 'Peach Dusk', hex: '#fed7aa', glow: 'rgba(253, 186, 116, 0.66)', minLevel: 1 },
  { id: 'celestial-cyan', label: 'Celestial Cyan', hex: '#a5f3fc', glow: 'rgba(103, 232, 249, 0.72)', minLevel: 5 },
  { id: 'supernova-rose', label: 'Supernova Rose', hex: '#fecdd3', glow: 'rgba(251, 113, 133, 0.68)', minLevel: 7 },
];

export const DEFAULT_STAR_COLOR = STAR_COLORS[0].hex;

// Unlockable star styles
export const STAR_STYLES = [
  { id: 'classic', label: 'Classic', minLevel: 1, hint: 'Soft core & glow' },
  { id: 'halo', label: 'Halo', minLevel: 5, hint: 'Double ring glow' },
  { id: 'ringed', label: 'Ringed', minLevel: 7, hint: 'Tilted orbital ring' },
  { id: 'nova', label: 'Nova', minLevel: 10, hint: '6-point breathing flare' },
];

export const DEFAULT_STAR_STYLE = 'classic';

export const STAR_LIFETIME_HOURS = 72;
export const STAR_LIFETIME_MS = STAR_LIFETIME_HOURS * 60 * 60 * 1000;
export const DAILY_STAR_LIMIT = 3;
export const ROLLING_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_THOUGHT_LENGTH = 280;
export const MAX_STAR_TITLE_LENGTH = 16;
export const MAX_SPOTLIGHT_HOURS = 8;
export const MAX_BIO_LENGTH = 120;
export const MAX_SHOWCASE_BADGES = 3;

// Showcase Badges (Vitrin Rozetleri)
export const BADGES = [
  {
    id: 'first-light',
    label: 'First Light',
    requirement: 'Drop 1 star',
    color: '#dbeafe',
    icon: 'sparkles',
  },
  {
    id: 'wanderer',
    label: 'Wanderer',
    requirement: 'Reach Lv. 3',
    color: '#bfdbfe',
    icon: 'compass',
  },
  {
    id: 'stargazer',
    label: 'Stargazer',
    requirement: 'Reach Lv. 5',
    color: '#a5f3fc',
    icon: 'telescope',
  },
  {
    id: 'astral',
    label: 'Astral',
    requirement: 'Reach Lv. 7',
    color: '#e9d5ff',
    icon: 'orbit',
  },
  {
    id: 'constellation',
    label: 'Constellation',
    requirement: 'Reach Lv. 10',
    color: '#fde68a',
    icon: 'star',
  },
  {
    id: 'connector',
    label: 'Connector',
    requirement: '3+ constellations',
    color: '#bbf7d0',
    icon: 'link',
  },
  {
    id: 'spotlight',
    label: 'Spotlight',
    requirement: 'Feature a star',
    color: '#fed7aa',
    icon: 'sun',
  },
  {
    id: 'admin',
    label: 'Creator / Admin',
    requirement: 'Admin role',
    color: '#c7d2fe',
    icon: 'shield',
  },
];

export function getUnlockedBadges(profile, stats = {}) {
  const level = Number(profile?.level) || computeLevel(profile?.xp ?? 0);
  const totalStars = Number(stats?.total_stars ?? stats?.active_stars ?? 0);
  const constellations = Number(stats?.constellations ?? 0);
  const hasFeatured = Boolean(stats?.has_featured);
  const isAdmin = Boolean(profile?.is_admin);

  const unlockedIds = new Set();
  if (totalStars >= 1) unlockedIds.add('first-light');
  if (level >= 3) unlockedIds.add('wanderer');
  if (level >= 5) unlockedIds.add('stargazer');
  if (level >= 7) unlockedIds.add('astral');
  if (level >= 10) unlockedIds.add('constellation');
  if (constellations >= 3) unlockedIds.add('connector');
  if (hasFeatured) unlockedIds.add('spotlight');
  if (isAdmin) unlockedIds.add('admin');

  return BADGES.filter((b) => unlockedIds.has(b.id));
}

export function formatJoinDate(isoDate) {
  if (!isoDate) return '';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return `Joined ${d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`;
}

// Minimalist XP & Level system
export const XP_PER_LEVEL = 100;
export const XP_REWARDS = {
  DROP_STAR: 15,
  ACCEPT_CONSTELLATION: 25,
  SEND_MESSAGE: 2,
};

export function computeLevel(xp = 0) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.floor(safeXp / XP_PER_LEVEL) + 1;
}

export function getLevelProgress(xp = 0) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  const level = computeLevel(safeXp);
  const levelFloor = (level - 1) * XP_PER_LEVEL;
  const levelCeil = level * XP_PER_LEVEL;
  const inLevelXp = safeXp - levelFloor;
  const pct = Math.max(0, Math.min(100, (inLevelXp / XP_PER_LEVEL) * 100));
  return {
    xp: safeXp,
    level,
    levelFloor,
    levelCeil,
    inLevelXp,
    pct,
    rank: getRankForLevel(level),
  };
}

/**
 * Returns rank tier metadata, star duration, spotlight perks, and visual rewards for a level.
 * Daily star posting limit remains fixed at 3 per 24h for all non-admin users.
 */
export function getRankForLevel(level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  if (lv >= 10) {
    return {
      title: 'Constellation',
      badgeColor: '#fde68a',
      glowMultiplier: 1.65,
      starDurationHours: 120,
      dailyStarLimit: DAILY_STAR_LIMIT,
      dailySpotlightLimit: 3,
      spotlightDurationHours: 8,
      unlockedStyles: ['classic', 'halo', 'ringed', 'nova'],
    };
  }
  if (lv >= 7) {
    return {
      title: 'Astral',
      badgeColor: '#e9d5ff',
      glowMultiplier: 1.48,
      starDurationHours: 96,
      dailyStarLimit: DAILY_STAR_LIMIT,
      dailySpotlightLimit: 2,
      spotlightDurationHours: 8,
      unlockedStyles: ['classic', 'halo', 'ringed'],
    };
  }
  if (lv >= 5) {
    return {
      title: 'Stargazer',
      badgeColor: '#a5f3fc',
      glowMultiplier: 1.32,
      starDurationHours: 72,
      dailyStarLimit: DAILY_STAR_LIMIT,
      dailySpotlightLimit: 1,
      spotlightDurationHours: 6,
      unlockedStyles: ['classic', 'halo'],
    };
  }
  if (lv >= 3) {
    return {
      title: 'Wanderer',
      badgeColor: '#bfdbfe',
      glowMultiplier: 1.18,
      starDurationHours: 48,
      dailyStarLimit: DAILY_STAR_LIMIT,
      dailySpotlightLimit: 1,
      spotlightDurationHours: 4,
      unlockedStyles: ['classic'],
    };
  }
  return {
    title: 'Spark',
    badgeColor: '#cbd5e1',
    glowMultiplier: 1.0,
    starDurationHours: 24,
    dailyStarLimit: DAILY_STAR_LIMIT,
    dailySpotlightLimit: 0,
    spotlightDurationHours: 0,
    unlockedStyles: ['classic'],
  };
}

export function isStarFeatured(star, nowMs = Date.now()) {
  if (!star?.featured_until) return false;
  const ms = new Date(star.featured_until).getTime();
  return Number.isFinite(ms) && ms > nowMs;
}

export function formatFeaturedTimeLeft(featuredUntil, nowMs = Date.now()) {
  if (!featuredUntil) return '';
  const ms = new Date(featuredUntil).getTime();
  if (!Number.isFinite(ms)) return '';
  const diffMs = ms - nowMs;
  if (diffMs <= 0) return '';
  const totalMins = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours >= 1 && mins > 0) return `Featured · ${hours}h ${mins}m left`;
  if (hours >= 1) return `Featured · ${hours}h left`;
  return `Featured · ${Math.max(1, mins)}m left`;
}

export function getEffectiveStarStyle(style, level = 1) {
  const rank = getRankForLevel(level);
  const candidate = String(style || DEFAULT_STAR_STYLE).toLowerCase();
  return rank.unlockedStyles.includes(candidate) ? candidate : DEFAULT_STAR_STYLE;
}

// World coordinate space for the sky canvas
export const WORLD_WIDTH = 3600;
export const WORLD_HEIGHT = 2400;

/**
 * Picks a well-spaced random (x_pos, y_pos) across the entire sky canvas,
 * avoiding landing directly on top of any existing active star.
 */
export function pickRandomSkyCoords(existingStars = [], options = {}) {
  const {
    paddingX = 180,
    paddingY = 160,
    minSpacing = 170,
    attempts = 45,
  } = options;

  const minX = paddingX;
  const maxX = WORLD_WIDTH - paddingX;
  const minY = paddingY;
  const maxY = WORLD_HEIGHT - paddingY;

  let bestCandidate = null;
  let bestMinDist = -1;

  for (let i = 0; i < attempts; i += 1) {
    const x = Math.round(minX + Math.random() * (maxX - minX));
    const y = Math.round(minY + Math.random() * (maxY - minY));

    if (!existingStars || existingStars.length === 0) {
      return { x_pos: x, y_pos: y };
    }

    let minDist = Infinity;
    for (let j = 0; j < existingStars.length; j += 1) {
      const sx = Number(existingStars[j].x_pos);
      const sy = Number(existingStars[j].y_pos);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
      const dist = Math.hypot(x - sx, y - sy);
      if (dist < minDist) minDist = dist;
    }

    if (minDist >= minSpacing) {
      return { x_pos: x, y_pos: y };
    }

    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestCandidate = { x_pos: x, y_pos: y };
    }
  }

  return (
    bestCandidate || {
      x_pos: Math.round(minX + Math.random() * (maxX - minX)),
      y_pos: Math.round(minY + Math.random() * (maxY - minY)),
    }
  );
}

/**
 * Safely merges star records by unique id while preserving all existing stars,
 * sorted chronologically so newest stars render cleanly above older ones.
 */
export function mergeStarRecord(list = [], star) {
  if (!star || !star.id) return list;
  const normalized = {
    ...star,
    x_pos: Number(star.x_pos),
    y_pos: Number(star.y_pos),
  };
  const exists = list.some((s) => s.id === normalized.id);
  const next = exists
    ? list.map((s) => (s.id === normalized.id ? normalized : s))
    : [...list, normalized];
  return next.sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

/**
 * Validates and normalizes a #RGB or #RRGGBB hex string into uppercase #RRGGBB.
 * Returns null if the input is not a valid hex color.
 */
export function normalizeHexColor(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let clean = raw.trim();
  if (!clean.startsWith('#')) clean = `#${clean}`;
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    const [, r, g, b] = clean;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return clean.toUpperCase();
  }
  return null;
}

export function hexToRgba(hex, alpha = 1) {
  const valid = normalizeHexColor(hex) || DEFAULT_STAR_COLOR;
  const num = parseInt(valid.slice(1), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getStarColorMeta(hex) {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return STAR_COLORS[0];
  const preset = STAR_COLORS.find((c) => c.hex.toUpperCase() === normalized);
  if (preset) return preset;
  return {
    id: 'custom',
    label: normalized,
    hex: normalized,
    glow: hexToRgba(normalized, 0.78),
    minLevel: 1,
    isCustom: true,
  };
}

/**
 * Returns remaining life ratio in [0.16, 1] relative to the star's actual lifetime
 * (24h/48h/72h/96h/120h based on author level).
 */
export function getStarLifeRatio(expiresAt, nowMs = Date.now(), createdAt = null) {
  const expiresMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiresMs)) return 1;
  const createdMs = createdAt ? new Date(createdAt).getTime() : NaN;
  const totalMs =
    Number.isFinite(createdMs) && expiresMs > createdMs
      ? expiresMs - createdMs
      : STAR_LIFETIME_MS;
  const remaining = Math.max(0, expiresMs - nowMs);
  const raw = Math.min(1, remaining / totalMs);
  // Perceptual curve: stays luminous early, fades smoothly in final portion
  return Math.max(0.16, Math.pow(raw, 0.72));
}

export function getRemainingRawRatio(expiresAt, nowMs = Date.now(), createdAt = null) {
  const expiresMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiresMs)) return 0;
  const createdMs = createdAt ? new Date(createdAt).getTime() : NaN;
  const totalMs =
    Number.isFinite(createdMs) && expiresMs > createdMs
      ? expiresMs - createdMs
      : STAR_LIFETIME_MS;
  return Math.max(0, Math.min(1, (expiresMs - nowMs) / totalMs));
}

export function formatTimeLeft(expiresAt, nowMs = Date.now()) {
  const expiresMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiresMs)) return 'Fading soon';
  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) return 'Faded';

  const totalMinutes = Math.floor(diffMs / 60000);
  const totalHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const remHours = totalHours % 24;
    return remHours > 0 ? `Fading in ${days}d ${remHours}h` : `Fading in ${days}d`;
  }
  if (totalHours >= 1) {
    return `Fading in ${totalHours}h`;
  }
  if (minutes >= 1) {
    return `Fading in ${minutes}m`;
  }
  return 'Fading in <1m';
}

export function formatRelativeTime(isoDate, nowMs = Date.now()) {
  const ms = new Date(isoDate).getTime();
  if (Number.isNaN(ms)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatClockTime(isoDate) {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function getNextStarAvailableText(recentTimestamps = [], nowMs = Date.now()) {
  if (recentTimestamps.length < DAILY_STAR_LIMIT) return null;
  const sorted = [...recentTimestamps].sort((a, b) => a - b);
  const oldestCounting = sorted[sorted.length - DAILY_STAR_LIMIT];
  const unlockAt = oldestCounting + ROLLING_WINDOW_MS;
  const diffMs = Math.max(0, unlockAt - nowMs);
  const hours = Math.floor(diffMs / 3600000);
  const mins = Math.ceil((diffMs % 3600000) / 60000);
  if (hours > 0) return `Next star in ${hours}h ${mins}m`;
  return `Next star in ${Math.max(1, mins)}m`;
}
