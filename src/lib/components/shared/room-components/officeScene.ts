/**
 * The office: a Three.js scene with an orbit camera and on-demand rendering. It owns its canvas
 * and every GPU resource, and frees them in `dispose()`.
 *
 * The scene renders only while something is changing (camera input, the lamp fading, camera
 * inertia), so an idle office costs no frames.
 */
import {
	ACESFilmicToneMapping,
	DirectionalLight,
	Group,
	HemisphereLight,
	MathUtils,
	type Object3D,
	Raycaster,
	Vector2,
	PCFShadowMap,
	PerspectiveCamera,
	Scene,
	Vector3,
	WebGLRenderer
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
	buildItem,
	buildShell,
	buildWallItem,
	Resources,
	type CeilingHandle,
	type ConsoleHandle,
	type LampHandle,
	type Mover,
	type MonitorHandle,
	type Movers,
	type SkyHandle,
	type TvHandle,
	type Shell
} from './furniture';
import {
	ITEM_IDS,
	LAYOUT,
	WALL_ITEM_IDS,
	wallToWorld,
	type PieceId,
	type WallId,
	type WallItemId
} from './layout';
import { LIGHTING, type DayPhase } from './timeOfDay';
import { Visitor } from './visitor';

export type SceneOptions = {
	host: HTMLElement;
	quality: 'high' | 'low';
	reducedMotion: boolean;
	lampOn: boolean;
	ceilingOn: boolean;
	tvOn: boolean;
	phase: DayPhase;
	/** Play the entrance (the room builds itself and the camera swoops in) once `playEntrance()` is called. */
	entrance: boolean;
	label: string;
	/** Fires when the visitor clicks the TV itself. */
	/** The TV, the console and the floor lamp hold state outside the scene, so clicks on them are passed on. */
	onSwitch: (key: 'tv' | 'console' | 'lamp' | 'ceiling') => void;
	/** Something opened or closed (`open` false); `key` is its interaction key, such as `wardrobe:0`. */
	onMove: (key: string, open: boolean) => void;
	onSpin: () => void;
	/** Someone knocked on the door. Fires once per knock, for the sound. */
	onKnock: (first: boolean) => void;
	/** He sat down at the desk. */
	onSit: () => void;
	/** He got up to leave (the visitor sent him off). */
	onStand: () => void;
	/** The visitor clicked him to send him off. */
	onSendOff: () => void;
	/** The piece under the pointer (or just tapped), with its place on the canvas; null when none. */
	onHover: (
		hover: { id: string; piece: PieceId; x: number; y: number; width: number } | null
	) => void;
	onContextLost: () => void;
};

/** How often the TV picture is redrawn. */
const TV_FPS = 24;

const WALL_IDS: readonly WallId[] = ['back', 'left', 'right', 'front'];
const TARGET = new Vector3(0, 0.85, 0);
const FOV = 30;
const FIT_RADIUS = 2.75;
const START_AZIMUTH = MathUtils.degToRad(-4);
const START_POLAR = MathUtils.degToRad(57);

/** How far the chair rolls back from the desk at the middle of a spin, in metres. */
const SPIN_CLEARANCE = 0.55;

/** The entrance: how long it lasts, and how far the camera starts from its resting view. */
const ENTRANCE_TIME = 2.4;
const ENTRANCE_SWING = MathUtils.degToRad(70);
const ENTRANCE_LIFT = MathUtils.degToRad(-22);
const ENTRANCE_PULL = 0.4;
/** Seconds between one piece starting to appear and the next. */
const ENTRANCE_STAGGER = 0.07;
const ENTRANCE_POP = 0.7;

/** Knocking: three knocks, this far apart, then a pause before the next three. */
const KNOCK_GAP = 0.24;
const KNOCKS = 3;
const KNOCK_FIRST_WAIT = 2.5;
const KNOCK_PAUSE = 7;
const KNOCK_SHAKE = 0.014;

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeOutBack = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

/** Brightness of the ceiling light's own light. */
const CEILING_LIGHT = 7;

/** Brightness of the floor lamp's own light and glow. */
const LAMP_LIGHT = 9;

const fitDistance = (aspect: number) => {
	const vertical = MathUtils.degToRad(FOV);
	const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * aspect);

	return FIT_RADIUS / Math.sin(Math.min(vertical, horizontal) / 2);
};

