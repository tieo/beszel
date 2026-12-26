package systems

import (
	"os"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/henrygd/beszel/internal/entities/systemd"
)

type serviceContext struct {
	tasks    map[string][]systemd.Task
	sessions map[string]string
}

// The hub can supplement an agent snapshot with findings for this system.
// Only configured name and address pairs can resolve a remote requester.
func serviceReports(app core.App, systemID string) serviceContext {
	path := os.Getenv("SERVICE_REPORTS_FILE")
	if path == "" {
		return serviceContext{}
	}
	var snapshot struct {
		At        int64                                `json:"at"`
		Hosts     map[string]map[string][]systemd.Task `json:"hosts"`
		Addresses map[string]string                    `json:"addresses"`
		Sessions  map[string]string                    `json:"sessions"`
	}
	if err := systemd.ReadSnapshot(path, &snapshot); err != nil {
		app.Logger().Warn("Service reports unavailable", "err", err)
		return serviceContext{}
	}
	if !systemd.CurrentSnapshot(snapshot.At, time.Now()) || snapshot.Hosts == nil {
		app.Logger().Warn("Invalid or expired service reports")
		return serviceContext{}
	}
	system, err := app.FindRecordById("systems", systemID)
	if err != nil {
		app.Logger().Warn("Cannot identify system for service reports", "err", err)
		return serviceContext{}
	}
	name := system.GetString("name")
	if addr := snapshot.Addresses[name]; addr == "" || addr != system.GetString("host") {
		return serviceContext{}
	}
	return serviceContext{tasks: snapshot.Hosts[name], sessions: snapshot.Sessions}
}

func (ctx serviceContext) enrich(service *systemd.Service) *systemd.Work {
	reports := ctx.tasks[service.Name]
	if len(reports) == 0 && (service.Work == nil || service.Work.Requester == "") {
		return service.Work
	}
	var work systemd.Work
	if service.Work != nil {
		work = *service.Work
	}
	if work.Requester != "" && work.Session == "" {
		work.Session = ctx.sessions[work.Requester]
	}
	work.Requester = ""
	work.Tasks = append(reports, work.Tasks...)
	return &work
}
