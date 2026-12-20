/**
 * The TV's picture: a canvas drawn on the fly, so there is no video to ship. When switched on it
 * shows a burst of static, then loops three short, original, hand-drawn scenes in the spirit of
 * Attack on Titan: the Wall with a Titan peering over it, the Wings of Freedom, and a swing
 * through the city on 3D manoeuvre gear. Not footage from the show.
 */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { content } from './content';

const W = 640;
const H = 360;
const SCENE_LENGTH = 5;
const SCENES = 3;
const STATIC_LENGTH = 0.7;

const ease = (t: number) => t * t * (3 - 2 * t);

/** A cheap deterministic hash, so the drawing is the same each loop without storing anything. */
export const rand = (n: number) => {
	const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;

	return x - Math.floor(x);
};

export class TvScreen {
	readonly texture: CanvasTexture;

	private readonly canvas = document.createElement('canvas');
	private readonly context: CanvasRenderingContext2D;
	private startedAt = 0;
	private noiseCanvas?: HTMLCanvasElement;
	private noiseImage?: ImageData;
	private on = false;

	constructor() {
		this.canvas.width = W;
		this.canvas.height = H;
		this.context = this.canvas.getContext('2d')!;
		this.texture = new CanvasTexture(this.canvas);
		this.texture.colorSpace = SRGBColorSpace;
		this.drawOff();
	}

	dispose() {
		this.texture.dispose();
	}

	get isOn() {
		return this.on;
	}

	setOn(on: boolean, now: number) {
		if (on === this.on) return;

		this.on = on;
		this.startedAt = now;

		if (on) this.draw(now);
		else this.drawOff();
	}

	/** One still frame of the title scene, for visitors who prefer reduced motion. */
	drawStill() {
		this.draw(this.startedAt + STATIC_LENGTH + 2);
	}

	/** Redraws the picture for time `now` (seconds). Does nothing while the TV is off. */
	draw(now: number) {
		if (!this.on) return;

		const t = now - this.startedAt;
		const ctx = this.context;

		if (t < STATIC_LENGTH) {
			this.drawStatic(t);
		} else {
			const local = t - STATIC_LENGTH;
			const index = Math.floor(local / SCENE_LENGTH) % SCENES;
			const progress = (local % SCENE_LENGTH) / SCENE_LENGTH;

			ctx.save();
			if (index === 0) this.drawWall(progress);
			else if (index === 1) this.drawWings(progress);
			else this.drawSwing(progress);
			ctx.restore();

			this.drawOverlay(local, progress);
		}

		this.texture.needsUpdate = true;
	}

