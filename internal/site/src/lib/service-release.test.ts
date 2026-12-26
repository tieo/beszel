import { expect, test } from "bun:test"
import { servicesUpdateURL } from "./service-release"

const page = "https://example.com/monitor/system/device?range=1h#graph"
const current = "a".repeat(24)
const next = "b".repeat(24)

test("Services keeps the host, base path and chart context across a UI update", () => {
	const update = servicesUpdateURL(page, current, next)
	expect(update?.href).toBe(`https://example.com/monitor/system/device?range=1h&tab=services&ui=${next}#graph`)
})

test("an older hub, malformed header or unchanged UI leaves the page alone", () => {
	for (const revision of ["", "broken", current]) {
		expect(servicesUpdateURL(page, current, revision)).toBeUndefined()
	}
	expect(servicesUpdateURL(page, "", next)).toBeUndefined()
})

test("a stale document never loops, and a successfully loaded one can update again", () => {
	const requested = servicesUpdateURL(page, current, next)!.href
	const newer = "c".repeat(24)
	expect(servicesUpdateURL(requested, current, next)).toBeUndefined()
	expect(servicesUpdateURL(requested, current, newer)).toBeUndefined()
	expect(servicesUpdateURL(requested, next, newer)?.searchParams.get("ui")).toBe(newer)
})
