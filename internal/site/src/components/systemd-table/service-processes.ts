import type { ServiceProcess, ServiceWork, SystemdRecord } from "@/types"

const agents = new Set(["Muse", "Claude", "Codex", "agy", "opencode"])
const helpers = new Set(["chrome_crashpad_handler", "tini", "codex-code-mode-host"])
const python = /^python[.0-9]*$/

export function explanation(name: string) {
	switch (name) {
		case "agy":
			return "Antigravity"
		case "mcp-snooze":
			return "Starts agent tools on demand and stops them when idle"
		case "conmon":
			return "Monitors a Podman container"
		case "dbus-broker":
			return "Passes messages between apps"
		case "Xvfb":
			return "Virtual display for the browser"
		default:
			return ""
	}
}

export function searchTerms(query: string) {
	return query
		.toLowerCase()
		.split(/\s+/)
		.filter((t) => t.length >= 2)
}
function programMatches(p: ServiceProcess, terms: string[]) {
	return terms.some((t) => p.name.toLowerCase().includes(t) || explanation(p.name).toLowerCase().includes(t))
}

export function processMatches(p: ServiceProcess, terms: string[]) {
	return programMatches(p, terms) || terms.some((t) => p.groups?.some((g) => g.title.toLowerCase().includes(t)))
}

function inGroup(p: ServiceProcess, label: string) {
	return p.groups?.some((g) => g.title === label)
}

function containerName(work: ServiceWork) {
	return work.tasks?.find((task) => task.kind === "Container")?.project
}

// Prefer recognizable tools to their helpers, while keeping all programs in the sheet.
export function orderedProcesses(work: ServiceWork, terms: string[]) {
	const container = containerName(work)
	const rank = (p: ServiceProcess) => {
		if (programMatches(p, terms)) return 0
		if (agents.has(p.name) && inGroup(p, "T3 agents")) return 1
		if (container && inGroup(p, container) && !["bash", "sh", "tini"].includes(p.name)) return 1
		return processMatches(p, terms) ? 2 : 3
	}
	return [...(work.processes ?? [])].sort((a, b) => rank(a) - rank(b))
}

function counted(name: string, n: number) {
	return n > 1 ? name + " ×" + n : name
}

export function processSummary(service: SystemdRecord, query: string) {
	const w = service.work
	if (!w) return ""
	const terms = searchTerms(query)
	const all = orderedProcesses(w, terms)
	const hit = all.find((p) => p.name.toLowerCase() !== service.name.toLowerCase() && programMatches(p, terms))
	if (hit) return counted(hit.name, hit.count)
	if (w.kind === "Queue job" || w.kind === "GitHub Actions" || w.kind === "Emulator") return w.title || ""
	const server = all.find((p) => p.name === "t3")
	const sessions = w.tasks?.filter((j) => j.kind === "Session").length
	if (service.name === "t3code" && server && sessions)
		return counted(server.name, server.count) + " · " + sessions + (sessions === 1 ? " session" : " sessions")
	const container = containerName(w)
	if (container) {
		const members = all.filter((p) => inGroup(p, container) && !["bash", "sh", "tini", "conmon"].includes(p.name))
		const names = new Map<string, number>()
		for (const p of members) {
			const name = python.test(p.name) ? "Python" : p.name
			const count = p.groups?.find((g) => g.title === container)?.count ?? 0
			names.set(name, (names.get(name) ?? 0) + count)
		}
		if (names.size)
			return [...names]
				.slice(0, 2)
				.map(([name, n]) => counted(name, n))
				.join(", ")
	}
	const parts: string[] = []
	const prefix = all.some((p) => inGroup(p, "T3 agents") && agents.has(p.name)) ? "T3 · " : ""
	for (const p of all) {
		if (prefix && (!agents.has(p.name) || !inGroup(p, "T3 agents"))) continue
		if (p.count === 1 && (p.name.toLowerCase() === service.name.toLowerCase() || service.name.startsWith(p.name + "-")))
			continue
		if (
			p.groups?.length &&
			p.groups.every((g) => ["Account services", "D-Bus", "Podman", "auto-fix-vscode-server"].includes(g.title))
		)
			continue
		if (helpers.has(p.name)) continue
		const count = prefix ? p.groups?.find((g) => g.title === "T3 agents")?.count : p.count
		const label = counted(python.test(p.name) ? "Python" : p.name, count ?? p.count)
		if (parts.length && (prefix + parts.concat(label).join(", ")).length > 25) continue
		parts.push(label)
		if (parts.length === 2) break
	}
	return parts.length ? prefix + parts.join(", ") : ""
}