export class OfficeScene {
	readonly canvas: HTMLCanvasElement;

	private readonly options: SceneOptions;
	private readonly renderer: WebGLRenderer;
	private readonly scene = new Scene();
	private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 60);
	private readonly controls: OrbitControls;
	private readonly resources = new Resources();
	private readonly shell: Shell;
	private readonly wallPieces = new Map<WallItemId, Group>();
	private readonly pieces: Group[] = [];
	private readonly openable = new Map<string, { movers: Mover[]; value: number; target: number }>();
	private chair?: Group;
	private visitor?: Visitor;
	/** `waiting`: built but hidden until it is on screen; `playing`: animating; `done`. */
	private entrance: 'waiting' | 'playing' | 'done' = 'done';
	private entranceStart = 0;
	private knockTimer?: ReturnType<typeof setTimeout>;
	private knockKick = 0;
	private knockedBefore = false;
	private onScreen = false;
	private readonly visibility: IntersectionObserver;
	private spin = 0;
	private spinTarget = 0;
	private spinStart = 0;
	private consoleLed?: ConsoleHandle;
	private monitors: MonitorHandle[] = [];
	private menuDrawnAt = -1;
	private consoleOn = false;
	private readonly hemisphere = new HemisphereLight('#d6deef', '#a89a86', 1);
	private readonly sun = new DirectionalLight('#fff0d8', 1);
	private readonly resizeObserver: ResizeObserver;
	private readonly visibilityObserver: IntersectionObserver;
	private onscreen = true;
	private readonly toCamera = new Vector3();

	private readonly ray = new Raycaster();
	private readonly ndc = new Vector2();
	private tv?: TvHandle;
	private tvLevel = 0;
	private tvDrawnAt = -1;
	private press: { x: number; y: number } | null = null;
	private phase: DayPhase;
	private sky?: SkyHandle;
	private lamp?: LampHandle;
	private lampLevel: number;
	private lampTarget: number;
	private ceiling?: CeilingHandle;
	private rocker?: Object3D;
	private ceilingLevel: number;
	private ceilingTarget: number;
	private reducedMotion: boolean;
	private fit = 10;
	private frame = 0;
	private last = 0;
	private disposed = false;

	constructor(options: SceneOptions) {
		this.options = options;
		this.reducedMotion = options.reducedMotion;
		this.phase = options.phase;
		this.lampTarget = this.lampLevel = options.lampOn ? 1 : 0;
		this.ceilingTarget = this.ceilingLevel = options.ceilingOn ? 1 : 0;

		const high = options.quality === 'high';

		this.canvas = document.createElement('canvas');
		this.canvas.setAttribute('role', 'img');
		this.canvas.setAttribute('aria-label', options.label);
		this.canvas.tabIndex = 0;
		this.canvas.dataset.office = '';
		options.host.append(this.canvas);

		this.renderer = new WebGLRenderer({
			canvas: this.canvas,
			antialias: high,
			alpha: true,
			powerPreference: 'default'
		});
		this.renderer.setClearColor(0x000000, 0);
		this.renderer.toneMapping = ACESFilmicToneMapping;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = PCFShadowMap;
		// The man who works here steps out of the doorway, so his parts are clipped at the wall.
		this.renderer.localClippingEnabled = true;
		this.renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio, 2) : 1);

		// Lighting.
		this.scene.add(this.hemisphere);
		this.sun.position.set(-2.8, 5.2, 3.6);
		this.sun.castShadow = true;
		this.sun.shadow.mapSize.setScalar(high ? 2048 : 1024);
		this.sun.shadow.camera.left = -4;
		this.sun.shadow.camera.right = 4;
		this.sun.shadow.camera.top = 4;
		this.sun.shadow.camera.bottom = -4;
		this.sun.shadow.camera.near = 1;
		this.sun.shadow.camera.far = 14;
		this.sun.shadow.bias = -0.0006;
		this.sun.shadow.normalBias = 0.02;
		this.scene.add(this.sun);

		// Room and pieces, each placed once.
		this.shell = buildShell(this.resources);
		this.scene.add(this.shell.group);

		for (const id of ITEM_IDS) {
			const { group, lamp } = buildItem(this.resources, id);
			const { x, z, rotation } = LAYOUT.floor[id];

			if (lamp) this.lamp = lamp;
			if (group.userData.ceiling) this.ceiling = group.userData.ceiling as CeilingHandle;
			group.position.set(x, 0, z);
			group.rotation.y = rotation;
			group.userData.pieceId = id;
			this.scene.add(group);
			this.pieces.push(group);
		}

		for (const id of WALL_ITEM_IDS) {
			const placement = LAYOUT.wall[id];
			const { x, y, z, yaw } = wallToWorld(placement.wall, placement.u, placement.y);
			const group = buildWallItem(this.resources, id);

			group.position.set(x, y, z);
			group.rotation.y = yaw;
			this.scene.add(group);
			group.userData.pieceId = id;
			group.userData.refresh = this.wake;
			this.wallPieces.set(id, group);
			if (group.userData.rocker) this.rocker = group.userData.rocker as Object3D;
			this.pieces.push(group);
		}

		for (const group of this.pieces) {
			const movers = group.userData.movers as Movers | undefined;

			const startOpen = (group.userData.startOpen as string[] | undefined) ?? [];

			for (const [key, list] of Object.entries(movers ?? {})) {
				const state = { movers: list, value: 0, target: 0 };

				// Some things start open, such as the curtains.
				if (startOpen.includes(key)) {
					state.value = state.target = 1;
					this.pose(state);
				}

				this.openable.set(key, state);
			}

			if (group.userData.monitors) this.monitors = group.userData.monitors as MonitorHandle[];
			if (group.userData.console) this.consoleLed = group.userData.console as ConsoleHandle;
			if (group.userData.pieceId === 'chair') this.chair = group;
		}

		if (this.chair) {
			this.visitor = new Visitor(this.resources, this.chair, {
				doorOpen: () => this.openable.get('door')?.target === 1,
				reducedMotion: () => this.reducedMotion,
				onSeated: () => this.options.onSit(),
				onStand: () => this.options.onStand(),
				onLeft: () => this.sendOffDone()
			});
			this.scene.add(this.visitor.group);
		}

		this.sky = this.wallPieces.get('window')?.userData.sky as SkyHandle | undefined;
		this.sky?.setPhase(this.phase);
		this.tv = this.wallPieces.get('tv')?.userData.tv as TvHandle | undefined;
		this.tv?.screen.setOn(options.tvOn, performance.now() / 1000);
		if (options.tvOn) this.tvLevel = 1;

		this.shell.setWindow(LAYOUT.wall.window.wall, LAYOUT.wall.window.u);

		// Camera.
		this.camera.position.set(0, 0, 1);
		this.controls = new OrbitControls(this.camera, this.canvas);
		this.controls.target.copy(TARGET);
		this.controls.enablePan = false;
		this.controls.enableDamping = !this.reducedMotion;
		this.controls.dampingFactor = 0.09;
		this.controls.rotateSpeed = 0.7;
		this.controls.minPolarAngle = MathUtils.degToRad(18);
		this.controls.maxPolarAngle = MathUtils.degToRad(80);
		// The wheel scrolls the page; zoom needs Ctrl/Cmd (which is also what a trackpad pinch sends).
		this.controls.enableZoom = false;
		// OrbitControls sets `touch-action: none`; vertical swipes must keep scrolling the page.
		this.canvas.style.touchAction = 'pan-y';

		this.controls.addEventListener('start', this.wake);
		this.controls.addEventListener('end', this.wake);

		this.canvas.addEventListener('pointerdown', this.onPointerDown);
		this.canvas.addEventListener('pointermove', this.onPointerMove);
		this.canvas.addEventListener('pointerup', this.onPointerUp);
		this.canvas.addEventListener('pointerleave', this.onPointerLeave);
		this.canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: true });
		this.canvas.addEventListener('webglcontextlost', this.onContextLost);

		this.resizeObserver = new ResizeObserver(this.onResize);
		this.resizeObserver.observe(this.canvas);
		this.visibility = new IntersectionObserver(([entry]) => {
			this.onScreen = entry?.isIntersecting ?? false;
			if (this.onScreen) this.armKnock(KNOCK_FIRST_WAIT);
		});
		this.visibility.observe(this.canvas);

		// Looping animations (TV, console menu) must not keep rendering while the room is scrolled out of view.
		this.visibilityObserver = new IntersectionObserver(([entry]) => {
			this.onscreen = entry?.isIntersecting ?? true;
			if (this.onscreen) this.wake();
		});
		this.visibilityObserver.observe(this.canvas);
		this.onResize();
		this.resetView();
		if (options.entrance && !this.reducedMotion) {
			this.entrance = 'waiting';
			this.poseEntrance(0);
		}

		this.updateLights();
		this.updateCeiling();
		this.updateWalls();
		this.render();
	}

	// ---------- Public API ----------

	/** Moves the camera closer (`factor` below 1) or further away (above 1), within the zoom limits. */
	zoomBy(factor: number) {
		const offset = this.camera.position.clone().sub(this.controls.target);
		const distance = MathUtils.clamp(
			offset.length() * factor,
			this.controls.minDistance,
			this.controls.maxDistance
		);

		this.camera.position.copy(this.controls.target).add(offset.setLength(distance));
		this.controls.update();
		this.wake();
	}

	resetView() {
		this.placeCamera(START_AZIMUTH, START_POLAR, this.fit);
		this.wake();
	}

	/** Starts the entrance, if it was asked for and has not played yet. */
	playEntrance() {
		if (this.entrance !== 'waiting') return;

		if (this.reducedMotion) {
			this.finishEntrance();
			return;
		}

		this.entrance = 'playing';
		this.entranceStart = performance.now() / 1000;
		this.controls.enabled = false;
		this.wake();
	}

	private placeCamera(azimuth: number, polar: number, distance: number) {
		const horizontal = Math.sin(polar) * distance;

		this.camera.position.set(
			TARGET.x + Math.sin(azimuth) * horizontal,
			TARGET.y + Math.cos(polar) * distance,
			TARGET.z + Math.cos(azimuth) * horizontal
		);
		this.controls.target.copy(TARGET);
		this.controls.update();
	}

	/**
	 * Poses the entrance at `seconds` in: the room grows first, then each piece pops in one after
	 * another while the camera swings round to its resting view.
	 */
	private poseEntrance(seconds: number) {
		const grow = (object: Object3D, from: number, length: number, overshoot: boolean) => {
			const t = MathUtils.clamp((seconds - from) / length, 0, 1);
			const value = overshoot ? easeOutBack(t) : easeOutCubic(t);

			object.scale.setScalar(Math.max(value, 0.0001));
		};

		grow(this.shell.group, 0, 0.9, false);

		this.pieces.forEach((piece, index) => {
			grow(piece, 0.5 + index * ENTRANCE_STAGGER, ENTRANCE_POP, true);
		});

		const e = 1 - easeOutCubic(MathUtils.clamp(seconds / ENTRANCE_TIME, 0, 1));

		this.placeCamera(
			START_AZIMUTH + e * ENTRANCE_SWING,
			START_POLAR + e * ENTRANCE_LIFT,
			this.fit * (1 + e * ENTRANCE_PULL)
		);
	}

	private finishEntrance() {
		this.entrance = 'done';
		this.shell.group.scale.setScalar(1);

		for (const piece of this.pieces) piece.scale.setScalar(1);

		this.controls.enabled = true;
		this.resetView();
		this.armKnock(KNOCK_FIRST_WAIT);
	}

	setCeiling(on: boolean) {
		this.ceilingTarget = on ? 1 : 0;
		this.wake();
	}

	setLamp(on: boolean) {
		this.lampTarget = on ? 1 : 0;
		this.wake();
	}

	/** Opens or closes one thing by key. Returns false when the key is not openable. */
	toggle(key: string): boolean {
		const state = this.openable.get(key);

		// The door stays open while he walks out through it.
		if (!state || (key === 'door' && this.visitor?.leaving)) return false;

		state.target = state.target ? 0 : 1;
		this.options.onMove(key, state.target === 1);
		if (key === 'door') {
			this.visitor?.doorChanged();
			this.armKnock(KNOCK_PAUSE / 2);
		}
		this.wake();

		return true;
	}

	/** Opens or closes everything that can be, for visitors without a pointer. */
	setAllOpen(open: boolean) {
		// Closing everything also sends him off, and the door waits until he is through it.
		if (!open) this.sendOff();

		for (const [key, state] of this.openable) {
			if (key === 'door' && this.visitor?.leaving) continue;

			state.target = open ? 1 : 0;
		}

		this.visitor?.doorChanged();
		this.armKnock(KNOCK_PAUSE / 2);
		this.wake();
	}

	get anyOpen() {
		return [...this.openable.values()].some((state) => state.target === 1);
	}

	/** Sends the man at the desk off: he gets up and leaves, and the door is opened for him if need be. */
	sendOff(): boolean {
		const visitor = this.visitor;

		// A spinning chair has no fixed way round to stand up from.
		if (!visitor || !visitor.seated || this.spin !== this.spinTarget) return false;

		const door = this.openable.get('door');

		if (door && door.target === 0) {
			door.target = 1;
			this.options.onMove('door', true);
		}

		visitor.leave();
		this.wake();

		return true;
	}

	/** He is out of the door: it swings shut behind him, and before long someone knocks again. */
	private sendOffDone() {
		const door = this.openable.get('door');

		if (door && door.target === 1) {
			door.target = 0;
			this.options.onMove('door', false);
		}

		this.knockedBefore = false;
		this.armKnock(KNOCK_FIRST_WAIT + 3);
		this.wake();
	}

	spinChair() {
		// He is getting up: the chair stays put.
		if (this.visitor?.leaving) return;

		if (this.spin === this.spinTarget) this.spinStart = this.spin;
		this.spinTarget += Math.PI * 2;
		this.wake();
	}

	/** Lights the console's LED and switches the TV to the console's menu. */
	setConsole(on: boolean) {
		if (on === this.consoleOn) return;

		this.consoleOn = on;
		if (this.consoleLed) this.consoleLed.led.emissiveIntensity = on ? 2.4 : 0;
		const now = performance.now() / 1000;

		// The monitors on the desk show the console's menu while it is on, their wallpaper otherwise.
		for (const { material, wallpaper, menu } of this.monitors) {
			if (on) menu.boot(now);

			material.map = on ? menu.texture : wallpaper;
			material.needsUpdate = true;
		}

		this.menuDrawnAt = -1;
		this.wake();
	}

	setPhase(phase: DayPhase) {
		if (phase === this.phase) return;

		this.phase = phase;
		this.sky?.setPhase(phase);
		this.updateLights();
		this.wake();
	}

	setTv(on: boolean) {
		this.tv?.screen.setOn(on, performance.now() / 1000);
		this.tvDrawnAt = -1;
		this.wake();
	}

	setReducedMotion(reduced: boolean) {
		this.reducedMotion = reduced;
		this.controls.enableDamping = !reduced;
		if (reduced && this.entrance !== 'done') this.finishEntrance();
		this.wake();
	}

	dispose() {
		if (this.disposed) return;

		this.disposed = true;
		cancelAnimationFrame(this.frame);
		this.resizeObserver.disconnect();
		this.visibility.disconnect();
		clearTimeout(this.knockTimer);
		this.visibilityObserver.disconnect();
		this.canvas.removeEventListener('pointerdown', this.onPointerDown);
		this.canvas.removeEventListener('pointermove', this.onPointerMove);
		this.canvas.removeEventListener('pointerup', this.onPointerUp);
		this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
		this.canvas.removeEventListener('wheel', this.onWheel, { capture: true });
		this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
		this.controls.dispose();
		this.resources.dispose();
		this.renderer.dispose();
		this.renderer.forceContextLoss();
		this.canvas.remove();
	}

	// ---------- Frame loop ----------

	/** Starts a frame if one is not already scheduled. */
	private readonly wake = () => {
		if (this.frame || this.disposed || !this.onscreen) return;

		this.frame = requestAnimationFrame(this.tick);
	};

	private readonly tick = (time: number) => {
		this.frame = 0;

		if (this.disposed) return;

		const dt = this.last ? Math.min((time - this.last) / 1000, 0.05) : 1 / 60;

		this.last = time;

		const entering = this.updateEntrance() || this.updateKnock(dt);
		const cameraMoving = this.controls.update(dt);
		const fading = this.fadeLamp(dt) || this.fadeCeiling(dt);
		const playing = this.updateTv(time / 1000, dt);
		const visiting = this.visitor?.update(dt) ?? false;
		const moving = this.updateMovers(dt) || this.updateMenus() || visiting;

		this.updateWalls();
		this.render();

		if (entering || cameraMoving || fading || playing || moving) this.wake();
		else this.last = 0;
	};

	/** Advances the entrance. Returns true while it still needs frames. */
	private updateEntrance(): boolean {
		if (this.entrance !== 'playing') return false;

		const seconds = performance.now() / 1000 - this.entranceStart;
		const length = 0.5 + this.pieces.length * ENTRANCE_STAGGER + ENTRANCE_POP;

		if (seconds >= Math.max(length, ENTRANCE_TIME)) {
			this.finishEntrance();

			return false;
		}

		this.poseEntrance(seconds);

		return true;
	}

	// ---------- Knocking ----------

	/** Plans the next round of knocks, replacing any already planned. */
	private armKnock(wait: number) {
		clearTimeout(this.knockTimer);

		if (this.disposed) return;

		this.knockTimer = setTimeout(() => this.knockRound(), wait * 1000);
	}

	/**
	 * Someone is waiting outside until the door has been opened and they have come in. While the
	 * door is shut and the room is on screen they knock, and the door gives a little under each knock.
	 */
	private knockRound() {
		const visitor = this.visitor;

		if (this.disposed || !visitor?.waitingOutside) return;

		const door = this.openable.get('door');
		const shut = !!door && door.target === 0 && door.value < 0.02;

		if (!shut || !this.onScreen || this.entrance !== 'done' || document.hidden) {
			// Not now: look again shortly. The next check starts when the door or the view changes.
			this.armKnock(3);
			return;
		}

		for (let i = 0; i < KNOCKS; i++) {
			setTimeout(
				() => {
					if (this.disposed) return;

					this.knockKick = 1;
					this.options.onKnock(!this.knockedBefore);
					this.knockedBefore = true;
					this.wake();
				},
				i * KNOCK_GAP * 1000
			);
		}

		this.armKnock(KNOCK_PAUSE);
	}

	/** Rattles the shut door after a knock. Returns true while it is still moving. */
	private updateKnock(dt: number): boolean {
		if (this.knockKick <= 0) return false;

		const door = this.openable.get('door');
		const hinge = door?.movers[0]?.object;

		this.knockKick = Math.max(0, this.knockKick - dt * 5);

		if (hinge && door && door.target === 0 && door.value < 0.02) {
			hinge.rotation.y = this.reducedMotion
				? 0
				: -Math.sin(this.knockKick * 22) * this.knockKick * KNOCK_SHAKE;
		}

		return this.knockKick > 0;
	}

	private fadeCeiling(dt: number): boolean {
		const delta = this.ceilingTarget - this.ceilingLevel;

		if (Math.abs(delta) > 0.001) {
			this.ceilingLevel += delta * (this.reducedMotion ? 1 : 1 - Math.exp(-dt * 7));
			this.updateCeiling();

			return true;
		}

		if (delta !== 0) {
			this.ceilingLevel = this.ceilingTarget;
			this.updateCeiling();
		}

		return false;
	}

	private updateCeiling() {
		// The rocker on the wall switch follows the light.
		if (this.rocker) this.rocker.rotation.x = (0.5 - this.ceilingLevel) * 0.3;

		if (!this.ceiling) return;

		this.ceiling.light.intensity = CEILING_LIGHT * this.ceilingLevel;
		this.ceiling.glass.emissiveIntensity = 1.8 * this.ceilingLevel;
	}

	private fadeLamp(dt: number): boolean {
		const delta = this.lampTarget - this.lampLevel;

		if (Math.abs(delta) > 0.001) {
			this.lampLevel += delta * (this.reducedMotion ? 1 : 1 - Math.exp(-dt * 7));
			this.updateLights();

			return true;
		}

		if (delta !== 0) {
			this.lampLevel = this.lampTarget;
			this.updateLights();
		}

		return false;
	}

	/** Redraws the console menu on the monitors at a steady rate while the console is on. */
	private updateMenus(): boolean {
		if (!this.consoleOn) return false;

		const now = performance.now() / 1000;

		if (this.reducedMotion) {
			if (this.menuDrawnAt < 0) for (const { menu } of this.monitors) menu.draw(now);
			this.menuDrawnAt = 0;

			return false;
		}

		if (now - this.menuDrawnAt >= 1 / TV_FPS) {
			for (const { menu } of this.monitors) menu.draw(now);
			this.menuDrawnAt = now;
		}

		return true;
	}

	/** Puts a thing's parts where its current openness says they should be. */
	private pose(state: { movers: Mover[]; value: number }) {
		for (const { object, axis, closed, open } of state.movers) {
			const value = closed + (open - closed) * state.value;

			if (axis === 'rotation.y') object.rotation.y = value;
			else if (axis === 'position.x') object.position.x = value;
			else object.position.z = value;
		}
	}

	/** Eases doors, drawers and the chair's spin toward where they are heading. Returns true while any is moving. */
	private updateMovers(dt: number): boolean {
		const ease = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 7);
		let active = false;

		for (const [key, state] of this.openable) {
			const delta = state.target - state.value;

			if (delta === 0) continue;

			state.value = Math.abs(delta) < 0.001 ? state.target : state.value + delta * ease;
			active ||= state.value !== state.target;

			this.pose(state);

			if (key === 'curtains') this.updateLights();
		}

		if (this.chair && this.spin !== this.spinTarget) {
			const delta = this.spinTarget - this.spin;

			this.spin = Math.abs(delta) < 0.001 ? this.spinTarget : this.spin + delta * ease * 0.6;
			this.chair.rotation.y = LAYOUT.floor.chair.rotation + this.spin;
			active ||= this.spin !== this.spinTarget;

			// The chair rolls away from the desk while it spins, and back again when it stops.
			const progress = (this.spin - this.spinStart) / (this.spinTarget - this.spinStart);

			this.visitor?.clearChair(
				SPIN_CLEARANCE * Math.sin(Math.PI * MathUtils.clamp(progress, 0, 1))
			);
		}

		return active;
	}

	/** Redraws the picture at a steady rate and fades the TV's glow. Returns true while it needs frames. */
	private updateTv(seconds: number, dt: number): boolean {
		const tv = this.tv;

		if (!tv) return false;

		const on = tv.screen.isOn;
		const target = on ? 1 : 0;
		const delta = target - this.tvLevel;

		if (Math.abs(delta) > 0.001) {
			this.tvLevel += delta * (this.reducedMotion ? 1 : 1 - Math.exp(-dt * 6));
		} else {
			this.tvLevel = target;
		}

		tv.light.intensity = 1.6 * this.tvLevel;

		if (!on) return this.tvLevel !== 0;

		// Reduced motion gets a still frame of the title scene instead of a moving picture.
		if (this.reducedMotion) {
			if (this.tvDrawnAt < 0) {
				tv.screen.drawStill();
				this.tvDrawnAt = 0;
			}

			return this.tvLevel !== 1;
		}

		if (seconds - this.tvDrawnAt >= 1 / TV_FPS) {
			tv.screen.draw(performance.now() / 1000);
			this.tvDrawnAt = seconds;
		}

		return true;
	}

	private updateLights() {
		const level = this.lampLevel;
		const look = LIGHTING[this.phase];

		this.hemisphere.color.set(look.hemisphereColor);
		this.hemisphere.groundColor.set(look.groundColor);
		this.sun.color.set(look.sunColor);
		this.sun.position.set(...look.sunPosition);
		this.hemisphere.intensity = MathUtils.lerp(
			look.lampOff.hemisphere,
			look.lampOn.hemisphere,
			level
		);
		// Shut curtains keep most of the sun (or moon) out.
		const curtains = this.openable.get('curtains')?.value ?? 1;

		this.sun.intensity =
			MathUtils.lerp(look.lampOff.sun, look.lampOn.sun, level) * (0.4 + 0.6 * curtains);

		if (this.lamp) {
			this.lamp.light.intensity = LAMP_LIGHT * level;
			this.lamp.shade.emissiveIntensity = 0.9 * level;
			this.lamp.bulb.emissiveIntensity = 1.4 * level;
		}
	}

	/**
	 * A wall between the camera and the room is hidden, so the room stays visible from any side,
	 * and so are the pieces hanging on it.
	 */
	private updateWalls() {
		const visible = {} as Record<WallId, boolean>;

		for (const id of WALL_IDS) {
			const wall = this.shell.walls[id];

			visible[id] =
				this.toCamera.copy(this.camera.position).sub(wall.point).dot(wall.normal) > 0.05;
			wall.group.visible = visible[id];
		}

		for (const id of WALL_ITEM_IDS) {
			const group = this.wallPieces.get(id);

			if (group) group.visible = visible[LAYOUT.wall[id].wall];
		}
	}

	private render() {
		this.renderer.render(this.scene, this.camera);
	}

	// ---------- Events ----------

	private pointerRay(event: PointerEvent) {
		const rect = this.canvas.getBoundingClientRect();

		this.ndc.set(
			((event.clientX - rect.left) / rect.width) * 2 - 1,
			-((event.clientY - rect.top) / rect.height) * 2 + 1
		);
		this.ray.setFromCamera(this.ndc, this.camera);
	}

	/**
	 * What is under the pointer: the piece, and the nearest thing on it that can be clicked (its
	 * interaction key). Pieces on hidden walls cannot be hit.
	 */
	private pick(event: PointerEvent): { piece: PieceId; key: string | null } | null {
		this.pointerRay(event);

		const [first] = this.ray.intersectObjects(
			this.pieces.filter((group) => group.visible),
			true
		);
		let object: Object3D | null = first?.object ?? null;
		let key: string | null = null;

		while (object) {
			if (key === null && typeof object.userData.interact === 'string') {
				key = object.userData.interact;
			}

			if (typeof object.userData.pieceId === 'string') {
				return { piece: object.userData.pieceId as PieceId, key };
			}

			object = object.parent;
		}

		return null;
	}

	private reportHover(event: PointerEvent, target: ReturnType<OfficeScene['pick']>) {
		const rect = this.canvas.getBoundingClientRect();

		this.options.onHover(
			target
				? {
						id: target.key?.split(':')[0] ?? target.piece,
						piece: target.piece,
						x: event.clientX - rect.left,
						y: event.clientY - rect.top,
						width: rect.width
					}
				: null
		);
	}

	private readonly onPointerDown = (event: PointerEvent) => {
		this.press = { x: event.clientX, y: event.clientY };
	};

	private readonly onPointerMove = (event: PointerEvent) => {
		if (event.pointerType !== 'mouse') return;

		// No tooltip while orbiting.
		if (event.buttons !== 0) {
			this.options.onHover(null);
			return;
		}

		const target = this.pick(event);

		this.canvas.style.cursor = target?.key ? 'pointer' : '';
		this.reportHover(event, target);
	};

	private readonly onPointerLeave = () => {
		this.canvas.style.cursor = '';
		this.options.onHover(null);
	};

	/** A click (not the end of an orbit drag) on something interactive acts on it. */
	private readonly onPointerUp = (event: PointerEvent) => {
		const press = this.press;

		this.press = null;

		if (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 5) return;

		const target = this.pick(event);

		// A tap on touch has no hover, so it also shows the tooltip.
		if (event.pointerType !== 'mouse') this.reportHover(event, target);

		const key = target?.key;

		if (!key) return;

		if (key === 'tv' || key === 'console' || key === 'lamp' || key === 'ceiling')
			this.options.onSwitch(key);
		else if (key === 'visitor') {
			if (this.sendOff()) this.options.onSendOff();
		} else if (key === 'chair') {
			this.spinChair();
			this.options.onSpin();
		} else this.toggle(key);
	};

	private readonly onWheel = (event: WheelEvent) => {
		this.controls.enableZoom = event.ctrlKey || event.metaKey;
	};

	private readonly onContextLost = (event: Event) => {
		event.preventDefault();

		if (!this.disposed) this.options.onContextLost();
	};

	private readonly onResize = () => {
		const width = this.canvas.clientWidth;
		const height = this.canvas.clientHeight;

		if (!width || !height) return;

		const previous = this.fit;
		const zoom = this.camera.position.distanceTo(this.controls.target) / previous;

		this.renderer.setSize(width, height, false);
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
		this.fit = fitDistance(this.camera.aspect);
		this.controls.minDistance = this.fit * 0.45;
		this.controls.maxDistance = this.fit * 1.5;

		// Keep the visitor's zoom and angle, and refit the room to the new shape.
		const direction = this.camera.position.clone().sub(this.controls.target).normalize();

		this.camera.position.copy(this.controls.target).addScaledVector(direction, zoom * this.fit);
		this.controls.update();
		this.wake();
	};
}
