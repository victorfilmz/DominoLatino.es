// =====================================================================
// DominoLatino.es — Controlador Principal Multijugador (Firebase Realtime)
// =====================================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
    getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc,
    onSnapshot, collection
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

import { DominoAudioEngine } from "./audio.js";
import { createTileSVG, renderDominoBoard } from "./board.js";
import {
    handPoints, calculateEloDelta, generateRoomCode,
    dealHandIntoRoom, getPlayableSides, awardTeamScore, resolveRoundState
} from "./rules.js";

const FIREBASE_CONFIG = {
    apiKey: "AIzaSyBx4Yx-gw8uato5e-hbwO7Y9iqZRdx3Wrg",
    authDomain: "dominolatino.firebaseapp.com",
    projectId: "dominolatino",
    storageBucket: "dominolatino.firebasestorage.app",
    messagingSenderId: "115535110129",
    appId: "1:115535110129:web:dominolatino"
};

const APP_ID = "dominolatino-es";
const audio = new DominoAudioEngine();

let db = null;
let auth = null;
let currentUser = null;

const pubCol = (name) => collection(db, 'artifacts', APP_ID, 'public', 'data', name);
const pubDoc = (name, id) => doc(db, 'artifacts', APP_ID, 'public', 'data', name, id);

// Estado global
let myProfile = {
    uid: '',
    displayName: localStorage.getItem('domino_nick') || `Tigre_${Math.floor(100 + Math.random() * 899)}`,
    elo1v1: 1200,
    elo2v2: 1200,
    wins: 0,
    losses: 0,
    updatedAt: Date.now()
};

let allProfiles = [];
let allRooms = [];
let allQueue = [];
let roomFilter = 'all';
let roomConfig = { mode: '2v2', points: '200', privacy: 'public' };

const tournaments = [
    {
        id: 'TOR1',
        name: 'Torneo Nocturno DO',
        mode: '2 vs 2 • 200 pts',
        prize: '+150 ELO & Trofeo Oro',
        players: 46,
        maxPlayers: 64,
        startsIn: 'Empieza en 01:42',
        featured: true,
        joined: false
    },
    {
        id: 'TOR2',
        name: 'Copa Dominicana 2v2',
        mode: '2 vs 2 • Eliminatoria',
        prize: '+250 ELO & Insignia VIP',
        players: 28,
        maxPlayers: 32,
        startsIn: 'Hoy • 10:00 PM',
        featured: false,
        joined: false
    },
    {
        id: 'TOR3',
        name: 'Relámpago 1v1',
        mode: '1 vs 1 • 100 pts con pozo',
        prize: '+90 ELO & Racha x2',
        players: 14,
        maxPlayers: 16,
        startsIn: 'En 25 minutos',
        featured: false,
        joined: false
    }
];

let matchmakingMode = null;
let matchmakingTimer = null;
let currentRoomId = null;
let currentRoomData = null;
let roomUnsub = null;
let shotClockTimer = null;
let lastChatTs = 0;
let lastChainLen = 0;
let lastEloRoomId = null;

let useColoredPips = false;
let pendingTileChoice = null;
let localHandOrderIds = [];

// Drag & Drop State
const canvas = document.getElementById('dominoCanvas');
const ctx = canvas.getContext('2d');
const canvasBox = document.getElementById('canvasContainer');

let dragState = {
    active: false, tile: null, fromIdx: -1, startX: 0, startY: 0,
    moved: false, validSides: [], hoveredSide: null, dropZones: [], sourceEl: null
};

// =====================================================================
// UTILIDADES UI & TOASTS
// =====================================================================
export function showToast(message, tone = 'emerald') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const toneClass = tone === 'gold'
        ? 'border-gold-400/35 bg-[#1D160B]/95 text-gold-200'
        : 'border-emerald-400/35 bg-[#0B1E17]/95 text-emerald-200';

    toast.className = `pointer-events-auto px-4 py-2.5 rounded-2xl border backdrop-blur-md shadow-xl text-xs font-semibold tracking-tight transition-all duration-300 opacity-0 -translate-y-2 ${toneClass}`;
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => {
        toast.classList.remove('opacity-0', '-translate-y-2');
    });

    setTimeout(() => {
        toast.classList.add('opacity-0', '-translate-y-2');
        setTimeout(() => toast.remove(), 260);
    }, 2800);
}
window.showToast = showToast;

function getInitials(name) {
    const parts = (name || 'DL').trim().split(/\s+/);
    return ((parts[0]?.[0] || 'D') + (parts[1]?.[0] || parts[0]?.[1] || 'L')).toUpperCase();
}

function getLeagueName(elo) {
    if (elo >= 1800) return 'Diamante';
    if (elo >= 1500) return 'Platino I';
    if (elo >= 1300) return 'Oro I';
    if (elo >= 1150) return 'Oro II';
    return 'Bronce';
}

function copyToClipboard(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast(`📋 ${label}: ${text}`, 'emerald')).catch(() => fallbackCopy(text, label));
    } else {
        fallbackCopy(text, label);
    }
}

function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(`📋 ${label}: ${text}`, 'emerald'); } catch (e) {}
    document.body.removeChild(ta);
}

function showView(id) {
    ['viewLobby', 'viewWaiting', 'viewGame'].forEach(v => {
        document.getElementById(v).classList.toggle('hidden', v !== id);
    });
    if (id === 'viewGame') setTimeout(resizeAndRenderBoard, 60);
}

// =====================================================================
// NAVEGACIÓN DE PESTAÑAS Y BOTTOM SHEET DEL LOBBY
// =====================================================================
window.switchTab = function (tabName) {
    const views = ['jugar', 'salas', 'torneos', 'ranking'];
    views.forEach(v => {
        const el = document.getElementById(`view-${v}`);
        if (el) el.classList.toggle('hidden', v !== tabName);
    });

    document.querySelectorAll('.nav-tab').forEach(btn => {
        const isTarget = btn.getAttribute('data-tab') === tabName;
        const glow = btn.querySelector('.nav-glow');
        if (isTarget) {
            btn.classList.add('text-gold-300');
            btn.classList.remove('text-stone-400');
            if (glow) glow.classList.remove('hidden');
        } else {
            btn.classList.remove('text-gold-300');
            btn.classList.add('text-stone-400');
            if (glow) glow.classList.add('hidden');
        }
    });

    const sc = document.getElementById('main-scroll');
    if (sc) sc.scrollTop = 0;
};

window.setRoomFilter = function (filter) {
    roomFilter = filter;
    ['all', '2v2', '1v1'].forEach(f => {
        const btn = document.getElementById(`filter-${f}`);
        if (!btn) return;
        btn.className = f === filter
            ? 'room-filter-btn px-4 py-1.5 rounded-full text-xs font-bold transition-all bg-gold-400 text-stone-950 shadow-gold-glow'
            : 'room-filter-btn px-4 py-1.5 rounded-full text-xs font-bold transition-all bg-white/[0.06] text-stone-300 border border-white/[0.08]';
    });
    renderPublicRooms();
};

window.openCreateRoomSheet = function () {
    const overlay = document.getElementById('create-room-overlay');
    const backdrop = document.getElementById('create-room-backdrop');
    const panel = document.getElementById('create-room-panel');

    overlay.classList.remove('hidden');
    requestAnimationFrame(() => {
        backdrop.classList.remove('opacity-0');
        panel.classList.remove('translate-y-full');
    });
};

window.closeCreateRoomSheet = function () {
    const overlay = document.getElementById('create-room-overlay');
    const backdrop = document.getElementById('create-room-backdrop');
    const panel = document.getElementById('create-room-panel');

    backdrop.classList.add('opacity-0');
    panel.classList.add('translate-y-full');
    setTimeout(() => overlay.classList.add('hidden'), 260);
};

