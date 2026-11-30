// =====================================================================
// DominoLatino.es — Motor de Reglas del Dominó Dominicano y ELO
// =====================================================================

export function generateDeck() {
    const deck = [];
    for (let a = 0; a <= 6; a++) {
        for (let b = a; b <= 6; b++) {
            deck.push({ a, b, id: `${a}-${b}` });
        }
    }
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

export function handPoints(hand) {
    return (hand || []).reduce((s, t) => s + t.a + t.b, 0);
}

export function calculateEloDelta(myElo, oppElo, won) {
    const expected = 1 / (1 + Math.pow(10, (oppElo - myElo) / 400));
    return Math.round(32 * ((won ? 1 : 0) - expected));
}

export function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
}

export function dealHandIntoRoom(room, forcedStarterSeat = null) {
    const deck = generateDeck();
    const numPlayers = room.maxPlayers;

    for (let i = 0; i < numPlayers; i++) {
        room.players[i].hand = deck.slice(i * 7, (i + 1) * 7);
    }
    room.boneyard = deck.slice(numPlayers * 7);

    let starter = forcedStarterSeat !== null ? forcedStarterSeat : 0;
    if (room.handNumber === 1 || forcedStarterSeat === null) {
        let found = false;
        for (let d = 6; d >= 0 && !found; d--) {
            for (let i = 0; i < numPlayers; i++) {
                if (room.players[i].hand.some(t => t.a === d && t.b === d)) {
                    starter = i;
                    found = true;
                    break;
                }
            }
        }
    }

    room.status = 'playing';
    room.starterSeat = starter;
    room.turnSeat = starter;
    room.turnStartedAt = Date.now();
    room.consecutivePasses = 0;
    room.leftEnd = null;
    room.rightEnd = null;
    room.boardChain = [];
    room.roundSummary = null;
    room.updatedAt = Date.now();
}

export function getPlayableSides(tile, room) {
    const isFirst = (room.boardChain || []).length === 0;
    if (isFirst) {
        if (room.handNumber === 1) {
            const someoneHas66 = room.players.some(p => (p.hand || []).some(t => t.a === 6 && t.b === 6));
            if (someoneHas66) {
                return (tile.a === 6 && tile.b === 6) ? ['root'] : [];
            }
        }
        return ['root'];
    }
    const sides = [];
    if (tile.a === room.leftEnd || tile.b === room.leftEnd) sides.push('left');
    if (tile.a === room.rightEnd || tile.b === room.rightEnd) {
        if (room.leftEnd === room.rightEnd) {
            if (!sides.includes('left')) sides.push('left');
        } else {
            sides.push('right');
        }
    }
    return sides;
}

export function awardTeamScore(room, seatIndex, pts) {
    const isTeamA = room.mode === '2v2' ? (seatIndex === 0 || seatIndex === 2) : (seatIndex === 0);
    if (isTeamA) room.scores.teamA += pts;
    else room.scores.teamB += pts;
}

export function resolveRoundState(room, reason, actorSeat, isCapicua) {
    const isCasual = room.ruleset === 'casual';
    const is2v2 = room.mode === '2v2';
    const pPts = room.players.map(p => handPoints(p.hand));

    const sumA = is2v2 ? (pPts[0] + pPts[2]) : pPts[0];
    const sumB = is2v2 ? (pPts[1] + pPts[3]) : pPts[1];

    let winTeam = null;
    let nextStarter = actorSeat;
    let basePts = 0;
    let bonusPts = 0;
    let carryover = room.carryoverPoints || 0;
    let title = '';
    let subtitle = '';
    let breakdown = '';

    if (reason === 'domino') {
        winTeam = (is2v2 ? (actorSeat === 0 || actorSeat === 2) : actorSeat === 0) ? 'teamA' : 'teamB';
        basePts = isCasual ? (winTeam === 'teamA' ? sumB : sumA) : (sumA + sumB);
        if (isCapicua && isCasual) bonusPts += 25;
        const total = basePts + bonusPts + carryover;
        room.carryoverPoints = 0;

        if (winTeam === 'teamA') room.scores.teamA += total;
        else room.scores.teamB += total;

        title = isCapicua ? '🔥 ¡DOMINÓ CAPICÚA! 🔥' : '¡DOMINÓ!';
        subtitle = `${room.players[actorSeat].displayName} gana la mano (+${total} pts)`;
        breakdown = `Pintas: +${basePts}${bonusPts ? ` • Capicúa: +${bonusPts}` : ''}${carryover ? ` • Pozo Mano Ahogada: +${carryover}` : ''}`;
    } else {
        title = '🔒 ¡JUEGO TRANCADO! 🔒';
        if (sumA < sumB) {
            winTeam = 'teamA';
            nextStarter = 0;
            basePts = isCasual ? sumB : (sumA + sumB);
            const total = basePts + carryover;
            room.carryoverPoints = 0;
            room.scores.teamA += total;
            subtitle = `Equipo A gana el tranque (${sumA} vs ${sumB} pts) -> +${total} pts`;
            breakdown = `Pintas sumadas: +${basePts}${carryover ? ` • Pozo Mano Ahogada: +${carryover}` : ''}`;
        } else if (sumB < sumA) {
            winTeam = 'teamB';
            nextStarter = 1;
            basePts = isCasual ? sumA : (sumA + sumB);
            const total = basePts + carryover;
            room.carryoverPoints = 0;
            room.scores.teamB += total;
            subtitle = `Equipo B gana el tranque (${sumB} vs ${sumA} pts) -> +${total} pts`;
            breakdown = `Pintas sumadas: +${basePts}${carryover ? ` • Pozo Mano Ahogada: +${carryover}` : ''}`;
        } else {
            winTeam = 'tie';
            nextStarter = room.starterSeat;
            if (isCasual) {
                const pool = sumA + sumB;
                room.carryoverPoints = (room.carryoverPoints || 0) + pool;
                subtitle = `Empate exacto (${sumA} vs ${sumB}). ¡Mano Ahogada!`;
                breakdown = `Se acumulan +${pool} pts para el ganador de la próxima mano.`;
            } else {
                subtitle = `Empate exacto (${sumA} vs ${sumB}) en Tranque FDD (0 pts).`;
                breakdown = 'Modo Formal FDD: no se acumula pozo.';
            }
        }
    }

    const matchOver = (room.scores.teamA >= room.targetScore) || (room.scores.teamB >= room.targetScore);
    const winningTeamFinal = room.scores.teamA >= room.targetScore ? 'teamA' : (room.scores.teamB >= room.targetScore ? 'teamB' : null);

    room.status = matchOver ? 'game_over' : 'round_over';
    room.starterSeat = nextStarter;
    room.roundSummary = {
        title: matchOver ? '🏆 ¡PARTIDA FINALIZADA! 🏆' : title,
        subtitle,
        breakdown,
        matchOver,
        winningTeamFinal,
        nextStarter
    };
    room.updatedAt = Date.now();
    return { matchOver, winningTeamFinal };
}
