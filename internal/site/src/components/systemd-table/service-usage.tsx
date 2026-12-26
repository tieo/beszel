import { t } from "@lingui/core/macro"
import type { Table } from "@tanstack/react-table"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight } from "lucide-react"
import { useState } from "react"
import { ServiceStatusLabels, ServiceSubStateLabels, ServiceSubState, ServiceStatus } from "@/lib/enums"
import { decimalString, formatBytes, hourWithSeconds } from "@/lib/utils"
import type { ServiceWork, SystemdRecord } from "@/types"
import "./service-usage.css"

type Key = "name" | "state" | "sub" | "cpu" | "cpuPeak" | "memory" | "memPeak" | "updated"
const labels = () => ({
	name: t`Service`,
	state: t`State`,
	sub: t`Sub State`,
	cpu: t`CPU (10m)`,
	cpuPeak: t`CPU Peak`,
	memory: t`Memory`,
	memPeak: t`Memory Peak`,
	updated: t`Updated`,
})
const stamp = (n?: number) => (n ? new Date(n).toLocaleString() : t`Unknown`)
const pct = (n?: number) => (n == null ? t`Unknown` : `${decimalString(n, n >= 10 ? 1 : 2)}%`)
const amount = (n: number | undefined, unit: string) => (n == null ? t`Unknown` : `${n.toLocaleString()} ${unit}`)
const bytes = (n?: number) => {
	if (n == null) return t`Unknown`
	if (!n) return "0 B"
	const { value, unit } = formatBytes(n, false, undefined, false)
	return `${decimalString(value, value >= 10 ? 1 : 2)} ${unit}`
}
export function serviceTitle(s: SystemdRecord) {
	return s.work?.title || s.work?.description || s.name
}
export function serviceSearch(s: SystemdRecord) {
	const w = s.work
	return [
		s.name,
		`${s.name}.service`,
		ServiceStatusLabels[s.state],
		ServiceSubStateLabels[s.sub],
		w?.title,
		w?.description,
		w?.purpose,
		w?.session,
		w?.project,
		w?.kind,
		w?.scope,
		...(w?.tasks ?? []).flatMap((task) => [
			task.title,
			task.kind,
			task.project,
			task.session,
			task.source,
			task.state,
			task.detail,
		]),
		...(w?.programs ?? []).map((p) => p.name),
	]
		.join(" ")
		.toLowerCase()
}

export function ServiceOrder({ table }: { table: Table<SystemdRecord> }) {
	const sort = table.getState().sorting[0]
	const key = (sort?.id ?? "name") as Key
	const desc = !!sort?.desc !== !!table.getColumn(key)?.columnDef.invertSorting
	return (
		<div className="flex items-center gap-1">
			<select
				className="border rounded-md text-sm h-9 max-w-28 bg-background px-1"
				aria-label={t`Sort by`}
				value={key}
				onChange={(e) => table.getColumn(e.target.value)?.toggleSorting(false)}
			>
				{Object.entries(labels()).map(([k, label]) => (
					<option key={k} value={k}>
						{label}
					</option>
				))}
			</select>
			<button
				type="button"
				className="border rounded-md size-9 grid place-items-center hover:bg-muted"
				aria-label={t`Reverse order`}
				onClick={() => table.getColumn(key)?.toggleSorting(!sort?.desc)}
			>
				{desc ? <ArrowDown size={16} /> : <ArrowUp size={16} />}
			</button>
		</div>
	)
}

function UsagePair({ cpu, value, peak, limit }: { cpu: boolean; value?: number; peak?: number; limit: number }) {
	const label = cpu ? t`CPU (10m)` : t`Memory`
	const fmt = cpu ? pct : bytes
	return (
		<fieldset className={cpu ? "mc-cpu" : "mc-ram"} aria-label={label}>
			<div className="mc-pair mc-labels">
				<span>{label}</span>
				<span>{t`Peak`}</span>
			</div>
			<div className="mc-pair">
				<span>{fmt(value)}</span>
				<span>{fmt(peak)}</span>
			</div>
			<span className="mc-plot" aria-hidden="true">
				{peak != null && <span className="mc-max" style={{ width: `${(peak / limit) * 100}%` }} />}
				{value != null && value > 0 && <span className="mc-last" style={{ width: `${(value / limit) * 100}%` }} />}
			</span>
		</fieldset>
	)
}