	private drawOff() {
		const ctx = this.context;
		const glow = ctx.createLinearGradient(0, 0, W, H);

		glow.addColorStop(0, '#15181d');
		glow.addColorStop(0.5, '#0a0b0d');
		glow.addColorStop(1, '#14171b');
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, W, H);
		this.texture.needsUpdate = true;
	}

	private drawStatic(t: number) {
		const ctx = this.context;
		const frame = Math.floor(t * 30);
		const small = (this.noiseCanvas ??= document.createElement('canvas'));
		const smallContext = small.getContext('2d')!;
		const image = (this.noiseImage ??= smallContext.createImageData(W / 4, H / 4));

		for (let i = 0; i < image.data.length; i += 4) {
			const v = 60 + rand(i + frame * 9973) * 195;

			image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
			image.data[i + 3] = 255;
		}

		small.width = W / 4;
		small.height = H / 4;
		smallContext.putImageData(image, 0, 0);
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(small, 0, 0, W, H);
	}

	/** Scene 1: dusk over the Wall, and a Titan looking over it. */
	private drawWall(p: number) {
		const ctx = this.context;
		const sky = ctx.createLinearGradient(0, 0, 0, H);

		sky.addColorStop(0, '#2a2f4a');
		sky.addColorStop(0.55, '#c0714a');
		sky.addColorStop(1, '#f0b676');
		ctx.fillStyle = sky;
		ctx.fillRect(0, 0, W, H);

		// Sun.
		ctx.fillStyle = '#ffe2a8';
		ctx.beginPath();
		ctx.arc(110, 215, 34, 0, Math.PI * 2);
		ctx.fill();

		// Clouds drifting.
		ctx.fillStyle = 'rgba(255,255,255,0.12)';
		for (let i = 0; i < 4; i++) {
			const x = ((i * 190 + p * 90) % (W + 200)) - 100;

			ctx.beginPath();
			ctx.ellipse(x, 70 + i * 28, 90, 10, 0, 0, Math.PI * 2);
			ctx.fill();
		}

		// The Titan rises from behind the Wall, then settles.
		const rise = ease(Math.min(1, p / 0.5));
		const headY = 330 - rise * 170;
		const hx = 430;

		ctx.fillStyle = '#c9a089';
		ctx.beginPath();
		ctx.ellipse(hx, headY, 62, 78, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = '#7a5648';
		ctx.fillRect(hx - 62, headY - 80, 124, 38);
		ctx.fillStyle = '#10110f';
		ctx.beginPath();
		ctx.ellipse(hx - 24, headY - 8, 11, 8, 0, 0, Math.PI * 2);
		ctx.ellipse(hx + 24, headY - 8, 11, 8, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(hx - 26, headY - 10, 4, 4);
		ctx.fillRect(hx + 22, headY - 10, 4, 4);
		ctx.fillStyle = '#4a2e2a';
		ctx.beginPath();
		ctx.arc(hx, headY + 38, 22, 0, Math.PI, false);
		ctx.fill();

		// The Wall.
		ctx.fillStyle = '#5b5750';
		ctx.fillRect(0, 262, W, H - 262);
		ctx.fillStyle = '#6e6a62';
		ctx.fillRect(0, 262, W, 10);
		ctx.strokeStyle = 'rgba(0,0,0,0.25)';
		ctx.lineWidth = 2;
		for (let y = 282; y < H; y += 22) {
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(W, y);
			ctx.stroke();

			for (let x = (y / 22) % 2 ? 0 : 36; x < W; x += 72) {
				ctx.beginPath();
				ctx.moveTo(x, y);
				ctx.lineTo(x, y + 22);
				ctx.stroke();
			}
		}
	}

	/** Scene 2: the Wings of Freedom on a green cloak. */
	private drawWings(p: number) {
		const ctx = this.context;
		const cloak = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 380);

		cloak.addColorStop(0, '#4e6a4a');
		cloak.addColorStop(1, '#1c2a1d');
		ctx.fillStyle = cloak;
		ctx.fillRect(0, 0, W, H);

		// Cloth folds.
		ctx.strokeStyle = 'rgba(0,0,0,0.18)';
		ctx.lineWidth = 6;
		for (let x = -40; x < W + 40; x += 64) {
			ctx.beginPath();
			ctx.moveTo(x + Math.sin(p * 6 + x) * 6, 0);
			ctx.bezierCurveTo(x + 24, 120, x - 24, 240, x + Math.sin(p * 6 + x) * 6, H);
			ctx.stroke();
		}

		const scale = 1 + p * 0.12;

		ctx.translate(W / 2, H / 2 + 6);
		ctx.scale(scale, scale);

		// A wing is three stacked feathers; the second wing mirrors the first and is the other colour.
		const wing = (flip: number, fill: string, stroke: string) => {
			ctx.save();
			ctx.scale(flip, 1);
			ctx.fillStyle = fill;
			ctx.strokeStyle = stroke;
			ctx.lineWidth = 3;

			for (let i = 0; i < 3; i++) {
				const y = -50 + i * 34;
				const reach = 150 - i * 22;

				ctx.beginPath();
				ctx.moveTo(6, y);
				ctx.bezierCurveTo(40, y - 40, reach - 20, y - 54, reach, y - 24);
				ctx.bezierCurveTo(reach - 40, y - 10, reach - 70, y + 20, 10, y + 36);
				ctx.closePath();
				ctx.fill();
				ctx.stroke();
			}

			ctx.restore();
		};

		wing(-1, '#1e3f78', '#0c1a38');
		wing(1, '#f4f1e8', '#9c978a');
	}

	/** Scene 3: a swing across the rooftops on 3D manoeuvre gear. */
	private drawSwing(p: number) {
		const ctx = this.context;
		const sky = ctx.createLinearGradient(0, 0, 0, H);

		sky.addColorStop(0, '#79a9d6');
		sky.addColorStop(1, '#dbe9f2');
		ctx.fillStyle = sky;
		ctx.fillRect(0, 0, W, H);

		// Rooftops, scrolling past at two depths.
		const roofs = (offset: number, base: number, color: string, seed: number) => {
			ctx.fillStyle = color;

			for (let i = -1; i < 12; i++) {
				const x = i * 70 - (offset % 70);
				const h = 70 + rand(i + Math.floor(offset / 70) + seed) * 90;

				ctx.fillRect(x, base - h, 62, h + H);
				ctx.beginPath();
				ctx.moveTo(x - 4, base - h);
				ctx.lineTo(x + 31, base - h - 26);
				ctx.lineTo(x + 66, base - h);
				ctx.fill();
			}
		};

		roofs(p * 280 * 0.4, 330, '#8c9db0', 3);
		roofs(p * 280, 360, '#4a4f5c', 9);

		// The swing: an arc between two anchors, with the wires going up to the buildings.
		const swing = (p * 2) % 1;
		const angle = -0.9 + swing * 1.8;
		const anchorX = 140 + Math.floor(p * 2) * 360;
		const anchorY = 20;
		const length = 220;
		const x = anchorX + Math.sin(angle) * length;
		const y = anchorY + Math.cos(angle) * length;

		ctx.strokeStyle = 'rgba(30,30,30,0.85)';
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.moveTo(x, y);
		ctx.lineTo(anchorX, anchorY);
		ctx.moveTo(x + 4, y);
		ctx.lineTo(anchorX + 16, anchorY);
		ctx.stroke();

		// The soldier: green cloak streaming behind.
		ctx.fillStyle = '#3d5a3c';
		ctx.beginPath();
		ctx.moveTo(x, y - 8);
		ctx.quadraticCurveTo(x - 40 * Math.cos(angle), y - 30, x - 52 * Math.cos(angle), y + 16);
		ctx.lineTo(x, y + 6);
		ctx.fill();
		ctx.fillStyle = '#d8b793';
		ctx.beginPath();
		ctx.arc(x + 3, y - 12, 7, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = '#3a2a1c';
		ctx.fillRect(x - 3, y - 20, 12, 5);
		ctx.strokeStyle = '#cfd4da';
		ctx.lineWidth = 3;
		ctx.beginPath();
		ctx.moveTo(x + 4, y + 2);
		ctx.lineTo(x + 26 * Math.cos(angle) + 12, y + 20);
		ctx.stroke();
	}

	/** Broadcast furniture: title, a channel bug, scanlines and a letterbox. */
	private drawOverlay(local: number, progress: number) {
		const ctx = this.context;

		// Scanlines and a soft vignette.
		ctx.fillStyle = 'rgba(0,0,0,0.12)';
		for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);

		const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.7);

		vignette.addColorStop(0, 'rgba(0,0,0,0)');
		vignette.addColorStop(1, 'rgba(0,0,0,0.45)');
		ctx.fillStyle = vignette;
		ctx.fillRect(0, 0, W, H);

		// Title, fading in and out over each scene.
		const alpha = Math.min(1, progress / 0.15, (1 - progress) / 0.15);

		ctx.globalAlpha = Math.max(0, alpha);
		ctx.textAlign = 'center';
		ctx.fillStyle = '#fff';
		ctx.shadowColor = 'rgba(0,0,0,0.8)';
		ctx.shadowBlur = 12;
		ctx.font = '900 44px Impact, "Arial Black", sans-serif';
		ctx.fillText(content.tv.title, W / 2, 70);
		ctx.font = '600 16px sans-serif';
		ctx.fillText(content.tv.subtitle, W / 2, 96);
		ctx.shadowBlur = 0;
		ctx.globalAlpha = 1;

		// Channel bug, blinking REC-style dot.
		ctx.textAlign = 'left';
		ctx.font = '700 14px monospace';
		ctx.fillStyle = 'rgba(255,255,255,0.85)';
		ctx.fillText(content.tv.channel, 22, 338);

		if (Math.floor(local * 1.5) % 2 === 0) {
			ctx.fillStyle = '#ff4a4a';
			ctx.beginPath();
			ctx.arc(W - 28, 332, 5, 0, Math.PI * 2);
			ctx.fill();
		}
	}
}
