// =====================================================================
// DominoLatino DO • Controlador Principal Multijugador (Lobby Bento + Mesa 2D Pro)
// =====================================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
    getAuth, signInAnonymously, GoogleAuthProvider, signInWithPopup, signOut,
    onAuthStateChanged, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
    getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc,
    onSnapshot, collection
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

import { DominoAudioEngine } from "./audio.js";
import { buildHandTileHTML, DominoBoardEngine } from "./board.js";
import {
    handPoints, calculateEloDelta, generateRoomCode,
    dealHandIntoRoom, getPlayableSides, resolveRoundState
} from "./rules.js";

const FIREBASE_CONFIG = {
    apiKey: "AIzaSyCaJsVZp-M6raObI8-Qt4Qe3hEH1J-D8HY",
    authDomain: "dominolatino.firebaseapp.com",
    projectId: "dominolatino",
    storageBucket: "dominolatino.firebasestorage.app",
    messagingSenderId: "115535110129",
    appId: "1:115535110129:web:7cf722101d703054ec2e50",
    measurementId: "G-2KMLB01TG6"
};

const APP_ID = "dominolatino-es";
const audio = new DominoAudioEngine();

let db = null;
let auth = null;
let currentUser = null;

const pubCol = (name) => collection(db, 'artifacts', APP_ID, 'public', 'data', name);
const pubDoc = (name, id) => doc(db, 'artifacts', APP_ID, 'public', 'data', name, id);

// Ajustes de Mesa 2D Pro
const tableSettings = {
    felt: 'emerald',   // emerald | navy | wine
    pipStyle: 'color', // color | classic
};

let boardEngine = null;

// Estado global
let myProfile = {
    uid: '',
    displayName: localStorage.getItem('domino_nick') || `Tigre_${Math.floor(100 + Math.random() * 899)}`,
    photoURL: '',
    email: '',
    friendCode: localStorage.getItem('domino_friend_code') || `DL-${Math.floor(1000 + Math.random() * 8999)}`,
    friends: [], // array de UIDs
    elo1v1: 1200,
    elo2v2: 1200,
    wins: 0,
    losses: 0,
    updatedAt: Date.now()
};

let allProfiles = [];
let allPresenceMap = {};
let allRooms = [];
let allQueue = [];
let activeIncomingInvite = null;
let inviteUnsub = null;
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
let lastHandRenderedNum = 0;
let lastEloRoomId = null;

let selectedHandIdx = null;
let dragInfo = null;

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
    if (id === 'viewGame' && boardEngine) {
        setTimeout(() => boardEngine.resizeCanvas(true), 50);
    }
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
// AJUSTES DE MESA 2D PRO (TAPETE & PIPS)
// =====================================================================
window.setFeltTheme = function (theme) {
    tableSettings.felt = theme;
    ['emerald', 'navy', 'wine'].forEach(t => {
        const el = document.getElementById(`set-felt-${t}`);
        if (!el) return;
        el.className = t === theme
            ? 'felt-opt py-2.5 px-2 rounded-xl text-xs font-bold border border-gold-400 bg-gold-500/15 text-white flex flex-col items-center gap-1'
            : 'felt-opt py-2.5 px-2 rounded-xl text-xs font-bold border border-white/10 bg-white/[0.04] text-stone-300 flex flex-col items-center gap-1';
    });
    audio.playTick();
};

window.setPipStyle = function (style) {
    tableSettings.pipStyle = style;
    ['color', 'classic'].forEach(s => {
        const el = document.getElementById(`set-pip-${s}`);
        if (!el) return;
        el.className = s === style
            ? 'pip-opt py-2.5 rounded-xl text-xs font-bold border border-gold-400 bg-gold-500/15 text-gold-200'
            : 'pip-opt py-2.5 rounded-xl text-xs font-bold border border-white/10 bg-white/[0.04] text-stone-300';
    });
    if (currentRoomData) renderHandTray(currentRoomData, getMySeat(currentRoomData), false);
    audio.playTick();
};

