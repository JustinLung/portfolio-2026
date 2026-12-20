/**
 * Typed access to `office.json`, the one file that holds everything about the office that is meant
 * to be edited: copy, tooltips, the layout, the TV text, the day schedule and the lighting.
 */
import type { DayPhase } from './timeOfDay';
import data from './office.json';

export type TooltipId =
	| 'desk'
	| 'chair'
	| 'visitor'
	| 'dresser'
	| 'wardrobe'
	| 'rug'
	| 'kallax'
	| 'lowdrawer'
	| 'window'
	| 'shelf'
	| 'tv'
	| 'painting'
	| 'radiator'
	| 'door'
	| 'console'
	| 'lamp'
	| 'ceilinglight'
	| 'lightswitch'
	| 'curtains'
	| 'poster';

export type Tooltip = { title: string; text: string };

type Level = { hemisphere: number; sun: number };

export type PhaseLight = {
	hemisphereColor: string;
	groundColor: string;
	sunColor: string;
	sunPosition: [number, number, number];
	lampOff: Level;
	lampOn: Level;
	lampDefault: boolean;
};

export type OfficeContent = {
	copy: {
		eyebrow: string;
		title: string;
		lede: string;
		loading: string;
		description: string;
		tooltipListLabel: string;
		buttons: {
			lamp: string;
			ceiling: string;
			tv: string;
			console: string;
			sky: string;
			openAll: string;
			closeAll: string;
			resetView: string;
			knockNote: string;
			zoomIn: string;
			zoomOut: string;
			fullscreen: string;
			exitFullscreen: string;
		};
		announce: {
			lampOn: string;
			lampOff: string;
			ceilingOn: string;
			ceilingOff: string;
			tvOn: string;
			tvOff: string;
			consoleOn: string;
			consoleOff: string;
			opened: string;
			closed: string;
			allOpened: string;
			allClosed: string;
			chair: string;
			knock: string;
			fullscreen: string;
			exitFullscreen: string;
			leave: string;
			sky: string;
			viewReset: string;
		};
	};
	tooltips: Record<TooltipId, Tooltip>;
	tv: { title: string; subtitle: string; channel: string };
	console: { name: string; prompt: string; games: string[] };
	/** `image` is an optional URL (for example `/office/poster.jpg`) shown on the poster instead of the drawn art. */
	poster: { image: string };
	layout: {
		floor: Record<string, { x: number; z: number; rotation: number }>;
		wall: Record<string, { wall: 'back' | 'left' | 'right' | 'front'; u: number; y: number }>;
	};
	schedule: { moon: { from: number; to: number }; noon: { from: number; to: number } };
	lighting: Record<DayPhase, PhaseLight>;
	phaseLabels: Record<DayPhase, string>;
};

export const content = data as unknown as OfficeContent;

/** Fills `{phase}` (or `{name}`) in a line of copy. */
export const fill = (text: string, value: string) =>
	text.replaceAll('{phase}', value).replaceAll('{name}', value);
