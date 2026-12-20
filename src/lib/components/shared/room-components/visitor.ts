/**
 * The man who works here. Open the door and, after a short wait, he walks in, crosses the room,
 * pulls the desk chair out and sits down to work. Built from boxes like everything else in the
 * office, so no model or image ships with it.
 *
 * Clicking him at the desk sends him off again: he stands, pushes the chair in, walks back out of
 * the door and is gone until the next knock.
 *
 * `Visitor` owns the animation only: the scene tells it when the door opens or closes, advances it
 * every frame and asks whether it still needs frames.
 */
import {
	BoxGeometry,
	Group,
	MathUtils,
	Mesh,
	MeshStandardMaterial,
	Plane,
	Vector3,
	type Object3D
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Resources } from './furniture';
import { LAYOUT, wallToWorld } from './layout';

/** Seconds between the door opening and him stepping in. */
const ENTRANCE_DELAY = 5;

const SPEED = 1.15;
const TURN_SPEED = 5;
/** How far the chair is pulled back from the desk while he sits down, and how long it takes. */
const CHAIR_PULL = 0.32;
const SIT_TIME = 0.9;
/** Seat height of the desk chair (top of the cushion). */
const SEAT = 0.5;
/** Where his hips sit while seated: the cushion plus half a thigh. */
const SEATED_HIP = SEAT + 0.1;

const THIGH = 0.4;
const SHIN = 0.48;
const HIP = THIGH + SHIN;

type Limb = { pivot: Group; lower: Group };

type Phase = 'away' | 'waiting' | 'walking' | 'sitting' | 'seated' | 'standing' | 'leaving';

export class Visitor {
	readonly group = new Group();

	private readonly clip = new Plane(new Vector3(0, 0, -1), 0);
	private readonly doorZ: number;
	private readonly doorX: number;
	private readonly legs: Limb[] = [];
	private readonly arms: Limb[] = [];
	private readonly body = new Group();
	private readonly head = new Group();
	private readonly path: Vector3[];
	private readonly chair: Object3D;
	private readonly chairHome = new Vector3();
	private readonly forward = new Vector3();
	private readonly doorOpen: () => boolean;
	private readonly reduced: () => boolean;
	private readonly onSeated: () => void;
	private readonly onStand: () => void;
	private readonly onLeft: () => void;
	private readonly leaveRoute: Vector3[];
	private route: Vector3[] = [];

	private phase: Phase = 'away';
	private waitingSince = 0;
	private leg = 0;
	private stride = 0;
	private sit = 0;
	private sitFrom = new Vector3();

	constructor(
		res: Resources,
		chair: Object3D,
		options: {
			doorOpen: () => boolean;
			reducedMotion: () => boolean;
			onSeated: () => void;
			/** He started to get up. */
			onStand: () => void;
			/** He has gone out through the door. */
			onLeft: () => void;
		}
	) {
		this.chair = chair;
		this.doorOpen = options.doorOpen;
		this.reduced = options.reducedMotion;
		this.onSeated = options.onSeated;
		this.onStand = options.onStand;
		this.onLeft = options.onLeft;
		this.chairHome.copy(chair.position);

		const door = LAYOUT.wall.door;
		const { x: doorX, z: doorZ } = wallToWorld(door.wall, door.u, 0);

		this.doorX = doorX;
		this.doorZ = doorZ;
		const seat = LAYOUT.floor.chair;

		// Which way the chair faces, so the same walk works wherever the layout puts it.
		this.forward.set(Math.sin(seat.rotation), 0, Math.cos(seat.rotation));

		// In through the door, across the rug, round behind the chair.
		const behind = this.chairHome.clone().addScaledVector(this.forward, -CHAIR_PULL - 0.62);

		this.path = [
			new Vector3(doorX, 0, doorZ - 0.5),
			new Vector3(doorX, 0, doorZ - 1.45),
			new Vector3(behind.x, 0, behind.z + (doorZ > behind.z ? 0.9 : -0.9)),
			new Vector3(behind.x, 0, behind.z)
		];

		// Back out the way he came, and a little past the door, where the wall hides him.
		this.leaveRoute = [
			this.path[2].clone(),
			this.path[1].clone(),
			this.path[0].clone(),
			new Vector3(doorX, 0, doorZ + 0.8)
		];

		this.build(res);
		this.group.userData.interact = 'visitor';
		// Nothing of him shows outside the doorway, so he steps out of the wall instead of out of thin air.
		this.clip.set(new Vector3(0, 0, -1), doorZ - 0.02);
		this.group.visible = false;
		this.sync();
	}

