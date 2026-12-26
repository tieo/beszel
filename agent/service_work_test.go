//go:build linux

package agent

import (
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"github.com/henrygd/beszel/internal/entities/systemd"
	"github.com/stretchr/testify/require"
)

func TestServiceWorkInput(t *testing.T) {
	f := filepath.Join(t.TempDir(), "work.json")
	now := time.UnixMilli(1800000000000)
	good := `{"boot":"boot","at":1800000000000,"units":{"index.service":{"title":"Index files","read":0}}}`
	require.NoError(t, os.WriteFile(f, []byte(good), 0600))
	work, err := readServiceWork(f, "boot", now)
	require.NoError(t, err)
	require.Equal(t, "Index files", work["index.service"].Title)
	require.NotNil(t, work["index.service"].Read)
	require.Nil(t, work["index.service"].Write)
	for _, offset := range []time.Duration{-time.Hour, time.Hour} {
		_, err = readServiceWork(f, "boot", now.Add(offset))
		require.Error(t, err)
	}
	_, err = readServiceWork(f, "other", now)
	require.Error(t, err)
	require.NoError(t, os.WriteFile(f, []byte("{"), 0600))
	_, err = readServiceWork(f, "boot", now)
	require.Error(t, err)
}

func TestServiceWorkDescription(t *testing.T) {
	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "index.service"), nil, 0600))
	unused := func() string { t.Fatal("unnecessary fragment lookup"); return "" }
	require.Equal(t, "Index files", installedDescription("index.service", "Index files", unused, dir))
	require.Empty(t, installedDescription("job-123.service", "launcher private arguments", unused, dir))
	require.Empty(t, installedDescription("../index.service", "Outside directory", unused, dir))
}

func TestServiceWorkTemplate(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "index@.service")
	name := "index@photos.service"
	read := func(fragment string) string {
		return installedDescription(name, "Index photos", func() string { return fragment }, dir)
	}
	require.Empty(t, read(path))
	require.NoError(t, os.WriteFile(path, nil, 0600))
	require.Equal(t, "Index photos", read(path))
	require.Empty(t, read(""))
	require.Empty(t, read("/run/systemd/transient/"+name))
	require.Empty(t, read(filepath.Join(dir, "other@.service")))
	require.Empty(t, read(filepath.Join(t.TempDir(), "index@.service")))
}

func TestServiceWorkRestart(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		now := time.Now().UnixMilli()
		s := &systemd.Service{Work: &systemd.Work{Since: now - 1000}, CpuPeak: 50, PrevReadTime: time.Now()}
		current := systemd.Work{Since: now - 100, ProcessesAt: now - 101, Processes: []systemd.Process{{Name: "worker", Count: 1}}}
		applyServiceWork(s, &current)
		if !s.PrevReadTime.IsZero() || s.CpuPeak != 0 || s.Work.Processes != nil || s.Work.ProcessesAt != 0 {
			t.Fatal("previous service instance leaked into the next sample")
		}
		s.PrevReadTime = time.Now()
		current = systemd.Work{Since: now - 100, ProcessesAt: now - 99, Processes: []systemd.Process{{Name: "worker", Count: 2}}}
		applyServiceWork(s, &current)
		if s.PrevReadTime.IsZero() || len(s.Work.Processes) != 1 || s.Work.Processes[0].Count != 2 {
			t.Fatal("current service evidence missing")
		}
	})
}