// =====================================================================
// INICIALIZACIÓN FIREBASE & BOARD ENGINE
// =====================================================================
async function initApp() {
    const canvasEl = document.getElementById('board-canvas');
    boardEngine = new DominoBoardEngine(canvasEl, tableSettings);
    window.addEventListener('resize', () => boardEngine.resizeCanvas(false));

    // Tocar un Ghost Dorado en el Canvas juega la ficha seleccionada en ese extremo
    canvasEl.addEventListener('pointerdown', (e) => {
        if (!currentRoomData || currentRoomData.status !== 'playing') return;
        const mySeat = getMySeat(currentRoomData);
        if (mySeat !== currentRoomData.turnSeat || selectedHandIdx === null) return;
        const hand = currentRoomData.players[mySeat]?.hand || [];
        const tile = hand[selectedHandIdx];
        if (!tile) return;

        const sideHit = boardEngine.detectGhostHit(e.clientX, e.clientY);
        if (sideHit) {
            playTileAction(tile.id, sideHit, { x: e.clientX, y: e.clientY });
        }
    });

    renderTournaments();
    startPromoCountdown();

    try {
        const app = initializeApp(FIREBASE_CONFIG);
        auth = getAuth(app);
        db = getFirestore(app);

        // Garantizar persistencia local de la sesión de Google al recargar o reabrir la PWA
        try {
            await setPersistence(auth, browserLocalPersistence);
        } catch (err) {
            console.warn('Auth persistence warning:', err);
        }

        let localUid = localStorage.getItem('domino_client_uid');
        if (!localUid) {
            localUid = 'usr_' + Math.random().toString(36).substring(2, 10);
            localStorage.setItem('domino_client_uid', localUid);
        }

        // Esperar primero a que Firebase restaure cualquier sesión Google persistida
        const restoredUser = await new Promise((resolve) => {
            const unsub = onAuthStateChanged(auth, (u) => {
                unsub();
                resolve(u);
            });
        });

        if (restoredUser) {
            currentUser = restoredUser;
            if (!restoredUser.isAnonymous) {
                if (restoredUser.email) myProfile.email = restoredUser.email;
                if (restoredUser.photoURL) myProfile.photoURL = restoredUser.photoURL;
                if (restoredUser.displayName && !localStorage.getItem('domino_nick')) {
                    myProfile.displayName = restoredUser.displayName;
                }
            }
        } else {
            try {
                const cred = await signInAnonymously(auth);
                currentUser = cred.user;
            } catch (err) {
                currentUser = { uid: localUid, isAnonymous: true };
            }
        }

        // Registrar Service Worker para PWA instalable
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('./sw.js').catch((err) => {
                console.warn('SW register warning:', err);
            });
        }

        // Capturar prompt de instalación PWA (Android / Desktop Chrome / Edge)
        let deferredInstallPrompt = null;
        const btnInstallPWA = document.getElementById('btnInstallPWA');
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredInstallPrompt = e;
            if (btnInstallPWA) {
                btnInstallPWA.classList.remove('hidden');
                btnInstallPWA.classList.add('inline-flex');
            }
        });
        if (btnInstallPWA) {
            btnInstallPWA.addEventListener('click', async () => {
                if (!deferredInstallPrompt) return;
                deferredInstallPrompt.prompt();
                const choice = await deferredInstallPrompt.userChoice;
                if (choice.outcome === 'accepted') {
                    showToast('✓ DominoLatino instalado en tu pantalla de inicio', 'emerald');
                }
                deferredInstallPrompt = null;
                btnInstallPWA.classList.add('hidden');
                btnInstallPWA.classList.remove('inline-flex');
            });
        }

        await loadOrCreateProfile();
        startGlobalListeners();
        startPresenceHeartbeat();

        const invite = new URLSearchParams(window.location.search).get('mesa');
        if (invite && invite.length >= 4) {
            joinRoomById(invite.toUpperCase());
        } else {
            // Reconexión automática si el jugador recargó o cerró la PWA en medio de una mesa
            const savedRoom = localStorage.getItem('domino_active_room');
            if (savedRoom) {
                try {
                    const snap = await getDoc(pubDoc('rooms', savedRoom));
                    if (snap.exists()) {
                        const rData = snap.data();
                        const stillInRoom = (rData.players || []).some(p => p.uid === currentUser.uid);
                        if (stillInRoom && (rData.status === 'waiting' || rData.status === 'playing')) {
                            showToast(`🔄 Reconectando a tu mesa #${savedRoom}...`, 'emerald');
                            await openRoomRealtime(savedRoom);
                        } else {
                            localStorage.removeItem('domino_active_room');
                        }
                    } else {
                        localStorage.removeItem('domino_active_room');
                    }
                } catch (_) {
                    localStorage.removeItem('domino_active_room');
                }
            }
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
    const avatarEl = document.getElementById('lobbyAvatar');
    if (myProfile.photoURL) {
        avatarEl.innerHTML = `<img src="${myProfile.photoURL}" alt="" class="w-full h-full rounded-full object-cover" />`;
    } else {
        avatarEl.textContent = getInitials(myProfile.displayName);
    }
    document.getElementById('lobbyName').textContent = myProfile.displayName;
    document.getElementById('myEloBadge').textContent = elo;
    document.getElementById('myLeagueBadge').textContent = getLeagueName(elo);
    document.getElementById('myWinsBadge').textContent = myProfile.wins || 0;

    // Código de amigo y estado Google
    const fc = myProfile.friendCode || 'DL-0000';
    localStorage.setItem('domino_friend_code', fc);
    const fc1 = document.getElementById('myFriendCodeDisplay');
    const fc2 = document.getElementById('friendsModalMyCode');
    if (fc1) fc1.textContent = fc;
    if (fc2) fc2.textContent = fc;

    const isGoogle = currentUser && !currentUser.isAnonymous && Boolean(myProfile.email || currentUser.email);
    const outUI = document.getElementById('googleSignedOutUI');
    const inUI = document.getElementById('googleSignedInUI');
    if (outUI && inUI) {
        outUI.classList.toggle('hidden', isGoogle);
        inUI.classList.toggle('hidden', !isGoogle);
        if (isGoogle) {
            document.getElementById('googleUserEmail').textContent = myProfile.email || currentUser.email || '';
            const img = document.getElementById('googleUserPhoto');
            if (myProfile.photoURL) {
                img.src = myProfile.photoURL;
                img.classList.remove('hidden');
            } else {
                img.classList.add('hidden');
            }
        }
    }
}

async function loginWithGoogle() {
    if (!auth) return showToast('Firebase Auth no disponible', 'gold');
    try {
        const provider = new GoogleAuthProvider();
        const result = await signInWithPopup(auth, provider);
        const user = result.user;
        currentUser = user;

        const ref = pubDoc('profiles', user.uid);
        const snap = await getDoc(ref);
        if (snap.exists()) {
            myProfile = {
                ...myProfile,
                ...snap.data(),
                uid: user.uid,
                email: user.email || '',
                photoURL: user.photoURL || snap.data().photoURL || ''
            };
        } else {
            myProfile = {
                ...myProfile,
                uid: user.uid,
                displayName: (user.displayName || myProfile.displayName).slice(0, 16),
                email: user.email || '',
                photoURL: user.photoURL || '',
                updatedAt: Date.now()
            };
        }
        await setDoc(ref, myProfile, { merge: true });
        localStorage.setItem('domino_nick', myProfile.displayName);
        renderProfileHeader();
        listenMyInvites();
        renderFriendsList();
        showToast(`✓ ¡Bienvenido, ${myProfile.displayName}!`, 'emerald');
    } catch (err) {
        console.warn('Google Sign-In error:', err);
        if (err.code === 'auth/unauthorized-domain') {
            showToast('Autoriza este dominio en Firebase Authentication → Authorized domains', 'gold');
        } else if (err.code === 'auth/operation-not-allowed') {
            showToast('Activa el proveedor Google en Firebase Authentication', 'gold');
        } else if (err.code !== 'auth/popup-closed-by-user') {
            showToast('No se pudo iniciar sesión con Google', 'gold');
        }
    }
}