	/**
	 * Rolls the chair `out` metres back from where it rests, so it can spin without its seat (or his
	 * knees) going through the desk. Leaves it alone while he is sitting down.
	 */
	clearChair(out: number) {
		if (this.phase === 'sitting' || this.phase === 'standing') return;

		const rest = this.phase === 'seated' ? CHAIR_PULL * 0.7 : 0;

		this.chair.position.copy(this.chairHome).addScaledVector(this.forward, -(rest + out));
	}

	/** True until he has come in: someone is still waiting outside. */
	get waitingOutside(): boolean {
		return this.phase === 'away' || this.phase === 'waiting';
	}

	/** True while he is sitting at the desk, and can be sent off. */
	get seated(): boolean {
		return this.phase === 'seated';
	}

	/** True while he is getting up and walking out: the door has to stay open for him. */
	get leaving(): boolean {
		return this.phase === 'standing' || this.phase === 'leaving';
	}

	/** True while anything is moving; the scene keeps rendering frames until it is false. */
	get busy(): boolean {
		return this.phase !== 'away' && this.phase !== 'seated';
	}

	/** Sends him off: he gets up and walks out. Returns false when he is not sitting. */
	leave(): boolean {
		if (this.phase !== 'seated') return false;

		// Out of the chair's care and into the room, keeping where he is.
		this.chair.parent?.attach(this.group);
		this.group.rotation.set(0, Math.atan2(this.forward.x, this.forward.z), 0);
		this.phase = 'standing';
		this.sit = 1;
		this.onStand();

		return true;
	}

	/** The door opened or closed. */
	doorChanged() {
		if (this.phase === 'away' && this.doorOpen()) {
			this.phase = 'waiting';
			this.waitingSince = performance.now();
		} else if (this.phase === 'waiting' && !this.doorOpen()) {
			// Shut again before he came in: he stays out.
			this.phase = 'away';
		}
	}

	update(dt: number): boolean {
		switch (this.phase) {
			case 'waiting':
				// Real time, not frame time: a slow frame rate must not stretch the wait.
				if ((performance.now() - this.waitingSince) / 1000 >= ENTRANCE_DELAY) this.startWalking();
				break;
			case 'walking':
			case 'leaving':
				this.walk(dt);
				break;
			case 'sitting':
				this.sitDown(dt);
				break;
			case 'standing':
				this.standUp(dt);
				break;
		}

		return this.busy;
	}

	// ---------- Phases ----------

	private startWalking() {
		this.phase = 'walking';
		this.leg = 0;
		this.stride = 0;
		this.group.visible = true;
		this.group.position.set(this.doorX, 0, this.doorZ + 0.7);
		this.group.rotation.y = Math.PI;
		this.route = this.path;
		this.routeIndex = 0;
	}

	private routeIndex = 0;

	private walk(dt: number) {
		const step = SPEED * dt;
		const target = this.route[this.routeIndex];
		const to = target.clone().sub(this.group.position);

		to.y = 0;

		const distance = to.length();
		const want = Math.atan2(to.x, to.z);

		// Turn towards where he is going, the short way round.
		const turn =
			MathUtils.euclideanModulo(want - this.group.rotation.y + Math.PI, Math.PI * 2) - Math.PI;

		this.group.rotation.y += turn * (this.reduced() ? 1 : 1 - Math.exp(-dt * TURN_SPEED));

		if (this.reduced()) {
			this.group.position.copy(target);
			this.advance();

			return;
		}

		const move = Math.min(step, distance);

		if (distance > 1e-4) this.group.position.addScaledVector(to.normalize(), move);

		this.leg += move * 5.2;
		this.stride = Math.min(1, this.stride + dt * 5);

		if (distance - move < 0.02) this.advance();

		this.pose();
	}

	private advance() {
		this.routeIndex++;

		if (this.routeIndex < this.route.length) return;

		if (this.phase === 'leaving') {
			// Through the door and out of sight.
			this.phase = 'away';
			this.group.visible = false;
			this.stride = 0;
			this.pose(0);
			this.onLeft();

			return;
		}

		// Arrived behind the chair: turn to face the desk and sit.
		this.phase = 'sitting';
		this.sit = 0;
		this.sitFrom.copy(this.group.position);
		this.group.rotation.y = Math.atan2(this.forward.x, this.forward.z);
		this.stride = 0;
	}

