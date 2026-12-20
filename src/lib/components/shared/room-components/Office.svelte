<script lang="ts">
	import { untrack } from 'svelte';
	import {
		finePointer,
		prefersReducedMotion,
		readReducedMotion,
		settings
	} from '$lib/settings.svelte';
	import { playKnock, playSfx } from '$lib/sfx.svelte';
	import type { OfficeScene } from './officeScene';
	import { content, fill, type TooltipId } from './content';
	import { LIGHTING, PHASES, PHASE_LABELS, currentPhase, type DayPhase } from './timeOfDay';

	type Status = 'idle' | 'loading' | 'ready' | 'unavailable';

	const { copy, tooltips } = content;
	const pieceIds = Object.keys(tooltips) as TooltipId[];

	let section = $state<HTMLElement>();
	let host = $state<HTMLElement>();
	let stage = $state<HTMLElement>();
	let fullscreen = $state(false);
	/** Some browsers (iPhone Safari) cannot put an element in full screen: then there is no button. */
	let canFullscreen = $state(false);
	let near = $state(false);
	let status = $state<Status>('idle');
	let scene = $state.raw<OfficeScene>();
	/** The visitor's own time of day, until they pick one with the Sky button. */
	const realPhase = currentPhase();
	let phase = $state<DayPhase>(realPhase);
	let lampOn = $state(LIGHTING[realPhase].lampDefault);
	let tvOn = $state(false);
	let ceilingOn = $state(false);
	let announcement = $state('');
	let consoleOn = $state(false);
	let anyOpen = $state(false);
	let hover = $state<{ id: string; piece: string; x: number; y: number; width: number } | null>(
		null
	);
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;
	/** The entrance plays once per visit, even if the scene is rebuilt (a quality change). */
	let entrancePlayed = false;
	/** Shows the "someone is knocking" note for a few seconds after a knock. */
	let knocking = $state(false);
	let knockTimeout: ReturnType<typeof setTimeout> | undefined;
	let stopWatching: (() => void) | undefined;

	// Load nothing until the section is close to the viewport.
	$effect(() => {
		if (near || !section) return;

		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry?.isIntersecting) near = true;
			},
			{ rootMargin: '300px 0px' }
		);

		observer.observe(section);

		return () => observer.disconnect();
	});

	// (Re)create the scene whenever the visitor changes the quality setting.
	$effect(() => {
		const quality = settings.quality;

		if (!near || !host) return;

		if (quality === 'off') {
			status = 'unavailable';
			return;
		}

		const container = host;
		let cancelled = false;
		let created: OfficeScene | undefined;

		status = 'loading';

		import('./officeScene')
			.then(({ OfficeScene }) => {
				if (cancelled) return;

				created = new OfficeScene({
					host: container,
					quality,
					reducedMotion: readReducedMotion(),
					lampOn: untrack(() => lampOn),
					ceilingOn: untrack(() => ceilingOn),
					tvOn: untrack(() => tvOn),
					phase: untrack(() => phase),
					entrance: !entrancePlayed,
					label: copy.description,
					onSwitch: (key) =>
						({ tv: toggleTv, console: toggleConsole, lamp: toggleLamp, ceiling: toggleCeiling })[
							key
						](),
					onMove: (key, open) => {
						playSfx(open ? 'toggle-on' : 'close');
						const text = fill(
							open ? copy.announce.opened : copy.announce.closed,
							titleOf(key.split(':')[0])
						);

						announcement = text.charAt(0).toUpperCase() + text.slice(1);
						anyOpen = scene?.anyOpen ?? true;
					},
					onKnock: (first) => {
						playKnock();
						knocking = true;
						clearTimeout(knockTimeout);
						knockTimeout = setTimeout(() => (knocking = false), 3500);
						if (first) announcement = copy.announce.knock;
					},
					onStand: () => {
						if (untrack(() => consoleOn)) toggleConsole();
						announcement = copy.announce.leave;
					},
					onSendOff: () => playSfx('select'),
					onSit: () => {
						if (!untrack(() => consoleOn)) toggleConsole();
					},
					onSpin: () => {
						playSfx('select');
						announcement = copy.announce.chair;
					},
					onHover: showTooltip,
					onContextLost: () => {
						status = 'unavailable';
						scene = undefined;
					}
				});
				scene = created;
				watchEntrance(created);
				status = 'ready';
			})
			.catch((error: unknown) => {
				// No WebGL, or the chunk failed to load: the text description stands in.
				if (!cancelled) {
					console.warn('The office could not start', error);
					status = 'unavailable';
				}
			});

		return () => {
			cancelled = true;
			stopWatching?.();
			created?.dispose();
			scene = undefined;
		};
	});

	/** Plays the entrance when the room is actually on screen, not merely close to it. */
	function watchEntrance(target: OfficeScene) {
		if (entrancePlayed || !host) return;

		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry?.isIntersecting) return;

				entrancePlayed = true;
				observer.disconnect();
				target.playEntrance();
			},
			{ threshold: 0.35 }
		);

		observer.observe(host);
		stopWatching = () => observer.disconnect();
	}

	$effect(() => {
		scene?.setReducedMotion(prefersReducedMotion());
	});

	$effect(() => {
		scene?.setLamp(lampOn);
	});

	$effect(() => {
		scene?.setCeiling(ceilingOn);
	});

	$effect(() => {
		scene?.setTv(tvOn);
	});

	$effect(() => {
		scene?.setPhase(phase);
	});

	$effect(() => {
		scene?.setConsole(consoleOn);
	});

	/** Hover (mouse) shows the tooltip while the pointer is over a piece; a tap (touch) shows it for a few seconds. */
	function showTooltip(next: typeof hover) {
		clearTimeout(hoverTimer);
		hover = next;

		if (next && !finePointer.current) hoverTimer = setTimeout(() => (hover = null), 3500);
	}

	const titleOf = (id: string) => tooltips[id as TooltipId]?.title.toLowerCase() ?? id;

	function toggleConsole() {
		consoleOn = !consoleOn;

		playSfx(consoleOn ? 'toggle-on' : 'toggle-off');
		announcement = consoleOn ? copy.announce.consoleOn : copy.announce.consoleOff;
	}

	function toggleAll() {
		anyOpen = !anyOpen;
		scene?.setAllOpen(anyOpen);
		playSfx(anyOpen ? 'toggle-on' : 'close');
		announcement = anyOpen ? copy.announce.allOpened : copy.announce.allClosed;
	}

	function toggleCeiling() {
		ceilingOn = !ceilingOn;
		playSfx(ceilingOn ? 'toggle-on' : 'toggle-off');
		announcement = ceilingOn ? copy.announce.ceilingOn : copy.announce.ceilingOff;
	}

	function toggleLamp() {
		lampOn = !lampOn;
		playSfx(lampOn ? 'toggle-on' : 'toggle-off');
		announcement = lampOn ? copy.announce.lampOn : copy.announce.lampOff;
	}

	function toggleTv() {
		tvOn = !tvOn;
		playSfx(tvOn ? 'toggle-on' : 'toggle-off');
		announcement = tvOn ? copy.announce.tvOn : copy.announce.tvOff;
	}

	function cycleSky() {
		phase = PHASES[(PHASES.indexOf(phase) + 1) % PHASES.length];
		lampOn = LIGHTING[phase].lampDefault;
		playSfx('select');
		announcement = fill(copy.announce.sky, PHASE_LABELS[phase]);
	}

	async function toggleFullscreen() {
		try {
			if (document.fullscreenElement) await document.exitFullscreen();
			else await stage?.requestFullscreen();
		} catch {
			// Refused (a permissions policy, or the browser said no): stay as we are.
		}
	}

	$effect(() => {
		canFullscreen = document.fullscreenEnabled;

		const sync = () => {
			const now = document.fullscreenElement === stage;

			if (now === fullscreen) return;

			fullscreen = now;
			announcement = now ? copy.announce.fullscreen : copy.announce.exitFullscreen;
		};

		document.addEventListener('fullscreenchange', sync);

		return () => document.removeEventListener('fullscreenchange', sync);
	});

	function zoom(factor: number) {
		scene?.zoomBy(factor);
		playSfx('select');
	}

	function resetView() {
		scene?.resetView();
		announcement = copy.announce.viewReset;
	}