async function logoutGoogle() {
    if (!auth) return;
    try {
        await signOut(auth);
        let localUid = localStorage.getItem('domino_client_uid') || ('usr_' + Math.random().toString(36).substring(2, 10));
        localStorage.setItem('domino_client_uid', localUid);
        currentUser = { uid: localUid, isAnonymous: true };
        myProfile.email = '';
        myProfile.photoURL = '';
        await loadOrCreateProfile();
        listenMyInvites();
        renderFriendsList();
        showToast('Sesión cerrada. Sigues jugando como invitado.', 'gold');
    } catch (e) {}
}

function listenMyInvites() {
    if (inviteUnsub) inviteUnsub();
    if (!db || !currentUser) return;
    inviteUnsub = onSnapshot(pubDoc('invites', currentUser.uid), (snap) => {
        if (!snap.exists()) {
            document.getElementById('inviteBanner').classList.add('hidden');
            activeIncomingInvite = null;
            return;
        }
        const inv = snap.data();
        if (!inv || (Date.now() - (inv.ts || 0)) > 120000 || inv.roomId === currentRoomId) {
            document.getElementById('inviteBanner').classList.add('hidden');
            return;
        }
        activeIncomingInvite = inv;
        document.getElementById('inviteFromName').textContent = inv.fromName || 'Un amigo';
        document.getElementById('inviteRoomMeta').textContent = `Mesa #${inv.roomId} • ${(inv.mode || '2v2').toUpperCase()}`;
        document.getElementById('inviteBanner').classList.remove('hidden');
        audio.playTick();
    }, () => {});
}

async function addFriendByCode(rawCode) {
    const code = (rawCode || '').trim().toUpperCase();
    if (!code || code.length < 4) return showToast('Ingresa un código válido (ej. DL-4829)', 'gold');
    if (code === myProfile.friendCode) return showToast('Ese es tu propio código de amigo', 'gold');

    const target = allProfiles.find(p => (p.friendCode || '').toUpperCase() === code || (p.displayName || '').toUpperCase() === code);
    if (!target) return showToast(`No se encontró ningún jugador con "${code}"`, 'gold');

    const friends = Array.isArray(myProfile.friends) ? [...myProfile.friends] : [];
    if (friends.includes(target.uid)) return showToast(`${target.displayName} ya está en tu lista`, 'gold');

    friends.push(target.uid);
    myProfile.friends = friends;
    await setDoc(pubDoc('profiles', currentUser.uid), { friends, updatedAt: Date.now() }, { merge: true });
    renderFriendsList();
    showToast(`✓ ${target.displayName} agregado a tus amigos`, 'emerald');
}

window.inviteFriendToRoom = async function (friendUid, friendName) {
    if (!db || !currentUser) return;
    let targetRoomId = currentRoomId;
    let targetMode = currentRoomData?.mode || '2v2';

    // Si no está en una sala todavía, crea una sala privada rápida automáticamente
    if (!targetRoomId) {
        const code = generateRoomCode();
        const payload = buildRoomPayload({
            roomId: code,
            hostUid: currentUser.uid,
            hostName: myProfile.displayName,
            mode: '1v1',
            targetScore: 100,
            ruleset: 'casual',
            visibility: 'private'
        });
        await setDoc(pubDoc('rooms', code), payload);
        targetRoomId = code;
        targetMode = '1v1';
        document.getElementById('modalFriends').classList.add('hidden');
        await openRoomRealtime(code);
    }

    await setDoc(pubDoc('invites', friendUid), {
        fromUid: currentUser.uid,
        fromName: myProfile.displayName,
        roomId: targetRoomId,
        mode: targetMode,
        ts: Date.now()
    });
    showToast(`📨 Invitación enviada a ${friendName}`, 'emerald');
};

window.removeFriend = async function (friendUid) {
    const friends = (myProfile.friends || []).filter(id => id !== friendUid);
    myProfile.friends = friends;
    await setDoc(pubDoc('profiles', currentUser.uid), { friends, updatedAt: Date.now() }, { merge: true });
    renderFriendsList();
    showToast('Amigo eliminado de tu lista', 'gold');
};

