import { t } from "@lingui/core/macro"
import { Trans } from "@lingui/react/macro"
import {
	flexRender,
	getCoreRowModel,
	getFilteredRowModel,
	getPaginationRowModel,
	getSortedRowModel,
	type SortingState,
	type Table as TableType,
	useReactTable,
} from "@tanstack/react-table"
import { LoaderCircleIcon, MaximizeIcon, RefreshCwIcon } from "lucide-react"
import { listenKeys } from "nanostores"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { getStatusColor, systemdTableCols } from "@/components/systemd-table/systemd-table-columns"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardHeader, CardTitle } from "@/components/ui/card"
import { DataTablePagination, usePagination } from "@/components/ui/data-table-pagination"
import { Input } from "@/components/ui/input"
import { LogsDisplay, LogsFullscreenDialog, LogsIconButton, LogsTimestampToggle } from "@/components/logs-display"
import { getLogTimestampDecorations } from "@/lib/logs"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { serviceSearch, serviceTitle, WorkDetails } from "./service-usage"
import { pb } from "@/lib/api"
import { ServiceStatus, ServiceStatusLabels, type ServiceSubState, ServiceSubStateLabels } from "@/lib/enums"
import { $allSystemsById } from "@/lib/stores"
import { cn, decimalString, formatBytes, useBrowserStorage } from "@/lib/utils"
import type { SystemdRecord, SystemdServiceDetails } from "@/types"
import { Separator } from "../ui/separator"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table"

const syntaxTheme = "github-dark-dimmed"

async function getSystemdLogsHtml(systemId: string, serviceName: string, signal: AbortSignal): Promise<string> {
	const [{ highlighter }, { logs }] = await Promise.all([
		import("@/lib/shiki"),
		pb.send<{ logs: string }>("/api/beszel/systemd/logs", {
			requestKey: null,
			signal,
			query: { system: systemId, service: serviceName },
		}),
	])
	return logs
		? highlighter.codeToHtml(logs, {
				lang: "log",
				theme: syntaxTheme,
				decorations: getLogTimestampDecorations(logs),
			})
		: ""
}

