/**
 * Time of day for the office: what the window shows and how the room is lit. Pure data, no
 * Three.js imports. The phase comes from the visitor's own clock.
 */

import { content } from './content';

export type DayPhase = 'day' | 'noon' | 'moon';

export const PHASES: readonly DayPhase[] = ['day', 'noon', 'moon'];

export const PHASE_LABELS = content.phaseLabels;

const within = (hour: number, { from, to }: { from: number; to: number }) =>
	from <= to ? hour >= from && hour < to : hour >= from || hour < to;

/** The sky for an hour of the visitor's clock, from the schedule in `office.json`. */
function phaseForHour(hour: number): DayPhase {
	if (within(hour, content.schedule.moon)) return 'moon';
	if (within(hour, content.schedule.noon)) return 'noon';

	return 'day';
}

export const currentPhase = (): DayPhase => phaseForHour(new Date().getHours());

export const LIGHTING = content.lighting;
export type { PhaseLight } from './content';