function renderFriendsList() {
    const container = document.getElementById('friendsListContainer');
    const countEl = document.getElementById('friendsOnlineCount');
    const dotEl = document.getElementById('friends-badge-dot');
    if (!container) return;

    const friendIds = Array.isArray(myProfile.friends) ? myProfile.friends : [];
    const now = Date.now();
    let onlineFriends = 0;

    const friendsData = friendIds.map(uid => {
        const prof = allProfiles.find(p => p.uid === uid) || { uid, displayName: 'Jugador', elo1v1: 1200 };
        const lastSeen = allPresenceMap[uid] || 0;
        const isOnline = (now - lastSeen) < 45000;
        if (isOnline) onlineFriends++;
        return { ...prof, isOnline };
    }).sort((a, b) => Number(b.isOnline) - Number(a.isOnline));

    if (countEl) countEl.textContent = onlineFriends;
    if (dotEl) dotEl.classList.toggle('hidden', onlineFriends === 0);

    if (friendsData.length === 0) {
        container.innerHTML = `<div class="text-center py-8 text-xs text-stone-400">Aún no tienes amigos agregados.<br>Pide su código <b>DL-XXXX</b> o apodo y agrégalo arriba.</div>`;
        return;
    }

    container.innerHTML = friendsData.map(f => {
        const elo = Math.max(f.elo1v1 || 1200, f.elo2v2 || 1200);
        const safeName = (f.displayName || 'Amigo').replace(/'/g, '');
        return `
        <div class="glass-card rounded-2xl p-3 flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="relative shrink-0">
              <div class="w-9 h-9 rounded-full bg-gold-500/20 border border-gold-400/35 flex items-center justify-center font-display font-bold text-xs text-gold-300 overflow-hidden">
                ${f.photoURL ? `<img src="${f.photoURL}" class="w-full h-full object-cover" />` : getInitials(f.displayName)}
              </div>
              <span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#14110E] ${f.isOnline ? 'bg-emerald-400' : 'bg-stone-600'}"></span>
            </div>
            <div class="min-w-0">
              <div class="text-xs font-bold text-white truncate">${f.displayName}</div>
              <div class="text-[10px] ${f.isOnline ? 'text-emerald-300' : 'text-stone-400'} font-medium">
                ${f.isOnline ? 'En línea' : 'Desconectado'} • ELO ${elo}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button onclick="window.inviteFriendToRoom('${f.uid}', '${safeName}')" class="btn-3d-emerald px-2.5 py-1.5 rounded-lg font-display font-extrabold text-[11px] uppercase">
              Invitar
            </button>
            <button onclick="window.removeFriend('${f.uid}')" class="w-7 h-7 rounded-lg bg-white/5 hover:bg-rose-500/20 text-stone-400 hover:text-rose-300 text-xs flex items-center justify-center" title="Eliminar">
              ✕
            </button>
          </div>
        </div>`;
    }).join('');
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
        allPresenceMap = {};
        snap.forEach(d => {
            const data = d.data();
            if (data) {
                allPresenceMap[d.id] = data.lastSeen || 0;
                if ((now - (data.lastSeen || 0)) < 45000) active++;
            }
        });
        document.getElementById('onlineCount').textContent = Math.max(1, active);
        renderFriendsList();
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
        renderFriendsList();
    }, () => {});

    listenMyInvites();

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
// BÚSQUEDA RÁPIDA (MATCHMAKING)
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

    // Solo jugadores registrados con Google/Gmail aparecen en el Ranking oficial de ELO
    const rankedProfiles = allProfiles.filter(p => Boolean(p.email));
    const sorted = [...rankedProfiles].sort((a, b) => {
        const ea = Math.max(a.elo1v1 || 1200, a.elo2v2 || 1200);
        const eb = Math.max(b.elo1v1 || 1200, b.elo2v2 || 1200);
        return eb - ea;
    });

    const p1 = sorted[0] || { displayName: 'Vacante', elo1v1: 1200 };
    const p2 = sorted[1] || { displayName: 'Vacante', elo1v1: 1200 };
    const p3 = sorted[2] || { displayName: 'Vacante', elo1v1: 1200 };
    const getElo = p => Math.max(p.elo1v1 || 1200, p.elo2v2 || 1200);

    podiumEl.innerHTML = `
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
// SALA DE ESPERA Y SINCRONIZACIÓN DE MESA 2D PRO
// =====================================================================
async function openRoomRealtime(code) {
    if (roomUnsub) roomUnsub();
    currentRoomId = code;
    localStorage.setItem('domino_active_room', code);
    lastChatTs = Date.now();
    lastChainLen = 0;
    lastHandRenderedNum = 0;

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

// Convierte el asiento absoluto (0..3 o 0..1) al asiento visual relativo de la Mesa 2D Pro (0=Sur, 1=Este, 2=Norte, 3=Oeste)
function absToRelativeSeat(absSeat, mySeat, mode) {
    if (absSeat === mySeat) return 0;
    if (mode === '1v1') return 2; // En 1v1 el rival siempre se sienta arriba (Seat 2)
    return (absSeat - mySeat + 4) % 4;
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
        renderTable2DPro(room, mySeat);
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
    selectedHandIdx = null;
    localStorage.removeItem('domino_active_room');
    document.getElementById('summary-modal').classList.add('hidden');
    showView('viewLobby');
}

// =====================================================================
// RENDERIZADO MESA 2D PRO & ACCIONES EN TIEMPO REAL
// =====================================================================
function getActiveGhostSidesForSelection(room, mySeat) {
    if (!room || room.status !== 'playing' || room.turnSeat !== mySeat || selectedHandIdx === null) {
        return { left: false, right: false, root: false };
    }
    const hand = room.players[mySeat]?.hand || [];
    const tile = hand[selectedHandIdx];
    if (!tile) return { left: false, right: false, root: false };
    const sides = getPlayableSides(tile, room);
    return {
        root: sides.includes('root'),
        left: sides.includes('left') || sides.includes('root'),
        right: sides.includes('right')
    };
}

function renderTable2DPro(room, mySeat) {
    const is2v2 = room.mode === '2v2';
    const isMyTeamA = is2v2 ? (mySeat === 0 || mySeat === 2) : (mySeat === 0);

    document.getElementById('hud-label-us').textContent = is2v2 ? 'Nosotros' : 'Tú';
    document.getElementById('hud-label-them').textContent = is2v2 ? 'Ellos' : 'Rival';
    document.getElementById('hud-score-us').textContent = isMyTeamA ? room.scores.teamA : room.scores.teamB;
    document.getElementById('hud-score-them').textContent = isMyTeamA ? room.scores.teamB : room.scores.teamA;
    document.getElementById('hud-target-score').textContent = `Meta ${room.targetScore}`;
    document.getElementById('hud-hand-num').textContent = `Mano #${room.handNumber}`;
    document.getElementById('hud-room-code').textContent = `#${room.roomId}`;

    // Sonido y banner al iniciar nueva mano
    const animateDeal = room.handNumber !== lastHandRenderedNum && (room.boardChain?.length || 0) === 0;
    if (animateDeal) {
        lastHandRenderedNum = room.handNumber;
        selectedHandIdx = null;
        audio.playDeal();
        const starterName = room.players[room.turnSeat]?.displayName || 'Jugador';
        showBanner(`MANO #${room.handNumber}`, `Sale ${starterName}`, 'gold');
    }

    // Vuelo de ficha cuando un rival o compañero juega en tiempo real
    const curChain = room.boardChain || [];
    if (curChain.length > lastChainLen) {
        const lastMove = curChain[curChain.length - 1];
        lastMove.placedAt = performance.now();
        if (lastMove && lastMove.playedBy !== mySeat) {
            const relSeat = absToRelativeSeat(lastMove.playedBy, mySeat, room.mode);
            const seatEl = document.getElementById(`seat-${relSeat}`);
            const seatRect = seatEl ? seatEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: 60, width: 40, height: 40 };
            boardEngine.triggerTileFlight({
                newChain: curChain,
                side: lastMove.side,
                startClientX: seatRect.left + seatRect.width / 2,
                startClientY: seatRect.top + seatRect.height / 2,
                onLanded: () => audio.playSnap(lastMove.isDouble)
            });
        }
    }
    lastChainLen = curChain.length;

    // Emotes en vivo
    if (room.lastChat && room.lastChat.ts > lastChatTs) {
        lastChatTs = room.lastChat.ts;
        const relSeat = absToRelativeSeat(room.lastChat.seat, mySeat, room.mode);
        triggerEmoteBubble(relSeat, room.lastChat.text);
    }

    // Asiento 0 (Tú)
    const me = room.players[mySeat];
    document.getElementById('name-0').textContent = me.displayName;
    document.getElementById('avatar-0').textContent = getInitials(me.displayName);

    // Asiento 2 (Norte: Pareja en 2v2 o Rival en 1v1)
    const topAbsSeat = is2v2 ? (mySeat + 2) % 4 : (mySeat + 1) % 2;
    const topP = room.players[topAbsSeat];
    if (topP) {
        document.getElementById('avatar-2').textContent = getInitials(topP.displayName);
        document.getElementById('name-2').textContent = topP.displayName;
        const role2 = document.getElementById('role-2');
        role2.textContent = is2v2 ? 'Pareja' : 'Rival';
        role2.className = is2v2
            ? 'text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300'
            : 'text-[9px] font-bold px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300';

        const mini2 = document.getElementById('mini-hand-2');
        const c2 = (topP.hand || []).length;
        let h2 = '';
        for (let i = 0; i < c2; i++) h2 += `<span class="mini-back"></span>`;
        mini2.innerHTML = h2 || `<span class="text-[10px] text-emerald-300 font-bold">0 fichas</span>`;
    }

    // Asientos Laterales 1 (Este) y 3 (Oeste) — solo visibles en 2v2
    document.getElementById('seat-1').classList.toggle('hidden', !is2v2);
    document.getElementById('seat-3').classList.toggle('hidden', !is2v2);
    if (is2v2) {
        const rightP = room.players[(mySeat + 1) % 4];
        const leftP = room.players[(mySeat + 3) % 4];
        if (rightP) {
            document.getElementById('avatar-1').textContent = getInitials(rightP.displayName);
            document.getElementById('name-1').textContent = rightP.displayName;
            document.getElementById('count-1').textContent = (rightP.hand || []).length;
        }
        if (leftP) {
            document.getElementById('avatar-3').textContent = getInitials(leftP.displayName);
            document.getElementById('name-3').textContent = leftP.displayName;
            document.getElementById('count-3').textContent = (leftP.hand || []).length;
        }
    }

    renderHandTray(room, mySeat, animateDeal);
    updateBoardGhostsAndLayout(room, mySeat, animateDeal);
    syncSvgShotClock(room, mySeat);

    if (room.status === 'round_over' || room.status === 'game_over') {
        audio.playFanfare(room.status === 'game_over');
        openSummaryModal(room, mySeat);
        if (room.status === 'game_over') updateMyEloAfterMatch(room, mySeat);
    } else {
        document.getElementById('summary-modal').classList.add('hidden');
    }
}

