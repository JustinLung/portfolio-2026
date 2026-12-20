/**
 * The office's fixed arrangement. Pure data with no Three.js imports. Units are metres.
 *
 * Two kinds of piece: furniture stands on the floor (x/z and a turn), wall pieces hang on a wall
 * (which wall, how far along it, how high).
 */

import { content } from './content';

export const ROOM = { width: 4, depth: 5, height: 2.7 } as const;

export const ITEM_IDS = [
	'desk',
	'chair',
	'dresser',
	'wardrobe',
	'rug',
	'kallax',
	'lowdrawer',
	'floorlamp',
	'ceilinglight'
] as const;
export const WALL_ITEM_IDS = [
	'window',
	'shelf',
	'tv',
	'painting',
	'radiator',
	'door',
	'poster',
	'lightswitch'
] as const;

export type ItemId = (typeof ITEM_IDS)[number];
export type WallItemId = (typeof WALL_ITEM_IDS)[number];
export type PieceId = ItemId | WallItemId;
export type WallId = 'back' | 'left' | 'right' | 'front';

export type Placement = {
	/** Centre of the footprint. */
	x: number;
	z: number;
	/** Radians about the vertical axis. */
	rotation: number;
};

export type WallPlacement = {
	wall: WallId;
	/** Distance along the wall from its middle, to the right as seen from inside the room. */
	u: number;
	/** Height of the piece's anchor above the floor. */
	y: number;
};

export type Layout = {
	floor: Record<ItemId, Placement>;
	wall: Record<WallItemId, WallPlacement>;
};

const QUARTER = Math.PI / 2;

/** The arrangement, read from `office.json` (rotations there are in degrees). */
export const LAYOUT: Layout = {
	floor: Object.fromEntries(
		ITEM_IDS.map((id) => {
			const { x, z, rotation } = content.layout.floor[id];

			return [id, { x, z, rotation: (rotation * Math.PI) / 180 }];
		})
	) as Layout['floor'],
	wall: Object.fromEntries(
		WALL_ITEM_IDS.map((id) => [id, { ...content.layout.wall[id] }])
	) as Layout['wall']
};

/** Where a point on a wall's inner face is in the room, and which way the wall looks (yaw). */
export function wallToWorld(wall: WallId, u: number, y: number) {
	const { width: W, depth: D } = ROOM;

	switch (wall) {
		case 'back':
			return { x: u, y, z: -D / 2, yaw: 0 };
		case 'left':
			return { x: -W / 2, y, z: -u, yaw: QUARTER };
		case 'right':
			return { x: W / 2, y, z: u, yaw: -QUARTER };
		case 'front':
			return { x: -u, y, z: D / 2, yaw: Math.PI };
	}
}
