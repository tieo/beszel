//go:build linux

package agent

import (
	"encoding/binary"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"
)

func newSystemCpuCapacityMonitor() *cpuCapacityMonitor {
	counters := &cycleCounters{root: "/sys"}
	return newCpuCapacityMonitor(func() cpuCapacitySample {
		sample := readCpuCapacitySysfs("/sys")
		sample.cycles = counters.read(sample.coreType)
		sample.at = time.Now()
		return sample
	})
}

// readCpuCapacitySysfs reads everything but the cycle counters. Package
// throttle counters repeat on every thread, so one CPU per package is read.
func readCpuCapacitySysfs(root string) cpuCapacitySample {
	sample := cpuCapacitySample{coreType: make(map[int]string), throttledMs: make(map[int]uint64)}
	cpuRoot := filepath.Join(root, "devices/system/cpu")
	online, _ := os.ReadFile(filepath.Join(cpuRoot, "online"))
	cpus := parseCpuList(string(online))
	for _, cpu := range cpus {
		sample.coreType[cpu] = coreAny
	}
	performance, errP := os.ReadFile(filepath.Join(root, "devices/cpu_core/cpus"))
	efficiency, errE := os.ReadFile(filepath.Join(root, "devices/cpu_atom/cpus"))
	if errP == nil && errE == nil {
		for _, cpu := range parseCpuList(string(performance)) {
			sample.coreType[cpu] = corePerformance
		}
		for _, cpu := range parseCpuList(string(efficiency)) {
			sample.coreType[cpu] = coreEfficiency
		}
	}
	for _, cpu := range cpus {
		dir := filepath.Join(cpuRoot, "cpu"+strconv.Itoa(cpu))
		if khz, err := readUintFile(filepath.Join(dir, "cpufreq/cpuinfo_max_freq")); err == nil {
			sample.maxMHz = max(sample.maxMHz, float64(khz)/1000)
		}
		pkg, err := readUintFile(filepath.Join(dir, "topology/physical_package_id"))
		if err != nil {
			continue
		}
		if _, seen := sample.throttledMs[int(pkg)]; seen {
			continue
		}
		if ms, err := readUintFile(filepath.Join(dir, "thermal_throttle/package_throttle_total_time_ms")); err == nil {
			sample.throttledMs[int(pkg)] = ms
		}
	}
	return sample
}

func readUintFile(path string) (uint64, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0, err
	}
	return strconv.ParseUint(strings.TrimSpace(string(data)), 10, 64)
}

// parseCpuList parses the kernel's list format, e.g. "0-3,8".
func parseCpuList(list string) []int {
	var cpus []int
	for part := range strings.SplitSeq(strings.TrimSpace(list), ",") {
		first, last, isRange := strings.Cut(part, "-")
		start, err := strconv.Atoi(first)
		if err != nil {
			continue
		}
		end := start
		if isRange {
			if end, err = strconv.Atoi(last); err != nil {
				continue
			}
		}
		for cpu := start; cpu <= end; cpu++ {
			cpus = append(cpus, cpu)
		}
	}
	return cpus
}

// cycleCounters keeps one APERF, MPERF and TSC event group open per CPU on the
// kernel's msr PMU. Opening them needs CAP_PERFMON or CAP_SYS_ADMIN.
type cycleCounters struct {
	root   string
	groups map[int][]int // event file descriptors by CPU, leader first
	last   map[int]cpuCycles
	failed bool
}

func (c *cycleCounters) read(cpus map[int]string) map[int]cpuCycles {
	if c.failed {
		return nil
	}
	same := len(c.groups) == len(cpus)
	for cpu := range cpus {
		_, open := c.groups[cpu]
		same = same && open
	}
	if !same {
		c.close()
		if err := c.open(cpus); err != nil {
			slog.Warn("CPU cycle counters unavailable", "err", err)
			c.close()
			c.failed = true
			return nil
		}
	}
	cycles := make(map[int]cpuCycles, len(c.groups))
	stopped := false
	for cpu, fds := range c.groups {
		var buf [4 * 8]byte // event count, then one value per event
		if n, err := unix.Read(fds[0], buf[:]); err != nil || n != len(buf) {
			slog.Warn("Reading CPU cycle counters failed", "cpu", cpu, "err", err)
			c.close() // reopened on the next sample
			return nil
		}
		cycles[cpu] = cpuCycles{
			aperf: binary.NativeEndian.Uint64(buf[8:]),
			mperf: binary.NativeEndian.Uint64(buf[16:]),
			tsc:   binary.NativeEndian.Uint64(buf[24:]),
		}
		stopped = stopped || cycles[cpu].tsc == c.last[cpu].tsc
	}
	c.last = cycles
	if stopped {
		// A CPU that went offline and came back has lost its events.
		c.close()
	}
	return cycles
}

func (c *cycleCounters) open(cpus map[int]string) error {
	pmu := filepath.Join(c.root, "bus/event_source/devices/msr")
	pmuType, err := readUintFile(filepath.Join(pmu, "type"))
	if err != nil {
		return err
	}
	var configs []uint64
	for _, name := range []string{"aperf", "mperf", "tsc"} {
		spec, err := os.ReadFile(filepath.Join(pmu, "events", name))
		if err != nil {
			return err
		}
		config, err := strconv.ParseUint(strings.TrimPrefix(strings.TrimSpace(string(spec)), "event="), 0, 64)
		if err != nil {
			return err
		}
		configs = append(configs, config)
	}
	c.groups = make(map[int][]int, len(cpus))
	for cpu := range cpus {
		leader := -1
		for _, config := range configs {
			attr := unix.PerfEventAttr{Type: uint32(pmuType), Config: config, Read_format: unix.PERF_FORMAT_GROUP}
			attr.Size = uint32(unsafe.Sizeof(attr))
			fd, err := unix.PerfEventOpen(&attr, -1, cpu, leader, unix.PERF_FLAG_FD_CLOEXEC)
			if err != nil {
				return fmt.Errorf("cpu %d: %w", cpu, err)
			}
			c.groups[cpu] = append(c.groups[cpu], fd)
			if leader == -1 {
				leader = fd
			}
		}
	}
	return nil
}

func (c *cycleCounters) close() {
	for _, fds := range c.groups {
		for _, fd := range fds {
			_ = unix.Close(fd)
		}
	}
	c.groups = nil
	c.last = nil
}
