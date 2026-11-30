// =====================================================================
// DominoLatino DO • Web Audio API Synthesizer (Ivory & Wood SFX + Haptics)
// =====================================================================

export class DominoAudioEngine {
    constructor() {
        this.ctx = null;
        this.enabled = true;
    }

    ensure() {
        if (!this.ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) this.ctx = new AC();
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    vibrate(pattern) {
        if (this.enabled && typeof navigator !== 'undefined' && navigator.vibrate) {
            try { navigator.vibrate(pattern); } catch (e) {}
        }
    }

    // Crisp dry ivory tile snap on wood-backed felt table
    playSnap(isDouble = false) {
        this.vibrate(isDouble ? [22, 16, 40] : 14);
        if (!this.enabled) return;
        this.ensure();
        if (!this.ctx) return;
        const now = this.ctx.currentTime;

        // Low body thud
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(isDouble ? 200 : 165, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.075);
        g.gain.setValueAtTime(0.36, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.09);

        // Crisp ivory click (short filtered impulse)
        const len = Math.floor(this.ctx.sampleRate * 0.028);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
            ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(isDouble ? 3100 : 2500, now);
        bp.Q.setValueAtTime(2.8, now);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.48, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.ctx.destination);
        src.start(now);
    }

    // Double wooden knock ("TOC TOC" for Paso)
    playKnock() {
        this.vibrate([15, 45, 15]);
        if (!this.enabled) return;
        this.ensure();
        if (!this.ctx) return;
        [0, 140].forEach(ms => {
            setTimeout(() => {
                if (!this.enabled || !this.ctx) return;
                const now = this.ctx.currentTime;
                const osc = this.ctx.createOscillator();
                const g = this.ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(270, now);
                osc.frequency.exponentialRampToValueAtTime(98, now + 0.06);
                g.gain.setValueAtTime(0.3, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.068);
                osc.connect(g);
                g.connect(this.ctx.destination);
                osc.start(now);
                osc.stop(now + 0.072);
            }, ms);
        });
    }

    // Soft deal cascade
    playDeal() {
        if (!this.enabled) return;
        this.ensure();
        if (!this.ctx) return;
        for (let i = 0; i < 6; i++) {
            setTimeout(() => {
                if (!this.enabled || !this.ctx) return;
                const now = this.ctx.currentTime;
                const osc = this.ctx.createOscillator();
                const g = this.ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(840 + i * 90, now);
                osc.frequency.exponentialRampToValueAtTime(340, now + 0.026);
                g.gain.setValueAtTime(0.075, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
                osc.connect(g);
                g.connect(this.ctx.destination);
                osc.start(now);
                osc.stop(now + 0.035);
            }, i * 48);
        }
    }

    // Subtle club win chord
    playFanfare(special = false) {
        this.vibrate([30, 40, 30, 40, 80]);
        if (!this.enabled) return;
        this.ensure();
        if (!this.ctx) return;
        const notes = special ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [440, 554.37, 659.25, 880];
        notes.forEach((freq, i) => {
            setTimeout(() => {
                if (!this.enabled || !this.ctx) return;
                const now = this.ctx.currentTime;
                const osc = this.ctx.createOscillator();
                const g = this.ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(freq, now);
                g.gain.setValueAtTime(0.16, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
                osc.connect(g);
                g.connect(this.ctx.destination);
                osc.start(now);
                osc.stop(now + 0.38);
            }, i * 85);
        });
    }

    playTick() {
        if (!this.enabled) return;
        this.ensure();
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.045);
        g.gain.setValueAtTime(0.08, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.055);
    }
}
