//go:build !linux

package agent

func newSystemCpuCapacityMonitor() *cpuCapacityMonitor { return nil }
