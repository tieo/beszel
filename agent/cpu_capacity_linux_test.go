//go:build linux

package agent

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func writeSysfs(t *testing.T, files map[string]string) string {
	t.Helper()
	root := t.TempDir()
	for name, content := range files {
		path := filepath.Join(root, name)
		require.NoError(t, os.MkdirAll(filepath.Dir(path), 0o755))
		require.NoError(t, os.WriteFile(path, []byte(content+"\n"), 0o644))
	}
	return root
}

func TestReadCpuCapacitySysfs(t *testing.T) {
	// The two performance cores report different maximum clocks, as favored
	// cores do, and every thread repeats its package's throttle counter.
	sample := readCpuCapacitySysfs(writeSysfs(t, map[string]string{
		"devices/system/cpu/online":                                               "0-2",
		"devices/cpu_core/cpus":                                                   "0-1",
		"devices/cpu_atom/cpus":                                                   "2",
		"devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq":                        "4700000",
		"devices/system/cpu/cpu1/cpufreq/cpuinfo_max_freq":                        "4800000",
		"devices/system/cpu/cpu2/cpufreq/cpuinfo_max_freq":                        "3400000",
		"devices/system/cpu/cpu0/topology/physical_package_id":                    "0",
		"devices/system/cpu/cpu1/topology/physical_package_id":                    "0",
		"devices/system/cpu/cpu2/topology/physical_package_id":                    "1",
		"devices/system/cpu/cpu0/thermal_throttle/package_throttle_total_time_ms": "9446341",
		"devices/system/cpu/cpu1/thermal_throttle/package_throttle_total_time_ms": "9446341",
		"devices/system/cpu/cpu2/thermal_throttle/package_throttle_total_time_ms": "7",
	}))
	assert.Equal(t, map[int]string{0: "P", 1: "P", 2: "E"}, sample.coreType)
	assert.Equal(t, map[int]uint64{0: 9446341, 1: 7}, sample.throttledMs)
	assert.Equal(t, 4800.0, sample.maxMHz)
}

func TestCpuCapacityUnknownWithoutSources(t *testing.T) {
	root := writeSysfs(t, map[string]string{
		"devices/system/cpu/online":                            "0-1",
		"devices/system/cpu/cpu0/topology/physical_package_id": "0",
	})
	counters := &cycleCounters{root: root}
	at := time.Now()
	monitor := newCpuCapacityMonitor(func() cpuCapacitySample {
		sample := readCpuCapacitySysfs(root)
		sample.cycles = counters.read(sample.coreType)
		at = at.Add(time.Minute)
		sample.at = at
		return sample
	})
	assert.Nil(t, monitor.update(defaultDataCacheTimeMs), "a host without the files reports nothing, not zero")
}

func TestCpuCapacityReadings(t *testing.T) {
	t.Setenv("CPU_REF_CLOCKS", `{"P":4000,"E":2000}`)
	start := time.Now()
	const minute = 60_000_000 // microseconds
	at := func(minutes int, cycles map[int]cpuCycles, throttledMs uint64) cpuCapacitySample {
		return cpuCapacitySample{
			at: start.Add(time.Duration(minutes) * time.Minute), cycles: cycles, maxMHz: 4700,
			coreType: map[int]string{0: "P", 1: "E"}, throttledMs: map[int]uint64{0: throttledMs},
		}
	}
	// TSC 2000 MHz. CPU 0 is busy half the time at 3000 MHz, CPU 1 always at 1000 MHz.
	half := map[int]cpuCycles{
		0: {aperf: 1500 * minute, mperf: 1000 * minute, tsc: 2000 * minute},
		1: {aperf: 1000 * minute, mperf: 2000 * minute, tsc: 2000 * minute},
	}
	samples := []cpuCapacitySample{
		at(0, map[int]cpuCycles{0: {}, 1: {}}, 1000),
		at(1, half, 16000),
		at(2, map[int]cpuCycles{0: {aperf: 5, mperf: 5, tsc: 5}, 1: {aperf: 5, mperf: 5, tsc: 5}}, 40),
	}
	monitor := newCpuCapacityMonitor(func() cpuCapacitySample {
		next := samples[0]
		samples = samples[1:]
		return next
	})

	reading := monitor.update(defaultDataCacheTimeMs)
	require.NotNil(t, reading)
	assert.Equal(t, 25.0, *reading.Throttled)
	assert.Equal(t, 1667.0, *reading.Clock, "weighted by busy time: (1500+1000)/(1000+2000) x 2000")
	assert.Equal(t, 4700.0, *reading.MaxClock)
	assert.Equal(t, 37.5, *reading.PotentialP)
	assert.Equal(t, 50.0, *reading.PotentialE)
	assert.Equal(t, 41.67, *reading.Potential)

	reset := monitor.update(defaultDataCacheTimeMs)
	require.NotNil(t, reset)
	assert.Nil(t, reset.Throttled, "a counter reset gives no reading")
	assert.Nil(t, reset.Clock)
	assert.Nil(t, reset.Potential)
}

func TestCpuCapacityPotentialNeedsEveryReference(t *testing.T) {
	t.Setenv("CPU_REF_CLOCKS", `{"P":4000}`)
	start := time.Now()
	calls := 0
	monitor := newCpuCapacityMonitor(func() cpuCapacitySample {
		calls++
		n := uint64(calls) * 1_000_000
		return cpuCapacitySample{
			at: start.Add(time.Duration(calls) * time.Second), coreType: map[int]string{0: "P", 1: "E"},
			cycles: map[int]cpuCycles{0: {n, n, n}, 1: {n, n, n}},
		}
	})
	reading := monitor.update(defaultDataCacheTimeMs)
	require.NotNil(t, reading)
	assert.NotNil(t, reading.Clock)
	assert.Nil(t, reading.Potential)
	assert.Nil(t, reading.PotentialP)
}
