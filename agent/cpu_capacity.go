package agent

import (
	"encoding/json"
	"log/slog"
	"math"
	"time"

	"github.com/henrygd/beszel/agent/utils"
	"github.com/henrygd/beszel/internal/entities/system"
)

// Core types a hybrid CPU reports. A CPU with one core type uses coreAny.
const (
	coreAny         = ""
	corePerformance = "P"
	coreEfficiency  = "E"
)

// cpuCycles holds the cumulative hardware counters of one logical CPU.
// APERF advances at the running clock and MPERF at the TSC rate, both only
// while the CPU is not idle.
type cpuCycles struct {
	aperf, mperf, tsc uint64
}

// cpuCapacitySample is one reading of every source. Maps lack the entries a
// host does not expose.
type cpuCapacitySample struct {
	at          time.Time
	cycles      map[int]cpuCycles // by logical CPU
	coreType    map[int]string    // by logical CPU
	throttledMs map[int]uint64    // by physical package
	maxMHz      float64
}

// cpuCapacityMonitor turns counter samples into system.CpuCapacity readings.
type cpuCapacityMonitor struct {
	sample func() cpuCapacitySample
	// refMHz is the clock each core type sustains with all cores loaded while
	// cool, declared in CPU_REF_CLOCKS, e.g. {"P":3200,"E":2600} or {"":3000}.
	refMHz map[string]float64
	tscMHz float64
	prev   map[uint16]cpuCapacitySample // by cache interval
}

func newCpuCapacityMonitor(sample func() cpuCapacitySample) *cpuCapacityMonitor {
	monitor := &cpuCapacityMonitor{sample: sample, prev: make(map[uint16]cpuCapacitySample)}
	if refs, exists := utils.GetEnv("CPU_REF_CLOCKS"); exists && refs != "" {
		if err := json.Unmarshal([]byte(refs), &monitor.refMHz); err != nil {
			slog.Error("Invalid CPU_REF_CLOCKS", "err", err)
		}
	}
	monitor.prev[defaultDataCacheTimeMs] = sample()
	return monitor
}

// update returns the readings since the last call with the same interval, or
// nil where the host exposes none.
func (m *cpuCapacityMonitor) update(cacheTimeMs uint16) *system.CpuCapacity {
	prev, ok := m.prev[cacheTimeMs]
	if !ok {
		prev = m.prev[defaultDataCacheTimeMs]
	}
	current := m.sample()
	m.prev[cacheTimeMs] = current

	var result system.CpuCapacity
	if current.maxMHz > 0 {
		result.MaxClock = &current.maxMHz
	}
	elapsed := current.at.Sub(prev.at)
	if elapsed > 0 {
		result.Throttled = throttledPercent(prev, current, elapsed)
		m.addCycles(&result, prev, current, elapsed)
	}
	if result == (system.CpuCapacity{}) {
		return nil
	}
	return &result
}

// throttledPercent is the share of wall time of the most throttled package.
// A counter that went backwards was reset and gives no reading.
func throttledPercent(prev, current cpuCapacitySample, elapsed time.Duration) *float64 {
	var worst *float64
	for pkg, total := range current.throttledMs {
		before, ok := prev.throttledMs[pkg]
		if !ok || total < before {
			continue
		}
		percent := utils.TwoDecimals(math.Min(100, float64(total-before)/float64(elapsed.Milliseconds())*100))
		if worst == nil || percent > *worst {
			worst = &percent
		}
	}
	return worst
}

// addCycles sets the clock and potential readings. Every CPU must have a valid
// counter delta: a partial sum would understate the work done.
func (m *cpuCapacityMonitor) addCycles(result *system.CpuCapacity, prev, current cpuCapacitySample, elapsed time.Duration) {
	micros := float64(elapsed.Microseconds())
	var aperf, mperf, tscMHz float64
	ran := make(map[string]float64)
	capacity := make(map[string]float64)
	for cpu, now := range current.cycles {
		before, ok := prev.cycles[cpu]
		// MPERF always advances on an online CPU, since reading it wakes the CPU.
		if !ok || now.aperf < before.aperf || now.mperf <= before.mperf || now.tsc <= before.tsc {
			return
		}
		coreType := current.coreType[cpu]
		aperf += float64(now.aperf - before.aperf)
		mperf += float64(now.mperf - before.mperf)
		tscMHz = float64(now.tsc-before.tsc) / micros
		ran[coreType] += float64(now.aperf - before.aperf)
		capacity[coreType] += m.refMHz[coreType] * micros
	}
	if mperf == 0 {
		return
	}
	// The TSC keeps counting in suspend while the elapsed time does not, so the
	// lowest rate seen is the real one.
	if m.tscMHz == 0 || tscMHz < m.tscMHz {
		m.tscMHz = tscMHz
	}
	clock := math.Round(aperf / mperf * m.tscMHz)
	result.Clock = &clock

	var totalRan, totalCapacity float64
	for coreType := range ran {
		if capacity[coreType] <= 0 {
			return // no reference clock for this core type
		}
		totalRan += ran[coreType]
		totalCapacity += capacity[coreType]
	}
	percent := func(ran, capacity float64) *float64 {
		value := utils.TwoDecimals(ran / capacity * 100)
		return &value
	}
	result.Potential = percent(totalRan, totalCapacity)
	if _, hybrid := ran[coreEfficiency]; hybrid {
		result.PotentialP = percent(ran[corePerformance], capacity[corePerformance])
		result.PotentialE = percent(ran[coreEfficiency], capacity[coreEfficiency])
	}
}
