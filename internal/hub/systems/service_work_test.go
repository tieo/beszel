//go:build testing

package systems_test

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/fxamacker/cbor/v2"
	"github.com/henrygd/beszel/internal/entities/systemd"
	"github.com/henrygd/beszel/internal/hub/systems"
	"github.com/henrygd/beszel/internal/tests"
	"github.com/stretchr/testify/require"
)

func TestServiceWorkSnapshot(t *testing.T) {
	hub, user := tests.GetHubWithUser(t)
	defer hub.Cleanup()
	hosts, err := tests.CreateSystems(hub, 2, user.Id, "paused")
	require.NoError(t, err)
	path := filepath.Join(t.TempDir(), "reports.json")
	t.Setenv("SERVICE_REPORTS_FILE", path)
	writeReport := func(at time.Time) {
		require.NoError(t, os.WriteFile(path, []byte(fmt.Sprintf(`{"at":%d,"sessions":{"build-request":"Build client"},"addresses":{"test-system-0":"127.0.0.0","test-system-1":"other"},"hosts":{"test-system-0":{"build":[{"title":"Unexpected rebuild"}]},"test-system-1":{"build":[{"title":"Wrong address"}]}}}`, at.UnixMilli())), 0600))
	}
	writeReport(time.Now())
	var data []*systemd.Service
	for i, host := range hosts {
		work := &systemd.Work{
			Description: "Build package", Requester: "build-request", Title: host.Id,
			Programs:       []systemd.Program{{Name: "compiler", CPU: 42}},
			CPUUnavailable: true, ProcessesAt: 1800000000000,
			Processes: []systemd.Process{{Name: "node", Count: 2, Groups: []systemd.ProcessGroup{{Title: "Build client", Count: 2}}}},
		}
		wire, err := cbor.Marshal([]*systemd.Service{{Name: "build", Work: work}})
		require.NoError(t, err)
		require.NoError(t, cbor.Unmarshal(wire, &data))
		require.NoError(t, systems.CreateSystemdStatsRecords(hub, data, hosts[i].Id))
	}
	read := func(s *core.Record) systemd.Work {
		record, err := hub.FindRecordById("systemd_services", systems.MakeStableHashId(s.Id, "build"))
		require.NoError(t, err)
		var work systemd.Work
		require.NoError(t, record.UnmarshalJSONField("work", &work))
		return work
	}
	require.Equal(t, hosts[0].Id, read(hosts[0]).Title)
	require.Len(t, read(hosts[0]).Tasks, 1)
	require.True(t, read(hosts[0]).CPUUnavailable)
	require.Equal(t, int64(1800000000000), read(hosts[0]).ProcessesAt)
	require.Equal(t, 2, read(hosts[0]).Processes[0].Groups[0].Count)
	require.Equal(t, "Build client", read(hosts[0]).Session)
	require.Empty(t, read(hosts[1]).Session)
	require.Empty(t, read(hosts[1]).Requester)
	require.Equal(t, "Unexpected rebuild", read(hosts[0]).Tasks[0].Title)
	require.Empty(t, read(hosts[1]).Tasks)
	writeReport(time.Now().Add(-time.Hour))
	require.Equal(t, float64(42), read(hosts[1]).Programs[0].CPU)
	require.NoError(t, systems.CreateSystemdStatsRecords(hub, []*systemd.Service{{Name: "build"}}, hosts[0].Id))
	require.Empty(t, read(hosts[0]).Title)
	require.Empty(t, read(hosts[0]).Processes)
	require.False(t, read(hosts[0]).CPUUnavailable)
	require.Empty(t, read(hosts[0]).Tasks)
	require.Equal(t, hosts[1].Id, read(hosts[1]).Title)
}
