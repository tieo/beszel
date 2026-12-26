//go:build linux

package agent

import (
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/henrygd/beszel/agent/utils"
	"github.com/henrygd/beszel/internal/entities/systemd"
)

func readServiceWork(path, boot string, now time.Time) (map[string]systemd.Work, error) {
	var snapshot struct {
		Boot  string                  `json:"boot"`
		At    int64                   `json:"at"`
		Units map[string]systemd.Work `json:"units"`
	}
	if err := systemd.ReadSnapshot(path, &snapshot); err != nil {
		return nil, err
	}
	if snapshot.Boot == "" || snapshot.Boot != boot || !systemd.CurrentSnapshot(snapshot.At, now) || snapshot.Units == nil {
		return nil, errors.New("missing or expired service work for current boot")
	}
	return snapshot.Units, nil
}

func loadServiceWork() map[string]systemd.Work {
	path, _ := utils.GetEnv("SERVICE_WORK_FILE")
	if path == "" {
		return nil
	}
	boot, err := os.ReadFile("/proc/sys/kernel/random/boot_id")
	if err != nil {
		slog.Warn("Cannot identify boot for service work", "err", err)
		return nil
	}
	units, err := readServiceWork(path, strings.TrimSpace(string(boot)), time.Now())
	if err != nil {
		slog.Warn("Service work unavailable", "err", err)
		return nil
	}
	return units
}

// Transient units can have full command lines in Description. Only use
// descriptions from installed units when populating the persistent list.
func installedDescription(name, description string, fragmentPath func() string, directories ...string) string {
	if filepath.Base(name) != name || name == description || description == "" {
		return ""
	}
	for _, dir := range directories {
		if info, err := os.Stat(filepath.Join(dir, name)); err == nil && info.Mode().IsRegular() {
			return description
		}
	}
	// An instantiated unit has its own description but shares a template.
	// Check the fragment systemd actually loaded before trusting the text.
	prefix, instance, ok := strings.Cut(name, "@")
	if !ok || prefix == "" || instance == "" {
		return ""
	}
	template := prefix + "@" + filepath.Ext(name)
	fragment := fragmentPath()
	for _, dir := range directories {
		if fragment == filepath.Join(dir, template) {
			if info, err := os.Stat(fragment); err == nil && info.Mode().IsRegular() {
				return description
			}
		}
	}
	return ""
}

// A restarted unit can already have used more CPU than its previous instance.
func applyServiceWork(service *systemd.Service, work *systemd.Work) {
	if service.Work != nil && service.Work.Since != work.Since {
		service.PrevReadTime = time.Time{}
		service.CpuPeak = 0
		service.MemPeak = 0
	}
	if work.ProcessesAt < work.Since || work.ProcessesAt <= 0 || !systemd.CurrentSnapshot(work.ProcessesAt, time.Now()) {
		work.Processes, work.ProcessesAt, work.ProcessesPartial = nil, 0, false
	}
	service.Work = work
}
