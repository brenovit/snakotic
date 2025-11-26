
class AudioService {
    private audioContext: AudioContext | null = null;
    
    // Music state
    private musicGainNode: GainNode | null = null;
    private isMusicPlaying: boolean = false;
    private nextNoteTime: number = 0;
    private timerID: number | null = null;
    private sequenceIndex: number = 0;
    public isMuted: boolean = false;

    // A simple driving bassline sequence (Frequency in Hz, Duration in seconds)
    private sequence = [
        { freq: 65.41, dur: 0.2 }, // C2
        { freq: 65.41, dur: 0.2 },
        { freq: 77.78, dur: 0.2 }, // Eb2
        { freq: 65.41, dur: 0.2 },
        { freq: 58.27, dur: 0.2 }, // Bb1
        { freq: 58.27, dur: 0.2 },
        { freq: 65.41, dur: 0.2 }, // C2
        { freq: 98.00, dur: 0.2 }, // G2
    ];

    public initialize() {
        if (!this.audioContext) {
            this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
        }
    }

    private playTone(frequency: number, duration: number, type: OscillatorType = 'sine', volume: number = 0.3) {
        this.initialize();
        if (!this.audioContext) return;

        if (this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }
        
        const oscillator = this.audioContext.createOscillator();
        const gainNode = this.audioContext.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(this.audioContext.destination);

        oscillator.type = type;
        oscillator.frequency.value = frequency;
        gainNode.gain.setValueAtTime(0, this.audioContext.currentTime);
        gainNode.gain.linearRampToValueAtTime(volume, this.audioContext.currentTime + 0.01);

        oscillator.start(this.audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.00001, this.audioContext.currentTime + duration);
        oscillator.stop(this.audioContext.currentTime + duration);
    }

    public playEatSound() {
        this.playTone(440, 0.1, 'square');
    }
    
    public playPowerUpSound() {
        this.playTone(660, 0.05, 'sawtooth');
        setTimeout(() => this.playTone(880, 0.1, 'sawtooth'), 50);
    }
    
    public playCleanseSound() {
        this.playTone(523, 0.1, 'sine');
        setTimeout(() => this.playTone(659, 0.1, 'sine'), 50);
        setTimeout(() => this.playTone(784, 0.2, 'sine'), 100);
    }

    public playBombSound() {
        this.playTone(110, 0.5, 'triangle', 0.5);
    }

    public playGameOverSound() {
        this.playTone(220, 0.2, 'square');
        setTimeout(() => this.playTone(165, 0.4, 'square'), 150);
    }

    // --- Background Music Logic ---

    public toggleMute() {
        this.isMuted = !this.isMuted;
        if (this.musicGainNode && this.audioContext) {
            const targetGain = this.isMuted ? 0 : 0.2;
            this.musicGainNode.gain.cancelScheduledValues(this.audioContext.currentTime);
            this.musicGainNode.gain.setValueAtTime(this.musicGainNode.gain.value, this.audioContext.currentTime);
            this.musicGainNode.gain.linearRampToValueAtTime(targetGain, this.audioContext.currentTime + 0.1);
        }
        return this.isMuted;
    }

    public startMusic() {
        this.initialize();
        if (!this.audioContext) return;

        // Resume audio context if it was suspended by the browser
        if (this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }

        if (this.isMusicPlaying) return;

        this.isMusicPlaying = true;
        this.musicGainNode = this.audioContext.createGain();
        this.musicGainNode.gain.value = this.isMuted ? 0 : 0.2; // Background volume
        this.musicGainNode.connect(this.audioContext.destination);

        // Schedule first note a bit in the future
        this.nextNoteTime = this.audioContext.currentTime + 0.1;
        this.sequenceIndex = 0;
        this.scheduler();
    }

    public stopMusic() {
        this.isMusicPlaying = false;
        if (this.timerID !== null) {
            window.clearTimeout(this.timerID);
            this.timerID = null;
        }

        if (this.musicGainNode && this.audioContext) {
            const now = this.audioContext.currentTime;
            // Fade out
            this.musicGainNode.gain.cancelScheduledValues(now);
            this.musicGainNode.gain.setValueAtTime(this.musicGainNode.gain.value, now);
            this.musicGainNode.gain.linearRampToValueAtTime(0, now + 0.3);

            setTimeout(() => {
                if (this.musicGainNode) {
                    this.musicGainNode.disconnect();
                    this.musicGainNode = null;
                }
            }, 350);
        }
    }

    private scheduler = () => {
        if (!this.isMusicPlaying || !this.audioContext) return;

        // Schedule notes for the next 100ms
        const scheduleAheadTime = 0.1;

        while (this.nextNoteTime < this.audioContext.currentTime + scheduleAheadTime) {
            this.scheduleNote(this.nextNoteTime);
            this.advanceNote();
        }

        // Check again in 25ms
        this.timerID = window.setTimeout(this.scheduler, 25);
    }

    private scheduleNote(time: number) {
        if (!this.audioContext || !this.musicGainNode) return;

        const note = this.sequence[this.sequenceIndex];
        
        const osc = this.audioContext.createOscillator();
        const noteGain = this.audioContext.createGain();
        const filter = this.audioContext.createBiquadFilter();

        osc.type = 'sawtooth';
        osc.frequency.value = note.freq;

        // Lowpass filter to make it sound like a synth bass
        filter.type = 'lowpass';
        filter.frequency.value = 600;
        filter.Q.value = 2;

        osc.connect(filter);
        filter.connect(noteGain);
        noteGain.connect(this.musicGainNode);

        // Simple envelope
        noteGain.gain.setValueAtTime(0, time);
        noteGain.gain.linearRampToValueAtTime(0.6, time + 0.02); // Attack
        noteGain.gain.exponentialRampToValueAtTime(0.01, time + note.dur - 0.02); // Decay

        osc.start(time);
        osc.stop(time + note.dur);
    }

    private advanceNote() {
        const note = this.sequence[this.sequenceIndex];
        this.nextNoteTime += note.dur;
        this.sequenceIndex = (this.sequenceIndex + 1) % this.sequence.length;
    }
}

export const audioService = new AudioService();