function updateBoardGhostsAndLayout(room, mySeat, instant = false) {
    if (!boardEngine || !room) return;
    const hand = room.players[mySeat]?.hand || [];
    const selTile = selectedHandIdx !== null && hand[selectedHandIdx] ? hand[selectedHandIdx] : { a: 0, b: 1 };
    const activeGhostSides = getActiveGhostSidesForSelection(room, mySeat);

    boardEngine.updateBoardState({
        boardChain: room.boardChain || [],
        leftEnd: room.leftEnd,
        rightEnd: room.rightEnd,
        activeGhostSides,
        previewTile: selTile,
        instant
    });
}

function renderHandTray(room, mySeat, animateDeal = false) {
    const tray = document.getElementById('hand-tray');
    const isMyTurn = room.status === 'playing' && room.turnSeat === mySeat;
    const hand = room.players[mySeat]?.hand || [];

    let anyPlayable = false;
    let html = '';

    hand.forEach((tile, idx) => {
        const sides = isMyTurn ? getPlayableSides(tile, room) : [];
        const canPlay = sides.length > 0;
        if (canPlay) anyPlayable = true;

        const isSel = selectedHandIdx === idx;
        const cls = !isMyTurn
            ? ''
            : canPlay
                ? (isSel ? 'playable selected' : 'playable')
                : 'dimmed';

        const delay = animateDeal ? `style="animation-delay:${idx * 55}ms"` : '';
        html += `
          <div class="hand-tile-wrap ${cls} ${animateDeal ? 'deal-in' : ''}" ${delay} data-idx="${idx}">
            ${buildHandTileHTML(tile.a, tile.b, tableSettings.pipStyle)}
          </div>
        `;
    });

    tray.innerHTML = html;

    tray.querySelectorAll('.hand-tile-wrap').forEach(el => {
        const idx = parseInt(el.getAttribute('data-idx'), 10);
        el.addEventListener('pointerdown', (e) => onHandPointerDown(e, idx));
    });

    const pill = document.getElementById('your-turn-pill');
    const status = document.getElementById('turn-status-text');
    const passBtn = document.getElementById('btn-pass');
    const drawBtn = document.getElementById('btnDrawBoneyard');
    const pozoLen = (room.boneyard || []).length;

    if (isMyTurn) {
        pill.classList.remove('hidden');
        if (anyPlayable) {
            passBtn.classList.add('hidden');
            drawBtn.classList.add('hidden');
            status.textContent = selectedHandIdx !== null
                ? 'Toca una punta dorada en el tablero'
                : ((room.boardChain?.length || 0) === 0 && room.handNumber === 1 ? 'Sale el Doble Seis (6-6)' : '¡ES TU TURNO! Toca o arrastra una ficha');
        } else {
            if (room.mode === '1v1' && pozoLen > 0) {
                document.getElementById('boneyardCount').textContent = pozoLen;
                drawBtn.classList.remove('hidden');
                passBtn.classList.add('hidden');
                status.textContent = 'Sin jugada • Roba del pozo';
            } else {
                drawBtn.classList.add('hidden');
                passBtn.classList.remove('hidden');
                status.textContent = 'Sin jugada disponible';
            }
        }
    } else {
        pill.classList.add('hidden');
        passBtn.classList.add('hidden');
        drawBtn.classList.add('hidden');
        const turnP = room.players[room.turnSeat];
        status.textContent = room.status !== 'playing'
            ? 'Mano finalizada'
            : `Turno de ${turnP ? turnP.displayName : '...'}`;
    }
}

