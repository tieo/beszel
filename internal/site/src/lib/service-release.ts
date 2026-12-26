// The hub and the page can both identify as the same upstream release.
// Retry a stale entry document only once, even during a rolling update.
export function servicesUpdateURL(href: string, current: string, revision: string) {
	if (!current || revision === current || !/^[a-f0-9]{24}$/.test(revision)) return
	const url = new URL(href)
	const requested = url.searchParams.get("ui")
	if (requested && requested !== current) return
	url.searchParams.set("tab", "services")
	url.searchParams.set("ui", revision)
	return url
}