function WorkBreakdown({ work: w, full = false }: { work: ServiceWork; full?: boolean }) {
	const programs = w.programs ?? []
	const total = w.cpu ?? 0
	const display = full ? programs : programs.slice(0, 4)
	const rest = programs.slice(display.length).reduce((sum, p) => sum + p.cpu, 0)
	if (rest > 0) display.push({ name: t`Other programs`, cpu: rest })
	return (
		<div className="service-breakdown">
			{w.purpose && <div>{w.purpose}</div>}
			{w.since && (
				<div className="text-muted-foreground">
					{t`Became active`} · {stamp(w.since)}
				</div>
			)}
			{w.scope && (
				<div className="my-2 text-muted-foreground">
					{w.scope} · {stamp(w.from)} / {stamp(w.until)}
				</div>
			)}
			{full && (
				<dl className="work-cost">
					{[
						[t`CPU time`, amount(w.cpu == null ? undefined : Math.round(w.cpu / 600) / 100, "core-min")],
						[t`Peak memory`, amount(w.ram, "MiB")],
						[t`GPU active time`, amount(w.gpu, "s")],
						[t`Disk read`, bytes(w.read)],
						[t`Disk write`, bytes(w.write)],
					].map(([label, val]) => (
						<div key={label}>
							<dt className="text-muted-foreground">{label}</dt>
							<dd>{val}</dd>
						</div>
					))}
				</dl>
			)}
			{full && w.ioFrom && w.ioUntil && (
				<div className="mb-2 text-muted-foreground">
					{t`Disk activity`} · {stamp(w.ioFrom)} / {stamp(w.ioUntil)}
				</div>
			)}
			{total > 0 && display.length > 0 && (
				<>
					<strong>{t`CPU time by program`}</strong>
					{display.map((p, index) => {
						const n = (p.cpu / total) * 100
						return (
							<div key={`${p.name}-${index}`} className="work-share">
								<span>{p.name}</span>
								<span className="h-1.5 rounded-xs bg-muted">
									<span
										className="block h-full bg-sky-600 dark:bg-sky-300 rounded-xs"
										style={{ width: `${Math.min(100, n)}%` }}
									/>
								</span>
								<span className="text-end">{n < 0.1 ? "<0.1%" : `${decimalString(n, 1)}%`}</span>
							</div>
						)
					})}
				</>
			)}
			{(full ? w.tasks : w.tasks?.slice(0, 3))?.map((job) => (
				<div className="mt-2 border-t pt-2" key={[job.kind, job.title, job.source, job.at, job.started].join("/")}>
					<div className="text-muted-foreground">{[job.kind, job.project, job.state].filter(Boolean).join(" · ")}</div>
					<b>{job.title}</b>
					{job.session && (
						<div>
							{t`Session`} · {job.session}
						</div>
					)}
					{job.started && (
						<div>
							{t`Started`} · {stamp(job.started)}
						</div>
					)}
					{job.tokens != null && (
						<div>
							{t`Context tokens`} · {job.tokens.toLocaleString()}
						</div>
					)}
					{job.detail && <div>{job.detail}</div>}
					<div className="text-muted-foreground">
						{job.source}
						{job.at ? ` · ${stamp(job.at)}` : ""}
					</div>
				</div>
			))}
		</div>
	)
}

export function WorkDetails({ service: s }: { service: SystemdRecord }) {
	const w = s.work
	const running = s.sub === ServiceSubState.Running
	return (
		<div className="min-w-0 wrap-anywhere">
			<div className="text-sm text-muted-foreground mb-2">
				{[w?.kind, w?.project, w?.session].filter(Boolean).join(" · ")}
			</div>
			<div className="text-sm">Beszel · {stamp(s.updated)}</div>
			<dl className="work-cost">
				{[
					[t`CPU (10m)`, pct(running ? s.cpu : undefined)],
					[t`CPU Peak`, pct(running ? s.cpuPeak : undefined)],
					[t`Memory`, bytes(s.memory || undefined)],
					[t`Memory Peak`, bytes(s.memPeak || undefined)],
				].map(([k, v]) => (
					<div key={k}>
						<dt className="text-muted-foreground">{k}</dt>
						<dd>{v}</dd>
					</div>
				))}
			</dl>
			{w && <WorkBreakdown work={w} full />}
		</div>
	)
}