function onHandPointerDown(e, idx) {
    if (!currentRoomData || currentRoomData.status !== 'playing') return;
    const mySeat = getMySeat(currentRoomData);
    if (mySeat !== currentRoomData.turnSeat) return showToast('Espera tu turno', 'gold');

    const hand = currentRoomData.players[mySeat]?.hand || [];
    const tile = hand[idx];
    if (!tile) return;

    const validSides = getPlayableSides(tile, currentRoomData);
    if (validSides.length === 0) return;

    audio.ensure();
    e.preventDefault();

    dragInfo = {
        idx,
        tile,
        validSides,
        startX: e.clientX,
        startY: e.clientY,
        isDragging: false,
        hoveredSide: null,
    };

    window.addEventListener('pointermove', onHandPointerMove);
    window.addEventListener('pointerup', onHandPointerUp);
    window.addEventListener('pointercancel', onHandPointerUp);
}

function onHandPointerMove(e) {
    if (!dragInfo || !currentRoomData) return;
    const dist = Math.hypot(e.clientX - dragInfo.startX, e.clientY - dragInfo.startY);

    if (!dragInfo.isDragging && dist > 10) {
        dragInfo.isDragging = true;
        selectedHandIdx = dragInfo.idx;
        const mySeat = getMySeat(currentRoomData);
        renderHandTray(currentRoomData, mySeat, false);
        updateBoardGhostsAndLayout(currentRoomData, mySeat, false);

        const ghost = document.getElementById('drag-ghost');
        ghost.innerHTML = buildHandTileHTML(dragInfo.tile.a, dragInfo.tile.b, tableSettings.pipStyle);
        ghost.classList.remove('hidden');
    }

    if (dragInfo.isDragging) {
        const ghost = document.getElementById('drag-ghost');
        ghost.style.left = `${e.clientX}px`;
        ghost.style.top = `${e.clientY}px`;
        dragInfo.hoveredSide = boardEngine.detectGhostHit(e.clientX, e.clientY);
        boardEngine.hoveredGhostSide = dragInfo.hoveredSide;
    }
}

function onHandPointerUp(e) {
    window.removeEventListener('pointermove', onHandPointerMove);
    window.removeEventListener('pointerup', onHandPointerUp);
    window.removeEventListener('pointercancel', onHandPointerUp);

    if (!dragInfo || !currentRoomData) return;
    const { idx, tile, validSides, isDragging, hoveredSide } = dragInfo;
    dragInfo = null;
    if (boardEngine) boardEngine.hoveredGhostSide = null;

    const ghost = document.getElementById('drag-ghost');
    ghost.classList.add('hidden');
    ghost.innerHTML = '';

    const mySeat = getMySeat(currentRoomData);

    if (isDragging) {
        if (hoveredSide && validSides.includes(hoveredSide)) {
            playTileAction(tile.id, hoveredSide, { x: e.clientX, y: e.clientY });
        } else {
            const rect = document.getElementById('board-canvas').getBoundingClientRect();
            const overTable = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
            if (overTable && validSides.length === 1) {
                playTileAction(tile.id, validSides[0], { x: e.clientX, y: e.clientY });
            } else {
                selectedHandIdx = null;
                renderHandTray(currentRoomData, mySeat, false);
                updateBoardGhostsAndLayout(currentRoomData, mySeat, false);
            }
        }
    } else {
        // 1-Tap Play si solo hay 1 punta válida; si encaja en ambas, ilumina las 2 zonas doradas en el paño
        if (validSides.length === 1) {
            playTileAction(tile.id, validSides[0], { x: e.clientX, y: e.clientY });
        } else if (validSides.length > 1) {
            selectedHandIdx = selectedHandIdx === idx ? null : idx;
            audio.playTick();
            renderHandTray(currentRoomData, mySeat, false);
            updateBoardGhostsAndLayout(currentRoomData, mySeat, false);
        }
    }
}

