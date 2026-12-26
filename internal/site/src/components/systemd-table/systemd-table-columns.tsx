import type { ColumnDef } from "@tanstack/react-table"
import { ServiceStatus, ServiceSubState } from "@/lib/enums"
import type { SystemdRecord } from "@/types"
import { serviceTitle } from "./service-usage"

export const systemdTableCols: ColumnDef<SystemdRecord>[] = [
	{
		id: "name",
		accessorFn: serviceTitle,
		sortingFn: (a, b) =>
			a.getValue<string>("name").localeCompare(b.getValue<string>("name")) ||
			a.original.name.localeCompare(b.original.name),
	},
	{ accessorKey: "state" },
	{ accessorKey: "sub" },
	{ id: "cpu", accessorFn: (r) => (r.sub === ServiceSubState.Running ? r.cpu : undefined), invertSorting: true },
	{
		id: "cpuPeak",
		accessorFn: (r) => (r.sub === ServiceSubState.Running ? r.cpuPeak : undefined),
		invertSorting: true,
	},
	{ id: "memory", accessorFn: (r) => r.memory || undefined, invertSorting: true },
	{ id: "memPeak", accessorFn: (r) => r.memPeak || undefined, invertSorting: true },
	{ accessorKey: "updated", invertSorting: true },
]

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