	private sitDown(dt: number) {
		this.sit = Math.min(1, this.sit + (this.reduced() ? 1 : dt / SIT_TIME));

		const eased = this.settle();

		if (this.sit >= 1) {
			this.phase = 'seated';
			this.onSeated();
			// From here he rides with the chair, so spinning it takes him along.
			this.chair.add(this.group);
			this.group.position.set(0, SEATED_HIP - HIP, -0.03);
			this.group.rotation.set(0, 0, 0);
		}

		this.pose(eased);
	}

	/** Getting up is sitting down backwards: the chair rolls back in as he steps away from it. */
	private standUp(dt: number) {
		this.sit = Math.max(0, this.sit - (this.reduced() ? 1 : dt / SIT_TIME));

		const eased = this.settle();

		if (this.sit <= 0) {
			this.phase = 'leaving';
			this.leg = 0;
			this.stride = 0;
			this.route = this.leaveRoute;
			this.routeIndex = 0;
		}

		this.pose(eased);
	}

	/** Places the chair and him for the current point (`this.sit`) of sitting down. Returns the eased point. */
	private settle(): number {
		const eased = this.sit * this.sit * (3 - 2 * this.sit);

		// The chair rolls out, he steps back onto it, then it rolls in as he settles.
		const pull = Math.sin(Math.min(1, eased * 1.6) * Math.PI * 0.5) * CHAIR_PULL;
		const settle = eased > 0.7 ? (eased - 0.7) / 0.3 : 0;

		this.chair.position
			.copy(this.chairHome)
			.addScaledVector(this.forward, -(pull - settle * CHAIR_PULL * 0.3));

		const seatAt = this.chair.position.clone().addScaledVector(this.forward, -0.03);

		this.group.position.lerpVectors(this.sitFrom, seatAt, eased);
		this.group.position.y = eased * (SEATED_HIP - HIP);

		return eased;
	}

	// ---------- Posing ----------

	/** Poses the limbs for walking (`seated` 0) through to sitting at the desk (`seated` 1). */
	private pose(seated = 0) {
		const swing = Math.sin(this.leg) * 0.7 * this.stride * (1 - seated);
		const bob = Math.abs(Math.sin(this.leg)) * 0.025 * this.stride * (1 - seated);

		// Legs: thighs swing when walking and lie flat on the seat when sitting.
		const thigh = MathUtils.lerp(0, -Math.PI / 2 + 0.06, seated);
		const shin = MathUtils.lerp(0, Math.PI / 2 + 0.1, seated);

		this.legs.forEach(({ pivot, lower }, index) => {
			const side = index === 0 ? 1 : -1;
			const phase = swing * side;

			pivot.rotation.x = thigh + phase;
			lower.rotation.x = shin + Math.max(0, -phase) * 0.9 * (1 - seated);
		});

		// Arms swing against the legs, then reach for the keyboard.
		this.arms.forEach(({ pivot, lower }, index) => {
			const side = index === 0 ? 1 : -1;

			pivot.rotation.x = MathUtils.lerp(-swing * side * 0.8, -0.35, seated);
			pivot.rotation.z = MathUtils.lerp(side * 0.06, side * -0.08, seated);
			lower.rotation.x = MathUtils.lerp(-0.1, -0.75, seated);
		});

		this.body.position.y = HIP + bob;
		this.body.rotation.x = seated * 0.06;
		// Laughing: a little bounce of the head.
		this.head.rotation.z = Math.sin(this.leg * 0.5) * 0.04 * this.stride;
	}

	private sync() {
		this.pose(this.phase === 'seated' ? 1 : 0);
	}

	// ---------- Model ----------

	private material(res: Resources, color: string, roughness = 0.8): MeshStandardMaterial {
		const material = res.track(new MeshStandardMaterial({ color, roughness }));

		material.clippingPlanes = [this.clip];
		material.clipShadows = true;

		return material;
	}

	private box(
		res: Resources,
		parent: Object3D,
		size: [number, number, number],
		position: [number, number, number],
		material: MeshStandardMaterial,
		radius = 0.02
	): Mesh {
		const [w, h, d] = size;
		const mesh = new Mesh(
			radius
				? res.geometry(
						`visitor:r:${w}:${h}:${d}:${radius}`,
						() => new RoundedBoxGeometry(w, h, d, 3, radius)
					)
				: res.geometry(`visitor:b:${w}:${h}:${d}`, () => new BoxGeometry(w, h, d)),
			material
		);

		mesh.position.set(...position);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		parent.add(mesh);

		return mesh;
	}

