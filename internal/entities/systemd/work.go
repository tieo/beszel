package systemd

// Work accompanies the existing service sample. Costs describe Scope over
// [From, Until], which may span several invocations of the service.
type Work struct {
	CPUUnavailable   bool      `json:"cpuUnavailable,omitempty"`
	ProcessesAt      int64     `json:"processesAt,omitempty"`
	Processes        []Process `json:"processes,omitempty"`
	ProcessesPartial bool      `json:"processesPartial,omitempty"`
	Description      string    `json:"description,omitempty"`
	Since            int64     `json:"since,omitempty"`
	Title            string    `json:"title,omitempty"`
	Kind             string    `json:"kind,omitempty"`
	Project          string    `json:"project,omitempty"`
	Requester        string    `json:"requester,omitempty"`
	Session          string    `json:"session,omitempty"`
	Purpose          string    `json:"purpose,omitempty"`
	Scope            string    `json:"scope,omitempty"`
	From             int64     `json:"from,omitempty"`
	Until            int64     `json:"until,omitempty"`
	CPU              *float64  `json:"cpu,omitempty"`
	RAM              *float64  `json:"ram,omitempty"`
	GPU              *float64  `json:"gpu,omitempty"`
	IOFrom           int64     `json:"ioFrom,omitempty"`
	IOUntil          int64     `json:"ioUntil,omitempty"`
	Read             *uint64   `json:"read,omitempty"`
	Write            *uint64   `json:"write,omitempty"`
	Programs         []Program `json:"programs,omitempty"`
	Tasks            []Task    `json:"tasks,omitempty"`
}

// Process counts are from a single observation. Program CPU time is historical.
type Process struct {
	Name   string         `json:"name"`
	Count  int            `json:"count"`
	Groups []ProcessGroup `json:"groups,omitempty"`
}

type ProcessGroup struct {
	Title string `json:"title"`
	Count int    `json:"count"`
}

type Program struct {
	Name string  `json:"name"`
	CPU  float64 `json:"cpu"`
}

type Task struct {
	Title   string  `json:"title"`
	Kind    string  `json:"kind"`
	Source  string  `json:"source"`
	Project string  `json:"project,omitempty"`
	Session string  `json:"session,omitempty"`
	State   string  `json:"state,omitempty"`
	Started int64   `json:"started,omitempty"`
	At      int64   `json:"at,omitempty"`
	Tokens  *uint64 `json:"tokens,omitempty"`
	Detail  string  `json:"detail,omitempty"`
}