export default function SystemdTable({ systemId }: { systemId?: string }) {
	const [data, setData] = useState<SystemdRecord[]>([])
	const [sorting, setSorting] = useBrowserStorage<SortingState>(
		`sort-sd-${systemId ? 1 : 0}`,
		[{ id: "cpuPeak", desc: false }],
		sessionStorage
	)

	const [failed, setFailed] = useState(false)
	const [globalFilter, setGlobalFilter] = useState("")
	const { pagination, onPaginationChange, resetPageIndex } = usePagination()

	useEffect(() => {
		resetPageIndex()
		setData([])
		setFailed(false)
		let stopped = false
		let nextUpdate = 0
		let controller: AbortController | undefined
		async function fetchData() {
			if (controller || Date.now() < nextUpdate) return
			controller = new AbortController()
			const timer = setTimeout(() => controller?.abort(), 15000)
			try {
				const items = await pb.collection<SystemdRecord>("systemd_services").getFullList({
					batch: 2000,
					requestKey: null,
					signal: controller.signal,
					fields: "id,system,name,state,sub,cpu,cpuPeak,memory,memPeak,updated,work",
					filter: systemId ? pb.filter("system={:system}", { system: systemId }) : undefined,
				})
				if (stopped) return
				setData(items)
				setFailed(false)
				// The agent sends a fresh list every ten minutes. Older snapshots
				// can be received at any point in that interval.
				const now = Date.now()
				const latest = items.reduce((at, row) => Math.max(at, row.updated), 0)
				nextUpdate = Math.max(now + 30_000, Math.min(latest, now) + 600_000)
			} catch (error) {
				if (!stopped) {
					console.error("Loading systemd services", error)
					setFailed(true)
					nextUpdate = Date.now() + 30_000
				}
			} finally {
				clearTimeout(timer)
				controller = undefined
			}
		}

		fetchData()
		const unsubscribe = systemId
			? listenKeys($allSystemsById, [systemId], fetchData)
			: $allSystemsById.listen(fetchData)
		return () => {
			stopped = true
			controller?.abort()
			unsubscribe()
		}
	}, [systemId, resetPageIndex])

	const table = useReactTable({
		data,
		getRowId: (row) => row.id,
		getColumnCanGlobalFilter: (column) => column.id === "name",
		columns: systemdTableCols,
		getCoreRowModel: getCoreRowModel(),
		getSortedRowModel: getSortedRowModel(),
		getFilteredRowModel: getFilteredRowModel(),
		getPaginationRowModel: getPaginationRowModel(),
		autoResetPageIndex: false,
		onPaginationChange,
		onSortingChange: (updater) => {
			setSorting(updater)
			resetPageIndex()
		},

		defaultColumn: {
			sortUndefined: "last",
			size: 100,
			minSize: 0,
		},
		state: {
			sorting,

			globalFilter,
			pagination,
		},
		onGlobalFilterChange: (value) => {
			setGlobalFilter(value)
			resetPageIndex()
		},
		globalFilterFn: (row, _columnId, filterValue) => {
			const service = row.original
			const systemName = $allSystemsById.get()[service.system]?.name ?? ""
			const searchString = `${systemName.toLowerCase()} ${serviceSearch(service)}`

			return (filterValue as string)
				.toLowerCase()
				.split(" ")
				.every((term) => searchString.includes(term))
		},
	})

	const pageCount = table.getPageCount()
	useEffect(() => {
		if (pagination.pageIndex >= Math.max(1, pageCount)) resetPageIndex()
	}, [pagination.pageIndex, pageCount, resetPageIndex])

	const statusTotals = useMemo(() => {
		const totals = [0, 0, 0, 0, 0, 0]
		for (const service of data) {
			totals[service.state]++
		}
		return totals
	}, [data])

	if (!data.length && !globalFilter && !failed) {
		return null
	}

	return (
		<Card className="service-card @container w-full px-3 py-5 sm:py-6 sm:px-6">
			<CardHeader className="p-0 mb-3 sm:mb-4">
				<div className="grid md:flex gap-x-5 gap-y-3 w-full items-end">
					<div className="px-2 sm:px-1">
						<CardTitle className="mb-2">
							<Trans>Systemd Services</Trans>
						</CardTitle>
						<div className="service-summary text-sm text-muted-foreground flex items-center flex-wrap">
							{globalFilter ? (
								<Trans>
									Total: {table.getFilteredRowModel().rows.length} of {data.length}
								</Trans>
							) : (
								<Trans>Total: {data.length}</Trans>
							)}
							<Separator orientation="vertical" className="h-4 mx-2 bg-primary/40" />
							<Trans>Failed: {statusTotals[ServiceStatus.Failed]}</Trans>
							<Separator orientation="vertical" className="h-4 mx-2 bg-primary/40" />
							<Trans>Updated every 10 minutes.</Trans>
						</div>
					</div>
					<div className="flex items-center gap-2 min-w-0 ms-auto w-full md:w-auto">
						<Input
							type="search"
							aria-label={t`Filter services`}
							placeholder={t`Filter...`}
							value={globalFilter}
							onChange={(e) => table.setGlobalFilter(e.target.value)}
							className="min-w-0 px-3 flex-1 md:w-52"
						/>
					</div>
				</div>
			</CardHeader>
			<div className="rounded-md">
				{failed && (
					<Alert role="alert">
						<Trans>Service update failed.</Trans>
					</Alert>
				)}
				<AllSystemdTable key={systemId} table={table} systemId={systemId} />
			</div>
			<DataTablePagination table={table} showSelected={false} />
		</Card>
	)
}

