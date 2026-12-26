import type { Column, ColumnDef } from "@tanstack/react-table"
import { Button } from "@/components/ui/button"
import { cn, decimalString, formatBytes, hourWithSeconds } from "@/lib/utils"
import type { SystemdRecord } from "@/types"
import { ServiceStatus, ServiceStatusLabels, ServiceSubState, ServiceSubStateLabels } from "@/lib/enums"
import {
	ActivityIcon,
	ArrowUpDownIcon,
	ArrowDownIcon,
	ArrowUpIcon,
	ClockIcon,
	CpuIcon,
	MemoryStickIcon,
	TerminalSquareIcon,
} from "lucide-react"
import { Badge } from "../ui/badge"
import { t } from "@lingui/core/macro"
import { processSummary } from "./service-processes"

function getSubStateColor(subState: ServiceSubState) {
	switch (subState) {
		case ServiceSubState.Running:
			return "bg-green-500"
		case ServiceSubState.Failed:
			return "bg-red-500"
		case ServiceSubState.Dead:
			return "bg-yellow-500"
		default:
			return "bg-zinc-500"
	}
}

export const systemdTableCols: ColumnDef<SystemdRecord>[] = [
	{
		id: "name",
		sortingFn: (a, b) => a.original.name.localeCompare(b.original.name),
		accessorFn: (record) => record.name,
		header: ({ column }) => <HeaderButton column={column} name={t`Name`} Icon={TerminalSquareIcon} />,
		cell: ({ row, table }) => {
			const service = row.original
			const work = service.work
			const summary = processSummary(service, table.getState().globalFilter || "")
			return (
				<button type="button" className="service-name" data-open={service.name} aria-haspopup="dialog">
					{service.name}
					{work?.kind === "Account" && work.project && <span className="service-owner">{work.project}</span>}
					{summary && <small>{summary}</small>}
				</button>
			)
		},
	},
	{
		id: "state",
		accessorFn: (record) => record.state,
		header: ({ column }) => <HeaderButton column={column} name={t`State`} Icon={ActivityIcon} />,
		cell: ({ getValue }) => {
			const statusValue = getValue() as ServiceStatus
			const statusLabel = ServiceStatusLabels[statusValue] || "Unknown"
			return (
				<Badge variant="outline" className="dark:border-white/12">
					<span className={cn("size-2 me-1.5 rounded-full", getStatusColor(statusValue))} />
					{statusLabel}
				</Badge>
			)
		},
	},
	{
		id: "sub",
		accessorFn: (record) => record.sub,
		header: ({ column }) => <HeaderButton column={column} name={t`Sub State`} Icon={ActivityIcon} />,
		cell: ({ getValue }) => {
			const subState = getValue() as ServiceSubState
			const subStateLabel = ServiceSubStateLabels[subState] || "Unknown"
			return (
				<Badge variant="outline" className="dark:border-white/12 text-xs capitalize">
					<span className={cn("size-2 me-1.5 rounded-full", getSubStateColor(subState))} />
					{subStateLabel}
				</Badge>
			)
		},
	},
	{
		id: "cpu",
		accessorFn: (record) => {
			if (record.sub !== ServiceSubState.Running || record.work?.cpuUnavailable) {
				return undefined
			}
			return record.cpu
		},
		invertSorting: true,
		header: ({ column }) => <HeaderButton column={column} name={`${t`CPU`} (10m)`} Icon={CpuIcon} />,
		cell: ({ getValue }) => {
			const val = getValue() as number | undefined
			if (val == null) {
				return <span className="ms-1.5 text-muted-foreground">N/A</span>
			}
			return <span className="ms-1.5 tabular-nums">{`${decimalString(val, 2)}%`}</span>
		},
	},
	{
		id: "cpuPeak",
		accessorFn: (record) => {
			if (record.sub !== ServiceSubState.Running || record.work?.cpuUnavailable) {
				return undefined
			}
			return record.cpuPeak
		},
		invertSorting: true,
		header: ({ column }) => <HeaderButton column={column} name={t`CPU Peak`} Icon={CpuIcon} />,
		cell: ({ getValue }) => {
			const val = getValue() as number | undefined
			if (val == null) {
				return <span className="ms-1.5 text-muted-foreground">N/A</span>
			}
			return <span className="ms-1.5 tabular-nums">{`${decimalString(val, 2)}%`}</span>
		},
	},
	{
		id: "memory",
		accessorFn: (record) => record.memory || undefined,
		invertSorting: true,
		header: ({ column }) => <HeaderButton column={column} name={t`Memory`} Icon={MemoryStickIcon} />,
		cell: ({ getValue }) => {
			const val = getValue() as number | undefined
			if (!val) {
				return <span className="ms-1.5 text-muted-foreground">N/A</span>
			}
			const formatted = formatBytes(val, false, undefined, false)
			return (
				<span className="ms-1.5 tabular-nums">{`${decimalString(formatted.value, formatted.value >= 10 ? 1 : 2)} ${formatted.unit}`}</span>
			)
		},
	},
	{
		id: "memPeak",
		accessorFn: (record) => record.memPeak || undefined,
		invertSorting: true,
		header: ({ column }) => <HeaderButton column={column} name={t`Memory Peak`} Icon={MemoryStickIcon} />,
		cell: ({ getValue }) => {
			const val = getValue() as number | undefined
			if (!val) {
				return <span className="ms-1.5 text-muted-foreground">N/A</span>
			}
			const formatted = formatBytes(val, false, undefined, false)
			return (
				<span className="ms-1.5 tabular-nums">{`${decimalString(formatted.value, formatted.value >= 10 ? 1 : 2)} ${formatted.unit}`}</span>
			)
		},
	},
	{
		id: "updated",
		invertSorting: true,
		accessorFn: (record) => record.updated,
		header: ({ column }) => <HeaderButton column={column} name={t`Updated`} Icon={ClockIcon} />,
		cell: ({ getValue }) => {
			const timestamp = getValue() as number
			return <span className="ms-1.5 tabular-nums">{hourWithSeconds(new Date(timestamp).toISOString())}</span>
		},
	},
]

function HeaderButton({
	column,
	name,
	Icon,
}: {
	column: Column<SystemdRecord>
	name: string
	Icon: React.ElementType
}) {
	const isSorted = column.getIsSorted()
	const descending = (isSorted === "desc") !== !!column.columnDef.invertSorting
	const Arrow = !isSorted ? ArrowUpDownIcon : descending ? ArrowDownIcon : ArrowUpIcon
	return (
		<Button
			className={cn(
				"h-9 px-3 flex items-center gap-2 duration-50",
				isSorted && "bg-accent/70 light:bg-accent text-accent-foreground/90"
			)}
			data-sort={column.id}
			variant="ghost"
			onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
		>
			{Icon && <Icon className="size-4" />}
			{name}
			<Arrow className="size-4" />
		</Button>
	)
}

export function getStatusColor(status: ServiceStatus) {
	switch (status) {
		case ServiceStatus.Active:
			return "bg-green-500"
		case ServiceStatus.Failed:
			return "bg-red-500"
		case ServiceStatus.Reloading:
		case ServiceStatus.Activating:
		case ServiceStatus.Deactivating:
			return "bg-yellow-500"
		default:
			return "bg-zinc-500"
	}
}