</script>

<!--
	@component
	The 3D office on the About page. Loads Three.js only when it nears the viewport, and falls back
	to a text description when WebGL is off or unavailable.
-->
<section id="office" class="office" aria-labelledby="office-title" bind:this={section}>
	<div class="office__intro">
		<p class="office__eyebrow font-small">{copy.eyebrow}</p>
		<h2 id="office-title" class="office__title">{copy.title}</h2>
		<p class="office__lede">{copy.lede}</p>
	</div>

	<div class="office__stage" class:office__stage--ready={status === 'ready'} bind:this={stage}>
		<div class="office__canvas" bind:this={host}></div>

		{#if hover}
			{@const tip = tooltips[hover.id as TooltipId] ?? tooltips[hover.piece as TooltipId]}
			<div
				class="office__tooltip"
				class:office__tooltip--flip={hover.x > hover.width * 0.6}
				style="left: {hover.x}px; top: {hover.y}px"
				aria-hidden="true"
			>
				<strong>{tip.title}</strong>
				<span>{tip.text}</span>
			</div>
		{/if}

		{#if status === 'ready'}
			{#if knocking}
				<p class="office__knock" aria-hidden="true">{copy.buttons.knockNote}</p>
			{/if}

			<div class="office__zoom">
				<button
					type="button"
					class="office__action office__action--icon"
					aria-label={copy.buttons.zoomIn}
					onclick={() => zoom(0.8)}
					data-uisfx-hover="hover"
				>
					+
				</button>
				<button
					type="button"
					class="office__action office__action--icon"
					aria-label={copy.buttons.zoomOut}
					onclick={() => zoom(1.25)}
					data-uisfx-hover="hover"
				>
					−
				</button>
				{#if canFullscreen}
					<button
						type="button"
						class="office__action office__action--icon"
						aria-label={fullscreen ? copy.buttons.exitFullscreen : copy.buttons.fullscreen}
						aria-pressed={fullscreen}
						onclick={toggleFullscreen}
						data-uisfx-hover="hover"
					>
						<svg
							viewBox="0 0 24 24"
							width="18"
							height="18"
							aria-hidden="true"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						>
							{#if fullscreen}
								<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
							{:else}
								<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
							{/if}
						</svg>
					</button>
				{/if}
			</div>

			<div class="office__controls">
				<button
					type="button"
					class="office__action"
					aria-pressed={lampOn}
					onclick={toggleLamp}
					data-uisfx-hover="hover"
				>
					{copy.buttons.lamp}
				</button>
				<button
					type="button"
					class="office__action"
					aria-pressed={ceilingOn}
					onclick={toggleCeiling}
					data-uisfx-hover="hover"
				>
					{copy.buttons.ceiling}
				</button>
				<button
					type="button"
					class="office__action"
					aria-pressed={tvOn}
					onclick={toggleTv}
					data-uisfx-hover="hover"
				>
					{copy.buttons.tv}
				</button>
				<button
					type="button"
					class="office__action"
					aria-pressed={consoleOn}
					onclick={toggleConsole}
					data-uisfx-hover="hover"
				>
					{copy.buttons.console}
				</button>
				<button type="button" class="office__action" onclick={toggleAll} data-uisfx-hover="hover">
					{anyOpen ? copy.buttons.closeAll : copy.buttons.openAll}
				</button>
				<button type="button" class="office__action" onclick={cycleSky} data-uisfx-hover="hover">
					{fill(copy.buttons.sky, PHASE_LABELS[phase])}
				</button>
				<button type="button" class="office__action" onclick={resetView} data-uisfx-hover="hover">
					{copy.buttons.resetView}
				</button>
			</div>
		{/if}

		{#if status !== 'ready'}
			<div class="office__placeholder">
				{#if status === 'unavailable'}
					<p>{copy.description}</p>
				{:else}
					<p>{copy.loading}</p>
				{/if}
			</div>
		{/if}
	</div>

	<ul class="visually-hidden" aria-label={copy.tooltipListLabel}>
		{#each pieceIds as id (id)}
			<li>{tooltips[id].title}: {tooltips[id].text}</li>
		{/each}
	</ul>

	<p class="visually-hidden" role="status" aria-live="polite">{announcement}</p>
</section>

<style>
	.office {
		margin-top: 128px;
		scroll-margin-top: calc(var(--header-height) + 32px);

		.office__intro {
			display: grid;
			gap: 12px;
			max-width: 640px;
			margin-bottom: 32px;
		}

		.office__eyebrow {
			margin: 0;
			color: var(--color-quaternary);
			text-transform: uppercase;
			letter-spacing: 0.08em;
		}

		.office__title,
		.office__lede {
			margin: 0;
		}

		.office__lede {
			color: var(--color-quaternary);
		}

		.office__stage {
			position: relative;
			overflow: hidden;
			aspect-ratio: 3 / 4;
			max-height: calc(85 * var(--svh));
			width: 100%;
			border: 1px solid color-mix(in srgb, var(--color-quaternary) 30%, transparent);
			border-radius: 8px;
			background:
				radial-gradient(
					ellipse at 50% 60%,
					color-mix(in srgb, var(--color-white) 7%, transparent),
					transparent 70%
				),
				var(--color-neutral-900);

			@media (--viewport-md-up) {
				aspect-ratio: 4 / 3;
			}
		}

		.office__canvas {
			position: absolute;
			inset: 0;
			opacity: 0;
			transition: opacity 500ms var(--easeOutExpo);

			@media (--motion-reduce) {
				transition: none;
			}

			& :global(canvas) {
				display: block;
				width: 100%;
				height: 100%;
				touch-action: pan-y;
				outline-offset: -3px;

				&:focus-visible {
					outline: 2px solid var(--accent);
				}
			}
		}

		.office__stage--ready .office__canvas {
			opacity: 1;
		}

		.office__placeholder {
			position: absolute;
			inset: 0;
			display: grid;
			place-items: center;
			padding: 24px;
			color: var(--color-quaternary);
			text-align: center;

			p {
				max-width: 46ch;
				margin: 0;
			}
		}

		.office__tooltip {
			position: absolute;
			z-index: 2;
			display: grid;
			gap: 2px;
			max-width: 240px;
			padding: 10px 14px;
			border: 1px solid color-mix(in srgb, var(--color-quaternary) 50%, transparent);
			border-radius: 8px;
			background: color-mix(in srgb, var(--color-neutral-900) 92%, transparent);
			color: var(--color-white);
			font-size: 0.8125rem;
			line-height: 1.4;
			pointer-events: none;
			transform: translate(14px, 14px);

			&.office__tooltip--flip {
				transform: translate(calc(-100% - 14px), 14px);
			}

			strong {
				font-weight: 600;
			}

			span {
				color: var(--color-quaternary);
			}
		}

		/* Sits on the bottom edge of the canvas. Only the buttons take the pointer, so the room can
		   still be dragged around them. */
		.office__controls {
			position: absolute;
			inset: auto 0 0;
			z-index: 3;
			display: flex;
			align-items: center;
			gap: 8px;
			padding: 12px;
			overflow-x: auto;
			scrollbar-width: none;
			pointer-events: none;

			@media (--viewport-md-up) {
				flex-wrap: wrap;
				justify-content: center;
				overflow: visible;
			}

			& > * {
				flex: none;
				pointer-events: auto;
			}
		}

		.office__action {
			padding-inline: 18px;
			min-height: 44px;
			border: 1px solid color-mix(in srgb, var(--color-quaternary) 50%, transparent);
			border-radius: 999px;
			background: color-mix(in srgb, var(--color-neutral-900) 72%, transparent);
			backdrop-filter: blur(8px);
			color: var(--color-white);
			font: inherit;
			font-size: 0.8125rem;
			cursor: pointer;
			transition:
				background-color 250ms var(--easeOutExpo),
				color 250ms var(--easeOutExpo),
				border-color 250ms var(--easeOutExpo),
				transform 250ms var(--easeOutExpo);

			&:active:not(:disabled) {
				transform: scale(0.96);
			}

			&:focus-visible {
				outline: 2px solid var(--accent);
				outline-offset: 2px;
			}

			&:disabled {
				opacity: 0.4;
				cursor: not-allowed;
			}

			@media (hover: hover) {
				&:hover:not(:disabled) {
					border-color: var(--color-white);
				}
			}

			@media (--motion-reduce) {
				transition: none;
			}
		}

		.office__action--icon {
			display: grid;
			place-items: center;
			width: 44px;
			padding: 0;
			font-size: 1.25rem;
			line-height: 1;
		}

		.office__knock {
			position: absolute;
			inset: 12px auto auto 12px;
			z-index: 3;
			margin: 0;
			padding: 10px 16px;
			border: 1px solid color-mix(in srgb, var(--color-quaternary) 50%, transparent);
			border-radius: 999px;
			background: color-mix(in srgb, var(--color-neutral-900) 72%, transparent);
			backdrop-filter: blur(8px);
			color: var(--color-white);
			font-size: 0.8125rem;
			pointer-events: none;
			animation: office-knock-in 400ms var(--easeOutExpo);

			@media (--motion-reduce) {
				animation: none;
			}
		}

		/* In full screen the stage fills the screen instead of keeping its page shape. */
		.office__stage:fullscreen {
			aspect-ratio: auto;
			max-height: none;
			border: 0;
			border-radius: 0;
		}

		.office__zoom {
			position: absolute;
			inset: 12px 12px auto auto;
			z-index: 3;
			display: grid;
			gap: 8px;
		}

		.office__action[aria-pressed='true'] {
			background-color: var(--color-white);
			border-color: var(--color-white);
			color: var(--color-primary);
		}
	}

	@keyframes office-knock-in {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
	}
</style>