function AllSystemdTable({ table, systemId }: { table: TableType<SystemdRecord>; systemId?: string }) {
	const activeService = useRef<SystemdRecord | null>(null)
	const [sheetOpen, setSheetOpen] = useState(false)
	const [sheetSession, setSheetSession] = useState(0)
	const trigger = useRef<HTMLButtonElement | null>(null)
	const openSheet = (service: SystemdRecord, button: HTMLButtonElement) => {
		trigger.current = button
		activeService.current = service
		setSheetSession((session) => session + 1)
		setSheetOpen(true)
	}

	return (
		<div className="max-w-full relative">
			<div className="service-table rounded-md border overflow-hidden">
				<Table aria-label={t`Systemd Services`}>
					<TableHeader>
						{table.getHeaderGroups().map((group) => (
							<TableRow key={group.id}>
								{group.headers.map((header) => {
									const sorted = header.column.getIsSorted()
									const descending = (sorted === "desc") !== !!header.column.columnDef.invertSorting
									return (
										<TableHead
											key={header.id}
											scope="col"
											aria-sort={sorted ? (descending ? "descending" : "ascending") : undefined}
											className="px-2"
										>
											{flexRender(header.column.columnDef.header, header.getContext())}
										</TableHead>
									)
								})}
							</TableRow>
						))}
					</TableHeader>
					<TableBody>
						{table.getRowModel().rows.map((row) => (
							<TableRow
								key={row.id}
								data-service={row.original.name}
								className="cursor-pointer"
								onClick={(e) => {
									const button = e.currentTarget.querySelector<HTMLButtonElement>("[data-open]")
									if (button) openSheet(row.original, button)
								}}
							>
								{row.getVisibleCells().map((cell) => (
									<TableCell key={cell.id} className="py-0">
										{flexRender(cell.column.columnDef.cell, cell.getContext())}
									</TableCell>
								))}
							</TableRow>
						))}
						{!table.getRowModel().rows.length && (
							<TableRow>
								<TableCell colSpan={systemdTableCols.length}>
									<div className="service-empty">{t`No results.`}</div>
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			</div>
			<SystemdSheet
				key={sheetSession}
				sheetOpen={sheetOpen}
				setSheetOpen={setSheetOpen}
				activeService={activeService}
				trigger={trigger}
				filter={table.getState().globalFilter || ""}
				systemId={systemId}
			/>
		</div>
	)
}

function SystemdSheet({
	sheetOpen,
	setSheetOpen,
	activeService,
	trigger,
	filter,
	systemId,
}: {
	sheetOpen: boolean
	setSheetOpen: (open: boolean) => void
	activeService: React.RefObject<SystemdRecord | null>
	trigger: React.RefObject<HTMLButtonElement | null>
	filter: string
	systemId?: string
}) {
	const service = activeService.current
	const targetSystemId = systemId ?? service?.system
	const canReadLogs = !!targetSystemId && !!$allSystemsById.get()[targetSystemId]?.info?.jl
	const [details, setDetails] = useState<SystemdServiceDetails | null>(null)
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [logs, setLogs] = useState("")
	const [logsStatus, setLogsStatus] = useState<"loading" | "ready" | "empty" | "error">("loading")
	const [isLoadingLogs, setIsLoadingLogs] = useState(false)
	const [logsFullscreenOpen, setLogsFullscreenOpen] = useState(false)
	const logsContainerRef = useRef<HTMLDivElement>(null)
	const logsRequest = useRef<AbortController | null>(null)

	const scrollLogsToBottom = () => {
		if (logsContainerRef.current) {
			logsContainerRef.current.scrollTo({ top: logsContainerRef.current.scrollHeight })
		}
	}

	useEffect(() => {
		if (!sheetOpen || !service) {
			return
		}

		setError(null)

		let cancelled = false
		const controller = new AbortController()
		const timeout = setTimeout(() => controller.abort(), 15000)
		setDetails(null)
		setIsLoading(true)

		pb.send<{ details: SystemdServiceDetails }>("/api/beszel/systemd/info", {
			requestKey: null,
			signal: controller.signal,
			query: {
				system: targetSystemId,
				service: service.name,
			},
		})
			.then(({ details }) => {
				if (cancelled) return
				if (details) {
					setDetails(details)
				} else {
					setDetails(null)
					setError(t`No results found.`)
				}
			})
			.catch((err) => {
				if (cancelled) return
				console.error("Loading systemd details", err)
				setError(err?.message ?? "Failed to load service details")
				setDetails(null)
			})
			.finally(() => {
				clearTimeout(timeout)
				if (!cancelled) {
					setIsLoading(false)
				}
			})

		return () => {
			cancelled = true
			clearTimeout(timeout)
			controller.abort()
		}
	}, [sheetOpen, service, targetSystemId])

	const loadLogs = async () => {
		if (!service || !targetSystemId || !canReadLogs) return

		logsRequest.current?.abort()
		const controller = new AbortController()
		logsRequest.current = controller
		const timeout = setTimeout(() => controller.abort(), 15000)
		setLogsStatus(logs ? "ready" : "loading")
		setIsLoadingLogs(true)
		try {
			const logs = await getSystemdLogsHtml(targetSystemId, service.name, controller.signal)
			if (controller !== logsRequest.current) return
			setLogs(logs)
			setLogsStatus(logs ? "ready" : "empty")
		} catch (err) {
			if (controller !== logsRequest.current) return
			console.error(err)
			setLogsStatus("error")
		} finally {
			clearTimeout(timeout)
			if (controller === logsRequest.current) {
				logsRequest.current = null
				setIsLoadingLogs(false)
			}
		}
	}

	useEffect(() => {
		if (sheetOpen && canReadLogs) {
			loadLogs()
		}
		return () => {
			logsRequest.current?.abort()
			logsRequest.current = null
		}
	}, [sheetOpen, service, targetSystemId, canReadLogs])

	useEffect(() => {
		if (!sheetOpen) setLogsFullscreenOpen(false)
	}, [sheetOpen])

	useEffect(() => {
		if (logs) {
			setTimeout(scrollLogsToBottom, 20)
		}
	}, [logs])

	if (!service) return null

	const statusLabel = ServiceStatusLabels[service.state as ServiceStatus] ?? ""
	const subStateLabel = ServiceSubStateLabels[service.sub as ServiceSubState] ?? ""

	const notAvailable = <span className="text-muted-foreground">N/A</span>

	const formatMemory = (value?: number | null) => {
		if (value === undefined || value === null) {
			return value === null ? t`Unlimited` : undefined
		}
		const { value: convertedValue, unit } = formatBytes(value, false, undefined, false)
		const digits = convertedValue >= 10 ? 1 : 2
		return `${decimalString(convertedValue, digits)} ${unit}`
	}

	const formatCpuTime = (ns?: number) => {
		if (!ns) return undefined
		const seconds = ns / 1_000_000_000
		if (seconds >= 3600) {
			const hours = Math.floor(seconds / 3600)
			const minutes = Math.floor((seconds % 3600) / 60)
			const secs = Math.floor(seconds % 60)
			return [hours ? `${hours}h` : null, minutes ? `${minutes}m` : null, secs ? `${secs}s` : null]
				.filter(Boolean)
				.join(" ")
		}
		if (seconds >= 60) {
			const minutes = Math.floor(seconds / 60)
			const secs = Math.floor(seconds % 60)
			return `${minutes}m ${secs}s`
		}
		if (seconds >= 1) {
			return `${decimalString(seconds, 2)}s`
		}
		return `${decimalString(seconds * 1000, 2)}ms`
	}

	const formatTasks = (current?: number, max?: number) => {
		const hasCurrent = typeof current === "number" && current >= 0
		const hasMax = typeof max === "number" && max > 0 && max !== null
		if (!hasCurrent && !hasMax) {
			return undefined
		}
		return (
			<>
				{hasCurrent ? current : notAvailable}
				{hasMax && <span className="text-muted-foreground ms-1.5">{`(${t`limit`}: ${max})`}</span>}
				{max === null && (
					<span className="text-muted-foreground ms-1.5">{`(${t`limit`}: ${t`Unlimited`.toLowerCase()})`}</span>
				)}
			</>
		)
	}

	const formatTimestamp = (timestamp?: number) => {
		if (!timestamp) return undefined
		// systemd timestamps are in microseconds, convert to milliseconds for JavaScript Date
		const date = new Date(timestamp / 1000)
		if (Number.isNaN(date.getTime())) return undefined
		return date.toLocaleString()
	}

	const activeStateValue = (() => {
		const stateText = details?.ActiveState
			? details.SubState
				? `${details.ActiveState} (${details.SubState})`
				: details.ActiveState
			: subStateLabel
				? `${statusLabel} (${subStateLabel})`
				: statusLabel

		for (const [index, status] of ServiceStatusLabels.entries()) {
			if (details?.ActiveState?.toLowerCase() === status.toLowerCase()) {
				return (
					<div className="flex items-center gap-2">
						<div className={cn("size-2 rounded-full", getStatusColor(index))} />
						{stateText}
					</div>
				)
			}
		}

		return (
			<div className="flex items-center gap-2">
				<div className={cn("w-2 h-2 rounded-full flex-shrink-0", getStatusColor(service.state))} />
				{stateText}
			</div>
		)
	})()

	const statusTextValue = details?.Result

	const cpuTime = formatCpuTime(details?.CPUUsageNSec)
	const tasks = formatTasks(details?.TasksCurrent, details?.TasksMax)
	const memoryCurrent = formatMemory(details?.MemoryCurrent)
	const memoryPeak = formatMemory(details?.MemoryPeak)
	const memoryLimit = formatMemory(details?.MemoryLimit)
	const restartsValue = typeof details?.NRestarts === "number" ? details.NRestarts : undefined
	const mainPidValue = typeof details?.MainPID === "number" && details.MainPID > 0 ? details.MainPID : undefined
	const execMainPidValue =
		typeof details?.ExecMainPID === "number" && details.ExecMainPID > 0 && details.ExecMainPID !== details?.MainPID
			? details.ExecMainPID
			: undefined
	const activeEnterTimestamp = formatTimestamp(details?.ActiveEnterTimestamp)
	const activeExitTimestamp = formatTimestamp(details?.ActiveExitTimestamp)
	const inactiveEnterTimestamp = formatTimestamp(details?.InactiveEnterTimestamp)
	const execMainStartTimestamp = undefined // Property not available in current systemd interface

	const renderRow = (key: string, label: ReactNode, value?: ReactNode, alwaysShow = false) => {
		if (!alwaysShow && (value === undefined || value === null || value === "")) {
			return null
		}
		return (
			<tr key={key} className="border-b last:border-b-0">
				<td className="px-3 py-2 font-medium bg-muted dark:bg-muted/40 align-top w-35">{label}</td>
				<td className="px-3 py-2">{value ?? notAvailable}</td>
			</tr>
		)
	}

	const capitalize = (str: string) => `${str.charAt(0).toUpperCase()}${str.slice(1).toLowerCase()}`

	return (
		<Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
			<LogsFullscreenDialog
				open={logsFullscreenOpen && !!logs}
				onOpenChange={setLogsFullscreenOpen}
				logsDisplay={logs}
				name={service.name}
				onRefresh={loadLogs}
				isRefreshing={isLoadingLogs}
			/>
			<SheetContent
				onCloseAutoFocus={(e) => {
					if (trigger.current?.isConnected) {
						e.preventDefault()
						trigger.current.focus({ preventScroll: true })
					}
				}}
				className="w-full min-w-0 sm:max-w-220 gap-0 wrap-anywhere"
			>
				<SheetHeader className="px-4 py-4 pe-14 border-b shrink-0">
					<SheetTitle>{serviceTitle(service)}</SheetTitle>
					<SheetDescription>
						{[
							service.work?.kind === "Account"
								? service.work.project
								: serviceTitle(service) !== service.name
									? service.name + ".service"
									: null,
							$allSystemsById.get()[service.system]?.name,
						]
							.filter(Boolean)
							.join(" · ")}
					</SheetDescription>
				</SheetHeader>
				<div className="overflow-y-auto overscroll-contain px-4 sm:px-6 pb-5 min-h-0" data-service-body="">
					<WorkDetails service={service} filter={filter} />
					<div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
						{canReadLogs && (
							<div className="min-w-0">
								<div className="flex items-center mb-3">
									<h3 className="text-sm font-medium">
										<Trans>Logs</Trans>
									</h3>
									<LogsTimestampToggle className="ms-auto" />
									<LogsIconButton label={t`Refresh`} onClick={loadLogs} disabled={isLoadingLogs}>
										<RefreshCwIcon
											className={cn("size-4 transition-transform duration-300", isLoadingLogs && "animate-spin")}
										/>
									</LogsIconButton>
									<LogsIconButton label={t`Fullscreen`} onClick={() => setLogsFullscreenOpen(true)} disabled={!logs}>
										<MaximizeIcon className="size-4" />
									</LogsIconButton>
								</div>
								{logs ? (
									<LogsDisplay logsDisplay={logs} containerRef={logsContainerRef} />
								) : logsStatus === "loading" ? (
									<>
										<div className="h-28" aria-busy="true">
											<LogsDisplay logsDisplay="" containerRef={logsContainerRef} />
										</div>
										<output className="sr-only">
											<Trans>Loading...</Trans>
										</output>
									</>
								) : (
									<output className="flex min-h-28 items-center justify-center rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
										{logsStatus === "error" ? <Trans>Failed to load logs.</Trans> : <Trans>No logs found.</Trans>}
									</output>
								)}
								{logs && logsStatus === "error" && (
									<output className="mt-2 block text-sm text-destructive">
										<Trans>Failed to load logs.</Trans>
									</output>
								)}
							</div>
						)}

						{error && (
							<Alert className="border-destructive/50 text-destructive dark:border-destructive/60 dark:text-destructive">
								<AlertTitle>
									<Trans>Error</Trans>
								</AlertTitle>
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						)}
						{isLoading && (
							<div className="flex items-center gap-2 text-sm text-muted-foreground">
								<LoaderCircleIcon className="size-4 animate-spin" />
								<Trans>Loading...</Trans>
							</div>
						)}

						<div>
							<div className="border rounded-md">
								<table className="w-full text-sm">
									<tbody>
										{renderRow("name", t`Name`, service.name, true)}
										{renderRow("description", t`Description`, details?.Description, true)}
										{renderRow("loadState", t`Load state`, details?.LoadState, true)}
										{renderRow(
											"bootState",
											t`Boot state`,
											<div className="flex items-center">
												{details?.UnitFileState}
												{details?.UnitFilePreset && (
													<span className="text-muted-foreground ms-1.5">(preset: {details?.UnitFilePreset})</span>
												)}
											</div>,
											true
										)}
										{renderRow("unitFile", t`Unit file`, details?.FragmentPath, true)}
										{renderRow("active", t`Active state`, activeStateValue, true)}
										{renderRow("status", t`Status`, statusTextValue, true)}
										{renderRow(
											"documentation",
											t`Documentation`,
											Array.isArray(details?.Documentation) && details.Documentation.length > 0
												? details.Documentation.join(", ")
												: undefined
										)}
									</tbody>
								</table>
							</div>
						</div>

						<div>
							<h3 className="text-sm font-medium mb-3">
								<Trans>Runtime Metrics</Trans>
							</h3>
							<div className="border rounded-md">
								<table className="w-full text-sm">
									<tbody>
										{renderRow("mainPid", t`Main PID`, mainPidValue, true)}
										{renderRow("execMainPid", t`Exec main PID`, execMainPidValue)}
										{renderRow("tasks", t`Tasks`, tasks, true)}
										{renderRow("cpuTime", t`CPU time`, cpuTime)}
										{renderRow("memory", t`Memory`, memoryCurrent, true)}
										{renderRow("memoryPeak", capitalize(t`Memory Peak`), memoryPeak)}
										{renderRow("memoryLimit", t`Memory limit`, memoryLimit)}
										{renderRow("restarts", t`Restarts`, restartsValue, true)}
									</tbody>
								</table>
							</div>
						</div>

						<div className="hidden has-[tr]:block">
							<h3 className="text-sm font-medium mb-3">
								<Trans>Relationships</Trans>
							</h3>
							<div className="border rounded-md">
								<table className="w-full text-sm">
									<tbody>
										{renderRow(
											"wants",
											t`Wants`,
											Array.isArray(details?.Wants) && details.Wants.length > 0 ? details.Wants.join(", ") : undefined
										)}
										{renderRow(
											"requires",
											t`Requires`,
											Array.isArray(details?.Requires) && details.Requires.length > 0
												? details.Requires.join(", ")
												: undefined
										)}
										{renderRow(
											"requiredBy",
											t`Required by`,
											Array.isArray(details?.RequiredBy) && details.RequiredBy.length > 0
												? details.RequiredBy.join(", ")
												: undefined
										)}
										{renderRow(
											"conflicts",
											t`Conflicts`,
											Array.isArray(details?.Conflicts) && details.Conflicts.length > 0
												? details.Conflicts.join(", ")
												: undefined
										)}
										{renderRow(
											"before",
											t`Before`,
											Array.isArray(details?.Before) && details.Before.length > 0
												? details.Before.join(", ")
												: undefined
										)}
										{renderRow(
											"after",
											t`After`,
											Array.isArray(details?.After) && details.After.length > 0 ? details.After.join(", ") : undefined
										)}
										{renderRow(
											"triggers",
											t`Triggers`,
											Array.isArray(details?.Triggers) && details.Triggers.length > 0
												? details.Triggers.join(", ")
												: undefined
										)}
										{renderRow(
											"triggeredBy",
											t`Triggered by`,
											Array.isArray(details?.TriggeredBy) && details.TriggeredBy.length > 0
												? details.TriggeredBy.join(", ")
												: undefined
										)}
									</tbody>
								</table>
							</div>
						</div>

						<div className="hidden has-[tr]:block">
							<h3 className="text-sm font-medium mb-3">
								<Trans>Lifecycle</Trans>
							</h3>
							<div className="border rounded-md">
								<table className="w-full text-sm">
									<tbody>
										{renderRow("activeSince", t`Became active`, activeEnterTimestamp)}
										{service.state !== ServiceStatus.Active &&
											renderRow("lastActive", t`Exited active`, activeExitTimestamp)}
										{renderRow("inactiveSince", t`Became inactive`, inactiveEnterTimestamp)}
										{renderRow("execMainStart", t`Process started`, execMainStartTimestamp)}
										{/* {renderRow("invocationId", t`Invocation ID`, details?.InvocationID)} */}
										{/* {renderRow("freezerState", t`Freezer State`, details?.FreezerState)} */}
									</tbody>
								</table>
							</div>
						</div>

						<div className="hidden has-[tr]:block">
							<h3 className="text-sm font-medium mb-3">
								<Trans>Capabilities</Trans>
							</h3>
							<div className="border rounded-md">
								<table className="w-full text-sm">
									<tbody>
										{renderRow("canStart", t`Can start`, details?.CanStart ? t`Yes` : t`No`)}
										{renderRow("canStop", t`Can stop`, details?.CanStop ? t`Yes` : t`No`)}
										{renderRow("canReload", t`Can reload`, details?.CanReload ? t`Yes` : t`No`)}
										{/* {renderRow("refuseManualStart", t`Refuse Manual Start`, details?.RefuseManualStart ? t`Yes` : t`No`)}
									{renderRow("refuseManualStop", t`Refuse Manual Stop`, details?.RefuseManualStop ? t`Yes` : t`No`)} */}
									</tbody>
								</table>
							</div>
						</div>
					</div>
				</div>
			</SheetContent>
		</Sheet>
	)
}
