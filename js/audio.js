// =====================================================================
// DominoLatino.es — Audio Sintetizado (Web Audio API) + Háptica Móvil
// =====================================================================

export class DominoAudioEngine {
    constructor() {
        this.ctx = null;
        this.enabled = true;
    }

    init() {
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

    clack(heavy = false) {
        this.vibrate(heavy ? [25, 18, 45] : 16);
        if (!this.enabled) return;
        this.init();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        // Golpe seco de hueso/marfil sobre madera
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(heavy ? 155 : 265, now);
        osc.frequency.exponentialRampToValueAtTime(46, now + (heavy ? 0.13 : 0.08));
        g.gain.setValueAtTime(heavy ? 0.85 : 0.48, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.14 : 0.09));
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);

        // Choque agudo característico de ficha
        const hi = this.ctx.createOscillator();
        const hg = this.ctx.createGain();
        hi.type = 'sine';
        hi.frequency.setValueAtTime(heavy ? 1750 : 1380, now);
        hi.frequency.exponentialRampToValueAtTime(380, now + 0.032);
        hg.gain.setValueAtTime(heavy ? 0.6 : 0.3, now);
        hg.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
        hi.connect(hg);
        hg.connect(this.ctx.destination);
        hi.start(now);
        hi.stop(now + 0.04);
    }

    pass() {
        this.vibrate([15, 40, 15]);
        if (!this.enabled) return;
        this.init();
        if (!this.ctx) return;
        [0, 0.11].forEach(off => {
            const now = this.ctx.currentTime + off;
            const osc = this.ctx.createOscillator();
            const g = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(145, now);
            osc.frequency.exponentialRampToValueAtTime(55, now + 0.07);
            g.gain.setValueAtTime(0.42, now);
            g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
            osc.connect(g);
            g.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.085);
        });
    }

    tick(urgent = false) {
        if (urgent) this.vibrate(10);
        if (!this.enabled) return;
        this.init();
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(urgent ? 880 : 620, now);
        g.gain.setValueAtTime(0.15, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.05);
    }

    fanfare() {
        this.vibrate([30, 40, 30, 40, 80]);
        if (!this.enabled) return;
        this.init();
        if (!this.ctx) return;
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            const now = this.ctx.currentTime + idx * 0.09;
            const osc = this.ctx.createOscillator();
            const g = this.ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(f, now);
            g.gain.setValueAtTime(0.24, now);
            g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
            osc.connect(g);
            g.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.3);
        });
    }
}
