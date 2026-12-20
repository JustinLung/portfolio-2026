import {
	bindUISFX,
	createUISFX,
	type CueName,
	type PlayOptions,
	type PlayingSFX,
	type UISFXPlayer
} from 'uisfx';

let player: UISFXPlayer | null = null;
let unbind: (() => void) | null = null;
let context: AudioContext | null = null;

function getAudioContext(): AudioContext | undefined {
	if (typeof window === 'undefined') return undefined;

	if (!context) {
		const AudioContextClass =
			window.AudioContext ??
			(window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

		if (!AudioContextClass) return undefined;

		context = new AudioContextClass({ latencyHint: 'interactive' });
	}

	return context;
}

export function initializeSfx(root: Document): () => Promise<void> {
	if (!player) {
		player = createUISFX({
			pack: 'glass',
			volume: 0.5,
			context: getAudioContext(),
			preferences: { key: 'portfolio:sound' }
		});
		sfxState.enabled = player.isEnabled();
	}

	unbind?.();
	unbind = bindUISFX(root, { player }).unbind;

	return async () => {
		unbind?.();
		unbind = null;
		await player?.destroy();
		player = null;
		await context?.close();
		context = null;
	};
}

export function unlockSfx(): Promise<boolean> {
	return player?.unlock() ?? Promise.resolve(false);
}

export function playSfx(cue: CueName, options?: PlayOptions): PlayingSFX | null {
	return player?.play(cue, options) ?? null;
}

export function isSfxUnlocked(): boolean {
	return context?.state === 'running';
}

/**
 * Autoplay policies keep the audio context suspended until the visitor
 * interacts, and a cue queued while suspended would fire on that later
 * interaction instead of the moment it belongs to. Only play when audio is
 * already permitted, giving the pending unlock a brief window to settle.
 */
export async function playSfxIfUnlocked(cue: CueName, options?: PlayOptions): Promise<void> {
	if (!isSfxUnlocked()) {
		const settled = await Promise.race([
			unlockSfx(),
			new Promise<boolean>((resolve) => window.setTimeout(() => resolve(isSfxUnlocked()), 150))
		]);

		if (!settled) return;
	}

	playSfx(cue, options);
}

/**
 * One soft knuckle on a wooden door: a short low thump with a dull click on top. Made with the Web
 * Audio API because the interface sound pack has no such cue. Silent when sound is off or the
 * browser has not allowed audio yet (it never forces an unlock).
 */
export function playKnock(volume = 0.3): void {
	const audio = context;

	if (!audio || !sfxState.enabled || audio.state !== 'running') return;

	const start = audio.currentTime;
	const pitch = 150 + Math.random() * 25;

	const body = audio.createOscillator();
	const bodyGain = audio.createGain();

	body.type = 'sine';
	body.frequency.setValueAtTime(pitch, start);
	body.frequency.exponentialRampToValueAtTime(pitch * 0.5, start + 0.09);
	bodyGain.gain.setValueAtTime(0.0001, start);
	bodyGain.gain.exponentialRampToValueAtTime(volume, start + 0.004);
	bodyGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
	body.connect(bodyGain).connect(audio.destination);
	body.start(start);
	body.stop(start + 0.16);

	const length = Math.floor(audio.sampleRate * 0.03);
	const buffer = audio.createBuffer(1, length, audio.sampleRate);
	const data = buffer.getChannelData(0);

	for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);

	const click = audio.createBufferSource();
	const filter = audio.createBiquadFilter();
	const clickGain = audio.createGain();

	click.buffer = buffer;
	filter.type = 'lowpass';
	filter.frequency.value = 700;
	clickGain.gain.value = volume * 0.9;
	click.connect(filter).connect(clickGain).connect(audio.destination);
	click.start(start);
}

/** Reactive mirror of the player's preference, shared by every sound toggle. */
export const sfxState = $state({ enabled: true });

export function setSfxVolume(volume: number): void {
	player?.setVolume(volume);
}

export function setSfxEnabled(enabled: boolean): void {
	if (!player) return;

	if (!enabled) player.stopAll();
	player.setEnabled(enabled);
	sfxState.enabled = enabled;
}

/** Flips interface sound and returns the new state. The off cue plays before muting so it is heard. */
export function toggleSfx(): boolean {
	if (!sfxState.enabled) {
		setSfxEnabled(true);
		playSfx('toggle-on');
		return true;
	}

	playSfx('toggle-off');
	setSfxEnabled(false);
	return false;
}
