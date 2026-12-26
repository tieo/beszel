import { t } from "@lingui/core/macro"
import { ChevronRight } from "lucide-react"
import type { ReactNode } from "react"
import { ServiceStatusLabels, ServiceSubStateLabels, ServiceSubState } from "@/lib/enums"
import { decimalString, formatBytes, hourWithSeconds } from "@/lib/utils"
import type { ServiceProcess, ServiceTask, ServiceWork, SystemdRecord } from "@/types"
import { explanation, orderedProcesses, searchTerms } from "./service-processes"
import "./service-usage.css"

const stamp = (n?: number) => (n ? new Date(n).toLocaleString() : t`Unknown`)
const clock = (n?: number) => (n ? hourWithSeconds(new Date(n).toISOString()) : t`Unknown`)
const pct = (n?: number) => (n == null ? "N/A" : decimalString(n, 2) + "%")
function bytes(n?: number) {
	if (n == null) return "N/A"
	if (!n) return "0 B"
	const { value, unit } = formatBytes(n, false, undefined, false)
	return decimalString(value, value >= 10 ? 1 : 2) + " " + unit
}
function duration(ms: number) {
	if (ms > 0 && ms < 10) return "<0.01 s"
	if (ms < 60000) return Number((ms / 1000).toFixed(2)) + " s"
	const seconds = Math.round(ms / 1000)
	return Math.floor(seconds / 60) + "m " + String(seconds % 60).padStart(2, "0") + "s"
}
export function serviceTitle(s: SystemdRecord) {
	return s.work?.kind === "Account" ? s.name : s.work?.title || s.work?.description || s.name
}
export function serviceSearch(s: SystemdRecord) {
	const w = s.work
	// Searching for a program must find a process observed in the snapshot.
	// Hourly CPU totals can include commands that exited long ago.
	return [
		s.name + ".service",
		ServiceStatusLabels[s.state],
		ServiceSubStateLabels[s.sub],
		w?.title,
		w?.description,
		w?.purpose,
		w?.session,
		w?.project,
		w?.kind,
		w?.scope,
		...(w?.tasks ?? []).flatMap((task) => [task.title, task.kind, task.project, task.session, task.state]),
		...(w?.processes ?? []).flatMap((p) => [p.name, explanation(p.name), ...(p.groups ?? []).map((g) => g.title)]),
	]
		.join(" ")
		.toLowerCase()
}

function ProcessRows({ items, terms }: { items: ServiceProcess[]; terms: string[] }) {
	const rows: ReactNode[] = []
	const sole = (p: ServiceProcess) => (p.groups?.length === 1 ? p.groups[0].title : undefined)
	for (let i = 0; i < items.length; i++) {
		const p = items[i]
		const owner = sole(p)
		const first = i === 0 || sole(items[i - 1]) !== owner
		const grouped = owner && (!first || (i + 1 < items.length && sole(items[i + 1]) === owner))
		if (first && grouped)
			rows.push(
				<div key={"group-" + p.name} className="process-group">
					{owner}
				</div>
			)
		const info = explanation(p.name)
		const groups = p.groups ?? []
		rows.push(
			<div key={p.name} className="process-line">
				<div>
					{p.name}
					{info && <small>{info}</small>}
					{owner && !grouped && <small>{owner}</small>}
					{groups.length > 1 && (
						<details open={groups.some((g) => terms.some((term) => g.title.toLowerCase().includes(term))) || undefined}>
							<summary>
								<ChevronRight />
								{groups.length} {t`groups`}
							</summary>
							{groups.map((g) => (
								<div key={g.title}>
									<span>{g.title}</span>
									<span>{g.count}</span>
								</div>
							))}
						</details>
					)}
				</div>
				<span>{p.count}</span>
			</div>
		)
	}
	return rows
}

function Processes({ work, filter }: { work: ServiceWork; filter: string }) {
	const terms = searchTerms(filter)
	const items = orderedProcesses(work, terms)
	if (!items.length || !work.processesAt)
		return (
			<>
				<h3>{t`Processes`}</h3>
				<small>{t`No process sample for this service`}</small>
			</>
		)
	const count = items.reduce((sum, p) => sum + p.count, 0)
	const remaining = items.length - 7
	return (
		<>
			<div className="work-heading">
				<h3>
					{t`Processes`} ({count}
					{work.processesPartial ? "+" : ""})
				</h3>
				<time title={stamp(work.processesAt)}>{clock(work.processesAt)}</time>
			</div>
			<div className="process-list">
				<div className="process-line process-head">
					<span>{t`Program`}</span>
					<span>{t`Count`}</span>
				</div>
				<ProcessRows items={items.slice(0, 7)} terms={terms} />
				{remaining > 0 && (
					<details className="more-programs">
						<summary>
							<ChevronRight />
							{remaining} {remaining === 1 ? t`more program` : t`more programs`}
						</summary>
						<ProcessRows items={items.slice(7)} terms={terms} />
					</details>
				)}
			</div>
		</>
	)
}

