class AudioService {
    private audioContext: AudioContext | null = null;

    private initialize() {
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
}

export const audioService = new AudioService();