export function UsageTable({
	table,
	open,
}: {
	table: Table<SystemdRecord>
	open: (s: SystemdRecord, button: HTMLButtonElement) => void
}) {
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
	const labelsByKey = labels()
	const sort = (key: Key, label = labelsByKey[key]) => {
		const col = table.getColumn(key)
		if (!col) return null
		const active = col.getIsSorted()
		const Arrow = !active ? ArrowUpDown : (active === "desc") !== !!col.columnDef.invertSorting ? ArrowDown : ArrowUp
		return (
			<button
				type="button"
				className={`sorter${active ? " active" : ""}`}
				aria-label={labelsByKey[key]}
				onClick={() => col.toggleSorting(active === "asc")}
			>
				{label}
				<Arrow size={14} />
			</button>
		)
	}
	const rows = table.getRowModel().rows
	const all = table.options.data
	const cpuMax = all.reduce((v, r) => Math.max(v, r.cpuPeak || 0, r.cpu || 0), 25)
	const memMax = all.reduce((v, r) => Math.max(v, r.memPeak || 0, r.memory || 0), 12 * 1024 ** 3)
	return (
		<div className="service-usage">
			<div className="mc mc-top">
				<div className="mc-name">{sort("name")}</div>
				<div className="mc-source">{t`Source`}</div>
				<div className="mc-status">{sort("state")}</div>
				<div className="mc-cpu mc-pair">
					{sort("cpu")}
					{sort("cpuPeak", t`Peak`)}
				</div>
				<div className="mc-ram mc-pair">
					{sort("memory")}
					{sort("memPeak", t`Peak`)}
				</div>
				<div className="mc-time">{sort("updated")}</div>
			</div>
			{!rows.length && <div className="py-12 text-center">{t`No results.`}</div>}
			{rows.map(({ original: s }) => {
				const w = s.work
				const name = serviceTitle(s)
				const running = s.sub === ServiceSubState.Running
				const state = ServiceStatusLabels[s.state] || t`Unknown`
				const sub = ServiceSubStateLabels[s.sub] || t`Unknown`
				const tone = s.state === ServiceStatus.Failed ? "failed" : running ? "running" : ""
				const shown = expanded.has(s.id)
				const finding = w?.tasks?.find((t) => t.kind === "Check usage" || t.kind === "Reported waste")
				const expandable = w && (w.scope || w.tasks?.length || w.purpose)
				return (
					<div key={s.id} data-service={s.name}>
						<div className={`mc${shown ? " mc-shown" : ""}`}>
							<div className="mc-name">
								{expandable ? (
									<button
										type="button"
										className="mc-expand"
										aria-label={t`Breakdown for ${name}`}
										aria-expanded={shown}
										onClick={(e) => {
											e.stopPropagation()
											setExpanded((old) => {
												const next = new Set(old)
												if (next.has(s.id)) next.delete(s.id)
												else next.add(s.id)
												return next
											})
										}}
									>
										{shown ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
									</button>
								) : (
									<span className="mc-expand" />
								)}
								<div className="mc-title">
									<button type="button" className="mc-open" onClick={(e) => open(s, e.currentTarget)}>
										{name}
									</button>
									{finding && (
										<span className="block text-xs text-amber-700 dark:text-amber-300">
											{finding.kind} · {finding.title}
										</span>
									)}
									<span className="mc-secondary">
										{s.name !== name ? s.name : ""}
										{w?.session ? (
											<span className="mc-source-compact matched">
												{t`Session`} · {w.session}
											</span>
										) : (
											w?.project && <span className="mc-source-compact"> · {w.project}</span>
										)}
										<span className="mc-flag" data-tone={tone}>
											{sub}
										</span>
									</span>
								</div>
							</div>
							<div className="mc-source">
								{w?.kind || "systemd"}
								<span className="mc-secondary">{w?.session || w?.project}</span>
							</div>
							<div className="mc-status">
								<span className="mc-flag" data-tone={tone}>
									{state}
								</span>
								<span className="mc-secondary">{sub}</span>
							</div>
							<UsagePair
								cpu
								value={running ? s.cpu : undefined}
								peak={running ? s.cpuPeak : undefined}
								limit={cpuMax}
							/>
							<UsagePair cpu={false} value={s.memory || undefined} peak={s.memPeak || undefined} limit={memMax} />
							<div className="mc-time" title={stamp(s.updated)}>
								{hourWithSeconds(new Date(s.updated).toISOString())}
							</div>
						</div>
						{shown && expandable && <WorkBreakdown work={w} />}
					</div>
				)
			})}
		</div>
	)
}
