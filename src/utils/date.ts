const shortDateFormatter = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'short',
	year: 'numeric'
});

export function formatShortDate(value: string | Date): string {
	return shortDateFormatter.format(typeof value === 'string' ? new Date(value) : value);
}

const relativeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * 24 * 60 * 60 * 1000],
	['month', 30 * 24 * 60 * 60 * 1000],
	['week', 7 * 24 * 60 * 60 * 1000],
	['day', 24 * 60 * 60 * 1000],
	['hour', 60 * 60 * 1000],
	['minute', 60 * 1000]
];

/** "3 hours ago", "yesterday", "2 weeks ago". Anything under a minute is "just now". */
export function formatRelativeTime(value: string | Date, now = Date.now()): string {
	const elapsed = now - (typeof value === 'string' ? new Date(value) : value).getTime();

	for (const [unit, size] of UNITS) {
		if (Math.abs(elapsed) >= size)
			return relativeFormatter.format(-Math.round(elapsed / size), unit);
	}

	return 'just now';
}