async function playTileAction(tileId, chosenSide, originScreen = null) {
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
    selectedHandIdx = null;

    if (side === 'root') {
        room.leftEnd = tile.a;
        room.rightEnd = tile.b;
        room.boardChain.push({ a: tile.a, b: tile.b, side: 'root', inVal: tile.a, outVal: tile.b, isDouble: tile.a === tile.b, playedBy: mySeat });
    } else if (side === 'left') {
        const matchVal = room.leftEnd;
        const outVal = tile.a === matchVal ? tile.b : tile.a;
        room.leftEnd = outVal;
        room.boardChain.push({ a: tile.a, b: tile.b, side: 'left', inVal: matchVal, outVal, isDouble: tile.a === tile.b, playedBy: mySeat });
    } else if (side === 'right') {
        const matchVal = room.rightEnd;
        const outVal = tile.a === matchVal ? tile.b : tile.a;
        room.rightEnd = outVal;
        room.boardChain.push({ a: tile.a, b: tile.b, side: 'right', inVal: matchVal, outVal, isDouble: tile.a === tile.b, playedBy: mySeat });
    }

    room.consecutivePasses = 0;
    room.updatedAt = Date.now();

    // Animar vuelo local inmediato
    if (boardEngine && originScreen) {
        lastChainLen = room.boardChain.length;
        boardEngine.triggerTileFlight({
            newChain: room.boardChain,
            side,
            startClientX: originScreen.x,
            startClientY: originScreen.y,
            onLanded: () => audio.playSnap(tile.a === tile.b)
        });
    } else {
        audio.playSnap(tile.a === tile.b);
    }

    if (me.hand.length === 0) {
        resolveRoundState(room, 'domino', mySeat);
        await setDoc(pubDoc('rooms', room.roomId), room);
        return;
    }

    const pozoEmpty = (room.boneyard || []).length === 0;
    const trancado = pozoEmpty && room.players.every(p => p.hand.every(t => getPlayableSides(t, room).length === 0));
    if (trancado) {
        showBanner('🔒 ¡TRANQUE!', 'Mesa cerrada • Contando puntos', 'gold');
        resolveRoundState(room, 'trancado', mySeat);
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
    audio.playSnap(false);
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

    audio.playKnock();
    room.consecutivePasses = (room.consecutivePasses || 0) + 1;
    showBanner('TOC TOC • PASO', `${room.players[mySeat].displayName} pasa turno`, 'gold');

    room.lastChat = { seat: mySeat, text: '¡Paso! ✋', ts: Date.now() };
    room.updatedAt = Date.now();

    if (room.consecutivePasses >= room.maxPlayers) {
        resolveRoundState(room, 'trancado', mySeat);
        await setDoc(pubDoc('rooms', room.roomId), room);
        return;
    }

    room.turnSeat = (mySeat + 1) % room.maxPlayers;
    room.turnStartedAt = Date.now();
    await setDoc(pubDoc('rooms', room.roomId), room);
}

// =====================================================================
// ANILLOS SVG DE TURNO (SHOT CLOCK), BANNERS Y RESUMEN
// =====================================================================
function syncSvgShotClock(room, mySeat) {
    clearInterval(shotClockTimer);
    const C = 100.5;
    for (let i = 0; i < 4; i++) {
        const ring = document.getElementById(`clock-${i}`);
        if (ring) ring.style.strokeDashoffset = C;
    }
    if (room.status !== 'playing') return;

    const LIMIT = 25;
    const activeRelSeat = absToRelativeSeat(room.turnSeat, mySeat, room.mode);
    const activeRing = document.getElementById(`clock-${activeRelSeat}`);

    const update = () => {
        if (!currentRoomData || currentRoomData.status !== 'playing') return clearInterval(shotClockTimer);
        const elapsed = (Date.now() - (currentRoomData.turnStartedAt || Date.now())) / 1000;
        const rem = Math.max(0, LIMIT - elapsed);
        const pct = Math.max(0, rem / LIMIT);

        if (activeRing) {
            activeRing.style.strokeDashoffset = C * (1 - pct);
            if (rem <= 5) activeRing.style.stroke = '#F43F5E';
            else if (rem <= 10) activeRing.style.stroke = '#F59E0B';
            else activeRing.style.stroke = (activeRelSeat === 0 || activeRelSeat === 2) ? '#10B981' : '#D4AF37';
        }

        if (rem <= 0 && currentRoomData.turnSeat === mySeat) {
            clearInterval(shotClockTimer);
            autoTimeoutTurn(currentRoomData, mySeat);
        }
    };
    update();
    shotClockTimer = setInterval(update, 250);
}

async function autoTimeoutTurn(room, mySeat) {
    const hand = room.players[mySeat]?.hand || [];
    for (const t of hand) {
        const sides = getPlayableSides(t, room);
        if (sides.length > 0) {
            showToast('⏱️ Tiempo agotado: ficha jugada automáticamente', 'gold');
            await playTileAction(t.id, sides[0], null);
            return;
        }
    }
    if (room.mode === '1v1' && (room.boneyard || []).length > 0) await drawFromBoneyardAction();
    else await passTurnAction();
}

function showBanner(title, subtitle, tone = 'gold') {
    const layer = document.getElementById('banner-layer');
    if (!layer) return;
    const styleMap = {
        capicua: 'border-gold-300 bg-gradient-to-r from-amber-950/95 via-[#2A1E08]/95 to-amber-950/95 text-gold-200 shadow-[0_0_36px_rgba(212,175,55,0.6)]',
        emerald: 'border-emerald-400/70 bg-emerald-950/95 text-emerald-200 shadow-[0_0_28px_rgba(16,185,129,0.5)]',
        gold:    'border-gold-400/45 bg-[#12161D]/92 text-gold-200 shadow-2xl',
    };
    const el = document.createElement('div');
    el.className = `banner-anim px-5 py-2.5 rounded-2xl border backdrop-blur-md text-center ${styleMap[tone] || styleMap.gold}`;
    el.innerHTML = `
      <div class="font-display font-black text-lg tracking-wide">${title}</div>
      <div class="text-[11px] font-semibold text-stone-200/85">${subtitle}</div>
    `;
    layer.innerHTML = '';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1700);
}

function triggerEmoteBubble(relSeat, text) {
    document.getElementById('emote-popover').classList.add('hidden');
    const anchor = document.getElementById(`emote-${relSeat}`);
    if (!anchor) return;
    audio.playTick();
    const el = document.createElement('div');
    el.className = 'emote-pop whitespace-nowrap px-3 py-1 rounded-full bg-[#151A22]/95 border border-gold-400/55 text-xs font-extrabold text-gold-200 shadow-xl';
    el.textContent = text;
    anchor.appendChild(el);
    setTimeout(() => el.remove(), 2350);
}

