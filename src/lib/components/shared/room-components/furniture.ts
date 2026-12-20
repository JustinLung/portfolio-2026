/**
 * Procedural models for the office: the room shell and each piece of furniture.
 * Everything is boxes and canvas textures, so the scene ships no model or image assets.
 * Pieces are built with their origin at the centre of the footprint, on the floor, front facing +z.
 */
import {
	BoxGeometry,
	CanvasTexture,
	CylinderGeometry,
	DoubleSide,
	ExtrudeGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	Object3D,
	PlaneGeometry,
	PointLight,
	RepeatWrapping,
	Shape,
	Path,
	SphereGeometry,
	SRGBColorSpace,
	Vector3,
	type BufferGeometry,
	TextureLoader,
	type Texture
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { content } from './content';
import { ConsoleScreen } from './consoleScreen';
import { TvScreen, rand } from './tvScreen';
import type { DayPhase } from './timeOfDay';
import { ROOM, type ItemId, type WallId, type WallItemId } from './layout';

type Vec3 = readonly [number, number, number];

type MaterialOptions = {
	roughness?: number;
	metalness?: number;
	emissive?: string;
	emissiveIntensity?: number;
	side?: typeof DoubleSide;
};

type PartOptions = MaterialOptions & {
	rotation?: Vec3;
	/** Corner radius; makes the part a rounded box. */
	radius?: number;
	cast?: boolean;
	receive?: boolean;
};

/** Owns every geometry, material and texture so the scene can free them in one call. */
export class Resources {
	private readonly disposables = new Set<{ dispose(): void }>();
	private readonly materials = new Map<string, MeshStandardMaterial>();
	private readonly geometries = new Map<string, BufferGeometry>();

	track<T extends { dispose(): void }>(item: T): T {
		this.disposables.add(item);
		return item;
	}

	material(color: string, options: MaterialOptions = {}): MeshStandardMaterial {
		const { roughness = 0.75, metalness = 0, emissive, emissiveIntensity = 1, side } = options;
		const key = [color, roughness, metalness, emissive, emissiveIntensity, side].join('|');
		let material = this.materials.get(key);

		if (!material) {
			material = this.track(
				new MeshStandardMaterial({
					color,
					roughness,
					metalness,
					emissive: emissive ?? '#000000',
					emissiveIntensity,
					...(side === undefined ? {} : { side })
				})
			);
			this.materials.set(key, material);
		}

		return material;
	}

	/** Geometry shared by every part of the same shape. */
	geometry<T extends BufferGeometry>(key: string, create: () => T): T {
		let geometry = this.geometries.get(key);

		if (!geometry) {
			geometry = this.track(create());
			this.geometries.set(key, geometry);
		}

		return geometry as T;
	}

	texture(
		width: number,
		height: number,
		draw: (context: CanvasRenderingContext2D, width: number, height: number) => void
	): CanvasTexture {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;

		const context = canvas.getContext('2d');
		if (context) draw(context, width, height);

		const texture = this.track(new CanvasTexture(canvas));
		texture.colorSpace = SRGBColorSpace;
		texture.anisotropy = 4;

		return texture;
	}

	/** Frees one resource early, such as a wall slab that is being rebuilt. */
	release(item: { dispose(): void }) {
		item.dispose();
		this.disposables.delete(item);
	}

	dispose() {
		for (const item of this.disposables) item.dispose();
		this.disposables.clear();
		this.materials.clear();
		this.geometries.clear();
	}
}

function part(
	res: Resources,
	parent: Object3D,
	size: Vec3,
	position: Vec3,
	color: string,
	options: PartOptions = {}
): Mesh {
	const [w, h, d] = size;
	const geometry = options.radius
		? res.geometry(
				`round:${w}:${h}:${d}:${options.radius}`,
				() => new RoundedBoxGeometry(w, h, d, 3, options.radius)
			)
		: res.geometry(`box:${w}:${h}:${d}`, () => new BoxGeometry(w, h, d));
	const mesh = new Mesh(geometry, res.material(color, options));

	mesh.position.set(...position);
	if (options.rotation) mesh.rotation.set(...options.rotation);
	mesh.castShadow = options.cast ?? true;
	mesh.receiveShadow = options.receive ?? true;
	parent.add(mesh);

	return mesh;
}

function cylinder(
	res: Resources,
	parent: Object3D,
	[top, bottom, height]: Vec3,
	position: Vec3,
	color: string,
	options: PartOptions & { segments?: number; open?: boolean } = {}
): Mesh {
	const segments = options.segments ?? 20;
	const geometry = res.geometry(
		`cyl:${top}:${bottom}:${height}:${segments}:${options.open ?? false}`,
		() => new CylinderGeometry(top, bottom, height, segments, 1, options.open ?? false)
	);
	const mesh = new Mesh(geometry, res.material(color, options));

	mesh.position.set(...position);
	mesh.castShadow = options.cast ?? true;
	mesh.receiveShadow = options.receive ?? true;
	parent.add(mesh);

	return mesh;
}

function ball(
	res: Resources,
	parent: Object3D,
	scale: Vec3,
	position: Vec3,
	color: string,
	options: PartOptions = {}
): Mesh {
	const mesh = new Mesh(
		res.geometry('ball', () => new SphereGeometry(1, 20, 14)),
		res.material(color, options)
	);

	mesh.scale.set(...scale);
	mesh.position.set(...position);
	mesh.castShadow = options.cast ?? true;
	mesh.receiveShadow = options.receive ?? true;
	parent.add(mesh);

	return mesh;
}

/** A flat lit plane with a texture, for labels, screens and prints. */
function decal(
	res: Resources,
	parent: Object3D,
	map: Texture,
	size: [number, number],
	position: Vec3,
	rotation: Vec3 = [0, 0, 0],
	options: { transparent?: boolean; unlit?: boolean } = {}
): Mesh {
	const material = options.unlit
		? res.track(new MeshBasicMaterial({ map, toneMapped: false }))
		: res.track(
				new MeshStandardMaterial({
					map,
					roughness: 0.9,
					transparent: options.transparent ?? false,
					polygonOffset: true,
					polygonOffsetFactor: -2,
					depthWrite: !options.transparent
				})
			);
	const mesh = new Mesh(
		res.geometry(`plane:${size[0]}:${size[1]}`, () => new PlaneGeometry(size[0], size[1])),
		material
	);

	mesh.position.set(...position);
	mesh.rotation.set(...rotation);
	mesh.receiveShadow = !options.unlit;
	parent.add(mesh);

	return mesh;
}

const palette = {
	white: '#f1f0ec',
	panel: '#f7f6f2',
	body: '#dfddd7',
	black: '#161618',
	graphite: '#2c2c2f',
	cardboard: '#b99a6e',
	wall: '#dcd8d0',
	floor: '#b8afa2'
};

// ---------- Textures ----------

function labelTexture(res: Resources, text: string, color: string, font = '900 110px Arial') {
	return res.texture(512, 200, (context, w, h) => {
		context.clearRect(0, 0, w, h);
		context.fillStyle = color;
		context.font = font;
		context.textAlign = 'center';
		context.textBaseline = 'middle';
		context.fillText(text, w / 2, h / 2 + 6);
	});
}

function screenTexture(res: Resources, portrait: boolean) {
	const [w, h] = portrait ? [256, 440] : [440, 256];

	return res.texture(w, h, (context) => {
		const sky = context.createLinearGradient(0, 0, 0, h);
		sky.addColorStop(0, '#2f7fe0');
		sky.addColorStop(1, '#8cc4f4');
		context.fillStyle = sky;
		context.fillRect(0, 0, w, h);

		context.fillStyle = '#f3f7fb';
		context.beginPath();
		context.moveTo(0, h * 0.78);
		context.lineTo(w * 0.28, h * 0.52);
		context.lineTo(w * 0.46, h * 0.68);
		context.lineTo(w * 0.7, h * 0.44);
		context.lineTo(w, h * 0.74);
		context.lineTo(w, h);
		context.lineTo(0, h);
		context.fill();

		context.fillStyle = '#4b86c4';
		context.beginPath();
		context.moveTo(0, h * 0.9);
		context.lineTo(w * 0.35, h * 0.7);
		context.lineTo(w * 0.62, h * 0.85);
		context.lineTo(w, h * 0.66);
		context.lineTo(w, h);
		context.lineTo(0, h);
		context.fill();
	});
}

function drawSky(context: CanvasRenderingContext2D, w: number, h: number, phase: DayPhase) {
	const stops: Record<DayPhase, [string, string]> = {
		day: ['#6f97c9', '#d3e2f1'],
		noon: ['#1f78e6', '#9fd0fa'],
		moon: ['#060b1f', '#22345f']
	};
	const sky = context.createLinearGradient(0, 0, 0, h);

	sky.addColorStop(0, stops[phase][0]);
	sky.addColorStop(1, stops[phase][1]);
	context.fillStyle = sky;
	context.fillRect(0, 0, w, h);

	if (phase === 'moon') {
		// Stars.
		for (let i = 0; i < 70; i++) {
			context.globalAlpha = 0.35 + rand(i + 5) * 0.65;
			context.fillStyle = '#ffffff';
			context.fillRect(rand(i) * w, rand(i + 99) * h * 0.85, 1.6, 1.6);
		}

		context.globalAlpha = 1;

		// Moon with a soft halo.
		const halo = context.createRadialGradient(176, 78, 8, 176, 78, 70);

		halo.addColorStop(0, 'rgba(210, 225, 255, 0.55)');
		halo.addColorStop(1, 'rgba(210, 225, 255, 0)');
		context.fillStyle = halo;
		context.fillRect(96, 0, 160, 160);
		context.fillStyle = '#eef2ff';
		context.beginPath();
		context.arc(176, 78, 22, 0, Math.PI * 2);
		context.fill();
		context.fillStyle = 'rgba(160, 175, 210, 0.5)';
		for (const [x, y, r] of [
			[168, 72, 5],
			[184, 86, 4],
			[180, 68, 3]
		]) {
			context.beginPath();
			context.arc(x, y, r, 0, Math.PI * 2);
			context.fill();
		}

		// A few thin clouds catching the moonlight.
		context.fillStyle = 'rgba(120, 140, 190, 0.25)';
		context.beginPath();
		context.ellipse(70, 170, 60, 9, 0, 0, Math.PI * 2);
		context.ellipse(190, 196, 70, 8, 0, 0, Math.PI * 2);
		context.fill();

		return;
	}

	if (phase === 'noon') {
		// The sun, high and bright, with a glare around it.
		const glare = context.createRadialGradient(128, 30, 4, 128, 30, 120);

		glare.addColorStop(0, 'rgba(255, 253, 235, 1)');
		glare.addColorStop(0.15, 'rgba(255, 250, 220, 0.85)');
		glare.addColorStop(1, 'rgba(255, 250, 220, 0)');
		context.fillStyle = glare;
		context.fillRect(0, 0, w, h);
	}

	context.fillStyle = `rgba(255, 255, 255, ${phase === 'noon' ? 0.85 : 0.55})`;
	for (const [x, y, r] of [
		[60, 150, 34],
		[96, 160, 42],
		[170, 120, 30],
		[200, 134, 38]
	]) {
		context.beginPath();
		context.arc(x, y, r, 0, Math.PI * 2);
		context.fill();
	}
}

/** The view through the window. `setPhase` redraws it for another time of day. */
export type SkyHandle = { setPhase(phase: DayPhase): void };

function skyTexture(res: Resources, phase: DayPhase = 'day') {
	const texture = res.texture(256, 256, (context, w, h) => drawSky(context, w, h, phase));

	return {
		texture,
		setPhase(next: DayPhase) {
			const canvas = texture.image as HTMLCanvasElement;
			const context = canvas.getContext('2d');

			if (context) drawSky(context, canvas.width, canvas.height, next);
			texture.needsUpdate = true;
		}
	};
}

function floorTexture(res: Resources) {
	const texture = res.texture(512, 512, (context, w, h) => {
		const tones = ['#bdb4a6', '#b5ac9e', '#c1b8aa', '#b9b0a2'];

		for (let row = 0; row < 2; row++) {
			for (let column = 0; column < 2; column++) {
				context.fillStyle = tones[row * 2 + column];
				context.fillRect((column * w) / 2, (row * h) / 2, w / 2, h / 2);
			}
		}

		context.strokeStyle = '#a49b8d';
		context.lineWidth = 4;
		context.strokeRect(0, 0, w, h);
		context.beginPath();
		context.moveTo(w / 2, 0);
		context.lineTo(w / 2, h);
		context.moveTo(0, h / 2);
		context.lineTo(w, h / 2);
		context.stroke();
	});

	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.repeat.set(ROOM.width / 1.2, ROOM.depth / 1.2);

	return texture;
}

function rugTexture(res: Resources) {
	return res.texture(512, 360, (context, w, h) => {
		context.fillStyle = '#cfc7b8';
		context.fillRect(0, 0, w, h);

		let seed = 7;
		const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

		for (let i = 0; i < 420; i++) {
			context.fillStyle = random() > 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(120,108,92,0.22)';
			context.save();
			context.translate(random() * w, random() * h);
			context.rotate(random() * Math.PI);
			context.beginPath();
			context.ellipse(0, 0, 3 + random() * 7, 1.4 + random() * 2, 0, 0, Math.PI * 2);
			context.fill();
			context.restore();
		}
	});
}

// ---------- Furniture ----------

/** A part that swings or slides between two poses when its piece is opened. */
export type Mover = {
	object: Object3D;
	axis: 'rotation.y' | 'position.x' | 'position.z';
	closed: number;
	open: number;
};

/** Movers by interaction key. A key is `piece` or `piece:part`, for example `wardrobe:0`. */
export type Movers = Record<string, Mover[]>;

export type ConsoleHandle = { led: MeshStandardMaterial };

const clothes = ['#8aa3c2', '#d9c7a3', '#b87c7c', '#9db59a', '#e6e2da'];

type DrawerOptions = {
	key: string;
	x: number;
	y: number;
	z: number;
	width: number;
	height: number;
	depth: number;
	travel: number;
	handle: number;
	front: string;
};

/** A drawer: a front with a handle and an open tray behind it, which slides out along z. */
function drawer(res: Resources, parent: Object3D, movers: Movers, o: DrawerOptions) {
	const pivot = new Group();
	const { width: w, height: h, depth: d } = o;

	pivot.position.set(o.x, o.y, o.z);
	pivot.userData.interact = o.key;
	part(res, pivot, [w, h, 0.012], [0, 0, 0], o.front, { roughness: 0.5 });
	part(res, pivot, [Math.min(0.26, w * 0.4), 0.014, 0.01], [0, o.handle, 0.01], '#c7c5be');

	// The tray: floor, two sides and a back, with a couple of folded things in it.
	const tray = res.material('#e4e2dc', { roughness: 0.8 });
	const inner = w - 0.05;

	for (const [size, position] of [
		[
			[inner, 0.01, d],
			[0, -h / 2 + 0.03, -d / 2 - 0.006]
		],
		[
			[0.01, h - 0.06, d],
			[-inner / 2, 0, -d / 2 - 0.006]
		],
		[
			[0.01, h - 0.06, d],
			[inner / 2, 0, -d / 2 - 0.006]
		],
		[
			[inner, h - 0.06, 0.01],
			[0, 0, -d - 0.006]
		]
	] as const) {
		const [sw, sh, sd] = size;
		const [px, py, pz] = position;
		const mesh = new Mesh(
			res.geometry(`box:${sw}:${sh}:${sd}`, () => new BoxGeometry(sw, sh, sd)),
			tray
		);

		mesh.position.set(px, py, pz);
		pivot.add(mesh);
	}

	const index = Math.abs(o.key.split('').reduce((sum, c) => sum + c.charCodeAt(0), 0));

	for (let i = 0; i < 2; i++) {
		part(
			res,
			pivot,
			[inner * 0.42, 0.05 + 0.02 * i, d * 0.5],
			[(i - 0.5) * inner * 0.47, -h / 2 + 0.06 + 0.01 * i, -d * 0.4],
			clothes[(index + i * 2) % clothes.length],
			{ roughness: 1, radius: 0.008 }
		);
	}

	parent.add(pivot);
	movers[o.key] = [{ object: pivot, axis: 'position.z', closed: o.z, open: o.z + o.travel }];
}

export type LampHandle = {
	light: PointLight;
	shade: MeshStandardMaterial;
	bulb: MeshStandardMaterial;
};

function buildMonitor(
	res: Resources,
	parent: Object3D,
	size: [number, number],
	position: Vec3,
	yaw: number,
	map: Texture
): Mesh {
	const [w, h] = size;
	const group = new Group();
	const lift = 0.1;

	group.position.set(...position);
	group.rotation.y = yaw;

	part(res, group, [w, h, 0.022], [0, lift + h / 2, 0], palette.black, { roughness: 0.4 });
	const screen = decal(
		res,
		group,
		map,
		[w - 0.016, h - 0.016],
		[0, lift + h / 2, 0.0115],
		[0, 0, 0],
		{
			unlit: true
		}
	);
	part(res, group, [0.035, lift + h * 0.3, 0.03], [0, (lift + h * 0.3) / 2, -0.035], palette.black);
	part(res, group, [0.22, 0.012, 0.16], [0, 0.006, -0.01], palette.black);
	parent.add(group);

	return screen;
}

export type MonitorHandle = {
	material: MeshBasicMaterial;
	wallpaper: Texture;
	menu: ConsoleScreen;
};

export function buildDesk(res: Resources): { group: Group } {
	const group = new Group();
	const top = 0.75;

	part(res, group, [1.4, 0.035, 0.7], [0, top - 0.0175, 0], palette.panel, { roughness: 0.55 });

	// Black A-frame legs, one at each end.
	const lean = Math.atan(0.28 / 0.72);
	const legLength = 0.72 / Math.cos(lean);

	for (const x of [-0.62, 0.62]) {
		part(res, group, [0.045, legLength, 0.035], [x, 0.36, 0.14], palette.black, {
			rotation: [-lean, 0, 0]
		});
		part(res, group, [0.045, legLength, 0.035], [x, 0.36, -0.14], palette.black, {
			rotation: [lean, 0, 0]
		});
	}

	part(res, group, [1.2, 0.04, 0.04], [0, top - 0.055, 0], palette.black);

	// Desk mat, laptop, keyboard and mouse.
	part(res, group, [0.9, 0.004, 0.38], [-0.05, top + 0.002, 0.08], '#1c1c1d', { roughness: 0.95 });
	part(res, group, [0.3, 0.012, 0.21], [-0.12, top + 0.01, 0.08], '#b9bcc0', {
		metalness: 0.6,
		roughness: 0.35,
		radius: 0.004
	});
	part(res, group, [0.37, 0.022, 0.13], [0.05, top + 0.015, 0.22], palette.graphite, {
		radius: 0.006
	});
	part(res, group, [0.34, 0.01, 0.1], [0.05, top + 0.026, 0.22], '#121214');
	part(res, group, [0.05, 0.006, 0.014], [-0.1, top + 0.03, 0.18], '#c0392b');
	ball(res, group, [0.032, 0.018, 0.05], [0.32, top + 0.02, 0.2], '#ecebe8', { roughness: 0.35 });

	// Two monitors: a portrait one and an angled landscape one, both showing a mountain wallpaper.
	const monitors: MonitorHandle[] = [];

	for (const [size, position, yaw, tall] of [
		[[0.3, 0.52], [-0.4, top, -0.12], 0.22, true],
		[[0.56, 0.33], [0.2, top, -0.24], -0.3, false]
	] as const) {
		const wallpaper = screenTexture(res, tall);
		const screen = buildMonitor(
			res,
			group,
			[size[0], size[1]],
			[position[0], position[1], position[2]],
			yaw,
			wallpaper
		);
		const menu = res.track(tall ? new ConsoleScreen(256, 440) : new ConsoleScreen(440, 256));

		monitors.push({ material: screen.material as MeshBasicMaterial, wallpaper, menu });
	}

	group.userData.monitors = monitors;

	// Console, controller dock and the PC underneath.
	const console5 = new Group();
	console5.userData.interact = 'console';
	console5.position.set(0.6, top, -0.05);
	part(res, console5, [0.08, 0.38, 0.2], [0, 0.19, 0], palette.black, { roughness: 0.4 });
	part(res, console5, [0.02, 0.4, 0.27], [-0.05, 0.2, 0], palette.white, { roughness: 0.35 });
	part(res, console5, [0.02, 0.4, 0.27], [0.05, 0.2, 0], palette.white, { roughness: 0.35 });
	// A status LED down the front, lit when the console is on, and a bigger invisible target to click.
	const led = res.track(
		new MeshStandardMaterial({ color: '#1c1c1e', emissive: '#3aa0ff', emissiveIntensity: 0 })
	);
	const ledMesh = new Mesh(
		res.geometry('box:led', () => new BoxGeometry(0.008, 0.26, 0.004)),
		led
	);

	ledMesh.position.set(0, 0.19, 0.102);
	console5.add(ledMesh);

	const hitbox = new Mesh(
		res.geometry('box:hit-console', () => new BoxGeometry(0.16, 0.44, 0.34)),
		res.track(new MeshBasicMaterial({ visible: false }))
	);

	hitbox.position.set(0, 0.21, 0);
	console5.add(hitbox);
	group.userData.console = { led } satisfies ConsoleHandle;
	group.add(console5);

	part(res, group, [0.2, 0.02, 0.12], [0.4, top + 0.01, 0.2], palette.white, { radius: 0.006 });
	part(res, group, [0.035, 0.12, 0.05], [0.35, top + 0.08, 0.2], palette.white, {
		rotation: [-0.2, 0, 0],
		radius: 0.012
	});
	part(res, group, [0.035, 0.12, 0.05], [0.44, top + 0.08, 0.2], palette.graphite, {
		rotation: [-0.2, 0, 0],
		radius: 0.012
	});
	part(res, group, [0.22, 0.46, 0.46], [0.42, 0.23, -0.06], '#1a1a1c', { roughness: 0.5 });

	return { group };
}

export type CeilingHandle = {
	light: PointLight;
	glass: MeshStandardMaterial;
};

/**
 * A small round flush ceiling light: a white rim and a frosted disc that glows. The room has no
 * ceiling drawn (it is a cutaway), so it hangs at ceiling height in the middle of the open top.
 */
export function buildCeilingLight(res: Resources): { group: Group; ceiling: CeilingHandle } {
	const group = new Group();
	const top = ROOM.height;
	const glass = res.material('#f4efe4', {
		emissive: '#ffe4b0',
		emissiveIntensity: 0,
		roughness: 0.5
	});

	cylinder(res, group, [0.05, 0.05, 0.02], [0, top - 0.01, 0], palette.white, {
		segments: 24,
		cast: false
	});
	cylinder(res, group, [0.14, 0.14, 0.035], [0, top - 0.0375, 0], palette.white, {
		segments: 36,
		cast: false
	});

	const disc = new Mesh(
		res.geometry('ceilingdisc', () => new CylinderGeometry(0.115, 0.115, 0.012, 36)),
		glass
	);

	disc.position.set(0, top - 0.0605, 0);
	group.add(disc);

	const light = new PointLight('#ffe2b0', 0, 7, 2);

	light.position.set(0, top - 0.2, 0);
	group.add(light);

	const hitbox = new Mesh(
		res.geometry('box:hit-ceiling', () => new BoxGeometry(0.4, 0.24, 0.4)),
		res.track(new MeshBasicMaterial({ visible: false }))
	);

	hitbox.position.set(0, top - 0.1, 0);
	hitbox.userData.interact = 'ceiling';
	group.add(hitbox);
	group.userData.ceiling = { light, glass } satisfies CeilingHandle;

	return { group, ceiling: { light, glass } };
}

/** A tall floor lamp: a round base, a slim pole and a cream shade with a warm light inside. */
export function buildFloorLamp(res: Resources): { group: Group; lamp: LampHandle } {
	const group = new Group();
	const bulbY = 1.56;

	group.userData.interact = 'lamp';
	cylinder(res, group, [0.12, 0.13, 0.025], [0, 0.0125, 0], '#d8d5cc');
	cylinder(res, group, [0.009, 0.009, 1.45], [0, 0.74, 0], '#cfccc3');

	const shade = res.material('#f3e6c4', {
		side: DoubleSide,
		emissive: '#ffcf8a',
		emissiveIntensity: 0,
		roughness: 0.9
	});
	const bulb = res.material('#fff3d6', {
		emissive: '#ffe2a8',
		emissiveIntensity: 0,
		roughness: 0.4
	});
	const lampShade = new Mesh(
		res.geometry('floorlampshade', () => new CylinderGeometry(0.1, 0.17, 0.27, 28, 1, true)),
		shade
	);

	lampShade.position.set(0, 1.64, 0);
	lampShade.castShadow = false;
	group.add(lampShade);

	const bulbMesh = new Mesh(
		res.geometry('ball', () => new SphereGeometry(1, 20, 14)),
		bulb
	);

	bulbMesh.scale.setScalar(0.03);
	bulbMesh.position.set(0, bulbY, 0);
	group.add(bulbMesh);

	const light = new PointLight('#ffc983', 0, 5, 2);

	light.position.set(0, bulbY, 0);
	group.add(light);

	// A wider invisible target, since the pole is thin.
	const hitbox = new Mesh(
		res.geometry('box:hit-floorlamp', () => new BoxGeometry(0.4, 1.8, 0.4)),
		res.track(new MeshBasicMaterial({ visible: false }))
	);

	hitbox.position.set(0, 0.9, 0);
	group.add(hitbox);

	return { group, lamp: { light, shade, bulb } };
}

export function buildChair(res: Resources): Group {
	const group = new Group();
	const fabric = '#8e9094';

	cylinder(res, group, [0.03, 0.03, 0.3], [0, 0.2, 0], '#2d2d30', { segments: 12 });

	for (let leg = 0; leg < 5; leg++) {
		const angle = (leg / 5) * Math.PI * 2;
		const arm = new Group();

		arm.rotation.y = angle;
		part(res, arm, [0.05, 0.035, 0.28], [0, 0.06, 0.14], '#3a3b3e');
		ball(res, arm, [0.025, 0.025, 0.025], [0, 0.025, 0.27], '#202022');
		group.add(arm);
	}

	part(res, group, [0.5, 0.08, 0.48], [0, 0.46, 0.0], fabric, { radius: 0.03, roughness: 0.95 });
	part(res, group, [0.46, 0.56, 0.07], [0, 0.86, -0.23], '#9a9ca0', {
		radius: 0.03,
		roughness: 0.95,
		rotation: [-0.12, 0, 0]
	});
	part(res, group, [0.34, 0.4, 0.012], [0, 0.88, -0.19], '#c9cacd', {
		rotation: [-0.12, 0, 0],
		roughness: 0.9
	});

	for (const x of [-0.27, 0.27]) {
		part(res, group, [0.03, 0.2, 0.03], [x, 0.58, -0.04], '#d4d5d7');
		part(res, group, [0.055, 0.03, 0.28], [x, 0.69, -0.04], '#d4d5d7', { radius: 0.012 });
	}

	// A denim jacket slung over the back.
	part(res, group, [0.44, 0.46, 0.09], [0, 0.93, -0.29], '#3d6ea8', {
		radius: 0.03,
		roughness: 1,
		rotation: [-0.12, 0, 0]
	});
	part(res, group, [0.13, 0.4, 0.08], [-0.25, 0.72, -0.3], '#36628f', {
		radius: 0.03,
		roughness: 1,
		rotation: [0, 0, 0.06]
	});

	return group;
}

export function buildDresser(res: Resources): Group {
	const group = new Group();

	part(res, group, [1.6, 0.78, 0.48], [0, 0.39, 0], palette.body);

	const movers: Movers = {};

	for (const [column, x] of [-0.395, 0.395].entries()) {
		for (let row = 0; row < 3; row++) {
			drawer(res, group, movers, {
				key: `dresser:${column * 3 + row}`,
				x,
				y: 0.13 + row * 0.255,
				z: 0.246,
				width: 0.78,
				height: 0.245,
				depth: 0.4,
				travel: 0.32,
				handle: 0.09,
				front: palette.panel
			});
		}
	}

	group.userData.movers = movers;

	// A framed photo strip, a figurine, a console and a plant on top.
	const frame = new Group();
	frame.position.set(-0.62, 0.78, -0.06);
	frame.rotation.x = -0.12;
	part(res, frame, [0.3, 0.26, 0.025], [0, 0.13, 0], '#141416');
	decal(
		res,
		frame,
		res.texture(256, 224, (context, w, h) => {
			context.fillStyle = '#f2f0ea';
			context.fillRect(0, 0, w, h);

			['#d9a24c', '#5f8fb7', '#c25a4a', '#7aa07d'].forEach((color, index) => {
				context.fillStyle = color;
				context.fillRect(12, 12 + index * 52, 64, 44);
			});
			context.fillStyle = '#3f86c9';
			context.fillRect(88, 12, 156, 200);
			context.fillStyle = '#f4f7fa';
			context.fillRect(88, 140, 156, 72);
		}),
		[0.27, 0.23],
		[0, 0.13, 0.0135]
	);
	group.add(frame);

	part(res, group, [0.05, 0.02, 0.05], [-0.28, 0.79, 0.04], palette.white);
	cylinder(res, group, [0.02, 0.028, 0.08], [-0.28, 0.84, 0.04], '#c4392f', { segments: 12 });
	ball(res, group, [0.022, 0.022, 0.022], [-0.28, 0.9, 0.04], '#e8c3a0');

	part(res, group, [0.34, 0.035, 0.22], [0.02, 0.7975, -0.02], palette.black, { roughness: 0.5 });

	const plant = new Group();
	plant.position.set(0.62, 0.78, -0.02);
	cylinder(res, plant, [0.09, 0.065, 0.14], [0, 0.07, 0], palette.white, { roughness: 0.45 });
	cylinder(res, plant, [0.085, 0.085, 0.01], [0, 0.138, 0], '#3a2f27', { cast: false });

	for (let index = 0; index < 11; index++) {
		const pivot = new Group();
		const tilt = 0.25 + (index % 4) * 0.16;
		const length = 0.13 + (index % 3) * 0.03;
		const leaf = ball(
			res,
			pivot,
			[0.03, length, 0.012],
			[Math.sin(tilt) * length, 0.14 + Math.cos(tilt) * length, 0],
			index % 2 ? '#3f7d4b' : '#2f6a3f',
			{ roughness: 0.6 }
		);

		leaf.rotation.z = -tilt;
		pivot.rotation.y = index * 2.4;
		plant.add(pivot);
	}

	group.add(plant);

	return group;
}

export function buildWardrobe(res: Resources): Group {
	const group = new Group();

	const movers: Movers = {};
	const t = 0.02;

	// A hollow carcass, so the doors can open onto a rail of clothes.
	part(res, group, [t, 1.9, 0.5], [-0.4 + t / 2, 0.95, 0], palette.body);
	part(res, group, [t, 1.9, 0.5], [0.4 - t / 2, 0.95, 0], palette.body);
	part(res, group, [0.8, t, 0.5], [0, 1.9 - t / 2, 0], palette.body);
	part(res, group, [0.8, t, 0.5], [0, t / 2, 0], palette.body);
	part(res, group, [0.76, 1.86, t], [0, 0.95, -0.25 + t / 2], '#e0ded8');
	part(res, group, [0.76, 0.012, 0.012], [0, 1.6, -0.02], '#bdbab3', { cast: false });

	// Shirts on the rail and folded stacks below.
	for (let i = 0; i < 9; i++) {
		part(
			res,
			group,
			[0.035, 0.62 + (i % 3) * 0.04, 0.3],
			[-0.32 + i * 0.08, 1.27, -0.02],
			clothes[i % clothes.length],
			{
				roughness: 1
			}
		);
	}

	for (let i = 0; i < 4; i++) {
		part(
			res,
			group,
			[0.34, 0.07, 0.3],
			[i % 2 ? 0.2 : -0.2, 0.08 + Math.floor(i / 2) * 0.09, 0],
			clothes[(i + 2) % clothes.length],
			{
				roughness: 1,
				radius: 0.01
			}
		);
	}

	// The doors, hinged at the outside edges and swinging out into the room.
	for (const [index, side] of [-1, 1].entries()) {
		const door = new Group();

		door.position.set(side * 0.394, 0, 0.256);
		door.userData.interact = `wardrobe:${index}`;
		part(res, door, [0.392, 1.86, 0.012], [-side * 0.196, 0.95, 0], palette.panel, {
			roughness: 0.5
		});
		part(res, door, [0.014, 0.07, 0.02], [-side * 0.364, 0.95, 0.016], '#bdbab3', {
			radius: 0.005
		});
		group.add(door);
		movers[`wardrobe:${index}`] = [
			{ object: door, axis: 'rotation.y', closed: 0, open: -side * 1.9 }
		];
	}

	group.userData.movers = movers;

	// A "17" box, two figures and an orange cap on top.
	const face = new Mesh(
		res.geometry('box:cube17', () => new BoxGeometry(0.22, 0.22, 0.22)),
		[
			res.material('#f0efeb'),
			res.material('#f0efeb'),
			res.material('#f0efeb'),
			res.material('#f0efeb'),
			res.track(
				new MeshStandardMaterial({
					roughness: 0.8,
					map: res.texture(128, 128, (context, w, h) => {
						context.fillStyle = '#f2f1ee';
						context.fillRect(0, 0, w, h);
						context.fillStyle = '#1b1b1d';
						context.font = '900 68px Arial';
						context.textAlign = 'center';
						context.textBaseline = 'middle';
						context.fillText('17"', w / 2, h / 2 + 4);
					})
				})
			),
			res.material('#f0efeb')
		]
	);

	face.position.set(-0.2, 2.01, -0.05);
	face.castShadow = true;
	group.add(face);

	for (const [x, scale] of [
		[0.0, 1],
		[0.1, 0.85]
	]) {
		cylinder(res, group, [0.035 * scale, 0.05 * scale, 0.16 * scale], [x, 1.98, -0.02], '#1b1b1d', {
			segments: 12
		});
		ball(
			res,
			group,
			[0.04 * scale, 0.04 * scale, 0.04 * scale],
			[x, 2.09 * scale + 0.0, -0.02],
			'#26262a'
		);
	}

	const cap = new Mesh(
		res.geometry('cap', () => new SphereGeometry(0.09, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)),
		res.material('#e8651f', { roughness: 0.7 })
	);

	cap.position.set(0.26, 1.9, -0.03);
	cap.castShadow = true;
	group.add(cap);
	part(res, group, [0.14, 0.008, 0.1], [0.26, 1.902, 0.08], '#d65a18', { radius: 0.004 });

	return group;
}

/** IKEA KALLAX in white, standing upright: one column of four cubes, 39 cm wide and 147 cm high. */
export function buildKallax(res: Resources): Group {
	const group = new Group();
	const [W, H, D, t] = [0.39, 1.47, 0.39, 0.038];
	const white = '#f4f3ef';
	const rows = 4;
	const opening = (H - t * (rows + 1)) / rows;

	part(res, group, [W, t, D], [0, H - t / 2, 0], white, { roughness: 0.5 });
	part(res, group, [W, t, D], [0, t / 2, 0], white, { roughness: 0.5 });

	for (const x of [-1, 1]) {
		part(res, group, [t, H - t * 2, D], [x * (W / 2 - t / 2), H / 2, 0], white, { roughness: 0.5 });
	}

	// Three shelves, leaving four cubes.
	for (let shelf = 0; shelf < rows - 1; shelf++) {
		const y = t + opening + t / 2 + shelf * (opening + t);

		part(res, group, [W - t * 2, t, D - 0.012], [0, y, 0.003], white, { roughness: 0.5 });
	}

	part(res, group, [W - t * 2, H - t * 2, 0.01], [0, H / 2, -D / 2 + 0.006], '#e6e4df', {
		roughness: 0.8,
		cast: false
	});

	// Fabric boxes in two of the cubes, counted from the bottom.
	for (const [row, color] of [
		[0, '#7f8fa4'],
		[2, '#c8b79d']
	] as const) {
		const y = t + opening / 2 + row * (opening + t);

		part(res, group, [W - t * 2 - 0.03, opening - 0.04, D - 0.07], [0, y, 0.02], color, {
			radius: 0.012,
			roughness: 1
		});
	}

	return group;
}

/** A very low white chest of two drawers. */
export function buildLowDrawers(res: Resources): Group {
	const group = new Group();

	const movers: Movers = {};

	part(res, group, [0.7, 0.32, 0.45], [0, 0.16, 0], palette.body, { radius: 0.006 });

	for (const [index, y] of [0.09, 0.235].entries()) {
		drawer(res, group, movers, {
			key: `lowdrawer:${index}`,
			x: 0,
			y,
			z: 0.228,
			width: 0.67,
			height: 0.135,
			depth: 0.34,
			travel: 0.26,
			handle: 0.035,
			front: palette.panel
		});
	}

	group.userData.movers = movers;

	return group;
}

export function buildRug(res: Resources): Group {
	const group = new Group();

	part(res, group, [2, 0.018, 1.4], [0, 0.009, 0], '#cfc7b8', { roughness: 1, cast: false });
	decal(res, group, rugTexture(res), [1.98, 1.38], [0, 0.0185, 0], [-Math.PI / 2, 0, 0]);

	return group;
}

// ---------- Room shell ----------

export type Wall = {
	id: WallId;
	group: Group;
	slab: Mesh;
	/** A point on the wall's inner face. */
	point: Vector3;
	/** Points into the room. The wall is hidden while the camera is on its outside. */
	normal: Vector3;
};

export type Shell = {
	group: Group;
	walls: Record<WallId, Wall>;
	/** Cuts the window's hole into `wall` at `u` (and closes it everywhere else). */
	setWindow(wall: WallId | null, u?: number): void;
};

const T = 0.12; // wall thickness

/** Hole in the wall behind the window, in the window's own frame (anchor at its middle). */
const WINDOW_HOLE = { width: 2, height: 1.45 };

const WALL_SETUP: Record<
	WallId,
	{
		length: number;
		yaw: number;
		position: [number, number, number];
		point: Vector3;
		normal: Vector3;
	}
> = {
	back: {
		length: ROOM.width,
		yaw: 0,
		position: [0, 0, -ROOM.depth / 2 - T],
		point: new Vector3(0, 0, -ROOM.depth / 2),
		normal: new Vector3(0, 0, 1)
	},
	left: {
		length: ROOM.depth,
		yaw: Math.PI / 2,
		position: [-ROOM.width / 2 - T, 0, 0],
		point: new Vector3(-ROOM.width / 2, 0, 0),
		normal: new Vector3(1, 0, 0)
	},
	right: {
		length: ROOM.depth,
		yaw: -Math.PI / 2,
		position: [ROOM.width / 2 + T, 0, 0],
		point: new Vector3(ROOM.width / 2, 0, 0),
		normal: new Vector3(-1, 0, 0)
	},
	front: {
		length: ROOM.width,
		yaw: Math.PI,
		position: [0, 0, ROOM.depth / 2 + T],
		point: new Vector3(0, 0, ROOM.depth / 2),
		normal: new Vector3(0, 0, -1)
	}
};

/** A wall slab whose local x is the distance along the wall, so a hole is placed by `u` directly. */
function buildWallGeometry(res: Resources, length: number, holeU?: number) {
	const { height: H } = ROOM;
	const half = length / 2 + T;
	const shape = new Shape();

	shape.moveTo(-half, 0);
	shape.lineTo(half, 0);
	shape.lineTo(half, H);
	shape.lineTo(-half, H);
	shape.lineTo(-half, 0);

	if (holeU !== undefined) {
		const x0 = holeU - WINDOW_HOLE.width / 2;
		const x1 = holeU + WINDOW_HOLE.width / 2;
		const opening = new Path();

		opening.moveTo(x0, 0.95);
		opening.lineTo(x1, 0.95);
		opening.lineTo(x1, 0.95 + WINDOW_HOLE.height);
		opening.lineTo(x0, 0.95 + WINDOW_HOLE.height);
		opening.lineTo(x0, 0.95);
		shape.holes.push(opening);
	}

	return res.track(new ExtrudeGeometry(shape, { depth: T, bevelEnabled: false }));
}

export function buildShell(res: Resources): Shell {
	const { width: W, depth: D } = ROOM;
	const group = new Group();

	// Floor: a tiled top over a slim slab.
	const floorMaterial = res.track(
		new MeshStandardMaterial({ map: floorTexture(res), roughness: 0.6, metalness: 0.02 })
	);
	const floor = new Mesh(
		res.geometry('floor', () => new PlaneGeometry(W + T * 2, D + T * 2)),
		floorMaterial
	);

	floor.rotation.x = -Math.PI / 2;
	floor.receiveShadow = true;
	group.add(floor);
	part(res, group, [W + T * 2, 0.16, D + T * 2], [0, -0.082, 0], '#8e8678', {
		receive: false,
		cast: false
	});

	const wallMaterial = res.material(palette.wall, { roughness: 1 });
	const walls = {} as Record<WallId, Wall>;

	for (const id of ['back', 'left', 'right', 'front'] as const) {
		const setup = WALL_SETUP[id];
		const wallGroup = new Group();
		const slab = new Mesh(buildWallGeometry(res, setup.length), wallMaterial);

		slab.receiveShadow = true;
		slab.rotation.y = setup.yaw;
		slab.position.set(...setup.position);
		wallGroup.add(slab);
		group.add(wallGroup);
		walls[id] = { id, group: wallGroup, slab, point: setup.point, normal: setup.normal };
	}

	let hole: { wall: WallId; u: number } | null = null;

	const rebuild = (id: WallId, u?: number) => {
		const target = walls[id];

		res.release(target.slab.geometry);
		target.slab.geometry = buildWallGeometry(res, WALL_SETUP[id].length, u);
	};

	const setWindow = (wall: WallId | null, u = 0) => {
		if (wall === null) {
			// The window is gone: close its hole.
			if (hole) rebuild(hole.wall);

			hole = null;
			return;
		}

		if (hole && hole.wall === wall && hole.u === u) return;

		// Close the old hole if the window changed walls, then cut the new one.
		if (hole && hole.wall !== wall) rebuild(hole.wall);

		rebuild(wall, u);
		hole = { wall, u };
	};

	return { group, walls, setWindow };
}

// ---------- Wall pieces ----------
// Built in the wall's own frame: the origin is on the wall's inner face at the piece's anchor,
// +x runs to the right as seen from inside the room and +z points into the room.

function buildWindow(res: Resources): Group {
	const group = new Group();
	const frameColor = '#f2f1ed';
	const frameDepth = T + 0.03;
	const frameZ = -T / 2 + 0.015;
	const { width, height } = WINDOW_HOLE;
	const sideX = width / 2 + 0.03;
	const edgeY = height / 2 + 0.03;

	const view = skyTexture(res);
	const sky = decal(
		res,
		group,
		view.texture,
		[width + 0.1, height + 0.1],
		[0, 0, -T + 0.01],
		[0, 0, 0],
		{
			unlit: true
		}
	);

	sky.castShadow = false;
	group.userData.sky = { setPhase: view.setPhase } satisfies SkyHandle;

	const glass = new Mesh(
		res.geometry('glass', () => new PlaneGeometry(width, height)),
		res.track(
			new MeshStandardMaterial({
				color: '#cfe3f5',
				transparent: true,
				opacity: 0.14,
				roughness: 0.05,
				depthWrite: false
			})
		)
	);

	glass.position.set(0, 0, -0.02);
	group.add(glass);

	part(res, group, [width + 0.12, 0.06, frameDepth], [0, edgeY, frameZ], frameColor, {
		cast: false
	});
	part(res, group, [width + 0.12, 0.06, frameDepth], [0, -edgeY, frameZ], frameColor, {
		cast: false
	});
	part(res, group, [0.06, height + 0.1, frameDepth], [-sideX, 0, frameZ], frameColor, {
		cast: false
	});
	part(res, group, [0.06, height + 0.1, frameDepth], [sideX, 0, frameZ], frameColor, {
		cast: false
	});
	part(res, group, [0.04, height, 0.05], [0, 0, -0.05], frameColor, { cast: false });
	part(res, group, [width + 0.2, 0.04, 0.12], [0, -height / 2 - 0.02, 0.06], frameColor, {
		cast: false
	});

	// Pleated curtains and their rail. They start drawn back; clicking slides them shut.
	const curtainMovers: Mover[] = [];

	group.userData.movers = { curtains: curtainMovers } satisfies Movers;
	group.userData.startOpen = ['curtains'];

	const curtainMaterial = res.material('#5a525a', { roughness: 0.95, side: DoubleSide });

	for (const x of [-0.85, 0.85]) {
		const geometry = res.track(new PlaneGeometry(0.8, 2.4, 36, 1));
		const positions = geometry.attributes.position;

		for (let index = 0; index < positions.count; index++) {
			positions.setZ(index, Math.sin(positions.getX(index) * 38) * 0.035);
		}

		geometry.computeVertexNormals();

		const curtain = new Mesh(geometry, curtainMaterial);

		curtain.position.set(x, -0.375, 0.18);
		curtain.userData.interact = 'curtains';
		curtainMovers.push({
			object: curtain,
			axis: 'position.x',
			closed: Math.sign(x) * 0.4,
			open: x
		});
		curtain.castShadow = true;
		curtain.receiveShadow = true;
		group.add(curtain);
	}

	part(res, group, [2.5, 0.02, 0.02], [0, 0.845, 0.19], palette.graphite, { cast: false });

	return group;
}

function buildRadiator(res: Resources): Group {
	const group = new Group();

	part(res, group, [0.62, 0.52, 0.07], [0, 0, 0.035], palette.white, {
		cast: false,
		roughness: 0.5
	});

	for (let fin = 0; fin < 9; fin++) {
		part(res, group, [0.012, 0.5, 0.02], [-0.27 + fin * 0.068, 0, 0.08], '#d9d7d1', {
			cast: false
		});
	}

	return group;
}

export type TvHandle = { screen: TvScreen; light: PointLight };

function buildTv(res: Resources): Group {
	const group = new Group();

	part(res, group, [1.25, 0.72, 0.045], [0, 0, 0.0225], '#0d0d0f', { cast: false });
	const screen = res.track(new TvScreen());
	const light = new PointLight('#9ec2ff', 0, 3.2, 1.6);

	light.position.set(0, -0.1, 0.5);
	group.add(light);
	decal(res, group, screen.texture, [1.2, 0.67], [0, 0, 0.0455], [0, 0, 0], { unlit: true });
	group.userData.tv = { screen, light } satisfies TvHandle;

	return group;
}

/** A white interior door: a frame, a dark doorway behind, and a hinged leaf that swings into the room. */
function buildDoor(res: Resources): Group {
	const group = new Group();
	const white = '#f6f5f1';
	const chrome = { metalness: 0.85, roughness: 0.3 };

	// Frame (architrave): two posts and a head, standing 2 cm proud of the wall.
	for (const x of [-0.425, 0.425]) {
		part(res, group, [0.05, 2.05, 0.02], [x, 0, 0.01], white, { cast: false });
	}

	part(res, group, [0.9, 0.05, 0.02], [0, 1.0, 0.01], white, { cast: false });

	// What is behind the door when it is open: a dim hallway.
	part(res, group, [0.8, 2.0, 0.004], [0, -0.025, 0.022], '#16161a', { roughness: 1, cast: false });

	// The leaf, hinged on the left edge. Its pivot is at the hinge, so it swings about the edge.
	const hinge = new Group();
	const at = (x: number, y: number, z: number): [number, number, number] => [x + 0.4, y, z - 0.03];

	hinge.position.set(-0.4, 0, 0.03);
	hinge.userData.interact = 'door';
	part(res, hinge, [0.8, 2.0, 0.04], at(0, -0.025, 0.03), white, { roughness: 0.55 });
	part(res, hinge, [0.58, 0.72, 0.012], at(0, 0.5, 0.056), '#efeee9', {
		roughness: 0.6,
		cast: false
	});
	part(res, hinge, [0.58, 1.0, 0.012], at(0, -0.55, 0.056), '#efeee9', {
		roughness: 0.6,
		cast: false
	});
	part(res, hinge, [0.04, 0.14, 0.008], at(0.32, -0.05, 0.054), '#c9ccd1', {
		...chrome,
		cast: false
	});
	part(res, hinge, [0.13, 0.022, 0.024], at(0.275, -0.05, 0.07), '#c9ccd1', chrome);

	for (const y of [0.75, -0.05, -0.85]) {
		part(res, hinge, [0.012, 0.1, 0.012], at(-0.4, y, 0.054), '#c9ccd1', {
			...chrome,
			cast: false
		});
	}

	group.add(hinge);
	group.userData.movers = {
		door: [{ object: hinge, axis: 'rotation.y', closed: 0, open: -1.75 }]
	} satisfies Movers;

	return group;
}

/** An original "Je t'aime" poster: chunky lettering, a checkerboard oval and a plain silhouette. */
function posterTexture(res: Resources) {
	return res.texture(600, 400, (c, w, h) => {
		c.fillStyle = '#f4f3ee';
		c.fillRect(0, 0, w, h);

		// Rays bursting out from the middle.
		c.strokeStyle = '#111';
		c.lineWidth = 3;

		for (let i = 0; i < 18; i++) {
			const angle = (i / 18) * Math.PI * 2;
			const [x, y] = [w / 2, h / 2];

			c.beginPath();
			c.moveTo(x + Math.cos(angle) * 150, y + Math.sin(angle) * 120);
			c.lineTo(
				x + Math.cos(angle) * (200 + (i % 3) * 25),
				y + Math.sin(angle) * (150 + (i % 3) * 20)
			);
			c.stroke();
		}

		// Checkerboard oval.
		c.save();
		c.beginPath();
		c.ellipse(w / 2, h / 2, 100, 130, 0, 0, Math.PI * 2);
		c.clip();

		for (let row = 0; row < 24; row++) {
			for (let col = 0; col < 20; col++) {
				c.fillStyle = (row + col) % 2 ? '#111' : '#fff';
				c.fillRect(w / 2 - 100 + col * 10, h / 2 - 130 + row * 11, 10, 11);
			}
		}

		// A plain silhouette: long hair, head and shoulders.
		c.fillStyle = '#161616';
		c.beginPath();
		c.ellipse(w / 2, 190, 40, 56, 0, 0, Math.PI * 2);
		c.fill();
		c.beginPath();
		c.ellipse(w / 2, 330, 90, 80, 0, 0, Math.PI * 2);
		c.fill();
		c.fillStyle = '#e9e5de';
		c.beginPath();
		c.ellipse(w / 2, 196, 25, 33, 0, 0, Math.PI * 2);
		c.fill();
		c.restore();
		c.strokeStyle = '#111';
		c.lineWidth = 4;
		c.beginPath();
		c.ellipse(w / 2, h / 2, 100, 130, 0, 0, Math.PI * 2);
		c.stroke();

		// Lettering: a black offset shadow under white letters with a thick outline.
		const lettering = (text: string, y: number, size: number, tilt: number) => {
			c.save();
			c.translate(w / 2, y);
			c.rotate(tilt);
			c.textAlign = 'center';
			c.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
			c.lineJoin = 'round';
			c.fillStyle = '#111';
			c.fillText(text, 6, 6);
			c.strokeStyle = '#111';
			c.lineWidth = 9;
			c.strokeText(text, 0, 0);
			c.fillStyle = '#fff';
			c.fillText(text, 0, 0);
			c.restore();
		};

		lettering("JE T'AIME", 92, 92, -0.05);
		lettering('SUPREME', 350, 100, -0.04);

		c.fillStyle = '#111';
		c.textAlign = 'center';
		c.font = '600 17px sans-serif';
		c.fillText('"POUR TOUJOURS"', 118, 150);
		c.fillText('"DEPUIS 94"', 470, 385);
	});
}

/** A framed poster. If `office.json` names an image, that is shown instead of the drawn one. */
function buildPoster(res: Resources): Group {
	const group = new Group();

	part(res, group, [0.78, 0.54, 0.03], [0, 0, 0.015], '#141416', { cast: false });

	const art = decal(res, group, posterTexture(res), [0.72, 0.48], [0, 0, 0.0305]);
	const url = content.poster.image;

	if (url) {
		new TextureLoader().load(url, (texture) => {
			texture.colorSpace = SRGBColorSpace;
			res.track(texture);
			(art.material as MeshStandardMaterial).map = texture;
			(art.material as MeshStandardMaterial).needsUpdate = true;
			(group.userData.refresh as (() => void) | undefined)?.();
		});
	}

	return group;
}

function buildPainting(res: Resources): Group {
	const group = new Group();

	part(res, group, [0.52, 0.7, 0.03], [0, 0, 0.015], '#141416', { cast: false });
	decal(
		res,
		group,
		res.texture(208, 280, (context, w, h) => {
			context.fillStyle = '#efe7d6';
			context.fillRect(0, 0, w, h);
			context.fillStyle = '#f08a24';
			context.beginPath();
			context.arc(w / 2, h * 0.46, 70, 0, Math.PI * 2);
			context.fill();
			context.strokeStyle = '#2a1d12';
			context.lineWidth = 6;
			context.stroke();
			context.fillStyle = '#c4281c';

			[
				[-26, -20],
				[22, -28],
				[-10, 18],
				[28, 14]
			].forEach(([dx, dy]) => {
				context.beginPath();
				context.arc(w / 2 + dx, h * 0.46 + dy, 7, 0, Math.PI * 2);
				context.fill();
			});

			context.fillStyle = '#2a1d12';
			context.fillRect(w * 0.3, h * 0.86, w * 0.4, 6);
		}),
		[0.46, 0.64],
		[0, 0, 0.0315]
	);

	return group;
}

function buildShelf(res: Resources): Group {
	const group = new Group();
	const boxLabel = labelTexture(res, 'BOOST', '#3a2a18');
	const swoosh = labelTexture(res, 'NIKE', '#ffffff', '900 120px Arial');

	for (const y of [-0.27, 0.27]) {
		part(res, group, [1.9, 0.04, 0.28], [0, y, 0.14], '#d11a1a', { roughness: 0.4 });
		part(res, group, [1.9, 0.06, 0.04], [0, y - 0.04, 0.02], '#d11a1a', { cast: false });
	}

	for (let index = 0; index < 4; index++) {
		for (const layer of [0, 1]) {
			const box = new Group();

			box.position.set(-0.8 + index * 0.38, -0.175 + layer * 0.16, 0.15 + layer * 0.01);
			part(res, box, [0.34, 0.15, 0.24], [0, 0, 0], palette.cardboard, { roughness: 0.95 });
			decal(res, box, boxLabel, [0.3, 0.12], [0, 0, 0.1215], [0, 0, 0], { transparent: true });
			group.add(box);
		}
	}

	['#d8221f', '#171717', '#d8221f', '#efefef', '#d8221f'].forEach((color, index) => {
		const box = new Group();

		box.position.set(-0.85 + index * 0.36, 0.38, 0.15);
		part(res, box, [0.32, 0.16, 0.24], [0, 0, 0], color, { roughness: 0.7 });
		decal(res, box, swoosh, [0.26, 0.1], [0, 0, 0.1215], [0, 0, 0], { transparent: true });
		group.add(box);
	});

	return group;
}

/** A white wall switch with a rocker, at knob height beside the door. It works the ceiling light. */
function buildLightSwitch(res: Resources): Group {
	const group = new Group();
	const rocker = new Group();

	part(res, group, [0.086, 0.086, 0.012], [0, 0, 0.006], palette.white, {
		radius: 0.006,
		roughness: 0.5
	});
	part(res, rocker, [0.034, 0.056, 0.012], [0, 0, 0], '#ecebe6', { radius: 0.004, roughness: 0.4 });
	rocker.position.set(0, 0, 0.016);
	group.add(rocker);

	// A bigger invisible target, since the switch is small.
	const hitbox = new Mesh(
		res.geometry('box:hit-switch', () => new BoxGeometry(0.16, 0.16, 0.08)),
		res.track(new MeshBasicMaterial({ visible: false }))
	);

	hitbox.position.set(0, 0, 0.03);
	group.add(hitbox);
	group.userData.interact = 'ceiling';
	group.userData.rocker = rocker;

	return group;
}

export function buildWallItem(res: Resources, id: WallItemId): Group {
	switch (id) {
		case 'window':
			return buildWindow(res);
		case 'shelf':
			return buildShelf(res);
		case 'tv': {
			const tv = buildTv(res);

			tv.userData.interact = 'tv';

			return tv;
		}
		case 'painting':
			return buildPainting(res);
		case 'door':
			return buildDoor(res);
		case 'poster':
			return buildPoster(res);
		case 'radiator':
			return buildRadiator(res);
		case 'lightswitch':
			return buildLightSwitch(res);
	}
}

/** Builds the piece for `id`; only the desk carries a lamp. */
export function buildItem(res: Resources, id: ItemId): { group: Group; lamp?: LampHandle } {
	switch (id) {
		case 'desk':
			return buildDesk(res);
		case 'floorlamp':
			return buildFloorLamp(res);
		case 'ceilinglight':
			return { group: buildCeilingLight(res).group };
		case 'chair': {
			const chair = buildChair(res);

			chair.userData.interact = 'chair';

			return { group: chair };
		}
		case 'dresser':
			return { group: buildDresser(res) };
		case 'wardrobe':
			return { group: buildWardrobe(res) };
		case 'rug':
			return { group: buildRug(res) };
		case 'kallax':
			return { group: buildKallax(res) };
		case 'lowdrawer':
			return { group: buildLowDrawers(res) };
	}
}
