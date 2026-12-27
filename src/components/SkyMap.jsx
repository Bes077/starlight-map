import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Plus, Minus, Compass } from 'lucide-react';
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  getStarLifeRatio,
  getStarColorMeta,
  hexToRgba,
  computeLevel,
  getRankForLevel,
  getEffectiveStarStyle,
  isStarFeatured,
  DEFAULT_STAR_COLOR,
} from '../lib/constants';

const MIN_ZOOM = 0.32;
const MAX_ZOOM = 2.6;

// Helper to draw a sharp tapered needle ray polygon (for crisp nova/sparkle spikes)
function drawTaperedSpike(ctx, length, halfWidth, color, alpha, whiteCoreAlpha = 0.9) {
  const grad = ctx.createLinearGradient(0, 0, length, 0);
  grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, whiteCoreAlpha)})`);
  grad.addColorStop(0.28, hexToRgba(color, Math.min(1, alpha)));
  grad.addColorStop(1, hexToRgba(color, 0));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -halfWidth);
  ctx.lineTo(length, 0);
  ctx.lineTo(0, halfWidth);
  ctx.closePath();
  ctx.fill();
}

// Deterministic pseudo-random generator for stable background starfield
function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createBackgroundStars() {
  const rand = mulberry32(20261227);
  const tints = ['#ffffff', '#dbeafe', '#e2e8f0', '#fef3c7', '#ede9fe'];
  const stars = [];

  for (let i = 0; i < 320; i += 1) {
    const layer = i < 200 ? 0 : i < 285 ? 1 : 2;
    stars.push({
      x: rand(),
      y: rand(),
      r: layer === 0 ? 0.55 + rand() * 0.65 : layer === 1 ? 0.8 + rand() * 0.85 : 1.15 + rand() * 1.1,
      baseAlpha: layer === 0 ? 0.14 + rand() * 0.24 : layer === 1 ? 0.24 + rand() * 0.34 : 0.38 + rand() * 0.38,
      twinkleSpeed: 0.45 + rand() * 1.5,
      phase: rand() * Math.PI * 2,
      parallax: layer === 0 ? 0.04 : layer === 1 ? 0.09 : 0.16,
      color: tints[Math.floor(rand() * tints.length)],
    });
  }
  return stars;
}

const BG_STARS = createBackgroundStars();

export default function SkyMap({
  stars = [],
  connections = [],
  profilesById = {},
  currentUserId = null,
  currentUserColor = DEFAULT_STAR_COLOR,
  selectedStarId = null,
  highlightedStar = null,
  pendingDropCoords = null,
  focusRequest = null,
  onStarClick,
  onEmptyClick,
  onViewportCenterChange,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const cameraRef = useRef({
    x: WORLD_WIDTH / 2,
    y: WORLD_HEIGHT / 2,
    zoom: 1,
    targetX: WORLD_WIDTH / 2,
    targetY: WORLD_HEIGHT / 2,
    targetZoom: 1,
  });

  const dragRef = useRef({
    active: false,
    moved: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  const touchesRef = useRef(new Map());
  const lastPinchDistRef = useRef(null);
  const hoveredStarIdRef = useRef(null);
  const pointerPosRef = useRef({ x: -1000, y: -1000 });
  const shootingStarRef = useRef({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    duration: 1.3,
    length: 140,
    nextSpawnAt: 6 + Math.random() * 8,
  });
  const dataRef = useRef({
    stars,
    connections,
    profilesById,
    currentUserId,
    currentUserColor,
    selectedStarId,
    highlightedStar,
    pendingDropCoords,
  });

  const [hoveredName, setHoveredName] = useState(null);
  const [hoveredPos, setHoveredPos] = useState({ x: 0, y: 0 });
  const [zoomPercent, setZoomPercent] = useState(100);

  useEffect(() => {
    dataRef.current = {
      stars,
      connections,
      profilesById,
      currentUserId,
      currentUserColor,
      selectedStarId,
      highlightedStar,
      pendingDropCoords,
    };
  }, [
    stars,
    connections,
    profilesById,
    currentUserId,
    currentUserColor,
    selectedStarId,
    highlightedStar,
    pendingDropCoords,
  ]);

  const clampCamera = useCallback((x, y) => {
    const pad = 200;
    return {
      x: Math.max(-pad, Math.min(WORLD_WIDTH + pad, x)),
      y: Math.max(-pad, Math.min(WORLD_HEIGHT + pad, y)),
    };
  }, []);

  const reportCenter = useCallback(() => {
    if (onViewportCenterChange) {
      onViewportCenterChange({
        x_pos: Math.round(cameraRef.current.targetX),
        y_pos: Math.round(cameraRef.current.targetY),
      });
    }
  }, [onViewportCenterChange]);

  const worldToScreen = useCallback((wx, wy, width, height, cam) => {
    return {
      x: (wx - cam.x) * cam.zoom + width / 2,
      y: (wy - cam.y) * cam.zoom + height / 2,
    };
  }, []);

  const screenToWorld = useCallback((sx, sy, width, height, cam) => {
    return {
      x: (sx - width / 2) / cam.zoom + cam.x,
      y: (sy - height / 2) / cam.zoom + cam.y,
    };
  }, []);

  const findStarAtScreen = useCallback(
    (sx, sy) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const cam = cameraRef.current;
      const currentStars = dataRef.current.stars;
      const nowMs = Date.now();

      let closest = null;
      let closestDist = Infinity;

      for (let i = currentStars.length - 1; i >= 0; i -= 1) {
        const star = currentStars[i];
        const sxWorld = Number(star.x_pos);
        const syWorld = Number(star.y_pos);
        if (!Number.isFinite(sxWorld) || !Number.isFinite(syWorld)) continue;
        const pos = worldToScreen(sxWorld, syWorld, rect.width, rect.height, cam);
        const life = getStarLifeRatio(star.expires_at, nowMs);
        const hitRadius = Math.max(18, (14 + life * 12) * Math.min(1.3, Math.max(0.8, cam.zoom)));
        const dx = sx - pos.x;
        const dy = sy - pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= hitRadius && dist < closestDist) {
          closest = { star, screenX: pos.x, screenY: pos.y };
          closestDist = dist;
        }
      }
      return closest;
    },
    [worldToScreen]
  );

  // Smoothly focus camera when parent asks (e.g., after dropping a star or clicking from Signals)
  useEffect(() => {
    if (!focusRequest) return;
    const clamped = clampCamera(focusRequest.x_pos, focusRequest.y_pos);
    cameraRef.current.targetX = clamped.x;
    cameraRef.current.targetY = clamped.y;
    if (focusRequest.zoom) {
      cameraRef.current.targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, focusRequest.zoom));
      setZoomPercent(Math.round(cameraRef.current.targetZoom * 100));
    }
    reportCenter();
  }, [focusRequest, clampCamera, reportCenter]);

  const adjustZoom = useCallback(
    (factor, anchorScreenX, anchorScreenY) => {
      const canvas = canvasRef.current;
      const cam = cameraRef.current;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.targetZoom * factor));

      if (canvas && typeof anchorScreenX === 'number' && typeof anchorScreenY === 'number') {
        const rect = canvas.getBoundingClientRect();
        const before = screenToWorld(anchorScreenX, anchorScreenY, rect.width, rect.height, {
          x: cam.targetX,
          y: cam.targetY,
          zoom: cam.targetZoom,
        });
        const afterX = before.x - (anchorScreenX - rect.width / 2) / nextZoom;
        const afterY = before.y - (anchorScreenY - rect.height / 2) / nextZoom;
        const clamped = clampCamera(afterX, afterY);
        cam.targetX = clamped.x;
        cam.targetY = clamped.y;
      }

      cam.targetZoom = nextZoom;
      setZoomPercent(Math.round(nextZoom * 100));
      reportCenter();
    },
    [clampCamera, reportCenter, screenToWorld]
  );

  const handleRecenter = useCallback(() => {
    const currentStars = dataRef.current.stars;
    let cx = WORLD_WIDTH / 2;
    let cy = WORLD_HEIGHT / 2;
    let targetZoom = 1;
    if (currentStars.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let sumX = 0;
      let sumY = 0;
      for (const s of currentStars) {
        const sx = Number(s.x_pos);
        const sy = Number(s.y_pos);
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        sumX += sx;
        sumY += sy;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
      cx = sumX / currentStars.length;
      cy = sumY / currentStars.length;

      const canvas = canvasRef.current;
      if (canvas && currentStars.length > 1) {
        const rect = canvas.getBoundingClientRect();
        const spanX = Math.max(400, maxX - minX + 360);
        const spanY = Math.max(300, maxY - minY + 320);
        targetZoom = Math.max(
          MIN_ZOOM,
          Math.min(1.05, Math.min(rect.width / spanX, rect.height / spanY))
        );
      }
    }
    const clamped = clampCamera(cx, cy);
    cameraRef.current.targetX = clamped.x;
    cameraRef.current.targetY = clamped.y;
    cameraRef.current.targetZoom = targetZoom;
    setZoomPercent(Math.round(targetZoom * 100));
    reportCenter();
  }, [clampCamera, reportCenter]);

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    let rafId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const draw = (timeMs) => {
      const t = timeMs / 1000;
      const nowMs = Date.now();
      const cam = cameraRef.current;

      // Ease camera smoothly toward target
      cam.x += (cam.targetX - cam.x) * 0.14;
      cam.y += (cam.targetY - cam.y) * 0.14;
      cam.zoom += (cam.targetZoom - cam.zoom) * 0.16;

      // 1. Deep night sky backdrop
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, '#07080d');
      skyGrad.addColorStop(0.48, '#090a0f');
      skyGrad.addColorStop(1, '#0b0d17');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle drifting atmospheric nebula clouds (deep indigo, muted violet, faint teal)
      const ox = (cam.x - WORLD_WIDTH / 2) * 0.03;
      const oy = (cam.y - WORLD_HEIGHT / 2) * 0.03;

      const neb1X = width * (0.22 + Math.sin(t * 0.045) * 0.03) - ox;
      const neb1Y = height * (0.27 + Math.cos(t * 0.038) * 0.025) - oy;
      const neb1 = ctx.createRadialGradient(
        neb1X,
        neb1Y,
        0,
        neb1X,
        neb1Y,
        Math.max(width, height) * 0.52
      );
      neb1.addColorStop(0, 'rgba(67, 56, 202, 0.08)');
      neb1.addColorStop(0.5, 'rgba(30, 41, 82, 0.032)');
      neb1.addColorStop(1, 'rgba(9, 10, 15, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, width, height);

      const neb2X = width * (0.78 + Math.cos(t * 0.036) * 0.035) - ox * 0.7;
      const neb2Y = height * (0.72 + Math.sin(t * 0.042) * 0.028) - oy * 0.7;
      const neb2 = ctx.createRadialGradient(
        neb2X,
        neb2Y,
        0,
        neb2X,
        neb2Y,
        Math.max(width, height) * 0.46
      );
      neb2.addColorStop(0, 'rgba(20, 184, 166, 0.042)');
      neb2.addColorStop(0.45, 'rgba(56, 189, 248, 0.022)');
      neb2.addColorStop(1, 'rgba(9, 10, 15, 0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, width, height);

      const neb3X = width * (0.56 + Math.sin(t * 0.03 + 1.4) * 0.04) - ox * 0.45;
      const neb3Y = height * (0.2 + Math.cos(t * 0.028 + 0.8) * 0.03) - oy * 0.45;
      const neb3 = ctx.createRadialGradient(
        neb3X,
        neb3Y,
        0,
        neb3X,
        neb3Y,
        Math.max(width, height) * 0.42
      );
      neb3.addColorStop(0, 'rgba(139, 92, 246, 0.055)');
      neb3.addColorStop(0.5, 'rgba(88, 28, 135, 0.02)');
      neb3.addColorStop(1, 'rgba(9, 10, 15, 0)');
      ctx.fillStyle = neb3;
      ctx.fillRect(0, 0, width, height);

      // 2. Twinkling background starfield with parallax
      for (let i = 0; i < BG_STARS.length; i += 1) {
        const s = BG_STARS[i];
        let sx = s.x * width - (cam.x - WORLD_WIDTH / 2) * s.parallax;
        let sy = s.y * height - (cam.y - WORLD_HEIGHT / 2) * s.parallax;
        sx = ((sx % width) + width) % width;
        sy = ((sy % height) + height) % height;

        const twinkle = 0.62 + 0.38 * Math.sin(t * s.twinkleSpeed + s.phase);
        ctx.globalAlpha = s.baseAlpha * twinkle;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 2b. Occasional subtle shooting star (~every 12–20 seconds)
      const ss = shootingStarRef.current;
      if (!ss.active && t >= ss.nextSpawnAt) {
        const fromLeft = Math.random() > 0.42;
        const speed = 420 + Math.random() * 190;
        const angle = fromLeft ? 0.34 + Math.random() * 0.2 : Math.PI - (0.34 + Math.random() * 0.2);
        ss.active = true;
        ss.x = fromLeft ? width * (0.05 + Math.random() * 0.35) : width * (0.6 + Math.random() * 0.35);
        ss.y = height * (0.04 + Math.random() * 0.32);
        ss.vx = Math.cos(angle) * speed;
        ss.vy = Math.sin(angle) * speed;
        ss.age = 0;
        ss.startTime = t;
        ss.duration = 1.05 + Math.random() * 0.55;
        ss.length = 115 + Math.random() * 85;
      }

      if (ss.active) {
        const elapsed = t - (ss.startTime || t);
        const p = elapsed / ss.duration;
        if (p >= 1) {
          ss.active = false;
          ss.nextSpawnAt = t + 12 + Math.random() * 8;
        } else {
          const headX = ss.x + ss.vx * elapsed;
          const headY = ss.y + ss.vy * elapsed;
          const mag = Math.hypot(ss.vx, ss.vy) || 1;
          const tailX = headX - (ss.vx / mag) * ss.length;
          const tailY = headY - (ss.vy / mag) * ss.length;
          const fade = Math.sin(p * Math.PI) * 0.46;

          const grad = ctx.createLinearGradient(tailX, tailY, headX, headY);
          grad.addColorStop(0, 'rgba(226, 232, 240, 0)');
          grad.addColorStop(0.65, `rgba(219, 234, 254, ${fade * 0.48})`);
          grad.addColorStop(1, `rgba(255, 255, 255, ${fade})`);

          ctx.save();
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.25;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(headX, headY);
          ctx.stroke();

          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.85, fade * 1.35)})`;
          ctx.beginPath();
          ctx.arc(headX, headY, 1.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 3. Whisper-quiet celestial grid for spatial depth
      const gridStep = 240;
      const topLeft = screenToWorld(0, 0, width, height, cam);
      const bottomRight = screenToWorld(width, height, width, height, cam);
      const startX = Math.floor(topLeft.x / gridStep) * gridStep;
      const startY = Math.floor(topLeft.y / gridStep) * gridStep;

      ctx.strokeStyle = 'rgba(203, 213, 225, 0.026)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = startX; gx <= bottomRight.x; gx += gridStep) {
        if (gx < 0 || gx > WORLD_WIDTH) continue;
        const p = worldToScreen(gx, 0, width, height, cam);
        ctx.moveTo(p.x, 0);
        ctx.lineTo(p.x, height);
      }
      for (let gy = startY; gy <= bottomRight.y; gy += gridStep) {
        if (gy < 0 || gy > WORLD_HEIGHT) continue;
        const p = worldToScreen(0, gy, width, height, cam);
        ctx.moveTo(0, p.y);
        ctx.lineTo(width, p.y);
      }
      ctx.stroke();

      // Subtle celestial boundary arc
      const bTL = worldToScreen(0, 0, width, height, cam);
      const bBR = worldToScreen(WORLD_WIDTH, WORLD_HEIGHT, width, height, cam);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.setLineDash([4, 10]);
      ctx.strokeRect(bTL.x, bTL.y, bBR.x - bTL.x, bBR.y - bTL.y);
      ctx.setLineDash([]);

      const {
        stars: activeStars,
        connections: activeConnections,
        profilesById: pMap,
        currentUserId: meId,
        currentUserColor: myColor,
        selectedStarId: selId,
        highlightedStar: hiStar,
        pendingDropCoords: dropCoords,
      } = dataRef.current;

      // Group active stars by user_id to draw constellation lines
      const starsByUser = new Map();
      for (let i = 0; i < activeStars.length; i += 1) {
        const star = activeStars[i];
        if (!starsByUser.has(star.user_id)) starsByUser.set(star.user_id, []);
        starsByUser.get(star.user_id).push(star);
      }

      // 4. Constellation lines for accepted connections
      const starById = new Map(activeStars.map((s) => [s.id, s]));
      for (let i = 0; i < activeConnections.length; i += 1) {
        const conn = activeConnections[i];
        if (conn.status !== 'accepted') continue;

        const senderStars = starsByUser.get(conn.sender_id) || [];
        const receiverStars = starsByUser.get(conn.receiver_id) || [];
        if (senderStars.length === 0 || receiverStars.length === 0) continue;

        // Connect the replied-to star (if still active) to the sender's newest active star,
        // otherwise link each user's brightest/newest active star.
        const starA =
          (conn.star_id && starById.get(conn.star_id)) ||
          receiverStars[receiverStars.length - 1] ||
          receiverStars[0];
        const starB =
          senderStars.find((s) => s.id !== starA.id) ||
          senderStars[senderStars.length - 1] ||
          senderStars[0];

        if (!starA || !starB || starA.id === starB.id) continue;

        const pA = worldToScreen(starA.x_pos, starA.y_pos, width, height, cam);
        const pB = worldToScreen(starB.x_pos, starB.y_pos, width, height, cam);

        const colorA = pMap[starA.user_id]?.star_color || DEFAULT_STAR_COLOR;
        const colorB = pMap[starB.user_id]?.star_color || DEFAULT_STAR_COLOR;
        const lifeMin = Math.min(
          getStarLifeRatio(starA.expires_at, nowMs),
          getStarLifeRatio(starB.expires_at, nowMs)
        );
        const pulse = 0.78 + 0.22 * Math.sin(t * 1.4 + i * 1.9);

        // Soft glowing halo line
        const glowGrad = ctx.createLinearGradient(pA.x, pA.y, pB.x, pB.y);
        glowGrad.addColorStop(0, hexToRgba(colorA, 0.24 * lifeMin * pulse));
        glowGrad.addColorStop(0.5, `rgba(226, 232, 240, ${0.28 * lifeMin * pulse})`);
        glowGrad.addColorStop(1, hexToRgba(colorB, 0.24 * lifeMin * pulse));

        ctx.save();
        ctx.strokeStyle = glowGrad;
        ctx.lineWidth = Math.max(2.6, 4.2 * Math.min(1.2, cam.zoom));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();

        // Crisp hairline constellation thread
        const lineGrad = ctx.createLinearGradient(pA.x, pA.y, pB.x, pB.y);
        lineGrad.addColorStop(0, hexToRgba(colorA, 0.78 * lifeMin * pulse));
        lineGrad.addColorStop(0.5, `rgba(248, 250, 252, ${0.65 * lifeMin * pulse})`);
        lineGrad.addColorStop(1, hexToRgba(colorB, 0.78 * lifeMin * pulse));

        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();

        // Traveling spark dot along the constellation line
        const travel = (t * 0.14 + i * 0.37) % 1;
        const tx = pA.x + (pB.x - pA.x) * travel;
        const ty = pA.y + (pB.y - pA.y) * travel;
        const sparkAlpha = Math.sin(travel * Math.PI) * 0.75 * lifeMin;
        ctx.fillStyle = `rgba(255, 255, 255, ${sparkAlpha})`;
        ctx.beginPath();
        ctx.arc(tx, ty, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Ghost star preview where the user clicked to drop a new star
      if (dropCoords) {
        const dp = worldToScreen(dropCoords.x_pos, dropCoords.y_pos, width, height, cam);
        const pulse = 0.65 + 0.35 * Math.sin(t * 3.4);
        ctx.save();
        ctx.strokeStyle = hexToRgba(myColor, 0.45 * pulse);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, 18 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        const gGlow = ctx.createRadialGradient(dp.x, dp.y, 0, dp.x, dp.y, 26);
        gGlow.addColorStop(0, hexToRgba(myColor, 0.48 * pulse));
        gGlow.addColorStop(1, hexToRgba(myColor, 0));
        ctx.fillStyle = gGlow;
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, 26, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.75 * pulse;
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6. Active user stars with 72-hour visual decay
      for (let i = 0; i < activeStars.length; i += 1) {
        const star = activeStars[i];
        const starX = Number(star.x_pos);
        const starY = Number(star.y_pos);
        if (!Number.isFinite(starX) || !Number.isFinite(starY)) continue;

        const pos = worldToScreen(starX, starY, width, height, cam);
        if (pos.x < -80 || pos.x > width + 80 || pos.y < -80 || pos.y > height + 80) continue;

        const life = getStarLifeRatio(star.expires_at, nowMs, star.created_at);
        const featured = isStarFeatured(star, nowMs);
        const profile = pMap[star.user_id];
        const colorHex = profile?.star_color || DEFAULT_STAR_COLOR;
        const authorLevel = Number(profile?.level) || computeLevel(profile?.xp ?? 0);
        const rank = getRankForLevel(authorLevel);
        const glowMult = rank.glowMultiplier;
        const styleId = getEffectiveStarStyle(profile?.star_style, authorLevel);
        const isOwn = Boolean(meId && star.user_id === meId);
        const isHovered = hoveredStarIdRef.current === star.id;
        const isSelected = selId === star.id;

        const isHighlighted =
          Boolean(hiStar && hiStar.id === star.id) &&
          nowMs - hiStar.startedAt < (hiStar.durationMs || 2800);
        const hiProgress = isHighlighted
          ? Math.max(0, Math.min(1, (nowMs - hiStar.startedAt) / (hiStar.durationMs || 2800)))
          : 0;
        const hiBoost = isHighlighted ? Math.sin((1 - hiProgress) * Math.PI * 0.5) : 0;

        const phaseSeed = (starX * 0.017 + starY * 0.023) % (Math.PI * 2);
        const breatheFreq = authorLevel >= 10 ? 1.45 : 1.9;
        const breatheAmp = authorLevel >= 10 ? 0.14 : 0.1;
        const breathe = (1 - breatheAmp) + breatheAmp * Math.sin(t * breatheFreq + phaseSeed);
        const zoomScale = Math.min(1.25, Math.max(0.75, Math.sqrt(cam.zoom)));

        const coreRadius =
          (2.1 + life * 2.2 + (featured ? 0.85 : 0) + (isSelected ? 0.9 : isHovered ? 0.65 : 0) + hiBoost * 1.1) *
          zoomScale;
        const haloRadius =
          ((15 + life * 22) *
            (0.95 + (glowMult - 1) * 0.55) *
            (featured ? 1.42 : 1) +
            (isSelected ? 12 : isHovered ? 8 : 0) +
            hiBoost * 18) *
          zoomScale *
          breathe;

        ctx.save();
        ctx.globalAlpha = featured
          ? Math.min(1, Math.max(0.92, life))
          : Math.min(1, life * (isSelected || isHovered || isHighlighted ? 1.25 : 1));

        // High-visibility Spotlight / Featured rhythmic pulse ring radiating gently outward
        if (featured) {
          const fWave = (t * 0.42 + phaseSeed * 0.3) % 1;
          const fRadius = (13 + fWave * 29) * zoomScale;
          const fAlpha = (1 - fWave) * 0.62;
          ctx.strokeStyle = hexToRgba(colorHex, Math.max(0, fAlpha));
          ctx.lineWidth = (1.5 - fWave * 0.7) * zoomScale;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, fRadius, 0, Math.PI * 2);
          ctx.stroke();

          // Tight intense multi-layered outer radiance halo
          const bloomR = haloRadius * 1.22;
          const bloomGrad = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, bloomR);
          bloomGrad.addColorStop(0, hexToRgba(colorHex, 0.42 * breathe));
          bloomGrad.addColorStop(0.45, hexToRgba(colorHex, 0.16 * breathe));
          bloomGrad.addColorStop(1, hexToRgba(colorHex, 0));
          ctx.fillStyle = bloomGrad;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, bloomR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Constellation-tier (Lv. 10+) crisp subtle breathing outer aura
        if (authorLevel >= 10) {
          const auraR = haloRadius * 1.32;
          const auraGrad = ctx.createRadialGradient(pos.x, pos.y, haloRadius * 0.25, pos.x, pos.y, auraR);
          auraGrad.addColorStop(0, hexToRgba(colorHex, 0.22 * life * breathe));
          auraGrad.addColorStop(1, hexToRgba(colorHex, 0));
          ctx.fillStyle = auraGrad;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, auraR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Expanding locate pulse rings triggered by "My Star"
        if (isHighlighted) {
          for (let r = 0; r < 2; r += 1) {
            const wave = (hiProgress * 2.2 + r * 0.45) % 1;
            const ringRadius = (16 + wave * 58) * zoomScale;
            const ringAlpha = (1 - wave) * (1 - hiProgress * 0.65) * 0.72;
            ctx.strokeStyle = hexToRgba(colorHex, Math.max(0, ringAlpha));
            ctx.lineWidth = 1.4 * (1 - wave * 0.4);
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, ringRadius, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // Own star subtle identification ring (only when using classic so it doesn't visually clash with halo/ringed)
        if (isOwn && !isSelected && styleId === 'classic') {
          ctx.strokeStyle = hexToRgba(colorHex, (0.28 + hiBoost * 0.42) * breathe);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, (11 + life * 4) * zoomScale, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Hovered / Selected concentric halo ring
        if (isSelected || isHovered) {
          ctx.strokeStyle = hexToRgba(colorHex, isSelected ? 0.75 : 0.48);
          ctx.lineWidth = isSelected ? 1.4 : 1.05;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, (isSelected ? 22 : 18) * zoomScale, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Outer luminous corona (higher ranks have richer, more saturated contrast)
        const saturationBoost = Math.min(1.42, 0.96 + (glowMult - 1) * 0.62);
        const halo = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, haloRadius);
        halo.addColorStop(0, hexToRgba(colorHex, Math.min(0.98, 0.84 * life * saturationBoost)));
        halo.addColorStop(0.28, hexToRgba(colorHex, Math.min(0.75, 0.44 * life * saturationBoost)));
        halo.addColorStop(0.62, hexToRgba(colorHex, Math.min(0.32, 0.13 * life * saturationBoost)));
        halo.addColorStop(1, hexToRgba(colorHex, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, haloRadius, 0, Math.PI * 2);
        ctx.fill();

        // Style "ringed" — BACK ARC (behind the star core for true Saturn-like depth)
        const ringTilt = -0.44 + Math.sin(t * 0.35 + phaseSeed) * 0.03;
        const ringRx = (15.5 + life * 4.5) * zoomScale;
        const ringRy = ringRx * 0.34;
        if (styleId === 'ringed') {
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(ringTilt);
          ctx.strokeStyle = hexToRgba(colorHex, Math.min(0.72, 0.5 * life + 0.12));
          ctx.lineWidth = 1.65 * zoomScale;
          ctx.beginPath();
          ctx.ellipse(0, 0, ringRx, ringRy, 0, Math.PI, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Unlockable style: "halo" — two distinct, crisp concentric outer rings
        if (styleId === 'halo') {
          const r1 = (9.5 + life * 3.2) * zoomScale * (0.98 + 0.02 * breathe);
          const r2 = (16 + life * 4.8) * zoomScale * (0.97 + 0.03 * Math.cos(t * 1.4 + phaseSeed));

          // Crisp solid inner ring
          ctx.strokeStyle = hexToRgba(colorHex, Math.min(0.95, 0.72 * life + 0.12));
          ctx.lineWidth = 1.35 * zoomScale;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, r1, 0, Math.PI * 2);
          ctx.stroke();

          // Distinct dashed outer orbital ring with gentle rotation
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(t * 0.12 + phaseSeed);
          ctx.strokeStyle = hexToRgba(colorHex, Math.min(0.82, 0.56 * life + 0.1));
          ctx.lineWidth = 1.15 * zoomScale;
          ctx.setLineDash([4 * zoomScale, 3.2 * zoomScale]);
          ctx.beginPath();
          ctx.arc(0, 0, r2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Unlockable style: "nova" — crisp high-contrast 6-point starburst needles (alternating long & short)
        if (styleId === 'nova') {
          const longLen = (19 + life * 9 + (isSelected ? 5 : 0)) * zoomScale * (0.94 + 0.08 * breathe);
          const shortLen = longLen * 0.56;
          const shimmer = 0.84 + 0.16 * Math.sin(t * 2.5 + phaseSeed);

          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(t * 0.055 + phaseSeed * 0.25);

          // 6 crisp long needle spikes
          for (let k = 0; k < 6; k += 1) {
            ctx.save();
            ctx.rotate((k * Math.PI) / 3);
            drawTaperedSpike(
              ctx,
              k % 2 === 0 ? longLen : longLen * 0.88,
              (k % 2 === 0 ? 1.75 : 1.45) * zoomScale,
              colorHex,
              Math.min(0.98, 0.88 * life * shimmer + 0.1),
              Math.min(1, 0.96 * life * shimmer + 0.08)
            );
            ctx.restore();
          }

          // 6 shorter offset glint spikes for unmistakable starburst silhouette
          for (let k = 0; k < 6; k += 1) {
            ctx.save();
            ctx.rotate((k * Math.PI) / 3 + Math.PI / 6);
            drawTaperedSpike(
              ctx,
              shortLen,
              1.05 * zoomScale,
              colorHex,
              Math.min(0.85, 0.65 * life * shimmer),
              Math.min(0.85, 0.72 * life * shimmer)
            );
            ctx.restore();
          }
          ctx.restore();
        } else if (life > 0.35 || featured || authorLevel >= 3 || isSelected || isHovered) {
          // Crisp 4-point diffraction sparkle (sharper & higher-contrast for higher ranks / featured stars)
          const levelSpikeBoost =
            authorLevel >= 10 ? 1.38 : authorLevel >= 7 ? 1.28 : authorLevel >= 5 ? 1.22 : authorLevel >= 3 ? 1.12 : 0.95;
          const featuredBoost = featured ? 1.26 : 1.0;
          const spikeLen =
            (9 + life * 9 + (isSelected ? 4 : 0)) *
            levelSpikeBoost *
            featuredBoost *
            zoomScale *
            breathe;
          const spikeHalfW = (featured ? 1.45 : authorLevel >= 5 ? 1.3 : 1.0) * zoomScale;
          const spikeAlpha = Math.min(
            0.98,
            life * 0.88 * (authorLevel >= 5 ? 1.15 : 0.95) + (featured ? 0.22 : 0) + (isSelected ? 0.2 : 0)
          );

          ctx.save();
          ctx.translate(pos.x, pos.y);
          for (let k = 0; k < 4; k += 1) {
            ctx.save();
            ctx.rotate((k * Math.PI) / 2);
            drawTaperedSpike(ctx, spikeLen, spikeHalfW, colorHex, spikeAlpha, Math.min(1, spikeAlpha + 0.06));
            ctx.restore();
          }
          ctx.restore();
        }

        // White-hot inner core (compact size preserved, crisp colored rim)
        const coreGrad = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, coreRadius * 1.55);
        coreGrad.addColorStop(0, '#ffffff');
        coreGrad.addColorStop(0.5, '#ffffff');
        coreGrad.addColorStop(0.75, colorHex);
        coreGrad.addColorStop(1, hexToRgba(colorHex, 0));
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, coreRadius * 1.55, 0, Math.PI * 2);
        ctx.fill();

        // Style "ringed" — FRONT ARC (crosses sharply in front of the core with crisp white specular rim)
        if (styleId === 'ringed') {
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(ringTilt);

          // Main bright colored front ring
          ctx.strokeStyle = hexToRgba(colorHex, Math.min(0.98, 0.85 * life + 0.14));
          ctx.lineWidth = 2.0 * zoomScale;
          ctx.beginPath();
          ctx.ellipse(0, 0, ringRx, ringRy, 0, 0, Math.PI);
          ctx.stroke();

          // Sharp white highlight along the front curve
          ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.8, 0.58 * life + 0.1)})`;
          ctx.lineWidth = 0.85 * zoomScale;
          ctx.beginPath();
          ctx.ellipse(0, 0, ringRx, ringRy, 0, 0.18, Math.PI - 0.18);
          ctx.stroke();

          ctx.restore();
        }

        // Subtle tiny star name/title label beneath the star when zoomed in, hovered, selected, or featured
        if (
          star.title &&
          (isHovered || isSelected || cam.zoom >= 1.12 || (featured && cam.zoom >= 0.85))
        ) {
          ctx.font = `500 ${Math.round(10 * Math.min(1.15, Math.max(0.9, zoomScale)))}px Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          const labelY = pos.y + Math.max(15, haloRadius * 0.42 + 6);
          ctx.fillStyle = `rgba(9, 10, 15, ${featured ? 0.65 : 0.5})`;
          ctx.fillText(star.title, pos.x, labelY + 1);
          ctx.fillStyle = featured
            ? hexToRgba(colorHex, 0.95)
            : hexToRgba(colorHex, isHovered || isSelected ? 0.92 : 0.72);
          ctx.fillText(star.title, pos.x, labelY);
        }

        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [screenToWorld, worldToScreen]);

  // Wheel zoom (non-passive so we can prevent default browser zoom/scroll)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.11 : 0.9;
      adjustZoom(factor, sx, sy);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [adjustZoom]);

  const handlePointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);

    touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchesRef.current.size === 2) {
      const pts = Array.from(touchesRef.current.values());
      lastPinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragRef.current.active = false;
      return;
    }

    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    };
  };

  const handlePointerMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    pointerPosRef.current = { x: sx, y: sy };

    if (touchesRef.current.has(e.pointerId)) {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Pinch-to-zoom for touch devices
    if (touchesRef.current.size === 2) {
      const pts = Array.from(touchesRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDistRef.current && dist > 0) {
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        adjustZoom(dist / lastPinchDistRef.current, midX, midY);
      }
      lastPinchDistRef.current = dist;
      return;
    }

    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      const totalMoved = Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY);
      if (totalMoved > 6) dragRef.current.moved = true;

      if (dragRef.current.moved) {
        const cam = cameraRef.current;
        const next = clampCamera(cam.targetX - dx / cam.zoom, cam.targetY - dy / cam.zoom);
        cam.targetX = next.x;
        cam.targetY = next.y;
        setHoveredName(null);
        hoveredStarIdRef.current = null;
      }

      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      return;
    }

    // Hover star hit-testing
    const hit = findStarAtScreen(sx, sy);
    if (hit) {
      hoveredStarIdRef.current = hit.star.id;
      const profile = dataRef.current.profilesById[hit.star.user_id];
      const userLabel = profile?.username ? `@${profile.username}` : 'A quiet star';
      const label = hit.star.title ? `${hit.star.title} · ${userLabel}` : userLabel;
      setHoveredName(label);
      setHoveredPos({ x: hit.screenX, y: hit.screenY });
      canvas.style.cursor = 'pointer';
    } else {
      hoveredStarIdRef.current = null;
      setHoveredName(null);
      canvas.style.cursor = 'crosshair';
    }
  };

  const handlePointerUp = (e) => {
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    touchesRef.current.delete(e.pointerId);
    if (touchesRef.current.size < 2) lastPinchDistRef.current = null;

    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    dragRef.current.moved = false;

    if (wasMoved) {
      reportCenter();
      return;
    }

    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const hit = findStarAtScreen(sx, sy);
    if (hit) {
      onStarClick?.(hit.star, { x: hit.screenX, y: hit.screenY });
    } else {
      const world = screenToWorld(sx, sy, rect.width, rect.height, cameraRef.current);
      const clamped = {
        x_pos: Math.max(40, Math.min(WORLD_WIDTH - 40, Math.round(world.x))),
        y_pos: Math.max(40, Math.min(WORLD_HEIGHT - 40, Math.round(world.y))),
      };
      onEmptyClick?.(clamped);
    }
  };

  const handlePointerLeave = () => {
    hoveredStarIdRef.current = null;
    setHoveredName(null);
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden select-none touch-none">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-crosshair"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
      />

      {/* Whisper-subtle hover label */}
      {hoveredName && !selectedStarId && (
        <div
          className="pointer-events-none fixed z-10 -translate-x-1/2 -translate-y-full rounded-full border border-white/10 bg-[#0d101c]/80 px-2.5 py-1 text-[11px] tracking-wide text-slate-200/90 backdrop-blur-md"
          style={{
            left: hoveredPos.x,
            top: Math.max(24, hoveredPos.y - 22),
          }}
        >
          {hoveredName}
        </div>
      )}

      {/* Minimal zoom & recenter controls */}
      <div className="fixed right-4 bottom-4 z-20 flex flex-col items-center gap-1.5 sm:right-6 sm:bottom-6">
        <div className="glass-pill flex flex-col overflow-hidden rounded-full">
          <button
            type="button"
            onClick={() => adjustZoom(1.22)}
            aria-label="Zoom in"
            className="flex h-9 w-9 items-center justify-center text-slate-300/80 transition hover:bg-white/6 hover:text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <div className="mx-2 h-px bg-white/8" />
          <span className="py-1 text-center text-[10px] font-medium tabular-nums text-slate-400/80">
            {zoomPercent}%
          </span>
          <div className="mx-2 h-px bg-white/8" />
          <button
            type="button"
            onClick={() => adjustZoom(0.82)}
            aria-label="Zoom out"
            className="flex h-9 w-9 items-center justify-center text-slate-300/80 transition hover:bg-white/6 hover:text-white cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleRecenter}
          title="Recenter sky"
          aria-label="Recenter sky"
          className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-slate-300/80 transition hover:bg-white/6 hover:text-white cursor-pointer"
        >
          <Compass className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