window.sendQuickChat = async function (phrase) {
    if (!db || !currentRoomId || !currentRoomData) return;
    const mySeat = getMySeat(currentRoomData);
    if (mySeat === -1) return;
    document.getElementById('emote-popover').classList.add('hidden');
    await updateDoc(pubDoc('rooms', currentRoomId), {
        lastChat: { seat: mySeat, text: phrase, ts: Date.now() }
    }).catch(() => {});
};

function openSummaryModal(room, mySeat) {
    const s = room.roundSummary;
    if (!s) return;
    const is2v2 = room.mode === '2v2';
    const isMyTeamA = is2v2 ? (mySeat === 0 || mySeat === 2) : (mySeat === 0);

    document.getElementById('sum-badge').textContent = s.matchOver ? '👑 FIN DE PARTIDA' : s.title;
    document.getElementById('sum-title').textContent = s.subtitle;
    document.getElementById('sum-subtitle').textContent = s.breakdown || `Mano #${room.handNumber}`;
    document.getElementById('sum-label-us').textContent = is2v2 ? 'Nosotros' : 'Tú';
    document.getElementById('sum-label-them').textContent = is2v2 ? 'Ellos' : 'Rival';
    document.getElementById('sum-us').textContent = isMyTeamA ? room.scores.teamA : room.scores.teamB;
    document.getElementById('sum-them').textContent = isMyTeamA ? room.scores.teamB : room.scores.teamA;

    const list = document.getElementById('sum-hands');
    list.innerHTML = room.players.map((p, idx) => {
        const pts = handPoints(p.hand);
        const sameTeam = is2v2 ? (idx % 2 === mySeat % 2) : (idx === mySeat);
        const tilesHtml = (p.hand || []).length === 0
            ? '<span class="text-emerald-400 font-bold text-[11px]">Sin fichas (Dominó)</span>'
            : p.hand.map(t => `<span class="inline-block px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-display font-bold text-stone-200 mr-1">[${t.a}|${t.b}]</span>`).join('');
        return `
          <div class="rounded-xl p-2.5 bg-white/[0.04] border border-white/[0.07] flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs font-bold ${sameTeam ? 'text-emerald-300' : 'text-rose-300'}">${p.displayName}</div>
              <div class="mt-1 flex flex-wrap gap-y-1">${tilesHtml}</div>
            </div>
            <div class="shrink-0 font-display font-black text-sm text-gold-300">${pts} pts</div>
          </div>
        `;
    }).join('');

    document.getElementById('btnResNext').textContent = s.matchOver ? 'Nueva Partida (0 — 0)' : 'Siguiente Mano';
    document.getElementById('summary-modal').classList.remove('hidden');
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

    // Solo guardar ELO si el jugador inició sesión con Google/Gmail
    const isGoogleUser = currentUser && !currentUser.isAnonymous && Boolean(currentUser.email || myProfile.email);
    if (!isGoogleUser) {
        showToast('Inicia sesión con Google para guardar tu ELO en el Ranking', 'gold');
        return;
    }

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

document.getElementById('btnGoogleSignIn').addEventListener('click', loginWithGoogle);
document.getElementById('btnGoogleSignOut').addEventListener('click', logoutGoogle);

document.getElementById('btnCopyMyFriendCode').addEventListener('click', () => {
    copyToClipboard(myProfile.friendCode, 'Código de amigo copiado');
});
document.getElementById('btnCopyFriendCodeFooter').addEventListener('click', () => {
    copyToClipboard(myProfile.friendCode, 'Código de amigo copiado');
});

document.getElementById('btnOpenFriendsModal').addEventListener('click', () => {
    renderFriendsList();
    document.getElementById('modalFriends').classList.remove('hidden');
});
document.getElementById('btnInviteFriendInWait').addEventListener('click', () => {
    renderFriendsList();
    document.getElementById('modalFriends').classList.remove('hidden');
});

document.getElementById('formAddFriend').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('inputFriendCode');
    await addFriendByCode(inp.value);
    inp.value = '';
});

document.getElementById('btnDeclineInvite').addEventListener('click', async () => {
    document.getElementById('inviteBanner').classList.add('hidden');
    if (db && currentUser) await deleteDoc(pubDoc('invites', currentUser.uid)).catch(() => {});
    activeIncomingInvite = null;
});

document.getElementById('btnAcceptInvite').addEventListener('click', async () => {
    const inv = activeIncomingInvite;
    document.getElementById('inviteBanner').classList.add('hidden');
    if (db && currentUser) await deleteDoc(pubDoc('invites', currentUser.uid)).catch(() => {});
    activeIncomingInvite = null;
    if (inv && inv.roomId) {
        await joinRoomById(inv.roomId);
    }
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

// Controles Mesa 2D Pro
document.getElementById('btnDrawBoneyard').addEventListener('click', drawFromBoneyardAction);
document.getElementById('btn-pass').addEventListener('click', passTurnAction);
document.getElementById('btn-emote-toggle').addEventListener('click', () => {
    document.getElementById('emote-popover').classList.toggle('hidden');
    audio.playTick();
});
document.getElementById('btn-open-settings').addEventListener('click', () => {
    document.getElementById('settings-modal').classList.remove('hidden');
    audio.playTick();
});
document.getElementById('btn-sound').addEventListener('click', () => {
    audio.enabled = !audio.enabled;
    document.getElementById('svg-sound-on').classList.toggle('hidden', !audio.enabled);
    document.getElementById('svg-sound-off').classList.toggle('hidden', audio.enabled);
    if (audio.enabled) audio.playTick();
});
document.getElementById('btn-exit-table').addEventListener('click', returnToLobby);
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
