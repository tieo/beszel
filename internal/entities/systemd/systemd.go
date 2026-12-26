package systemd

import (
	"math"
	"runtime"
	"time"
)

// ServiceState represents the status of a systemd service
type ServiceState uint8

const (
	StatusActive ServiceState = iota
	StatusInactive
	StatusFailed
	StatusActivating
	StatusDeactivating
	StatusReloading
)

// ServiceSubState represents the sub status of a systemd service
type ServiceSubState uint8

const (
	SubStateDead ServiceSubState = iota
	SubStateRunning
	SubStateExited
	SubStateFailed
	SubStateUnknown
)

// ParseServiceStatus converts a string status to a ServiceStatus enum value
func ParseServiceStatus(status string) ServiceState {
	switch status {
	case "active":
		return StatusActive
	case "inactive":
		return StatusInactive
	case "failed":
		return StatusFailed
	case "activating":
		return StatusActivating
	case "deactivating":
		return StatusDeactivating
	case "reloading":
		return StatusReloading
	default:
		return StatusInactive
	}
}

// ParseServiceSubState converts a string sub status to a ServiceSubState enum value
func ParseServiceSubState(subState string) ServiceSubState {
	switch subState {
	case "dead":
		return SubStateDead
	case "running":
		return SubStateRunning
	case "exited":
		return SubStateExited
	case "failed":
		return SubStateFailed
	default:
		return SubStateUnknown
	}
}

// Service represents a single systemd service with its stats.
type Service struct {
	Name         string          `json:"n" cbor:"0,keyasint"`
	State        ServiceState    `json:"s" cbor:"1,keyasint"`
	Cpu          float64         `json:"c" cbor:"2,keyasint"`
	Mem          uint64          `json:"m" cbor:"3,keyasint"`
	MemPeak      uint64          `json:"mp" cbor:"4,keyasint"`
	Sub          ServiceSubState `json:"ss" cbor:"5,keyasint"`
	CpuPeak      float64         `json:"cp" cbor:"6,keyasint"`
	Work         *Work           `json:"w,omitempty" cbor:"7,keyasint,omitempty"`
	PrevCpuUsage uint64          `json:"-"`
	PrevReadTime time.Time       `json:"-"`
}

// UpdateCPUPercent reports whether two usable samples measured an interval.
// An unavailable counter must never become the baseline of the next reading.
func (s *Service) UpdateCPUPercent(cpuUsage uint64) bool {
	now := time.Now()
	previous, before := s.PrevCpuUsage, s.PrevReadTime
	s.Cpu = 0
	if cpuUsage == math.MaxUint64 {
		s.PrevReadTime = time.Time{}
		return false
	}
	s.PrevCpuUsage, s.PrevReadTime = cpuUsage, now
	if before.IsZero() || cpuUsage < previous || !now.After(before) {
		return false
	}
	capacity := float64(now.Sub(before)) * float64(runtime.NumCPU())
	s.Cpu = twoDecimals(float64(cpuUsage-previous) / capacity * 100)
	s.CpuPeak = max(s.CpuPeak, s.Cpu)
	return true
}

func twoDecimals(value float64) float64 {
	return math.Round(value*100) / 100
}

// ServiceDependency represents a unit that the service depends on.
type ServiceDependency struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	ActiveState string `json:"activeState,omitempty"`
	SubState    string `json:"subState,omitempty"`
}

// ServiceDetails contains extended information about a systemd service.
type ServiceDetails map[string]any
