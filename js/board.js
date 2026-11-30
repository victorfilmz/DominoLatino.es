// =====================================================================
// DominoLatino DO • Motor 2D HiDPI 60FPS (S-Snake Layout + Smooth Camera)
// =====================================================================

export const FELT_PALETTES = {
    emerald: { center: '#136B4B', mid: '#0B4B35', edge: '#05251A' },
    navy:    { center: '#1A3A63', mid: '#102644', edge: '#071324' },
    wine:    { center: '#6D202C', mid: '#48121B', edge: '#22070C' },
};

export const TOURNAMENT_PIP_COLORS = {
    1: '#C81E1E',
    2: '#1D4ED8',
    3: '#047857',
    4: '#854D0E',
    5: '#6D28D9',
    6: '#111827',
};

export const PIP_COORDS_NORM = {
    0: [],
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

export const TILE_L = 76; // Exact 2:1 proportion
export const TILE_W = 38;
export const TILE_GAP = 2;

export function buildHandTileHTML(a, b, pipStyle = 'color') {
    const pipIndices = {
        0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8],
        4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
    };
    const half = (val) => {
        const active = pipIndices[val] || [];
        const col = pipStyle === 'color' ? (TOURNAMENT_PIP_COLORS[val] || '#18181B') : '#18181B';
        let cells = '';
        for (let i = 0; i < 9; i++) {
            cells += active.includes(i)
                ? `<span class="ivory-pip" style="background:${col}"></span>`
                : `<span></span>`;
        }
        return `<div class="ivory-half">${cells}</div>`;
    };
    return `<div class="ivory-tile">${half(a)}${half(b)}</div>`;
}

export class DominoBoardEngine {
    constructor(canvas, settingsRef) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.settings = settingsRef;
        this.feltNoisePattern = null;

        this.cam = {
            x: 0, y: 0, scale: 1,
            targetX: 0, targetY: 0, targetScale: 1,
        };

        this.layoutCache = { placed: [], leftGhost: null, rightGhost: null };
        this.flyingAnim = null;
        this.ripples = [];
        this.hoveredGhostSide = null;

        // Current snapshot data from room
        this.boardChain = [];
        this.leftEnd = null;
        this.rightEnd = null;
        this.activeGhostSides = { left: false, right: false };
        this.previewTile = { a: 0, b: 1 };

