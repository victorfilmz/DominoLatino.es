// =====================================================================
// DominoLatino.es — Motor de Reglas del Dominó (Sin Puntos Extra) y ELO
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

export function resolveRoundState(room, reason, actorSeat) {
    const is2v2 = room.mode === '2v2';
    const pPts = room.players.map(p => handPoints(p.hand));

    const sumA = is2v2 ? (pPts[0] + pPts[2]) : pPts[0];
    const sumB = is2v2 ? (pPts[1] + pPts[3]) : pPts[1];
    const totalTablePips = sumA + sumB;

    let nextStarter = actorSeat;
    let title = '';
    let subtitle = '';
    let breakdown = '';

    if (reason === 'domino') {
        const winTeam = (is2v2 ? (actorSeat === 0 || actorSeat === 2) : actorSeat === 0) ? 'teamA' : 'teamB';
        if (winTeam === 'teamA') room.scores.teamA += totalTablePips;
        else room.scores.teamB += totalTablePips;

        title = '🏆 ¡DOMINÓ!';
        subtitle = `${room.players[actorSeat].displayName} cierra la mano (+${totalTablePips} pts)`;
        breakdown = `Puntos en mesa sumados: +${totalTablePips} pts`;
    } else {
        title = '🔒 ¡JUEGO TRANCADO!';
        if (sumA < sumB) {
            nextStarter = 0;
            room.scores.teamA += totalTablePips;
            subtitle = `Equipo A gana el tranque (${sumA} vs ${sumB} pts)`;
            breakdown = `Puntos en mesa sumados: +${totalTablePips} pts`;
        } else if (sumB < sumA) {
            nextStarter = 1;
            room.scores.teamB += totalTablePips;
            subtitle = `Equipo B gana el tranque (${sumB} vs ${sumA} pts)`;
            breakdown = `Puntos en mesa sumados: +${totalTablePips} pts`;
        } else {
            nextStarter = room.starterSeat;
            subtitle = `Empate en el tranque (${sumA} vs ${sumB} pts)`;
            breakdown = 'Nadie suma puntos en esta mano';
        }
    }

    const matchOver = (room.scores.teamA >= room.targetScore) || (room.scores.teamB >= room.targetScore);
    const winningTeamFinal = room.scores.teamA >= room.targetScore ? 'teamA' : (room.scores.teamB >= room.targetScore ? 'teamB' : null);

    room.status = matchOver ? 'game_over' : 'round_over';
    room.starterSeat = nextStarter;
    room.roundSummary = {
        title: matchOver ? '👑 FIN DE PARTIDA' : title,
        subtitle,
        breakdown,
        matchOver,
        winningTeamFinal,
        nextStarter
    };
    room.updatedAt = Date.now();
    return { matchOver, winningTeamFinal };
}
