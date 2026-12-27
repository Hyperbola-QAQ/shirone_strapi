<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import SearchPanel from "@components/atoms/blog/SearchPanel.svelte";
import MobileSearch from "@components/molecules/MobileSearch.svelte";
import SearchBar from "@components/molecules/SearchBar.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { onMount } from "svelte";
import type { SearchResultItem, SearchStatus } from "@/types/search";

type Hit = { url: string; title: string; description: string };
type Surface = "desktop" | "mobile";
type SearchState = { status: SearchStatus; results: SearchResultItem[] };

let keywordDesktop = "";
let keywordMobile = "";
let desktopExpanded = false;
let mobileOpen = false;
let panels: Record<Surface, SearchState> = {
	desktop: { status: "idle", results: [] },
	mobile: { status: "idle", results: [] },
};
const pending: Partial<Record<Surface, AbortController>> = {};
const timers: Partial<Record<Surface, ReturnType<typeof setTimeout>>> = {};

$: desktopOpen = panels.desktop.status !== "idle";
$: panelClass = `float-panel absolute md:w-[30rem] top-20 left-4 md:left-[unset] right-4${desktopOpen ? "" : " float-panel-closed"}`;

function escapeHtml(text: string) {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// SearchResults uses {@html}. Only our own highlight tags may be markup.
function asResult({ url, title, description }: Hit, query: string): SearchResultItem {
	const excerpt = description.split(query).map(escapeHtml).join(`<mark>${escapeHtml(query)}</mark>`);
	return { url, title, excerpt };
}

function cancel(surface: Surface) {
	clearTimeout(timers[surface]);
	pending[surface]?.abort();
	delete pending[surface];
}

function search(keyword: string, surface: Surface) {
	cancel(surface);
	const query = keyword.trim();
	if (!query) {
		panels[surface] = { status: "idle", results: [] };
		return;
	}

	panels[surface] = { status: "loading", results: [] };
	const controller = new AbortController();
	pending[surface] = controller;
	const { signal } = controller;
	timers[surface] = setTimeout(async () => {
		try {
			const response = await fetch("/api/search/?" + new URLSearchParams({ q: query }), { signal });
			if (!response.ok) throw new Error("Search unavailable");
			const { hits }: { hits: Hit[] } = await response.json();
			if (signal.aborted) return;
			const results = hits.map((hit) => asResult(hit, query));
			panels[surface] = { status: results.length ? "results" : "empty", results };
		} catch {
			if (!signal.aborted) panels[surface] = { status: "error", results: [] };
		} finally {
			if (pending[surface] === controller) delete pending[surface];
		}
	}, 200);
}

function clearDesktopSearch(collapse: boolean) {
	cancel("desktop");
	keywordDesktop = "";
	if (collapse) desktopExpanded = false;
}

function closeMobileSearch() {
	if (!mobileOpen) return;
	cancel("mobile");
	mobileOpen = false;
	keywordMobile = "";
	document.getElementById("search-switch")?.focus();
}

onMount(() => {
	const dismiss = () => {
		clearDesktopSearch(true);
		closeMobileSearch();
	};
	const handleDocumentClick = (event: MouseEvent) => {
		if (!desktopOpen) return;
		const inside = event.composedPath().some(
			(node) => node instanceof HTMLElement &&
				(node.id === "search-panel" || node.classList.contains("top-app-bar__search-shell")),
		);
		if (!inside) clearDesktopSearch(true);
	};
	const handleKeydown = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || mobileOpen || !desktopOpen) return;
		event.preventDefault();
		clearDesktopSearch(false);
		document.getElementById("search-input-desktop")?.focus();
	};
	document.addEventListener("click", handleDocumentClick);
	document.addEventListener("keydown", handleKeydown);
	document.addEventListener("swup:visit:start", dismiss);
	return () => {
		document.removeEventListener("click", handleDocumentClick);
		document.removeEventListener("keydown", handleKeydown);
		document.removeEventListener("swup:visit:start", dismiss);
		cancel("desktop");
		cancel("mobile");
	};
});

$: if (typeof window !== "undefined") search(keywordDesktop, "desktop");
$: if (typeof window !== "undefined") search(keywordMobile, "mobile");
</script>

<SearchBar
	bind:value={keywordDesktop}
	bind:expanded={desktopExpanded}
	id="search-input-desktop"
	name="search-desktop"
	placeholder={i18n(I18nKey.search)}
	oncollapse={() => clearDesktopSearch(true)}
/>

<IconButton
	icon="material-symbols:search"
	label={i18n(I18nKey.search)}
	id="search-switch"
	size="small"
	shape="round"
	ariaExpanded={mobileOpen}
	ariaControls="mobile-search"
	onclick={() => (mobileOpen = true)}
	class="search-switch lg:!hidden"
/>

<SearchPanel
	id="search-panel"
	class={panelClass}
	open={desktopOpen}
	status={panels.desktop.status}
	results={panels.desktop.results}
	onretry={() => search(keywordDesktop, "desktop")}
	onresultclick={() => setTimeout(() => clearDesktopSearch(true), 0)}
/>

<MobileSearch
	open={mobileOpen}
	bind:query={keywordMobile}
	status={panels.mobile.status}
	results={panels.mobile.results}
	onclose={() => closeMobileSearch()}
	onretry={() => search(keywordMobile, "mobile")}
	onresultclick={() => closeMobileSearch()}
/>

<style lang="stylus">
:global(.search-switch)
	min-width: 48px
	min-height: 48px
</style>