        this.buildFeltNoisePattern();
        this.startLoop();
    }

    buildFeltNoisePattern() {
        const off = document.createElement('canvas');
        off.width = 64;
        off.height = 64;
        const octx = off.getContext('2d');
        const img = octx.createImageData(64, 64);
        for (let i = 0; i < img.data.length; i += 4) {
            const v = Math.random() > 0.5 ? 255 : 0;
            img.data[i] = v;
            img.data[i + 1] = v;
            img.data[i + 2] = v;
            img.data[i + 3] = Math.floor(Math.random() * 11);
        }
        octx.putImageData(img, 0, 0);
        this.feltNoisePattern = this.ctx.createPattern(off, 'repeat');
    }

    resizeCanvas(instant = true) {
        if (!this.canvas || !this.canvas.parentElement) return;
        const rect = this.canvas.parentElement.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.recomputeLayoutAndCamera(instant);
    }

    // Converts chronological room.boardChain (root, left, right) into ordered array with anchor
    buildOrderedBoard(chain) {
        if (!chain || chain.length === 0) return { ordered: [], anchorIdx: -1 };
        const ordered = [];
        let anchorIdx = 0;

        chain.forEach((item, idx) => {
            if (idx === 0 || item.side === 'root') {
                ordered.push({
                    a: item.a,
                    b: item.b,
                    isAnchor: true,
                    placedAt: item.placedAt || 0,
                    raw: item
                });
                anchorIdx = 0;
            } else if (item.side === 'left') {
                // On left arm: stepTile uses connectVal = tile.b and outwardVal = tile.a
                ordered.unshift({
                    a: item.outVal,
                    b: item.inVal,
                    isAnchor: false,
                    placedAt: item.placedAt || 0,
                    raw: item
                });
                anchorIdx++;
            } else {
                // On right arm: stepTile uses connectVal = tile.a and outwardVal = tile.b
                ordered.push({
                    a: item.inVal,
                    b: item.outVal,
                    isAnchor: false,
                    placedAt: item.placedAt || 0,
                    raw: item
                });
            }
        });
        return { ordered, anchorIdx };
    }

    computeSnakeLayout(customChain = null) {
        const chainToUse = customChain || this.boardChain;
        const placed = [];
        if (!chainToUse || chainToUse.length === 0) {
            return {
                placed,
                leftGhost: { x: 0, y: 0, angle: 0, side: 'left', matchVal: null },
                rightGhost: null,
            };
        }

        const { ordered, anchorIdx } = this.buildOrderedBoard(chainToUse);
        const anchor = ordered[anchorIdx];
        const anchorDouble = anchor.a === anchor.b;

        placed[anchorIdx] = {
            tile: anchor,
            x: 0,
            y: 0,
            angle: anchorDouble ? Math.PI / 2 : 0,
            v1: anchor.a,
            v2: anchor.b,
            isDouble: anchorDouble,
        };

        const rect = this.canvas.getBoundingClientRect();
        const isPortrait = rect.height > rect.width * 1.05;
        const LIMIT_X = isPortrait ? 145 : 235;
        const anchorHalfX = anchorDouble ? TILE_W / 2 : TILE_L / 2;

        const buildArm = (indices, side) => {
            const isRight = side === 'right';
            let dir = isRight ? 'R' : 'L';
            let cursorX = isRight ? anchorHalfX : -anchorHalfX;
            let cursorY = 0;
            let lastTileWasDouble = anchorDouble;
            let bendPhase = 0;

            const stepTile = (tile, isGhost = false) => {
                const isDouble = tile.a === tile.b;
                const connectVal = isRight ? tile.a : tile.b;
                const outwardVal = isRight ? tile.b : tile.a;

                if (bendPhase === 0 && !isDouble) {
                    if (isRight && cursorX >= LIMIT_X) {
                        const prevHalfY = lastTileWasDouble ? TILE_L / 2 : TILE_W / 2;
                        cursorX = cursorX - TILE_W / 2;
                        cursorY = cursorY + prevHalfY;
                        dir = 'D';
                        bendPhase = 1;
                    } else if (!isRight && cursorX <= -LIMIT_X) {
                        const prevHalfY = lastTileWasDouble ? TILE_L / 2 : TILE_W / 2;
                        cursorX = cursorX + TILE_W / 2;
                        cursorY = cursorY - prevHalfY;
                        dir = 'U';
                        bendPhase = 1;
                    }
                } else if (bendPhase === 1) {
                    if (isRight) {
                        cursorX = cursorX + TILE_W / 2;
                        cursorY = cursorY + TILE_W / 2 + TILE_GAP;
                        dir = 'L';
                    } else {
                        cursorX = cursorX - TILE_W / 2;
                        cursorY = cursorY - TILE_W / 2 - TILE_GAP;
                        dir = 'R';
                    }
                    bendPhase = 2;
                } else if (bendPhase === 2 && !isDouble) {
                    if (isRight && cursorX <= -LIMIT_X) {
                        const prevHalfY = lastTileWasDouble ? TILE_L / 2 : TILE_W / 2;
                        cursorX = cursorX + TILE_W / 2;
                        cursorY = cursorY + prevHalfY;
                        dir = 'D';
                        bendPhase = 3;
                    } else if (!isRight && cursorX >= LIMIT_X) {
                        const prevHalfY = lastTileWasDouble ? TILE_L / 2 : TILE_W / 2;
                        cursorX = cursorX - TILE_W / 2;
                        cursorY = cursorY - prevHalfY;
                        dir = 'U';
                        bendPhase = 3;
                    }
                } else if (bendPhase === 3) {
                    if (isRight) {
                        cursorX = cursorX - TILE_W / 2;
                        cursorY = cursorY + TILE_W / 2 + TILE_GAP;
                        dir = 'R';
                    } else {
                        cursorX = cursorX + TILE_W / 2;
                        cursorY = cursorY - TILE_W / 2 - TILE_GAP;
                        dir = 'L';
                    }
                    bendPhase = 4;
                }

                const span = isDouble ? TILE_W : TILE_L;
                const halfSpan = span / 2;
                let cx = cursorX;
                let cy = cursorY;
                let angle = 0;

                if (dir === 'R') {
                    cx = cursorX + TILE_GAP + halfSpan;
                    cursorX = cx + halfSpan;
                    angle = isDouble ? Math.PI / 2 : 0;
                } else if (dir === 'L') {
                    cx = cursorX - TILE_GAP - halfSpan;
                    cursorX = cx - halfSpan;
                    angle = isDouble ? Math.PI / 2 : Math.PI;
                } else if (dir === 'D') {
                    cy = cursorY + TILE_GAP + halfSpan;
                    cursorY = cy + halfSpan;
                    angle = isDouble ? 0 : Math.PI / 2;
                } else if (dir === 'U') {
                    cy = cursorY - TILE_GAP - halfSpan;
                    cursorY = cy - halfSpan;
                    angle = isDouble ? 0 : -Math.PI / 2;
                }

                lastTileWasDouble = isDouble;

                return {
                    tile,
                    x: cx,
                    y: cy,
                    angle,
                    v1: connectVal,
                    v2: outwardVal,
                    isDouble,
                    side,
                    isGhost,
                };
            };

            indices.forEach(idx => {
                placed[idx] = stepTile(ordered[idx], false);
            });

            const ghost = stepTile(this.previewTile || { a: 0, b: 1 }, true);
            ghost.matchVal = isRight ? this.rightEnd : this.leftEnd;
            return ghost;
        };

        const rightIndices = [];
        for (let i = anchorIdx + 1; i < ordered.length; i++) rightIndices.push(i);

        const leftIndices = [];
        for (let i = anchorIdx - 1; i >= 0; i--) leftIndices.push(i);

        const rightGhost = buildArm(rightIndices, 'right');
        const leftGhost = buildArm(leftIndices, 'left');

        return { placed, leftGhost, rightGhost, ordered, anchorIdx };
    }

    updateBoardState({ boardChain, leftEnd, rightEnd, activeGhostSides, previewTile, instant = false }) {
        this.boardChain = boardChain || [];
        this.leftEnd = leftEnd;
        this.rightEnd = rightEnd;
        if (activeGhostSides) this.activeGhostSides = activeGhostSides;
        if (previewTile) this.previewTile = previewTile;
        this.recomputeLayoutAndCamera(instant);
    }

    recomputeLayoutAndCamera(instant = false) {
        this.layoutCache = this.computeSnakeLayout();

        const rect = this.canvas.getBoundingClientRect();
        const vw = rect.width || 360;
        const vh = rect.height || 360;

        let minX = -90, maxX = 90, minY = -70, maxY = 70;
        this.layoutCache.placed.forEach(p => {
            if (!p) return;
            minX = Math.min(minX, p.x - 46);
            maxX = Math.max(maxX, p.x + 46);
            minY = Math.min(minY, p.y - 46);
            maxY = Math.max(maxY, p.y + 46);
        });

        if (this.activeGhostSides.left && this.layoutCache.leftGhost) {
            minX = Math.min(minX, this.layoutCache.leftGhost.x - 46);
            maxX = Math.max(maxX, this.layoutCache.leftGhost.x + 46);
            minY = Math.min(minY, this.layoutCache.leftGhost.y - 46);
            maxY = Math.max(maxY, this.layoutCache.leftGhost.y + 46);
        }
        if (this.activeGhostSides.right && this.layoutCache.rightGhost) {
            minX = Math.min(minX, this.layoutCache.rightGhost.x - 46);
            maxX = Math.max(maxX, this.layoutCache.rightGhost.x + 46);
            minY = Math.min(minY, this.layoutCache.rightGhost.y - 46);
            maxY = Math.max(maxY, this.layoutCache.rightGhost.y + 46);
        }

        const contentW = Math.max(180, maxX - minX + 34);
        const contentH = Math.max(140, maxY - minY + 34);
        const fitScale = Math.min(1.16, (vw * 0.90) / contentW, (vh * 0.88) / contentH);

        this.cam.targetX = (minX + maxX) / 2;
        this.cam.targetY = (minY + maxY) / 2;
        this.cam.targetScale = Math.max(0.42, Math.min(1.16, fitScale));

        if (instant) {
            this.cam.x = this.cam.targetX;
            this.cam.y = this.cam.targetY;
            this.cam.scale = this.cam.targetScale;
        }
    }

    screenToWorld(clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        const wx = (sx - rect.width / 2) / this.cam.scale + this.cam.x;
        const wy = (sy - rect.height / 2) / this.cam.scale + this.cam.y;
        return { x: wx, y: wy };
    }

    detectGhostHit(clientX, clientY) {
        const w = this.screenToWorld(clientX, clientY);
        const hitRadius = 56;

        if (this.boardChain.length === 0 && (this.activeGhostSides.left || this.activeGhostSides.root) && this.layoutCache.leftGhost) {
            if (Math.hypot(w.x - this.layoutCache.leftGhost.x, w.y - this.layoutCache.leftGhost.y) <= hitRadius * 1.4) {
                return 'root';
            }
            return null;
        }

        let bestSide = null;
        let bestDist = hitRadius;

        if (this.activeGhostSides.left && this.layoutCache.leftGhost) {
            const d = Math.hypot(w.x - this.layoutCache.leftGhost.x, w.y - this.layoutCache.leftGhost.y);
            if (d < bestDist) { bestDist = d; bestSide = 'left'; }
        }
        if (this.activeGhostSides.right && this.layoutCache.rightGhost) {
            const d = Math.hypot(w.x - this.layoutCache.rightGhost.x, w.y - this.layoutCache.rightGhost.y);
            if (d < bestDist) { bestDist = d; bestSide = 'right'; }
        }
        return bestSide;
    }

    triggerTileFlight({ newChain, side, startClientX, startClientY, onLanded }) {
        const fullLayout = this.computeSnakeLayout(newChain);
        const targetIdx = side === 'left' ? 0 : fullLayout.placed.length - 1;
        const targetSlot = fullLayout.placed[targetIdx];
        if (!targetSlot) {
            if (onLanded) onLanded();
            return;
        }

        const startWorld = this.screenToWorld(startClientX, startClientY);
        this.flyingAnim = {
            fromX: startWorld.x,
            fromY: startWorld.y,
            fromAngle: targetSlot.angle - 0.35,
            toX: targetSlot.x,
            toY: targetSlot.y,
            toAngle: targetSlot.angle,
            v1: targetSlot.v1,
            v2: targetSlot.v2,
            startTime: performance.now(),
            duration: 245,
            onDone: () => {
                this.ripples.push({ x: targetSlot.x, y: targetSlot.y, startTime: performance.now() });
                if (onLanded) onLanded();
            }
        };
    }

    roundRectPath(c, x, y, w, h, r) {
        c.beginPath();
        c.moveTo(x + r, y);
        c.arcTo(x + w, y, x + w, y + h, r);
        c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r);
        c.arcTo(x, y, x + w, y, r);
        c.closePath();
    }

    drawHalfPips(c, cx, cy, areaW, areaH, val, scaleBoost) {
        const coords = PIP_COORDS_NORM[val] || [];
        if (coords.length === 0) return;

        const pipR = 3.25 * scaleBoost;
        const stepX = areaW * 0.36;
        const stepY = areaH * 0.36;
        const pipColor = this.settings.pipStyle === 'color'
            ? (TOURNAMENT_PIP_COLORS[val] || '#18181B')
            : '#18181B';

        coords.forEach(([nx, ny]) => {
            const px = cx + nx * stepX;
            const py = cy + ny * stepY;

            c.beginPath();
            c.arc(px, py + 0.7, pipR, 0, Math.PI * 2);
            c.fillStyle = 'rgba(255, 255, 255, 0.78)';
            c.fill();

            c.beginPath();
            c.arc(px, py, pipR, 0, Math.PI * 2);
            c.fillStyle = pipColor;
            c.fill();

            c.beginPath();
            c.arc(px, py - 0.5, pipR * 0.72, Math.PI * 1.1, Math.PI * 1.9);
            c.strokeStyle = 'rgba(0, 0, 0, 0.35)';
            c.lineWidth = 0.8;
            c.stroke();
        });
    }

    drawIvoryTile2D(c, x, y, angle, v1, v2, scaleBoost = 1) {
        const L = TILE_L * scaleBoost;
        const W = TILE_W * scaleBoost;
        const halfL = L / 2;
        const halfW = W / 2;
        const rad = 6 * scaleBoost;
        const thickness = 3.6 * scaleBoost;

        // 1. Soft cast shadow
        c.save();
        c.translate(x + 1.5, y + 6.5);
        c.rotate(angle);
        this.roundRectPath(c, -halfL, -halfW, L, W, rad);
        c.fillStyle = 'rgba(0, 0, 0, 0.36)';
        c.shadowColor = 'rgba(0, 0, 0, 0.42)';
        c.shadowBlur = 9;
        c.shadowOffsetY = 2;
        c.fill();
        c.restore();

        // 2. Bottom ivory thickness edge
        c.save();
        c.translate(x, y + thickness);
        c.rotate(angle);
        this.roundRectPath(c, -halfL, -halfW, L, W, rad);
        c.fillStyle = '#C9BFA8';
        c.fill();
        c.strokeStyle = '#AFA38B';
        c.lineWidth = 0.8;
        c.stroke();
        c.restore();

        // 3. Top polished ivory face
        c.save();
        c.translate(x, y);
        c.rotate(angle);

        this.roundRectPath(c, -halfL, -halfW, L, W, rad);
        const grad = c.createLinearGradient(-halfL, -halfW, halfL, halfW);
        grad.addColorStop(0, '#FDFCF7');
        grad.addColorStop(0.55, '#F5F0E4');
        grad.addColorStop(1, '#EAE3D2');
        c.fillStyle = grad;
        c.fill();

        c.strokeStyle = '#D5CCB8';
        c.lineWidth = 1.1;
        c.stroke();

        // Engraved center divider
        c.beginPath();
        c.moveTo(0, -halfW + 5);
        c.lineTo(0, halfW - 5);
        c.strokeStyle = '#A6987D';
        c.lineWidth = 1.3;
        c.stroke();

        c.beginPath();
        c.moveTo(1.2, -halfW + 5);
        c.lineTo(1.2, halfW - 5);
        c.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        c.lineWidth = 0.8;
        c.stroke();

        this.drawHalfPips(c, -halfL / 2, 0, halfL * 0.66, W * 0.66, v1, scaleBoost);
        this.drawHalfPips(c, halfL / 2, 0, halfL * 0.66, W * 0.66, v2, scaleBoost);

        // Center brass spinner pin
        const pinGrad = c.createRadialGradient(-0.8, -0.8, 0.3, 0, 0, 2.8 * scaleBoost);
        pinGrad.addColorStop(0, '#FFF4C2');
        pinGrad.addColorStop(0.55, '#D4AF37');
        pinGrad.addColorStop(1, '#85640D');
        c.beginPath();
        c.arc(0, 0, 2.6 * scaleBoost, 0, Math.PI * 2);
        c.fillStyle = pinGrad;
        c.fill();

        c.restore();
    }

    drawGhostZone(c, ghost, time, isHovered = false) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 0.006);
        const L = TILE_L;
        const W = TILE_W;

        c.save();
        c.translate(ghost.x, ghost.y);
        c.rotate(ghost.angle);

        this.roundRectPath(c, -L / 2, -W / 2, L, W, 7);
        c.fillStyle = isHovered
            ? 'rgba(212, 175, 55, 0.38)'
            : `rgba(212, 175, 55, ${0.12 + pulse * 0.14})`;
        c.fill();

        c.setLineDash([6, 4]);
        c.strokeStyle = isHovered
            ? '#FDE047'
            : `rgba(248, 227, 163, ${0.65 + pulse * 0.35})`;
        c.lineWidth = isHovered ? 2.6 : 2;
        c.shadowColor = 'rgba(212, 175, 55, 0.65)';
        c.shadowBlur = isHovered ? 18 : 10;
        c.stroke();
        c.setLineDash([]);
        c.restore();

        if (ghost.matchVal !== null && ghost.matchVal !== undefined) {
            c.save();
            c.translate(ghost.x, ghost.y);
            c.beginPath();
            c.arc(0, 0, 12, 0, Math.PI * 2);
            c.fillStyle = isHovered ? '#FDE047' : 'rgba(15, 18, 24, 0.85)';
            c.fill();
            c.strokeStyle = '#D4AF37';
            c.lineWidth = 1.4;
            c.stroke();

            c.fillStyle = isHovered ? '#141004' : '#F8E3A3';
            c.font = '800 12px Outfit, sans-serif';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(String(ghost.matchVal), 0, 0.5);
            c.restore();
        }
    }

    startLoop() {
        const renderFrame = (time) => {
            const rect = this.canvas.getBoundingClientRect();
            const vw = rect.width;
            const vh = rect.height;
            if (vw > 0 && vh > 0) {
                const ctx = this.ctx;
                this.cam.x += (this.cam.targetX - this.cam.x) * 0.12;
                this.cam.y += (this.cam.targetY - this.cam.y) * 0.12;
                this.cam.scale += (this.cam.targetScale - this.cam.scale) * 0.12;

                // 1. Felt Background
                const pal = FELT_PALETTES[this.settings.felt] || FELT_PALETTES.emerald;
                const bgGrad = ctx.createRadialGradient(vw * 0.5, vh * 0.46, 20, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.78);
                bgGrad.addColorStop(0, pal.center);
                bgGrad.addColorStop(0.58, pal.mid);
                bgGrad.addColorStop(1, pal.edge);
                ctx.fillStyle = bgGrad;
                ctx.fillRect(0, 0, vw, vh);

                if (this.feltNoisePattern) {
                    ctx.fillStyle = this.feltNoisePattern;
                    ctx.fillRect(0, 0, vw, vh);
                }

                // Club Emblem Watermark
                ctx.save();
                ctx.translate(vw / 2, vh / 2);
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = 'rgba(248, 227, 163, 0.08)';
                ctx.font = '900 22px Outfit, sans-serif';
                ctx.fillText('DOMINOLATINO', 0, -6);
                ctx.font = '700 9px "Plus Jakarta Sans", sans-serif';
                ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
                ctx.fillText('CLUB OFICIAL • REPÚBLICA DOMINICANA', 0, 12);
                ctx.restore();

                // 2. Camera Transform
                ctx.save();
                ctx.translate(vw / 2, vh / 2);
                ctx.scale(this.cam.scale, this.cam.scale);
                ctx.translate(-this.cam.x, -this.cam.y);

                // Ripples
                this.ripples = this.ripples.filter(r => time - r.startTime < 520);
                this.ripples.forEach(r => {
                    const p = (time - r.startTime) / 520;
                    const radius = 16 + p * 54;
                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
                    ctx.strokeStyle = `rgba(248, 227, 163, ${(1 - p) * 0.72})`;
                    ctx.lineWidth = 2.2 * (1 - p * 0.5);
                    ctx.stroke();
                    ctx.restore();
                });

                // Placed Tiles
                this.layoutCache.placed.forEach(p => {
                    if (!p) return;
                    let boost = 1;
                    if (p.tile.placedAt) {
                        const dt = time - p.tile.placedAt;
                        if (dt >= 0 && dt < 220) {
                            boost = 1 + Math.sin((dt / 220) * Math.PI) * 0.08;
                        }
                    }
                    this.drawIvoryTile2D(ctx, p.x, p.y, p.angle, p.v1, p.v2, boost);
                });

                // Ghost Drop Zones
                if (this.boardChain.length === 0 && (this.activeGhostSides.left || this.activeGhostSides.root) && this.layoutCache.leftGhost) {
                    this.drawGhostZone(ctx, this.layoutCache.leftGhost, time, this.hoveredGhostSide === 'root' || this.hoveredGhostSide === 'left');
                } else {
                    if (this.activeGhostSides.left && this.layoutCache.leftGhost) {
                        this.drawGhostZone(ctx, this.layoutCache.leftGhost, time, this.hoveredGhostSide === 'left');
                    }
                    if (this.activeGhostSides.right && this.layoutCache.rightGhost) {
                        this.drawGhostZone(ctx, this.layoutCache.rightGhost, time, this.hoveredGhostSide === 'right');
                    }
                }

                // Flying Tile Animation
                if (this.flyingAnim) {
                    const elapsed = time - this.flyingAnim.startTime;
                    const t = Math.min(1, elapsed / this.flyingAnim.duration);
                    const ease = 1 - Math.pow(1 - t, 3);
                    const curX = this.flyingAnim.fromX + (this.flyingAnim.toX - this.flyingAnim.fromX) * ease;
                    const curY = this.flyingAnim.fromY + (this.flyingAnim.toY - this.flyingAnim.fromY) * ease;
                    const curAngle = this.flyingAnim.fromAngle + (this.flyingAnim.toAngle - this.flyingAnim.fromAngle) * ease;
                    const arcScale = 1 + Math.sin(t * Math.PI) * 0.16;

                    this.drawIvoryTile2D(ctx, curX, curY, curAngle, this.flyingAnim.v1, this.flyingAnim.v2, arcScale);

                    if (t >= 1) {
                        const done = this.flyingAnim.onDone;
                        this.flyingAnim = null;
                        if (done) done();
                    }
                }

                ctx.restore();
            }
            requestAnimationFrame(renderFrame);
        };
        requestAnimationFrame(renderFrame);
    }
}