	private build(res: Resources) {
		const skin = this.material(res, '#d9a47f', 0.7);
		const tee = this.material(res, '#17171a', 0.92);
		const joggers = this.material(res, '#222226', 0.95);
		const cap = this.material(res, '#101012', 0.9);
		const shoe = this.material(res, '#2b2b30', 0.7);
		const sole = this.material(res, '#e9e6df', 0.8);
		const mark = this.material(res, '#7e6b8e', 0.6);
		const dark = this.material(res, '#1a1214', 0.6);
		const teeth = this.material(res, '#f4f1ea', 0.5);

		this.group.add(this.body);

		// Legs hang from the hips: thigh, then a knee that bends the shin and shoe.
		for (const side of [1, -1]) {
			const pivot = new Group();
			const lower = new Group();

			pivot.position.set(side * 0.095, 0, 0);
			this.box(res, pivot, [0.15, THIGH + 0.02, 0.17], [0, -THIGH / 2, 0], joggers, 0.05);
			lower.position.set(0, -THIGH, 0);
			this.box(res, lower, [0.125, SHIN - 0.06, 0.14], [0, -(SHIN - 0.06) / 2, 0], joggers, 0.045);
			this.box(res, lower, [0.13, 0.07, 0.27], [0, -SHIN + 0.035, 0.05], shoe, 0.03);
			this.box(res, lower, [0.135, 0.02, 0.28], [0, -SHIN + 0.01, 0.05], sole, 0.008);
			pivot.add(lower);
			this.body.add(pivot);
			this.legs.push({ pivot, lower });
		}

		// Torso, shoulders a little broader than the waist.
		this.box(res, this.body, [0.36, 0.2, 0.2], [0, 0.1, 0], joggers, 0.05);
		this.box(res, this.body, [0.42, 0.5, 0.24], [0, 0.42, 0], tee, 0.07);
		// A small print on the chest.
		this.box(res, this.body, [0.07, 0.08, 0.01], [0.1, 0.52, 0.123], mark, 0.012);
		this.box(
			res,
			this.body,
			[0.075, 0.012, 0.008],
			[0.1, 0.45, 0.124],
			this.material(res, '#9a96a2'),
			0.004
		);

		// Arms: a black sleeve, then a bare forearm and hand that bend at the elbow.
		for (const side of [1, -1]) {
			const pivot = new Group();
			const lower = new Group();

			pivot.position.set(side * 0.27, 0.62, 0);
			this.box(res, pivot, [0.13, 0.25, 0.14], [0, -0.1, 0], tee, 0.05);
			lower.position.set(0, -0.22, 0);
			this.box(res, lower, [0.1, 0.26, 0.11], [0, -0.12, 0], skin, 0.04);
			this.box(res, lower, [0.09, 0.09, 0.07], [0, -0.28, 0.01], skin, 0.03);
			pivot.add(lower);
			this.body.add(pivot);
			this.arms.push({ pivot, lower });
		}

		// Head: neck, face, cap.
		this.head.position.set(0, 0.69, 0);
		this.body.add(this.head);
		// The neck reaches from inside the shirt collar up into the head.
		this.box(res, this.head, [0.1, 0.11, 0.1], [0, 0.03, 0], skin, 0.03);
		this.box(res, this.head, [0.2, 0.24, 0.22], [0, 0.2, 0.01], skin, 0.07);
		// Squinting, laughing eyes and a wide grin.
		for (const x of [-0.05, 0.05]) {
			this.box(res, this.head, [0.04, 0.012, 0.01], [x, 0.225, 0.123], dark, 0.004);
		}

		this.box(res, this.head, [0.1, 0.04, 0.01], [0, 0.145, 0.123], dark, 0.012);
		this.box(res, this.head, [0.085, 0.022, 0.012], [0, 0.152, 0.126], teeth, 0.008);
		// Ears.
		for (const x of [-0.108, 0.108])
			this.box(res, this.head, [0.025, 0.06, 0.04], [x, 0.2, 0], skin, 0.01);

		// The cap: a rounded crown, a stiff curved peak, and a short band round the back.
		this.box(res, this.head, [0.225, 0.1, 0.245], [0, 0.325, 0.0], cap, 0.045);
		this.box(res, this.head, [0.215, 0.05, 0.12], [0, 0.275, -0.07], cap, 0.02);
		this.box(res, this.head, [0.2, 0.014, 0.13], [0, 0.285, 0.15], cap, 0.006).rotation.x = 0.12;
		this.box(
			res,
			this.head,
			[0.06, 0.05, 0.01],
			[0, 0.34, 0.126],
			this.material(res, '#1b1b1f'),
			0.004
		);
	}
}
