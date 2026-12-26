import { expect, test } from "bun:test"
import type { ServiceWork, SystemdRecord } from "@/types"
import { orderedProcesses, processSummary } from "./service-processes"

function record(name: string, work?: ServiceWork) {
	return { name, work } as SystemdRecord
}

test("a service that already identifies its only program gets one name", () => {
	expect(processSummary(record("build"), "")).toBe("")
	expect(processSummary(record("build", { processes: [{ name: "build", count: 1 }] }), "")).toBe("")
	expect(processSummary(record("build", { programs: [{ name: "gone", cpu: 10 }] }), "gone")).toBe("")
})

test("show recognizable agent programs before helpers and promote the search match", () => {
	const programs = [
		{ name: "mcp-snooze", count: 30 },
		{ name: "Muse", count: 4 },
		{ name: "Claude", count: 2 },
	]
	const processes = programs.map((p) => ({ ...p, groups: [{ title: "T3 agents", count: p.count }] }))
	const service = record("user@42", { kind: "Account", processes })
	expect(processSummary(service, "")).toBe("T3 · Muse ×4, Claude ×2")
	expect(processSummary(service, "mcp-snooze")).toBe("mcp-snooze ×30")
	expect(orderedProcesses(service.work!, ["snooze"])[0].name).toBe("mcp-snooze")
	expect(processes[0].name).toBe("mcp-snooze")
})

test("a container only gets its own matching Python processes", () => {
	const service = record("user@42", {
		kind: "Account",
		tasks: [{ title: "Convert", project: "PDF", kind: "Container", source: "Podman" }],
		processes: [
			{
				name: "python",
				count: 7,
				groups: [
					{ title: "PDF", count: 2 },
					{ title: "Another app", count: 5 },
				],
			},
			{ name: "python3", count: 1, groups: [{ title: "PDF", count: 1 }] },
		],
	})
	expect(processSummary(service, "")).toBe("Python ×3")
})

test("session counts stay independent of process counts", () => {
	const service = record("t3code", {
		processes: [{ name: "t3", count: 2 }],
		tasks: [
			{ title: "Test", kind: "Session", source: "T3" },
			{ title: "Compile", kind: "Queue job", source: "Queue" },
		],
	})
	expect(processSummary(service, "")).toBe("t3 ×2 · 1 session")
})

test("the T3 subtitle counts only its own agents and keeps helpers searchable", () => {
	const account = record("user@42", {
		kind: "Account",
		processes: [
			{ name: "mcp-snooze", count: 12, groups: [{ title: "T3 agents", count: 12 }] },
			{
				name: "Codex",
				count: 7,
				groups: [
					{ title: "T3 agents", count: 2 },
					{ title: "Editor", count: 5 },
				],
			},
		],
	})
	expect(processSummary(account, "")).toBe("T3 · Codex ×2")
	expect(processSummary(account, "t3")).toBe("T3 · Codex ×2")
	expect(processSummary(account, "snooze")).toBe("mcp-snooze ×12")
	const quiet = record("user@7", {
		kind: "Account",
		processes: [{ name: "dbus-broker", count: 1, groups: [{ title: "D-Bus", count: 1 }] }],
	})
	expect(processSummary(quiet, "")).toBe("")
	expect(processSummary(quiet, "dbus")).toBe("dbus-broker")
})
