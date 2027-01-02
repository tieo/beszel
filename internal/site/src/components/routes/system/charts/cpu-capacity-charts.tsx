import { t } from "@lingui/core/macro"
import { Trans } from "@lingui/react/macro"
import LineChartDefault, { type DataPoint } from "@/components/charts/line-chart"
import { decimalString, toFixedFloat } from "@/lib/utils"
import type { ChartData, CpuCapacity } from "@/types"
import { ChartCard } from "../chart-card"

interface CpuCapacityChartProps {
	chartData: ChartData
	grid: boolean
	dataEmpty: boolean
}

const BLUE = "hsl(217, 91%, 60%)"
const PURPLE = "hsl(271, 81%, 60%)"
const ORANGE = "hsl(25, 95%, 53%)"

const has = (chartData: ChartData, key?: keyof CpuCapacity) =>
	chartData.systemStats.some(({ stats }) => (key ? stats?.cc?.[key] : stats?.cc) !== undefined)

/** Work done as a share of what the CPU sustains with every core loaded while cool. */
export function CpuPotentialChart({ chartData, grid, dataEmpty }: CpuCapacityChartProps) {
	if (!has(chartData)) {
		return null
	}
	const dataPoints: DataPoint[] = [{ label: t`All cores`, color: BLUE, dataKey: ({ stats }) => stats?.cc?.p }]
	if (has(chartData, "pe")) {
		dataPoints.push(
			{ label: t`Performance cores`, color: PURPLE, dataKey: ({ stats }) => stats?.cc?.pp },
			{ label: t`Efficiency cores`, color: ORANGE, dataKey: ({ stats }) => stats?.cc?.pe }
		)
	}
	return (
		<ChartCard
			empty={dataEmpty}
			grid={grid}
			title={t`CPU Potential`}
			description={t`Usage at the actual clock, as a share of full speed on all cores`}
			legend={true}
		>
			{has(chartData, "p") ? (
				<LineChartDefault
					chartData={chartData}
					dataPoints={dataPoints}
					legend={true}
					tickFormatter={(value) => `${toFixedFloat(value, 2)}%`}
					contentFormatter={({ value }) => `${decimalString(value)}%`}
				/>
			) : (
				<div className="absolute inset-0 grid place-items-center bg-card text-muted-foreground">
					<Trans>Unknown</Trans>
				</div>
			)}
		</ChartCard>
	)
}

/** Mean clock of busy cores, and how much of the time heat held it down. */
export function CpuClockChart({ chartData, grid, dataEmpty }: CpuCapacityChartProps) {
	if (!has(chartData)) {
		return null
	}
	const throttleKnown = has(chartData, "t")
	const maxClock = chartData.systemStats.findLast(({ stats }) => stats?.cc?.m)?.stats.cc?.m
	const dataPoints: DataPoint[] = [
		{ label: t`Clock`, color: BLUE, dataKey: ({ stats }) => stats?.cc?.c && stats.cc.c / 1000 },
		{
			label: throttleKnown ? t`Throttled, CPU too hot` : t`Throttled, CPU too hot: unknown`,
			color: ORANGE,
			yAxisId: "right",
			dataKey: ({ stats }) => stats?.cc?.t,
		},
	]
	const max = maxClock ? decimalString(maxClock / 1000, 1) : undefined
	return (
		<ChartCard
			empty={dataEmpty}
			grid={grid}
			title={t`CPU Clock`}
			description={max ? t`Average clock of busy cores, ${max} GHz maximum` : t`Average clock of busy cores`}
			legend={true}
		>
			<LineChartDefault
				chartData={chartData}
				dataPoints={dataPoints}
				legend={true}
				domain={[0, maxClock ? Math.ceil(maxClock / 1000) : "auto"]}
				domain2={[0, 100]}
				tickFormatter={(value) => `${toFixedFloat(value, 1)} GHz`}
				tickFormatter2={(value) => `${toFixedFloat(value, 0)}%`}
				contentFormatter={({ value, name }) =>
					name === dataPoints[0].label ? `${decimalString(value)} GHz` : `${decimalString(value)}%`
				}
			/>
		</ChartCard>
	)
}