window.selectRoomOption = function (group, value) {
    roomConfig[group] = value;
    const prefix = group === 'mode' ? 'opt-mode-' : group === 'points' ? 'opt-pts-' : 'opt-priv-';
    const classSelector = group === 'mode' ? '.room-opt-mode' : group === 'points' ? '.room-opt-pts' : '.room-opt-priv';

    document.querySelectorAll(classSelector).forEach(btn => {
        btn.classList.remove('border-gold-400/50', 'bg-gold-500/15', 'text-gold-200');
        btn.classList.add('border-white/10', 'bg-white/[0.04]', 'text-stone-300');
    });

    const activeBtn = document.getElementById(`${prefix}${value}`);
    if (activeBtn) {
        activeBtn.classList.remove('border-white/10', 'bg-white/[0.04]', 'text-stone-300');
        activeBtn.classList.add('border-gold-400/50', 'bg-gold-500/15', 'text-gold-200');
    }
};

window.toggleTournament = function (id) {
    const target = tournaments.find(t => t.id === id);
    if (!target) return;
    target.joined = !target.joined;
    target.players += target.joined ? 1 : -1;
    renderTournaments();
    showToast(
        target.joined ? `Inscrito en ${target.name} ✓` : `Inscripción cancelada en ${target.name}`,
        target.joined ? 'emerald' : 'gold'
    );
};

// =====================================================================
// INICIALIZACIÓN FIREBASE
// =====================================================================
async function initApp() {
    renderTournaments();
    startPromoCountdown();

    try {
        const app = initializeApp(FIREBASE_CONFIG);
        auth = getAuth(app);
        db = getFirestore(app);

        let localUid = localStorage.getItem('domino_client_uid');
        if (!localUid) {
            localUid = 'usr_' + Math.random().toString(36).substring(2, 10);
            localStorage.setItem('domino_client_uid', localUid);
        }

        try {
            const cred = await signInAnonymously(auth);
            currentUser = cred.user;
        } catch (err) {
            currentUser = { uid: localUid, isAnonymous: true };
        }

        await loadOrCreateProfile();
        startGlobalListeners();
        startPresenceHeartbeat();

        const invite = new URLSearchParams(window.location.search).get('mesa');
        if (invite && invite.length >= 4) {
            joinRoomById(invite.toUpperCase());
        }
    } catch (e) {
        console.error('Init error:', e);
        showToast('Error inicializando conexión en tiempo real.', 'gold');
    }
}

async function loadOrCreateProfile() {
    const ref = pubDoc('profiles', currentUser.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
        myProfile = { ...myProfile, ...snap.data(), uid: currentUser.uid };
    } else {
        myProfile.uid = currentUser.uid;
        await setDoc(ref, myProfile, { merge: true });
    }
    renderProfileHeader();
}

function renderProfileHeader() {
    const elo = Math.max(myProfile.elo1v1 || 1200, myProfile.elo2v2 || 1200);
    document.getElementById('lobbyAvatar').textContent = getInitials(myProfile.displayName);
    document.getElementById('lobbyName').textContent = myProfile.displayName;
    document.getElementById('myEloBadge').textContent = elo;
    document.getElementById('myLeagueBadge').textContent = getLeagueName(elo);
    document.getElementById('myWinsBadge').textContent = myProfile.wins || 0;
}

function startPresenceHeartbeat() {
    const beat = async () => {
        if (!db || !currentUser) return;
        try {
            await setDoc(pubDoc('presence', currentUser.uid), {
                uid: currentUser.uid,
                displayName: myProfile.displayName,
                lastSeen: Date.now()
            }, { merge: true });
        } catch (e) {}
    };
    beat();
    setInterval(beat, 12000);
}

function startGlobalListeners() {
    onSnapshot(pubCol('presence'), (snap) => {
        const now = Date.now();
        let active = 0;
        snap.forEach(d => {
            const data = d.data();
            if (data && (now - (data.lastSeen || 0)) < 45000) active++;
        });
        document.getElementById('onlineCount').textContent = Math.max(1, active);
    }, () => {});

    onSnapshot(pubCol('profiles'), (snap) => {
        allProfiles = [];
        snap.forEach(d => {
            const data = d.data();
            if (data && data.displayName) allProfiles.push(data);
            if (d.id === currentUser.uid) {
                myProfile = { ...myProfile, ...data, uid: currentUser.uid };
                renderProfileHeader();
            }
        });
        renderRanking();
    }, () => {});

    onSnapshot(pubCol('rooms'), (snap) => {
        allRooms = [];
        const now = Date.now();
        snap.forEach(d => {
            const r = d.data();
            if (r && r.status === 'waiting' && (now - (r.updatedAt || 0)) < 7200000) {
                allRooms.push(r);
            }
        });
        renderPublicRooms();
    }, () => {});

    onSnapshot(pubCol('matchmakingQueue'), (snap) => {
        const now = Date.now();
        allQueue = [];
        snap.forEach(d => {
            const q = d.data();
            if (q && (now - (q.joinedAt || 0)) < 180000) allQueue.push(q);
        });
        handleQueueUpdate();
    }, () => {});
}

// =====================================================================
// BÚSQUEDA RÁPIDA (MODAL CON FICHA FLOTANTE Y SLOTS EN VIVO)
// =====================================================================
function renderMatchmakingSlots(filled, total) {
    const container = document.getElementById('mm-slots');
    if (!container) return;
    let html = '';
    for (let i = 0; i < total; i++) {
        const isFilled = i < filled;
        html += `
          <div class="w-10 h-10 rounded-full flex items-center justify-center border transition-all duration-300 ${
            isFilled
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
              : 'bg-white/[0.04] border-dashed border-white/20 text-stone-500'
          }">
            ${isFilled
              ? `<span class="font-display font-bold text-xs">${i === 0 ? getInitials(myProfile.displayName) : 'P' + (i + 1)}</span>`
              : `<span class="text-xs">?</span>`
            }
          </div>
        `;
    }
    container.innerHTML = html;
}

