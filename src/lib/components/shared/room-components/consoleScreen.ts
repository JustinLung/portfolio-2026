/**
 * The console's home menu, drawn on a canvas for a desk monitor: a row of game tiles on a wide
 * screen, a list on a tall one, over soft moving waves. Game names come from `office.json`.
 */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { content } from './content';

const COLORS = ['#e4572e', '#29a3a3', '#f2b134', '#7a5cd6', '#3fa34d', '#d6457a'];

export class ConsoleScreen {
	readonly texture: CanvasTexture;

	private readonly canvas = document.createElement('canvas');
	private readonly context: CanvasRenderingContext2D;
	private startedAt = 0;

	constructor(
		private readonly width: number,
		private readonly height: number
	) {
		this.canvas.width = width;
		this.canvas.height = height;
		this.context = this.canvas.getContext('2d')!;
		this.texture = new CanvasTexture(this.canvas);
		this.texture.colorSpace = SRGBColorSpace;
	}

	/** Restarts the boot-up, for when the console is switched on. */
	boot(now: number) {
		this.startedAt = now;
		this.draw(now);
	}

	draw(now: number) {
		const t = now - this.startedAt;
		const ctx = this.context;
		const { width: w, height: h } = this;
		const tall = h > w;

		ctx.save();
		ctx.textBaseline = 'alphabetic';

		const bg = ctx.createLinearGradient(0, 0, w, h);

		bg.addColorStop(0, '#0b1633');
		bg.addColorStop(1, '#14346b');
		ctx.fillStyle = bg;
		ctx.fillRect(0, 0, w, h);

		for (let wave = 0; wave < 3; wave++) {
			ctx.fillStyle = `rgba(120, 170, 255, ${0.06 + wave * 0.03})`;
			ctx.beginPath();
			ctx.moveTo(0, h);

			for (let x = 0; x <= w; x += 12) {
				const base = h * (tall ? 0.78 : 0.7) + wave * h * 0.08;

				ctx.lineTo(x, base + Math.sin(x / 70 + t * (0.6 + wave * 0.25) + wave) * h * 0.05);
			}

			ctx.lineTo(w, h);
			ctx.fill();
		}

		if (t < 1) {
			// A short boot: the name fades in on its own.
			ctx.globalAlpha = Math.min(1, t / 0.6);
			ctx.fillStyle = '#ffffff';
			ctx.textAlign = 'center';
			ctx.font = `800 ${w * 0.1}px sans-serif`;
			ctx.fillText(content.console.name, w / 2, h / 2);
		} else if (tall) {
			this.drawList(t - 1);
		} else {
			this.drawRow(t - 1);
		}

		ctx.restore();
		this.texture.needsUpdate = true;
	}

	private header() {
		const ctx = this.context;
		const { width: w, height: h } = this;
		const size = Math.round(Math.min(w, h) * 0.075);
		const now = new Date();

		ctx.fillStyle = 'rgba(255,255,255,0.9)';
		ctx.textAlign = 'left';
		ctx.font = `700 ${size}px sans-serif`;
		ctx.fillText(content.console.name, w * 0.06, h * 0.09);
		ctx.textAlign = 'right';
		ctx.font = `500 ${size}px monospace`;
		ctx.fillText(
			`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
			w * 0.94,
			h * 0.09
		);
	}

	private prompt(t: number, y: number) {
		const ctx = this.context;

		ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 4);
		ctx.fillStyle = '#ffffff';
		ctx.textAlign = 'center';
		ctx.font = `500 ${Math.round(Math.min(this.width, this.height) * 0.055)}px sans-serif`;
		ctx.fillText(content.console.prompt, this.width / 2, y);
		ctx.globalAlpha = 1;
	}

	/** Wide screen: a row of tiles, the selected one lifted and outlined. */
	private drawRow(t: number) {
		const ctx = this.context;
		const { width: w, height: h } = this;
		const { games } = content.console;

		this.header();

		if (!games.length) return;

		const selected = Math.floor(t / 2) % games.length;
		const tile = w * 0.15;
		const gap = w * 0.035;
		const total = games.length * tile + (games.length - 1) * gap;

		games.forEach((game, i) => {
			const active = i === selected;
			const size = active ? tile * 1.22 : tile;
			const x = (w - total) / 2 + i * (tile + gap) - (active ? tile * 0.11 : 0);
			const y = h * 0.47 - (active ? tile * 0.11 : 0);

			ctx.fillStyle = COLORS[i % COLORS.length];
			ctx.fillRect(x, y, size, size * 1.25);

			if (active) {
				ctx.strokeStyle = '#ffffff';
				ctx.lineWidth = Math.max(2, w * 0.007);
				ctx.strokeRect(x - 2, y - 2, size + 4, size * 1.25 + 4);
			}

			ctx.fillStyle = 'rgba(255,255,255,0.92)';
			ctx.textAlign = 'center';
			ctx.font = `800 ${size * 0.34}px sans-serif`;
			ctx.fillText(game.slice(0, 1).toUpperCase(), x + size / 2, y + size * 0.72);
		});

		ctx.fillStyle = '#ffffff';
		ctx.textAlign = 'center';
		ctx.font = `700 ${Math.round(w * 0.05)}px sans-serif`;
		ctx.fillText(games[selected], w / 2, h * 0.36);
		this.prompt(t, h * 0.93);
	}

	/** Tall screen: the same library as a list, the selected row outlined. */
	private drawList(t: number) {
		const ctx = this.context;
		const { width: w, height: h } = this;
		const { games } = content.console;

		this.header();

		if (!games.length) return;

		const selected = Math.floor(t / 2) % games.length;
		const row = Math.min(h * 0.11, (h * 0.68) / games.length);

		games.forEach((game, i) => {
			const y = h * 0.17 + i * (row + h * 0.015);

			ctx.fillStyle = 'rgba(255,255,255,0.07)';
			ctx.fillRect(w * 0.06, y, w * 0.88, row);
			ctx.fillStyle = COLORS[i % COLORS.length];
			ctx.fillRect(w * 0.06, y, row * 0.85, row);

			if (i === selected) {
				ctx.strokeStyle = '#ffffff';
				ctx.lineWidth = Math.max(2, w * 0.012);
				ctx.strokeRect(w * 0.06, y, w * 0.88, row);
			}

			ctx.fillStyle = '#ffffff';
			ctx.textAlign = 'left';
			ctx.font = `${i === selected ? 700 : 500} ${Math.round(row * 0.4)}px sans-serif`;
			ctx.fillText(game, w * 0.06 + row * 1.05, y + row * 0.63);
		});

		this.prompt(t, h * 0.95);
	}

	dispose() {
		this.texture.dispose();
	}
}
