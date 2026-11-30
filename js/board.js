// =====================================================================
// DominoLatino.es — Motor Gráfico Canvas 2D (Mobile-First Pro)
// =====================================================================

export const PIP_COLORS = {
    0: '#1c1917',
    1: '#2563eb',
    2: '#15803d',
    3: '#dc2626',
    4: '#d97706',
    5: '#7c3aed',
    6: '#0f766e'
};

export const PIP_LAYOUTS = {
    0: [],
    1: [[0, 0]],
    2: [[-0.58, -0.58], [0.58, 0.58]],
    3: [[-0.58, -0.58], [0, 0], [0.58, 0.58]],
    4: [[-0.58, -0.58], [0.58, -0.58], [-0.58, 0.58], [0.58, 0.58]],
    5: [[-0.58, -0.58], [0.58, -0.58], [0, 0], [-0.58, 0.58], [0.58, 0.58]],
    6: [[-0.58, -0.64], [0.58, -0.64], [-0.58, 0], [0.58, 0], [-0.58, 0.64], [0.58, 0.64]]
};

export function createTileSVG(a, b, useColoredPips = false) {
    const colA = useColoredPips ? PIP_COLORS[a] : '#171717';
    const colB = useColoredPips ? PIP_COLORS[b] : '#171717';
    const uid = `${a}${b}_${Math.floor(Math.random() * 99999)}`;

    const drawPips = (val, cx, cy, size, col) => (PIP_LAYOUTS[val] || []).map(([px, py]) => {
        const x = cx + px * (size * 0.36);
        const y = cy + py * (size * 0.36);
        const r = size * 0.112;
        return `
            <circle cx="${x}" cy="${y + 0.6}" r="${r}" fill="rgba(255,255,255,0.55)"/>
            <circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/>
        `;
    }).join('');

    return `
    <svg viewBox="0 0 46 88" class="w-[40px] h-[74px] sm:w-[46px] sm:h-[84px] block pointer-events-none">
        <defs>
            <radialGradient id="pin_${uid}" cx="35%" cy="35%" r="65%">
                <stop offset="0%" stop-color="#fef08a"/>
                <stop offset="60%" stop-color="#cda250"/>
                <stop offset="100%" stop-color="#713f12"/>
            </radialGradient>
        </defs>
        <line x1="5" y1="44" x2="41" y2="44" stroke="#857150" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="23" cy="44" r="3.4" fill="url(#pin_${uid})" stroke="#422006" stroke-width="0.6"/>
        ${drawPips(a, 23, 22, 35, colA)}
        ${drawPips(b, 23, 66, 35, colB)}
    </svg>`;
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function drawHalfPips(ctx, val, cx, cy, boxSize, rot90, useColoredPips) {
    const col = useColoredPips ? PIP_COLORS[val] : '#171717';
    const rad = boxSize * 0.098;
    const spread = boxSize * 0.31;
    (PIP_LAYOUTS[val] || []).forEach(([px, py]) => {
        const x = cx + (rot90 ? -py : px) * spread;
        const y = cy + (rot90 ? px : py) * spread;
        ctx.beginPath();
        ctx.arc(x, y + 0.65, rad, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
    });
}

function drawTile3D(ctx, x, y, w, h, orient, v1, v2, isLast, useColoredPips, isGhost = false, isHovered = false) {
    ctx.save();
    ctx.translate(x, y);
    const r = Math.min(w, h) * 0.16;

    if (isGhost) {
        ctx.shadowColor = isHovered ? 'rgba(34,197,94,0.95)' : 'rgba(74,222,128,0.75)';
        ctx.shadowBlur = isHovered ? 24 : 14;
        ctx.fillStyle = isHovered ? 'rgba(34,197,94,0.34)' : 'rgba(34,197,94,0.16)';
        roundRect(ctx, -w / 2, -h / 2, w, h, r);
        ctx.fill();
        ctx.lineWidth = isHovered ? 3 : 2;
        ctx.setLineDash(isHovered ? [] : [5, 4]);
        ctx.strokeStyle = isHovered ? '#4ade80' : '#86efac';
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        return;
    }

    // Extrusión 3D + sombra realista sobre el paño
    ctx.shadowColor = 'rgba(0,0,0,0.68)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 1.5;
    ctx.shadowOffsetY = 4.5;

    const depth = Math.max(3, Math.min(w, h) * 0.14);
    ctx.fillStyle = '#927f5e';
    roundRect(ctx, -w / 2 + 1, -h / 2 + depth, w, h, r);
    ctx.fill();

    // Cara superior de marfil
    ctx.shadowColor = 'transparent';
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    grad.addColorStop(0, '#fffdf9');
    grad.addColorStop(0.55, '#f9f2e2');
    grad.addColorStop(1, '#e3d5b8');
    ctx.fillStyle = grad;
    roundRect(ctx, -w / 2, -h / 2, w, h, r);
    ctx.fill();

    // Borde dorado si es la última ficha jugada
    ctx.lineWidth = isLast ? 2.6 : 1.1;
    ctx.strokeStyle = isLast ? '#f5d078' : '#d2c2a3';
    ctx.stroke();

    // Línea divisoria central
    ctx.beginPath();
    if (orient === 'V') {
        ctx.moveTo(-w * 0.38, 0);
        ctx.lineTo(w * 0.38, 0);
    } else {
        ctx.moveTo(0, -h * 0.38);
        ctx.lineTo(0, h * 0.38);
    }
    ctx.strokeStyle = '#7c6a4c';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Perno de bronce central
    const pr = Math.min(w, h) * 0.068;
    ctx.beginPath();
    ctx.arc(0, 0, pr, 0, Math.PI * 2);
    ctx.fillStyle = '#cda250';
    ctx.fill();

    if (orient === 'V') {
        drawHalfPips(ctx, v1, 0, -h / 4, w, false, useColoredPips);
        drawHalfPips(ctx, v2, 0, h / 4, w, false, useColoredPips);
    } else {
        drawHalfPips(ctx, v1, -w / 4, 0, h, true, useColoredPips);
        drawHalfPips(ctx, v2, w / 4, 0, h, true, useColoredPips);
    }

    ctx.restore();
}

export function renderDominoBoard({ canvas, ctx, containerRect, room, dragState, useColoredPips }) {
    const viewW = containerRect.width;
    const viewH = containerRect.height;
    ctx.clearRect(0, 0, viewW, viewH);

    if (!room) return;
    const chain = room.boardChain || [];
    const S = Math.max(20, Math.min(34, Math.min(viewW, viewH) * 0.072));
    const L = S * 2;
    const gap = 2.2;

    dragState.dropZones = [];

    // Mesa vacía (primera ficha)
    if (chain.length === 0) {
        if (dragState.active && dragState.validSides.includes('root') && dragState.tile) {
            const isD = dragState.tile.a === dragState.tile.b;
            ctx.save();
            ctx.translate(viewW / 2, viewH / 2);
            drawTile3D(
                ctx, 0, 0,
                isD ? S : L, isD ? L : S,
                isD ? 'V' : 'H',
                dragState.tile.a, dragState.tile.b,
                false, useColoredPips, true, dragState.hoveredSide === 'root'
            );
            ctx.restore();
            dragState.dropZones.push({
                side: 'root',
                sx: containerRect.left + viewW / 2,
                sy: containerRect.top + viewH / 2
            });
        }
        return;
    }

    const marginX = Math.max(46, viewW * 0.13);
    const marginY = Math.max(58, viewH * 0.15);
    const minX = -viewW / 2 + marginX;
    const maxX = viewW / 2 - marginX;
    const minY = -viewH / 2 + marginY;
    const maxY = viewH / 2 - marginY;

    const root = chain[0];
    const leftTiles = chain.filter(t => t.side === 'left');
    const rightTiles = chain.filter(t => t.side === 'right');
    const lastT = chain[chain.length - 1];
    const items = [];

    const rDbl = root.a === root.b;
    const rw = rDbl ? S : L;
    const rh = rDbl ? L : S;
    items.push({
        x: 0, y: 0, w: rw, h: rh,
        orient: rDbl ? 'V' : 'H',
        v1: root.a, v2: root.b,
        isLast: root === lastT
    });

    function buildBranch(tiles, startDir, sx, sy) {
        let dir = startDir;
        let cx = sx;
        let cy = sy;

        const step = (tile, pushIt = true) => {
            let turned = false;
            if (dir === 'E' && cx + L > maxX) { dir = cy > 0 ? 'N' : 'S'; turned = true; }
            else if (dir === 'W' && cx - L < minX) { dir = cy < 0 ? 'S' : 'N'; turned = true; }
            else if (dir === 'S' && cy + L > maxY) { dir = cx < 0 ? 'E' : 'W'; turned = true; }
            else if (dir === 'N' && cy - L < minY) { dir = cx > 0 ? 'W' : 'E'; turned = true; }

            const perp = tile.isDouble && !turned;
            let w, h, orient, v1, v2, x, y;

            if (dir === 'E') {
                orient = perp ? 'V' : 'H';
                w = orient === 'H' ? L : S;
                h = orient === 'H' ? S : L;
                x = cx + gap + w / 2;
                y = cy;
                cx = x + w / 2;
                v1 = tile.inVal;
                v2 = tile.outVal;
            } else if (dir === 'W') {
                orient = perp ? 'V' : 'H';
                w = orient === 'H' ? L : S;
                h = orient === 'H' ? S : L;
                x = cx - gap - w / 2;
                y = cy;
                cx = x - w / 2;
                v1 = tile.outVal;
                v2 = tile.inVal;
            } else if (dir === 'S') {
                orient = perp ? 'H' : 'V';
                w = orient === 'V' ? S : L;
                h = orient === 'V' ? L : S;
                x = cx;
                y = cy + gap + h / 2;
                cy = y + h / 2;
                v1 = tile.inVal;
                v2 = tile.outVal;
            } else {
                orient = perp ? 'H' : 'V';
                w = orient === 'V' ? S : L;
                h = orient === 'V' ? L : S;
                x = cx;
                y = cy - gap - h / 2;
                cy = y - h / 2;
                v1 = tile.outVal;
                v2 = tile.inVal;
            }

            const obj = { x, y, w, h, orient, v1, v2, isLast: tile === lastT };
            if (pushIt) items.push(obj);
            return obj;
        };

        tiles.forEach(t => step(t, true));
        return { step };
    }

    const leftB = buildBranch(leftTiles, 'W', -rw / 2, 0);
    const rightB = buildBranch(rightTiles, 'E', rw / 2, 0);

    const ghosts = [];
    if (dragState.active && dragState.tile) {
        const t = dragState.tile;
        if (dragState.validSides.includes('left')) {
            const g = leftB.step({
                a: t.a, b: t.b,
                inVal: room.leftEnd,
                outVal: t.a === room.leftEnd ? t.b : t.a,
                isDouble: t.a === t.b
            }, false);
            g.side = 'left';
            ghosts.push(g);
        }
        if (dragState.validSides.includes('right')) {
            const g = rightB.step({
                a: t.a, b: t.b,
                inVal: room.rightEnd,
                outVal: t.a === room.rightEnd ? t.b : t.a,
                isDouble: t.a === t.b
            }, false);
            g.side = 'right';
            ghosts.push(g);
        }
    }

    // Auto-Zoom inteligente para que nunca se corte una ficha en pantallas pequeñas
    let minBx = Infinity, maxBx = -Infinity, minBy = Infinity, maxBy = -Infinity;
    [...items, ...ghosts].forEach(it => {
        minBx = Math.min(minBx, it.x - it.w / 2);
        maxBx = Math.max(maxBx, it.x + it.w / 2);
        minBy = Math.min(minBy, it.y - it.h / 2);
        maxBy = Math.max(maxBy, it.y + it.h / 2);
    });

    const contentW = Math.max(1, maxBx - minBx + 36);
    const contentH = Math.max(1, maxBy - minBy + 36);
    const scale = Math.min(1.12, Math.min((viewW - 24) / contentW, (viewH - 36) / contentH));
    const offX = (minBx + maxBx) / 2;
    const offY = (minBy + maxBy) / 2;

    ctx.save();
    ctx.translate(viewW / 2, viewH / 2);
    ctx.scale(scale, scale);
    ctx.translate(-offX, -offY);

    items.forEach(it => {
        drawTile3D(ctx, it.x, it.y, it.w, it.h, it.orient, it.v1, it.v2, it.isLast, useColoredPips, false, false);
    });

    ghosts.forEach(g => {
        drawTile3D(ctx, g.x, g.y, g.w, g.h, g.orient, g.v1, g.v2, false, useColoredPips, true, dragState.hoveredSide === g.side);
        dragState.dropZones.push({
            side: g.side,
            sx: containerRect.left + viewW / 2 + (g.x - offX) * scale,
            sy: containerRect.top + viewH / 2 + (g.y - offY) * scale
        });
    });

    ctx.restore();
}