async function startMatchmaking(mode) {
    if (!db || !currentUser) return showToast('Conectando con Firebase...', 'gold');
    if (matchmakingMode) await cancelMatchmaking();

    matchmakingMode = mode;
    const maxP = mode === '1v1' ? 2 : 4;
    document.getElementById('mm-title').textContent = mode === '1v1' ? 'Duelo 1 vs 1' : 'Partida Rápida 2 vs 2';
    document.getElementById('mm-subtitle').textContent = mode === '1v1' ? '1v1 • 100 pts con pozo' : '2v2 • 200 pts';
    document.getElementById('mm-status').textContent = 'Buscando jugadores reales en la cola...';
    document.getElementById('mm-timer').textContent = '00:00';
    renderMatchmakingSlots(1, maxP);
    document.getElementById('matchmaking-modal').classList.remove('hidden');

    const startT = Date.now();
    clearInterval(matchmakingTimer);
    matchmakingTimer = setInterval(() => {
        const s = Math.floor((Date.now() - startT) / 1000);
        const mm = String(Math.floor(s / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        document.getElementById('mm-timer').textContent = `${mm}:${ss}`;
    }, 1000);

    await setDoc(pubDoc('matchmakingQueue', currentUser.uid), {
        uid: currentUser.uid,
        displayName: myProfile.displayName,
        elo: mode === '1v1' ? myProfile.elo1v1 : myProfile.elo2v2,
        mode,
        joinedAt: Date.now(),
        assignedRoom: null
    });
}

async function cancelMatchmaking() {
    matchmakingMode = null;
    clearInterval(matchmakingTimer);
    document.getElementById('matchmaking-modal').classList.add('hidden');
    if (db && currentUser) {
        await deleteDoc(pubDoc('matchmakingQueue', currentUser.uid)).catch(() => {});
    }
}

async function handleQueueUpdate() {
    const q1 = allQueue.filter(x => x.mode === '1v1' && !x.assignedRoom);
    const q2 = allQueue.filter(x => x.mode === '2v2' && !x.assignedRoom);
    document.getElementById('q1Count').textContent = q1.length;
    document.getElementById('q2Count').textContent = q2.length;

    if (!matchmakingMode || !currentUser) return;

    const myEntry = allQueue.find(x => x.uid === currentUser.uid);
    if (myEntry && myEntry.assignedRoom) {
        const target = myEntry.assignedRoom;
        await cancelMatchmaking();
        await openRoomRealtime(target);
        return;
    }

    const same = allQueue.filter(x => x.mode === matchmakingMode && !x.assignedRoom)
                         .sort((a, b) => a.joinedAt - b.joinedAt);
    const needed = matchmakingMode === '1v1' ? 2 : 4;
    renderMatchmakingSlots(Math.max(1, same.length), needed);

    if (same.length >= needed && same[0].uid === currentUser.uid) {
        document.getElementById('mm-status').textContent = '¡Mesa completa! Iniciando partida...';
        const group = same.slice(0, needed);
        const code = generateRoomCode();
        const players = group.map((g, idx) => ({
            seat: idx,
            uid: g.uid,
            displayName: g.displayName,
            elo: g.elo || 1200,
            ready: true,
            hand: []
        }));

        const payload = buildRoomPayload({
            roomId: code,
            hostUid: currentUser.uid,
            hostName: myProfile.displayName,
            mode: matchmakingMode,
            targetScore: matchmakingMode === '1v1' ? 100 : 200,
            ruleset: 'casual',
            visibility: 'private',
            players,
            autoStart: true
        });

        await setDoc(pubDoc('rooms', code), payload);
        for (const g of group) {
            await setDoc(pubDoc('matchmakingQueue', g.uid), { assignedRoom: code }, { merge: true });
        }
        await cancelMatchmaking();
        await openRoomRealtime(code);
        showToast(`⚡ ¡Partida encontrada! Mesa #${code}`, 'emerald');
    }
}

// =====================================================================
// SALAS, CREACIÓN, RANKING Y TORNEOS
// =====================================================================
function buildRoomPayload({ roomId, hostUid, hostName, mode, targetScore, ruleset, visibility, players = null, autoStart = false }) {
    const maxPlayers = mode === '1v1' ? 2 : 4;
    const room = {
        roomId,
        hostUid,
        hostName,
        mode,
        maxPlayers,
        targetScore: Number(targetScore) || 100,
        ruleset: ruleset || 'casual',
        visibility: visibility || 'public',
        status: 'waiting',
        players: players || [{
            seat: 0,
            uid: hostUid,
            displayName: hostName,
            elo: mode === '1v1' ? myProfile.elo1v1 : myProfile.elo2v2,
            ready: false,
            hand: []
        }],
        handNumber: 1,
        scores: { teamA: 0, teamB: 0 },
        carryoverPoints: 0,
        boneyard: [],
        boardChain: [],
        leftEnd: null,
        rightEnd: null,
        turnSeat: 0,
        starterSeat: 0,
        turnStartedAt: Date.now(),
        consecutivePasses: 0,
        lastChat: null,
        roundSummary: null,
        updatedAt: Date.now()
    };
    if (autoStart) dealHandIntoRoom(room, null);
    return room;
}

async function createCustomRoom() {
    if (!db || !currentUser) return showToast('Conectando con Firebase...', 'gold');
    if (matchmakingMode) await cancelMatchmaking();

    const code = generateRoomCode();
    const payload = buildRoomPayload({
        roomId: code,
        hostUid: currentUser.uid,
        hostName: myProfile.displayName,
        mode: roomConfig.mode,
        targetScore: roomConfig.points,
        ruleset: 'casual',
        visibility: roomConfig.privacy
    });

    await setDoc(pubDoc('rooms', code), payload);
    window.closeCreateRoomSheet();
    await openRoomRealtime(code);
    showToast(`✓ Mesa #${code} creada con éxito`, 'emerald');
}

async function joinRoomById(code) {
    if (!db || !currentUser) return;
    const clean = (code || '').trim().toUpperCase().replace(/^#/, '');
    if (clean.length < 4) return showToast('Ingresa un código de mesa válido', 'gold');
    if (matchmakingMode) await cancelMatchmaking();

    const ref = pubDoc('rooms', clean);
    const snap = await getDoc(ref);
    if (!snap.exists()) return showToast(`No existe ninguna mesa con el código ${clean}`, 'gold');

    const room = snap.data();
    const players = room.players || [];
    const alreadyIn = players.some(p => p.uid === currentUser.uid);

    if (!alreadyIn) {
        if (room.status !== 'waiting') return showToast('Esta partida ya comenzó', 'gold');
        if (players.length >= room.maxPlayers) return showToast('Esta mesa ya está llena', 'gold');
        players.push({
            seat: players.length,
            uid: currentUser.uid,
            displayName: myProfile.displayName,
            elo: room.mode === '1v1' ? myProfile.elo1v1 : myProfile.elo2v2,
            ready: false,
            hand: []
        });
        await updateDoc(ref, { players, updatedAt: Date.now() });
    }
    await openRoomRealtime(clean);
}
window.joinRoomById = joinRoomById;

function renderTableCard(r) {
    const is2v2 = r.mode === '2v2';
    const badgeClass = is2v2
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
        : 'bg-sky-500/15 text-sky-300 border-sky-400/25';

    const cur = r.players?.length || 1;
    const max = r.maxPlayers || (is2v2 ? 4 : 2);
    let dotsHtml = '';
    for (let i = 0; i < max; i++) {
        const filled = i < cur;
        dotsHtml += `<span class="w-2 h-2 rounded-full ${filled ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]' : 'bg-white/15 border border-white/15'}"></span>`;
    }

    return `
      <div class="glass-card rounded-2xl p-3 flex items-center justify-between gap-2.5">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="font-bold text-[13px] text-white truncate">Mesa de ${r.hostName} (#${r.roomId})</span>
            <span class="shrink-0 text-[10px] font-extrabold px-1.5 py-0.5 rounded border ${badgeClass}">${r.mode}</span>
          </div>
          <div class="flex items-center gap-2 mt-1 text-[11px] text-stone-400 font-medium">
            <span>${r.targetScore} pts</span>
            <span class="text-white/20">•</span>
            <div class="flex items-center gap-1">
              ${dotsHtml}
              <span class="ml-0.5 font-display font-bold text-stone-200">${cur}/${max}</span>
            </div>
          </div>
        </div>
        <button onclick="window.joinRoomById('${r.roomId}')" class="btn-3d-dark shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold text-gold-300 hover:text-gold-200">
          Unirse
        </button>
      </div>
    `;
}

function renderPublicRooms() {
    const open = allRooms.filter(r => r.visibility === 'public' && r.status === 'waiting' && (r.players?.length || 0) < r.maxPlayers);
    document.getElementById('activeTablesCount').textContent = open.length;

    const homeContainer = document.getElementById('home-tables-list');
    const salasContainer = document.getElementById('salas-list');

    if (open.length === 0) {
        const emptyHtml = `
          <div class="glass-card rounded-2xl p-4 text-center space-y-2">
            <p class="text-xs text-stone-300 font-semibold">No hay mesas públicas esperando jugadores en este instante.</p>
            <button onclick="window.openCreateRoomSheet()" class="btn-3d-dark px-3.5 py-1.5 rounded-xl text-xs font-bold text-gold-300">
              + Crear la primera mesa abierta
            </button>
          </div>`;
        if (homeContainer) homeContainer.innerHTML = emptyHtml;
        if (salasContainer) salasContainer.innerHTML = emptyHtml;
        return;
    }

    if (homeContainer) homeContainer.innerHTML = open.slice(0, 3).map(renderTableCard).join('');

    const filtered = roomFilter === 'all' ? open : open.filter(r => r.mode === roomFilter);
    if (salasContainer) {
        salasContainer.innerHTML = filtered.length > 0
            ? filtered.map(renderTableCard).join('')
            : `<div class="glass-card rounded-2xl p-4 text-center text-xs text-stone-400">No hay mesas abiertas con el filtro ${roomFilter}.</div>`;
    }
}

function renderTournaments() {
    const container = document.getElementById('torneos-list');
    if (!container) return;
    container.innerHTML = tournaments.map(t => {
        const pct = Math.round((t.players / t.maxPlayers) * 100);
        const btnHtml = t.joined
            ? `<button onclick="window.toggleTournament('${t.id}')" class="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 active:scale-95 transition-transform">Inscrito ✓</button>`
            : `<button onclick="window.toggleTournament('${t.id}')" class="btn-3d-gold px-4 py-2 rounded-xl font-display font-extrabold text-xs uppercase tracking-wide">Inscribirme</button>`;

        return `
          <div class="glass-card rounded-2xl p-4 ${t.featured ? 'border-gold-400/35 bg-gradient-to-br from-[#241B0E]/90 to-[#14110E]/95' : ''}">
            <div class="flex items-start justify-between gap-2 mb-2">
              <div>
                <div class="flex items-center gap-1.5">
                  <h3 class="font-display font-extrabold text-[15px] text-white">${t.name}</h3>
                  ${t.featured ? '<span class="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-gold-400/20 text-gold-300 border border-gold-400/30">Destacado</span>' : ''}
                </div>
                <p class="text-[11px] text-stone-400 font-medium mt-0.5">${t.mode} • ${t.startsIn}</p>
              </div>
            </div>
            <div class="inline-flex items-center gap-1.5 text-[11px] font-bold text-gold-300 bg-gold-500/10 border border-gold-400/20 px-2.5 py-1 rounded-lg mb-3">
              <span>🏆 Premio: ${t.prize}</span>
            </div>
            <div class="flex items-center justify-between gap-3">
              <div class="flex-1">
                <div class="flex justify-between text-[10px] font-semibold text-stone-400 mb-1">
                  <span>Cupos</span>
                  <span class="font-display text-stone-200">${t.players}/${t.maxPlayers}</span>
                </div>
                <div class="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div class="h-full rounded-full bg-gradient-to-r from-emerald-400 to-gold-400 transition-all duration-300" style="width: ${pct}%"></div>
                </div>
              </div>
              ${btnHtml}
            </div>
          </div>
        `;
    }).join('');
}

function renderRanking() {
    const podiumEl = document.getElementById('podium-container');
    const listEl = document.getElementById('ranking-list');
    if (!podiumEl || !listEl) return;

    const sorted = [...allProfiles].sort((a, b) => {
        const ea = Math.max(a.elo1v1 || 1200, a.elo2v2 || 1200);
        const eb = Math.max(b.elo1v1 || 1200, b.elo2v2 || 1200);
        return eb - ea;
    });

    const p1 = sorted[0] || { displayName: 'ElCapicúa', elo1v1: 1500 };
    const p2 = sorted[1] || { displayName: 'JuanM_RD', elo1v1: 1400 };
    const p3 = sorted[2] || { displayName: 'LaChama08', elo1v1: 1350 };

    const getElo = p => Math.max(p.elo1v1 || 1200, p.elo2v2 || 1200);

    podiumEl.innerHTML = `
      <!-- 2nd Place -->
      <div class="glass-card rounded-2xl p-2.5 text-center border-slate-300/20 flex flex-col items-center">
        <div class="relative mb-1.5">
          <div class="w-12 h-12 rounded-full p-[2px] bg-gradient-to-b from-slate-200 to-slate-500">
            <div class="w-full h-full rounded-full bg-[#191715] flex items-center justify-center font-display font-bold text-xs text-slate-200">${getInitials(p2.displayName)}</div>
          </div>
          <span class="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-slate-300 text-stone-950 font-display font-black text-[11px] flex items-center justify-center shadow">2</span>
        </div>
        <div class="font-bold text-xs text-white truncate w-full mt-1">${p2.displayName}</div>
        <div class="font-display font-bold text-[11px] text-slate-300">${getElo(p2)} ELO</div>
      </div>

      <!-- 1st Place -->
      <div class="relative rounded-2xl p-3 text-center border border-gold-400/40 bg-gradient-to-b from-gold-500/20 via-[#1E180F] to-[#14110E] shadow-gold-glow flex flex-col items-center -mt-3">
        <svg class="w-5 h-5 text-gold-300 mb-1 drop-shadow-[0_0_8px_rgba(245,196,81,0.7)]" viewBox="0 0 24 24" fill="currentColor">
          <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z"/>
        </svg>
        <div class="relative mb-1.5">
          <div class="w-14 h-14 rounded-full p-[2.5px] bg-gradient-to-b from-gold-200 via-gold-400 to-amber-600 shadow-gold-glow">
            <div class="w-full h-full rounded-full bg-[#1C160C] flex items-center justify-center font-display font-extrabold text-sm text-gold-300">${getInitials(p1.displayName)}</div>
          </div>
          <span class="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-gold-400 text-stone-950 font-display font-black text-[11px] flex items-center justify-center shadow">1</span>
        </div>
        <div class="font-extrabold text-xs text-gold-200 truncate w-full mt-1">${p1.displayName}</div>
        <div class="font-display font-black text-xs text-gold-300">${getElo(p1)} ELO</div>
      </div>

      <!-- 3rd Place -->
      <div class="glass-card rounded-2xl p-2.5 text-center border-amber-700/30 flex flex-col items-center">
        <div class="relative mb-1.5">
          <div class="w-12 h-12 rounded-full p-[2px] bg-gradient-to-b from-amber-500 to-amber-800">
            <div class="w-full h-full rounded-full bg-[#191512] flex items-center justify-center font-display font-bold text-xs text-amber-300">${getInitials(p3.displayName)}</div>
          </div>
          <span class="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-amber-600 text-white font-display font-black text-[11px] flex items-center justify-center shadow">3</span>
        </div>
        <div class="font-bold text-xs text-white truncate w-full mt-1">${p3.displayName}</div>
        <div class="font-display font-bold text-[11px] text-amber-400">${getElo(p3)} ELO</div>
      </div>
    `;

    listEl.innerHTML = sorted.slice(3, 25).map((p, idx) => {
        const rank = idx + 4;
        const elo = getElo(p);
        return `
        <div class="glass-card rounded-2xl p-3 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <span class="font-display font-extrabold text-sm text-stone-400 w-7 text-center">#${rank}</span>
            <div class="w-9 h-9 rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center font-display font-bold text-xs text-stone-200">
              ${getInitials(p.displayName)}
            </div>
            <div>
              <div class="font-bold text-xs text-white">${p.displayName}</div>
              <div class="text-[10px] text-stone-400">${getLeagueName(elo)} • ${p.wins || 0} victorias</div>
            </div>
          </div>
          <div class="font-display font-extrabold text-sm text-gold-300">${elo}</div>
        </div>`;
    }).join('');

    const myIdx = sorted.findIndex(p => p.uid === currentUser?.uid);
    const myElo = getElo(myProfile);
    document.getElementById('myRankPos').textContent = `#${myIdx >= 0 ? myIdx + 1 : 1}`;
    document.getElementById('myRankInitials').textContent = getInitials(myProfile.displayName);
    document.getElementById('myRankName').textContent = myProfile.displayName;
    document.getElementById('myRankMeta').textContent = `${getLeagueName(myElo)} • ${myProfile.wins || 0} victorias`;
    document.getElementById('myRankElo').textContent = myElo;
}

// =====================================================================
// SALA DE ESPERA Y SINCRONIZACIÓN DE PARTIDA
// =====================================================================
async function openRoomRealtime(code) {
    if (roomUnsub) roomUnsub();
    currentRoomId = code;
    lastChatTs = Date.now();
    lastChainLen = 0;

    roomUnsub = onSnapshot(pubDoc('rooms', code), (snap) => {
        if (!snap.exists()) {
            showToast('La sala fue cerrada.', 'gold');
            returnToLobby();
            return;
        }
        currentRoomData = snap.data();
        onRoomUpdated(currentRoomData);
    });
}

function getMySeat(room) {
    if (!room?.players || !currentUser) return -1;
    return room.players.findIndex(p => p.uid === currentUser.uid);
}

function onRoomUpdated(room) {
    const mySeat = getMySeat(room);
    if (mySeat === -1) return returnToLobby();

    if (room.status === 'waiting') {
        showView('viewWaiting');
        renderWaitingRoom(room, mySeat);

        const full = room.players.length === room.maxPlayers;
        const allReady = full && room.players.every(p => p.ready);
        if (allReady && mySeat === 0) {
            const next = JSON.parse(JSON.stringify(room));
            dealHandIntoRoom(next, null);
            setDoc(pubDoc('rooms', room.roomId), next).catch(console.error);
        }
    } else {
        showView('viewGame');
        renderGameUI(room, mySeat);
    }
}

function renderWaitingRoom(room, mySeat) {
    document.getElementById('waitCode').textContent = room.roomId;
    document.getElementById('waitMeta').textContent = `${room.mode.toUpperCase()} • Meta ${room.targetScore} pts • ${room.visibility === 'private' ? 'Privada' : 'Pública'}`;

    const seats = document.getElementById('waitSeats');
    let html = '';
    for (let i = 0; i < room.maxPlayers; i++) {
        const p = room.players[i];
        if (p) {
            const isMe = p.uid === currentUser.uid;
            html += `
            <div class="glass-card rounded-2xl p-3.5 flex items-center justify-between ${p.ready ? 'border-emerald-400/50' : ''}">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-full bg-gold-500/20 border border-gold-400/40 text-gold-300 font-display font-black text-xs flex items-center justify-center">
                  ${getInitials(p.displayName)}
                </div>
                <div>
                  <div class="text-xs font-bold text-white">${p.displayName} ${isMe ? '<span class="text-gold-300">(Tú)</span>' : ''}</div>
                  <div class="text-[10px] text-stone-400 font-display">ELO ${p.elo || 1200}</div>
                </div>
              </div>
              <span class="text-[11px] font-bold px-2.5 py-1 rounded-xl ${p.ready ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35' : 'bg-white/[0.06] text-stone-400'}">
                ${p.ready ? '✓ Listo' : 'Esperando'}
              </span>
            </div>`;
        } else {
            html += `
            <div class="glass-card rounded-2xl p-3.5 flex items-center gap-3 opacity-60 border-dashed">
              <div class="w-10 h-10 rounded-full bg-white/[0.04] border border-dashed border-white/20 text-stone-500 flex items-center justify-center text-xs">?</div>
              <div class="text-xs text-stone-400">Asiento libre — Esperando jugador humano...</div>
            </div>`;
        }
    }
    seats.innerHTML = html;

    const me = room.players[mySeat];
    const btn = document.getElementById('btnToggleReady');
    if (me && me.ready) {
        btn.textContent = 'Cancelar Listo';
        btn.className = 'btn-3d-emerald flex-1 py-3.5 rounded-2xl font-display font-black text-sm uppercase tracking-wider';
    } else {
        btn.textContent = '✓ Estoy Listo';
        btn.className = 'btn-3d-gold flex-1 py-3.5 rounded-2xl font-display font-black text-sm uppercase tracking-wider';
    }
}

async function toggleReady() {
    if (!db || !currentRoomData) return;
    const players = JSON.parse(JSON.stringify(currentRoomData.players));
    const idx = players.findIndex(p => p.uid === currentUser.uid);
    if (idx === -1) return;
    players[idx].ready = !players[idx].ready;
    await updateDoc(pubDoc('rooms', currentRoomId), { players, updatedAt: Date.now() });
}

async function leaveWaitRoom() {
    if (!db || !currentRoomData) return returnToLobby();
    const ref = pubDoc('rooms', currentRoomId);
    const rem = (currentRoomData.players || []).filter(p => p.uid !== currentUser.uid);
    if (rem.length === 0) {
        await deleteDoc(ref).catch(() => {});
    } else {
        rem.forEach((p, idx) => p.seat = idx);
        await updateDoc(ref, { players: rem, hostUid: rem[0].uid, hostName: rem[0].displayName, updatedAt: Date.now() }).catch(() => {});
    }
    returnToLobby();
}

function returnToLobby() {
    if (roomUnsub) { roomUnsub(); roomUnsub = null; }
    clearInterval(shotClockTimer);
    currentRoomId = null;
    currentRoomData = null;
    pendingTileChoice = null;
    document.getElementById('modalResult').classList.add('hidden');
    showView('viewLobby');
}

// =====================================================================
// ACCIONES DE PARTIDA EN TIEMPO REAL
// =====================================================================
async function playTileAction(tileId, chosenSide, fromDrag = false) {
    if (!db || !currentRoomData || currentRoomData.status !== 'playing') return;
    const mySeat = getMySeat(currentRoomData);
    if (mySeat !== currentRoomData.turnSeat) return showToast('Espera tu turno', 'gold');

    const room = JSON.parse(JSON.stringify(currentRoomData));
    const me = room.players[mySeat];
    const tileIdx = me.hand.findIndex(t => t.id === tileId);
    if (tileIdx === -1) return;

    const tile = me.hand[tileIdx];
    const validSides = getPlayableSides(tile, room);
    if (validSides.length === 0) return showToast('Esa ficha no encaja', 'gold');

    const side = validSides.includes(chosenSide) ? chosenSide : validSides[0];
    me.hand.splice(tileIdx, 1);

    const prevL = room.leftEnd;
    const prevR = room.rightEnd;
    let isCapicua = false;

    if (side === 'root') {
        room.leftEnd = tile.a;
        room.rightEnd = tile.b;
        room.boardChain.push({ a: tile.a, b: tile.b, side: 'root', inVal: tile.a, outVal: tile.b, isDouble: tile.a === tile.b, playedBy: mySeat });
    } else if (side === 'left') {
        const matchVal = room.leftEnd;
        const outVal = tile.a === matchVal ? tile.b : tile.a;
        if (me.hand.length === 0 && tile.a !== tile.b && prevL !== null && prevR !== null) {
            if ((tile.a === prevL && tile.b === prevR) || (tile.b === prevL && tile.a === prevR)) isCapicua = true;
        }
        room.leftEnd = outVal;
        room.boardChain.push({ a: tile.a, b: tile.b, side: 'left', inVal: matchVal, outVal, isDouble: tile.a === tile.b, playedBy: mySeat });
    } else if (side === 'right') {
        const matchVal = room.rightEnd;
        const outVal = tile.a === matchVal ? tile.b : tile.a;
        if (me.hand.length === 0 && tile.a !== tile.b && prevL !== null && prevR !== null) {
            if ((tile.a === prevL && tile.b === prevR) || (tile.b === prevL && tile.a === prevR)) isCapicua = true;
        }
        room.rightEnd = outVal;
        room.boardChain.push({ a: tile.a, b: tile.b, side: 'right', inVal: matchVal, outVal, isDouble: tile.a === tile.b, playedBy: mySeat });
    }

    room.consecutivePasses = 0;
    room.updatedAt = Date.now();
    pendingTileChoice = null;
    document.getElementById('branchBanner').classList.add('hidden');

    const heavy = tile.a === tile.b || me.hand.length === 0 || fromDrag;
    audio.clack(heavy);
    if (heavy) triggerTableSlam();
    if (isCapicua) triggerCallout('🔥 ¡CAPICÚA! 🔥', `${me.displayName} cierra por ambas puntas`);

    if (me.hand.length === 0) {
        resolveRoundState(room, 'domino', mySeat, isCapicua);
        await setDoc(pubDoc('rooms', room.roomId), room);
        return;
    }

    const pozoEmpty = (room.boneyard || []).length === 0;
    const trancado = pozoEmpty && room.players.every(p => p.hand.every(t => getPlayableSides(t, room).length === 0));
    if (trancado) {
        triggerCallout('🔒 ¡TRANQUE! 🔒', 'Contando pintas restantes');
        resolveRoundState(room, 'trancado', mySeat, false);
        await setDoc(pubDoc('rooms', room.roomId), room);
        return;
    }

    room.turnSeat = (mySeat + 1) % room.maxPlayers;
    room.turnStartedAt = Date.now();
    await setDoc(pubDoc('rooms', room.roomId), room);
}

async function drawFromBoneyardAction() {
    if (!db || !currentRoomData || currentRoomData.status !== 'playing') return;
    const mySeat = getMySeat(currentRoomData);
    if (mySeat !== currentRoomData.turnSeat) return;

    const room = JSON.parse(JSON.stringify(currentRoomData));
    if (!room.boneyard || room.boneyard.length === 0) return;

    room.players[mySeat].hand.push(room.boneyard.pop());
    room.turnStartedAt = Date.now();
    room.updatedAt = Date.now();
    audio.clack(false);
    await setDoc(pubDoc('rooms', room.roomId), room);
}

async function passTurnAction() {
    if (!db || !currentRoomData || currentRoomData.status !== 'playing') return;
    const mySeat = getMySeat(currentRoomData);
    if (mySeat !== currentRoomData.turnSeat) return;

    const room = JSON.parse(JSON.stringify(currentRoomData));
    if (room.mode === '1v1' && (room.boneyard || []).length > 0) {
        return showToast('Debes robar del pozo antes de pasar', 'gold');
    }

    audio.pass();
    room.consecutivePasses = (room.consecutivePasses || 0) + 1;

    if (room.ruleset === 'casual' && room.boardChain.length > 0) {
        const lastMover = room.boardChain[room.boardChain.length - 1].playedBy;
        const sameTeam = room.mode === '2v2' ? (lastMover % 2 === mySeat % 2) : (lastMover === mySeat);
        if (room.boardChain.length === 1 && room.consecutivePasses === 1 && !sameTeam) {
            awardTeamScore(room, lastMover, 10);
            triggerCallout('💧 ¡AGUA DE SALIDA! +10', 'Bono Dominó Dominicano');
        }
        if (room.mode === '2v2' && room.consecutivePasses === 3) {
            awardTeamScore(room, lastMover, 25);
            triggerCallout('⚡ ¡PASO CORRIDO! +25', 'Los 3 rivales pasaron');
        }
    }

    room.lastChat = { seat: mySeat, text: '¡Paso! ✋', ts: Date.now() };
    room.updatedAt = Date.now();

    if (room.consecutivePasses >= room.maxPlayers) {
        resolveRoundState(room, 'trancado', mySeat, false);
        await setDoc(pubDoc('rooms', room.roomId), room);
        return;
    }

    room.turnSeat = (mySeat + 1) % room.maxPlayers;
    room.turnStartedAt = Date.now();
    await setDoc(pubDoc('rooms', room.roomId), room);
}

// =====================================================================
// RENDERIZADO MESA DE JUEGO + DRAG & DROP TÁCTIL
// =====================================================================
function renderGameUI(room, mySeat) {
    const is2v2 = room.mode === '2v2';
    const isMyTeamA = is2v2 ? (mySeat === 0 || mySeat === 2) : (mySeat === 0);

    document.getElementById('hudTeamALabel').textContent = is2v2 ? 'Nosotros' : 'Tú';
    document.getElementById('hudTeamBLabel').textContent = is2v2 ? 'Ellos' : 'Rival';
    document.getElementById('hudScoreA').textContent = isMyTeamA ? room.scores.teamA : room.scores.teamB;
    document.getElementById('hudScoreB').textContent = isMyTeamA ? room.scores.teamB : room.scores.teamA;

    if ((room.boardChain?.length || 0) > lastChainLen) {
        const last = room.boardChain[room.boardChain.length - 1];
        if (last && last.playedBy !== mySeat) audio.clack(last.isDouble);
    }
    lastChainLen = room.boardChain?.length || 0;

    if (room.lastChat && room.lastChat.ts > lastChatTs) {
        lastChatTs = room.lastChat.ts;
        showSeatBubble(room.lastChat.seat, room.lastChat.text, room, mySeat);
    }

    document.getElementById('seatLeftBox').classList.toggle('hidden', !is2v2);
    document.getElementById('seatRightBox').classList.toggle('hidden', !is2v2);

    const topSeat = is2v2 ? (mySeat + 2) % 4 : (mySeat + 1) % 2;
    const topP = room.players[topSeat];
    if (topP) {
        document.getElementById('seatTopAvatar').textContent = getInitials(topP.displayName);
        document.getElementById('seatTopName').textContent = topP.displayName;
        document.getElementById('seatTopCount').textContent = (topP.hand || []).length;
        document.getElementById('seatTopCard').classList.toggle('turn-active-ring', room.status === 'playing' && room.turnSeat === topSeat);
        document.getElementById('seatTopPips').innerHTML = Array.from({ length: (topP.hand || []).length })
            .map(() => `<span class="w-2 h-3 bg-amber-100 border border-stone-600 rounded-[2px] inline-block"></span>`).join('');
    }

    if (is2v2) {
        const rP = room.players[(mySeat + 1) % 4];
        const lP = room.players[(mySeat + 3) % 4];
        if (rP) {
            document.getElementById('seatRightName').textContent = rP.displayName;
            document.getElementById('seatRightCount').textContent = (rP.hand || []).length;
            document.getElementById('seatRightCard').classList.toggle('turn-active-ring', room.status === 'playing' && room.turnSeat === (mySeat + 1) % 4);
        }
        if (lP) {
            document.getElementById('seatLeftName').textContent = lP.displayName;
            document.getElementById('seatLeftCount').textContent = (lP.hand || []).length;
            document.getElementById('seatLeftCard').classList.toggle('turn-active-ring', room.status === 'playing' && room.turnSeat === (mySeat + 3) % 4);
        }
    }

    const isMyTurn = room.status === 'playing' && room.turnSeat === mySeat;
    document.getElementById('seatBottomCard').classList.toggle('turn-active-ring', isMyTurn);
    const turnP = room.players[room.turnSeat];
    document.getElementById('turnStatusText').textContent = room.status !== 'playing'
        ? 'Mano finalizada'
        : (isMyTurn ? '¡ES TU TURNO! Juega una ficha' : `Turno de ${turnP ? turnP.displayName : '...'}`);

    renderHandRack(room, mySeat, isMyTurn);
    resizeAndRenderBoard();
    syncShotClock(room, mySeat);

    if (room.status === 'round_over' || room.status === 'game_over') {
        audio.fanfare();
        showResultModal(room, mySeat);
        if (room.status === 'game_over') updateMyEloAfterMatch(room, mySeat);
    } else {
        document.getElementById('modalResult').classList.add('hidden');
    }
}

function getOrderedHand(hand) {
    const ids = hand.map(t => t.id);
    localHandOrderIds = localHandOrderIds.filter(id => ids.includes(id));
    ids.forEach(id => { if (!localHandOrderIds.includes(id)) localHandOrderIds.push(id); });
    return localHandOrderIds.map(id => hand.find(t => t.id === id)).filter(Boolean);
}

function renderHandRack(room, mySeat, isMyTurn) {
    const rack = document.getElementById('playerHandRack');
    const passBtn = document.getElementById('btnPassTurn');
    const drawBtn = document.getElementById('btnDrawBoneyard');
    rack.innerHTML = '';

    const ordered = getOrderedHand(room.players[mySeat]?.hand || []);
    let playableCount = 0;

    ordered.forEach((tile, idx) => {
        const sides = isMyTurn ? getPlayableSides(tile, room) : [];
        if (sides.length > 0) playableCount++;

        const el = document.createElement('div');
        const isSel = pendingTileChoice && pendingTileChoice.id === tile.id;
        el.className = `hand-tile p-1 ${isSel ? 'selected-tile' : (sides.length > 0 ? 'playable' : (isMyTurn ? 'disabled-tile' : ''))}`;
        el.innerHTML = createTileSVG(tile.a, tile.b, useColoredPips);
        el.addEventListener('pointerdown', (e) => startDragTile(e, tile, idx, sides, isMyTurn, el));
        rack.appendChild(el);
    });

    const pozoLen = (room.boneyard || []).length;
    if (isMyTurn && playableCount === 0) {
        if (room.mode === '1v1' && pozoLen > 0) {
            document.getElementById('boneyardCount').textContent = pozoLen;
            drawBtn.classList.remove('hidden');
            passBtn.classList.add('hidden');
        } else {
            drawBtn.classList.add('hidden');
            passBtn.classList.remove('hidden');
        }
    } else {
        drawBtn.classList.add('hidden');
        passBtn.classList.add('hidden');
    }
}

function startDragTile(e, tile, idx, validSides, isMyTurn, domEl) {
    if (e.button !== undefined && e.button !== 0) return;
    audio.init();
    dragState = {
        active: true, tile, fromIdx: idx, startX: e.clientX, startY: e.clientY,
        moved: false, validSides: isMyTurn ? validSides : [], hoveredSide: null,
        dropZones: [], sourceEl: domEl
    };
    const ghost = document.getElementById('dragGhostTile');
    ghost.className = 'hand-tile p-1.5 rounded-xl hidden';
    ghost.innerHTML = createTileSVG(tile.a, tile.b, useColoredPips);
}

window.addEventListener('pointermove', (e) => {
    if (!dragState.active) return;
    if (!dragState.moved && Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > 7) {
        dragState.moved = true;
        if (dragState.sourceEl) dragState.sourceEl.classList.add('dragging-source');
        document.getElementById('dragGhostTile').classList.remove('hidden');
    }
    if (!dragState.moved) return;

    let closest = null, minD = 92;
    dragState.dropZones.forEach(z => {
        const d = Math.hypot(e.clientX - z.sx, e.clientY - z.sy);
        if (d < minD) { minD = d; closest = z.side; }
    });
    dragState.hoveredSide = closest;

    const ghost = document.getElementById('dragGhostTile');
    ghost.style.transform = `translate3d(${e.clientX - 24}px, ${e.clientY - 44}px, 0) scale(${closest ? 1.22 : 1.12})`;
    ghost.style.boxShadow = closest ? '0 0 26px rgba(74, 222, 128, 0.95)' : '0 18px 26px rgba(0,0,0,0.85)';
    resizeAndRenderBoard();
});

window.addEventListener('pointerup', (e) => {
    if (!dragState.active) return;
    document.getElementById('dragGhostTile').classList.add('hidden');
    if (dragState.sourceEl) dragState.sourceEl.classList.remove('dragging-source');

    const { tile, moved, hoveredSide, validSides, fromIdx } = dragState;
    dragState.active = false;
    dragState.hoveredSide = null;

    if (moved && hoveredSide && validSides.includes(hoveredSide)) {
        playTileAction(tile.id, hoveredSide, true);
        return;
    }

    if (moved) {
        const rack = document.getElementById('playerHandRack');
        const rr = rack.getBoundingClientRect();
        if (e.clientY >= rr.top - 40 && e.clientY <= rr.bottom + 40) {
            const kids = Array.from(rack.children);
            let target = kids.length - 1;
            for (let i = 0; i < kids.length; i++) {
                const kr = kids[i].getBoundingClientRect();
                if (e.clientX < kr.left + kr.width / 2) { target = i; break; }
            }
            if (fromIdx >= 0 && target !== fromIdx && localHandOrderIds[fromIdx]) {
                const [rem] = localHandOrderIds.splice(fromIdx, 1);
                localHandOrderIds.splice(target, 0, rem);
                audio.clack(false);
                if (currentRoomData) renderGameUI(currentRoomData, getMySeat(currentRoomData));
                return;
            }
        }
        if (validSides.length === 1 && e.clientY < rr.top - 45) {
            playTileAction(tile.id, validSides[0], true);
            return;
        }
        resizeAndRenderBoard();
        return;
    }

    if (!currentRoomData || currentRoomData.status !== 'playing') return;
    if (currentRoomData.turnSeat !== getMySeat(currentRoomData)) return showToast('Espera tu turno', 'gold');
    if (validSides.length === 0) return showToast('Esa ficha no encaja', 'gold');
    if (validSides.length === 1) {
        playTileAction(tile.id, validSides[0], false);
    } else {
        pendingTileChoice = tile;
        document.getElementById('lblLeftEnd').textContent = `[${currentRoomData.leftEnd}]`;
        document.getElementById('lblRightEnd').textContent = `[${currentRoomData.rightEnd}]`;
        document.getElementById('branchBanner').classList.remove('hidden');
        renderHandRack(currentRoomData, getMySeat(currentRoomData), true);
    }
});

function resizeAndRenderBoard() {
    if (!canvasBox || document.getElementById('viewGame').classList.contains('hidden')) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvasBox.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderDominoBoard({ canvas, ctx, containerRect: rect, room: currentRoomData, dragState, useColoredPips });
}
window.addEventListener('resize', resizeAndRenderBoard);

function syncShotClock(room, mySeat) {
    clearInterval(shotClockTimer);
    if (room.status !== 'playing') return;

    const LIMIT = 25;
    const update = () => {
        if (!currentRoomData || currentRoomData.status !== 'playing') return clearInterval(shotClockTimer);
        const elapsed = Math.floor((Date.now() - (currentRoomData.turnStartedAt || Date.now())) / 1000);
        const rem = Math.max(0, LIMIT - elapsed);

        document.getElementById('hudClockSec').textContent = `${rem}s`;
        const bar = document.getElementById('hudClockBar');
        bar.style.width = `${(rem / LIMIT) * 100}%`;
        bar.className = rem <= 5 ? 'h-full bg-rose-500 transition-all' : (rem <= 10 ? 'h-full bg-amber-400 transition-all' : 'h-full bg-emerald-400 transition-all');

        if (rem <= 5 && rem > 0 && currentRoomData.turnSeat === mySeat) audio.tick(rem <= 2);
        if (rem === 0 && currentRoomData.turnSeat === mySeat) {
            clearInterval(shotClockTimer);
            autoTimeoutTurn(currentRoomData, mySeat);
        }
    };
    update();
    shotClockTimer = setInterval(update, 1000);
}

async function autoTimeoutTurn(room, mySeat) {
    const hand = room.players[mySeat]?.hand || [];
    for (const t of hand) {
        const sides = getPlayableSides(t, room);
        if (sides.length > 0) {
            showToast('⏱️ Tiempo agotado: ficha jugada automáticamente', 'gold');
            await playTileAction(t.id, sides[0], false);
            return;
        }
    }
    if (room.mode === '1v1' && (room.boneyard || []).length > 0) await drawFromBoneyardAction();
    else await passTurnAction();
}

function showResultModal(room, mySeat) {
    const s = room.roundSummary;
    if (!s) return;
    const is2v2 = room.mode === '2v2';
    const isMyTeamA = is2v2 ? (mySeat === 0 || mySeat === 2) : (mySeat === 0);

    document.getElementById('resHandNum').textContent = room.handNumber;
    document.getElementById('resTitle').textContent = s.title;
    document.getElementById('resSubtitle').textContent = s.subtitle;
    document.getElementById('resBreakdown').textContent = s.breakdown || '';
    document.getElementById('resLabelA').textContent = is2v2 ? 'Nosotros' : 'Tú';
    document.getElementById('resLabelB').textContent = is2v2 ? 'Ellos' : 'Rival';
    document.getElementById('resScoreA').textContent = isMyTeamA ? room.scores.teamA : room.scores.teamB;
    document.getElementById('resScoreB').textContent = isMyTeamA ? room.scores.teamB : room.scores.teamA;

    document.getElementById('resHandsReveal').innerHTML = room.players.map(p => {
        const pts = handPoints(p.hand);
        const tiles = (p.hand || []).length === 0
            ? '<span class="text-emerald-400 font-black">¡DOMINÓ!</span>'
            : p.hand.map(t => `<span class="inline-block bg-amber-100 text-stone-950 font-display font-black px-1 rounded mr-1">[${t.a}|${t.b}]</span>`).join('');
        return `<div class="flex items-center justify-between border-b border-white/5 pb-1">
            <div><b class="text-white">${p.displayName}</b><div class="mt-0.5">${tiles}</div></div>
            <span class="font-display font-black text-gold-300">${pts} pts</span>
        </div>`;
    }).join('');

    document.getElementById('btnResNext').textContent = s.matchOver ? '🔄 Revancha' : 'Siguiente Mano ➡';
    document.getElementById('modalResult').classList.remove('hidden');
}

async function nextHandOrRematch() {
    if (!db || !currentRoomData) return;
    const room = JSON.parse(JSON.stringify(currentRoomData));
    if (room.status === 'game_over') {
        room.scores = { teamA: 0, teamB: 0 };
        room.carryoverPoints = 0;
        room.handNumber = 1;
        lastEloRoomId = null;
        dealHandIntoRoom(room, null);
    } else {
        room.handNumber += 1;
        dealHandIntoRoom(room, room.starterSeat);
    }
    await setDoc(pubDoc('rooms', room.roomId), room);
}

async function updateMyEloAfterMatch(room, mySeat) {
    if (lastEloRoomId === room.roomId || !room.roundSummary?.winningTeamFinal) return;
    lastEloRoomId = room.roomId;

    const isMyTeamA = room.mode === '2v2' ? (mySeat === 0 || mySeat === 2) : (mySeat === 0);
    const iWon = (isMyTeamA && room.roundSummary.winningTeamFinal === 'teamA') || (!isMyTeamA && room.roundSummary.winningTeamFinal === 'teamB');

    const oppPlayers = room.players.filter((_, idx) => (room.mode === '2v2' ? (idx % 2 !== mySeat % 2) : idx !== mySeat));
    const oppAvg = oppPlayers.reduce((s, p) => s + (p.elo || 1200), 0) / Math.max(1, oppPlayers.length);

    const field = room.mode === '1v1' ? 'elo1v1' : 'elo2v2';
    const delta = calculateEloDelta(myProfile[field] || 1200, oppAvg, iWon);
    myProfile[field] = Math.max(800, (myProfile[field] || 1200) + delta);
    if (iWon) myProfile.wins = (myProfile.wins || 0) + 1;
    else myProfile.losses = (myProfile.losses || 0) + 1;
    myProfile.updatedAt = Date.now();

    await setDoc(pubDoc('profiles', currentUser.uid), myProfile, { merge: true }).catch(() => {});
    showToast(`${iWon ? '🏆 ¡Victoria!' : 'Partida terminada'} ${delta >= 0 ? '+' : ''}${delta} ELO`, iWon ? 'emerald' : 'gold');
}

function showSeatBubble(absSeat, text, room, mySeat) {
    let target = 'bubbleBottom';
    if (absSeat !== mySeat) {
        if (room.mode === '1v1') target = 'bubbleTop';
        else {
            const rel = (absSeat - mySeat + 4) % 4;
            target = rel === 1 ? 'bubbleRight' : (rel === 2 ? 'bubbleTop' : 'bubbleLeft');
        }
    }
    const el = document.getElementById(target);
    if (el) el.innerHTML = `<div class="chat-bubble-anim bg-gold-300 text-stone-950 font-black text-[11px] px-2.5 py-1 rounded-xl shadow-xl border border-white whitespace-nowrap">${text}</div>`;
}

window.sendQuickChat = async function (phrase) {
    if (!db || !currentRoomId || !currentRoomData) return;
    const mySeat = getMySeat(currentRoomData);
    if (mySeat === -1) return;
    audio.init();
    await updateDoc(pubDoc('rooms', currentRoomId), {
        lastChat: { seat: mySeat, text: phrase, ts: Date.now() }
    }).catch(() => {});
};

function triggerCallout(title, sub) {
    const box = document.getElementById('centerCallout');
    document.getElementById('calloutTitle').textContent = title;
    document.getElementById('calloutSub').textContent = sub;
    box.classList.remove('hidden', 'callout-anim');
    void box.offsetWidth;
    box.classList.add('callout-anim');
    setTimeout(() => box.classList.add('hidden'), 1800);
}

function triggerTableSlam() {
    const el = document.getElementById('tableSurface');
    el.classList.remove('table-slam-anim');
    void el.offsetWidth;
    el.classList.add('table-slam-anim');
}

function startPromoCountdown() {
    let remaining = 1 * 3600 + 42 * 60 + 15;
    const el = document.getElementById('promo-countdown');
    setInterval(() => {
        if (remaining > 0) remaining--;
        const h = String(Math.floor(remaining / 3600)).padStart(2, '0');
        const m = String(Math.floor((remaining % 3600) / 60)).padStart(2, '0');
        const s = String(remaining % 60).padStart(2, '0');
        if (el) el.textContent = `${h}:${m}:${s}`;
    }, 1000);
}

// =====================================================================
// EVENTOS DOM & PWA INSTALL
// =====================================================================
document.getElementById('btnQuick2v2').addEventListener('click', () => startMatchmaking('2v2'));
document.getElementById('btnQuick1v1').addEventListener('click', () => startMatchmaking('1v1'));
document.getElementById('btnCancelSearch').addEventListener('click', cancelMatchmaking);
document.getElementById('btnOpenCreateSheet').addEventListener('click', window.openCreateRoomSheet);
document.getElementById('btnConfirmCreateRoom').addEventListener('click', createCustomRoom);

document.getElementById('formQuickJoin').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('quick-code-input');
    const code = input.value.trim().toUpperCase();
    if (!code || code.length < 4) {
        showToast('Ingresa un código de mesa válido (mín. 4 caracteres)', 'gold');
        return;
    }
    input.value = '';
    joinRoomById(code);
});

document.getElementById('btnOpenNicknameModal').addEventListener('click', () => {
    document.getElementById('inputNickVal').value = myProfile.displayName;
    document.getElementById('modalNickname').classList.remove('hidden');
});

document.getElementById('btnSaveNick').addEventListener('click', async () => {
    const val = document.getElementById('inputNickVal').value.trim();
    if (val.length < 2) return showToast('Mínimo 2 caracteres', 'gold');
    myProfile.displayName = val;
    localStorage.setItem('domino_nick', val);
    renderProfileHeader();
    document.getElementById('modalNickname').classList.add('hidden');
    if (db && currentUser) await setDoc(pubDoc('profiles', currentUser.uid), myProfile, { merge: true });
    showToast(`✓ Apodo actualizado a ${val}`, 'emerald');
});

document.getElementById('btnStreakInfo').addEventListener('click', () => {
    showToast(`🔥 Llevas ${myProfile.wins || 0} victorias acumuladas`, 'gold');
});

document.getElementById('btnNotifBell').addEventListener('click', () => {
    document.getElementById('notif-dot').classList.add('hidden');
    showToast('🏆 El Torneo Nocturno DO abre inscripciones hoy', 'gold');
});

document.getElementById('btnCopyCode').addEventListener('click', () => {
    if (currentRoomId) copyToClipboard(currentRoomId, 'Código copiado');
});

document.getElementById('btnShareWhatsApp').addEventListener('click', () => {
    if (!currentRoomId) return;
    const url = `${window.location.origin}${window.location.pathname}?mesa=${currentRoomId}`;
    const msg = encodeURIComponent(`🇩🇴 ¡Ven a jugar Dominó Latino conmigo! Entra directo a mi mesa #${currentRoomId}: ${url}`);
    window.open(`https://wa.me/?text=${msg}`, '_blank');
});

document.getElementById('btnToggleReady').addEventListener('click', toggleReady);
document.getElementById('btnLeaveWait').addEventListener('click', leaveWaitRoom);

document.getElementById('btnDrawBoneyard').addEventListener('click', drawFromBoneyardAction);
document.getElementById('btnPassTurn').addEventListener('click', passTurnAction);
document.getElementById('btnChooseLeft').addEventListener('click', () => { if (pendingTileChoice) playTileAction(pendingTileChoice.id, 'left', false); });
document.getElementById('btnChooseRight').addEventListener('click', () => { if (pendingTileChoice) playTileAction(pendingTileChoice.id, 'right', false); });
document.getElementById('btnCancelBranch').addEventListener('click', () => {
    pendingTileChoice = null;
    document.getElementById('branchBanner').classList.add('hidden');
    if (currentRoomData) renderHandRack(currentRoomData, getMySeat(currentRoomData), true);
});
document.getElementById('btnToggleColors').addEventListener('click', () => {
    useColoredPips = !useColoredPips;
    if (currentRoomData) renderGameUI(currentRoomData, getMySeat(currentRoomData));
    showToast(useColoredPips ? '🎨 Pintas a color activadas' : '⚫ Pintas negras clásicas', 'gold');
});
document.getElementById('btnToggleAudio').addEventListener('click', () => {
    audio.enabled = !audio.enabled;
    document.getElementById('audioIcon').className = audio.enabled ? 'fa-solid fa-volume-high text-emerald-400' : 'fa-solid fa-volume-xmark text-rose-400';
});
document.getElementById('btnExitGame').addEventListener('click', returnToLobby);
document.getElementById('btnResLobby').addEventListener('click', returnToLobby);
document.getElementById('btnResNext').addEventListener('click', nextHandOrRematch);

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
});
document.getElementById('btnInstallPWA').addEventListener('click', async () => {
    if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt = null;
    } else {
        showToast('DominoLatino DO listo para agregar a pantalla de inicio', 'emerald');
    }
});

window.addEventListener('DOMContentLoaded', initApp);
