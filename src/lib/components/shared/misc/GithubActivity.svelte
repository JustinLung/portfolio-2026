<script lang="ts">
	import { githubState, loadGithub } from '$lib/github.svelte';
	import { readReducedMotion } from '$lib/settings.svelte';
	import gsap from 'gsap';
	import { ScrollTrigger } from 'gsap/ScrollTrigger';
	import { onMount } from 'svelte';
	import { formatRelativeTime } from '../../../../utils/date';
	import { socialLinks } from '../../../../utils/links';

	gsap.registerPlugin(ScrollTrigger);

	let { title = 'What I’m building right now' }: { title?: string } = $props();

	const githubUrl = socialLinks.find(({ label }) => label === 'Github')?.href;
	const commits = $derived(githubState.data?.commits ?? []);

	// Relative times are computed in the browser, so they are never stale from a cached page.
	let now = $state(Date.now());

	/**
	 * Fades the header, rows, and button in as the section scrolls into view, like the latest-work
	 * section. Attached when the section mounts, which is after the data arrives.
	 */
	function reveal(section: HTMLElement) {
		if (readReducedMotion()) return;

		const context = gsap.context(() => {
			gsap
				.timeline({ scrollTrigger: { trigger: section, start: 'top 85%', once: true } })
				.from('.activity__header', { y: 32, opacity: 0, duration: 0.7, ease: 'power3.out' })
				.from(
					'.activity-item',
					{ y: 32, opacity: 0, duration: 0.6, stagger: 0.08, ease: 'power3.out' },
					'-=0.35'
				)
				.from('.activity__all', { y: 20, opacity: 0, duration: 0.5, ease: 'power2.out' }, '-=0.3');
		}, section);

		return () => context.revert();
	}

	onMount(() => {
		void loadGithub();

		const timer = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(timer);
	});
</script>

<!--
	@component
	The latest few public commits across my repos, shown as rows that match the work list. Loaded in
	the browser from `/github.json`; it is an enhancement, so with no data (loading, GitHub down, no
	commits) it renders nothing.
-->
{#if commits.length > 0}
	<section class="activity" aria-labelledby="activity-title" {@attach reveal}>
		<header class="activity__header">
			<span class="activity__eyebrow font-small">On GitHub</span>
			<h2 id="activity-title">{title}</h2>
		</header>

		<ul class="activity__list">
			{#each commits as commit (commit.sha)}
				<li class="activity-item">
					<!-- eslint-disable svelte/no-navigation-without-resolve -- external GitHub URLs -->
					<a
						class="activity-item__link"
						href={commit.url}
						target="_blank"
						rel="external noopener noreferrer"
						data-uisfx-hover="hover"
						data-uisfx="open"
					>
						<span class="activity-item__repo">{commit.repo}</span>
						<span class="activity-item__message">{commit.message}</span>
						<time class="activity-item__time" datetime={commit.date}>
							{formatRelativeTime(commit.date, now)}
						</time>
						<span class="visually-hidden"> (opens in a new tab)</span>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>

		{#if githubUrl}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- external GitHub URL -->
			<a
				class="activity__all button button--secondary"
				href={githubUrl}
				target="_blank"
				rel="external noopener noreferrer"
				data-uisfx-hover="hover"
				data-uisfx="open"
			>
				All repositories<span class="visually-hidden"> (opens in a new tab)</span>
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
	</section>
{/if}

<style>
	.activity {
		display: flex;
		flex-direction: column;
		gap: 24px;
		margin-top: 96px;
	}

	.activity__header {
		display: flex;
		flex-direction: column;
		gap: 8px;

		h2 {
			max-width: 480px;
			margin: 0;
		}
	}

	.activity__eyebrow {
		color: var(--color-quaternary);
	}

	.activity__list {
		display: grid;
		gap: 0;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Same row as the work list: hairline above, quiet secondary text, a fill that rises on hover. */
	.activity-item {
		position: relative;
		border-top: 1px solid var(--color-primary);

		.activity-item__link {
			position: relative;
			z-index: 1;
			display: grid;
			grid-template-columns: 1fr auto;
			gap: 6px 16px;
			width: 100%;
			padding: 16px 8px;
			color: var(--color-white);
			font-size: 0.875rem;
			text-decoration: none;

			&:focus-visible {
				outline: 2px solid var(--color-white);
				outline-offset: -2px;
			}

			.activity-item__repo {
				grid-row: 1;
				grid-column: 1;
				min-width: 0;
				overflow-wrap: anywhere;
				font-size: 1rem;
			}

			.activity-item__message,
			.activity-item__time {
				color: var(--color-quaternary);
			}

			.activity-item__message {
				grid-row: 2;
				grid-column: 1 / -1;
				min-width: 0;
				overflow-wrap: anywhere;
			}

			.activity-item__time {
				grid-row: 1;
				grid-column: 2;
				white-space: nowrap;
			}
		}
	}

	@media (--viewport-md-up) {
		.activity-item {
			&::before {
				position: absolute;
				inset: 0;
				z-index: 0;
				background-color: var(--color-white);
				content: '';
				pointer-events: none;
				transform: scaleY(0);
				transform-origin: bottom;
				transition: transform 450ms var(--easeOutExpo);
			}

			&:hover::before,
			&:focus-within::before {
				transform: scaleY(1);
			}

			&:hover .activity-item__link,
			&:hover .activity-item__message,
			&:hover .activity-item__time,
			&:focus-within .activity-item__link,
			&:focus-within .activity-item__message,
			&:focus-within .activity-item__time {
				color: var(--color-black);
			}

			.activity-item__link {
				display: flex;
				justify-content: space-between;
				gap: 16px;

				.activity-item__repo {
					flex: 1 1 0;
					font-size: inherit;
				}

				.activity-item__message {
					flex: 2 1 0;
				}

				.activity-item__time {
					flex: 0 1 8rem;
					text-align: right;
				}
			}
		}
	}

	@media (--motion-reduce) {
		.activity-item::before {
			transition-duration: 0.01ms;
		}
	}

	.activity__all {
		align-self: flex-start;
	}
</style>