function Facts({ items }: { items: [string, ReactNode][] }) {
	return (
		<dl>
			{items.map(
				([label, val], index) =>
					val != null && (
						<div key={label + index}>
							<dt>{label}</dt>
							<dd>{val}</dd>
						</div>
					)
			)}
		</dl>
	)
}
function Workload({ task }: { task: ServiceTask }) {
	const container = task.kind === "Container",
		job = task.kind === "T3 job"
	const cost = /^([\d.]+) core-s/.exec(task.detail || "")
	const peak = job ? /([\d.]+ MiB peak)/.exec(task.detail || "")?.[1] : undefined
	const group = task.project === "T3 agents" ? /(\d+ groups?)/.exec(task.source)?.[1] : undefined
	return (
		<div className={job ? "work-row subtask" : "work-row"}>
			<div>
				{container || job ? task.title : task.project || task.title}
				<small>
					{container
						? [task.project, "Podman"].filter(Boolean).join(" · ")
						: job
							? [task.project, task.started && clock(task.started), task.session].filter(Boolean).join(" · ")
							: task.title}
				</small>
			</div>
			<div>
				{cost ? duration(Number(cost[1]) * 1000) : task.detail?.startsWith("<") ? "<0.01 s" : "N/A"}
				{(peak || group) && <small>{peak || group}</small>}
			</div>
		</div>
	)
}

function Tasks({ work: w }: { work: ServiceWork }) {
	const tasks = w.tasks ?? []
	const apps = tasks
		.filter((j) => ["Container", "Workload", "T3 job"].includes(j.kind))
		.sort((a, b) => Number(b.kind === "Container") - Number(a.kind === "Container"))
	const others = tasks.filter((j) => !apps.includes(j))
	const peaks = apps
		.filter((j) => j.kind !== "T3 job")
		.flatMap((j) => {
			const peak = /([\d.]+) MiB (?:largest individual )?peak/.exec(j.detail || "")
			return peak ? [{ label: j.kind === "Container" ? j.title : j.project || j.title, n: Number(peak[1]) }] : []
		})
		.sort((a, b) => b.n - a.n)
	return (
		<>
			{apps.length > 0 && (
				<>
					<div className="work-heading">
						<h3>{t`Work by app`}</h3>
						<span>{t`CPU time`}</span>
					</div>
					<small className="mb-2">
						Codeguard · {clock(w.from)} / {clock(w.until || apps[0].at)}
					</small>
					{apps.map((task, i) => (
						<Workload key={i + task.title} task={task} />
					))}
					{peaks.length > 0 && (
						<details>
							<summary>
								<ChevronRight />
								{t`Largest individual memory peaks`}
							</summary>
							<Facts items={peaks.map((p) => [p.label, p.n.toLocaleString() + " MiB"])} />
						</details>
					)}
				</>
			)}
			{others.length > 0 && (
				<>
					<h3>
						{others.every((x) => x.kind === "Session") ? t`Sessions` : t`Work`} ({others.length})
					</h3>
					{others.map((j, i) => (
						<article key={j.title + i}>
							<div>{j.title}</div>
							<small>
								{[
									j.kind !== "Session" && j.kind,
									j.project,
									j.state,
									j.session,
									j.started && stamp(j.started),
									j.tokens != null && j.tokens.toLocaleString() + " " + t`context tokens`,
								]
									.filter(Boolean)
									.join(" · ")}
							</small>
							{j.detail && <small>{j.detail}</small>}
							{j.kind !== "Session" && <small>{[j.source, j.at && stamp(j.at)].filter(Boolean).join(" · ")}</small>}
						</article>
					))}
				</>
			)}
		</>
	)
}

export function WorkDetails({ service: s, filter }: { service: SystemdRecord; filter: string }) {
	const w = s.work ?? {}
	const cpu = s.sub === ServiceSubState.Running && !w.cpuUnavailable
	const items: [string, ReactNode][] = [
		[t`Unit`, s.name + ".service"],
		[t`State`, [ServiceStatusLabels[s.state], ServiceSubStateLabels[s.sub]].filter(Boolean).join(" · ")],
		[t`Since`, stamp(w.since)],
		[t`CPU (10m)`, pct(cpu ? s.cpu : undefined)],
		[t`CPU Peak`, pct(cpu ? s.cpuPeak : undefined)],
		[t`Memory`, bytes(s.memory || undefined)],
		[t`Memory Peak`, bytes(s.memPeak || undefined)],
		[t`Updated`, stamp(s.updated)],
	]
	const costs: [string, ReactNode][] = []
	if (w.cpu != null) costs.push([w.kind === "Account" && w.scope ? w.scope : t`Service total`, duration(w.cpu)])
	if (w.ram != null) costs.push([t`Peak memory`, w.ram + " MiB"])
	if (w.gpu != null) costs.push([t`GPU active time`, w.gpu + " s"])
	for (const p of w.programs ?? []) costs.push([p.name, duration(p.cpu)])
	const who = w.kind !== "Account" ? [w.project, w.session, w.purpose].filter(Boolean).join(" · ") : ""
	return (
		<div className="service-work">
			{who && <p>{who}</p>}
			<Processes work={w} filter={filter} />
			<Tasks work={w} />
			<h3>{t`Service`}</h3>
			<Facts items={items} />
			{costs.length > 0 && (
				<>
					<h3>{t`CPU time by program`}</h3>
					<small>
						{w.scope || "Codeguard"} · {stamp(w.from)} / {stamp(w.until)}
					</small>
					<Facts items={costs} />
				</>
			)}
			{(w.read != null || w.write != null) && (
				<>
					<h3>{t`Disk activity`}</h3>
					<small>
						{stamp(w.ioFrom)} / {stamp(w.ioUntil)}
					</small>
					<Facts
						items={[
							[t`Disk read`, bytes(w.read)],
							[t`Disk write`, bytes(w.write)],
						]}
					/>
				</>
			)}
		</div>
	)
}
