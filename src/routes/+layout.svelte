<script lang="ts">
	import { RSS_TITLE } from '../utils/site';
	import '../lib/css/app.css';
	import '../lib/css/normalize.css';
	import '../lib/css/colors.css';
	import '../lib/css/typography.css';
	import '../lib/css/variables.css';
	import '../lib/css/button.css';
	import '../utils/easter-egg';
	import appleTouchIcon from '$lib/assets/apple-touch-icon.png';
	import favicon from '$lib/assets/favicon.ico';
	import CustomCursor from '$lib/components/shared/ui/CustomCursor.svelte';
	import Footer from '$lib/components/layout/Footer.svelte';
	import Header from '$lib/components/layout/Header.svelte';
	import Lenis from '$lib/components/shared/ui/Lenis.svelte';
	import PageTransition from '$lib/components/shared/ui/PageTransition.svelte';
	import Toaster from '$lib/components/shared/ui/Toaster.svelte';
	import SiteLoader from '$lib/components/shared/ui/SiteLoader.svelte';
	import { initializeAnalytics } from '$lib/analytics';
	import { initializeSettings, settings } from '$lib/settings.svelte';
	import { initializeSfx, setSfxVolume, unlockSfx } from '$lib/sfx.svelte';
	import { initializeTheme } from '$lib/theme.svelte';
	import { onMount } from 'svelte';
	import SkipMainContent from '$lib/components/shared/ui/SkipMainContent.svelte';

	let { children } = $props();

	onMount(() => {
		initializeTheme();
		initializeAnalytics();
		initializeSettings();

		const destroySfx = initializeSfx(document);

		const unlock = () => {
			window.removeEventListener('pointerdown', unlock, true);
			window.removeEventListener('keydown', unlock, true);
			void unlockSfx();
		};

		window.addEventListener('pointerdown', unlock, { capture: true });
		window.addEventListener('keydown', unlock, { capture: true });

		return () => {
			window.removeEventListener('pointerdown', unlock, true);
			window.removeEventListener('keydown', unlock, true);
			void destroySfx();
		};
	});

	$effect(() => {
		document.documentElement.dataset.noise = settings.noise ? 'on' : 'off';
	});

	$effect(() => setSfxVolume(settings.volume));
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="apple-touch-icon" href={appleTouchIcon} />
	<link rel="alternate" type="application/rss+xml" title={RSS_TITLE} href="/rss.xml" />
</svelte:head>

<SiteLoader />
<Lenis />
<PageTransition />
<CustomCursor />
<Header />
<SkipMainContent />
<main id="main" class="container" tabindex="-1">
	{@render children()}
</main>
<Footer />
<Toaster />
