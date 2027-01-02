package system

// CpuCapacity describes how fast the CPU ran during an interval. Every field
// is a pointer because a host may not expose its source: nil means unknown
// and must never be shown as zero.
type CpuCapacity struct {
	Clock      *float64 `json:"c,omitempty" cbor:"0,keyasint,omitempty"`  // mean clock of busy cores, MHz
	MaxClock   *float64 `json:"m,omitempty" cbor:"1,keyasint,omitempty"`  // highest clock the hardware allows, MHz
	Throttled  *float64 `json:"t,omitempty" cbor:"2,keyasint,omitempty"`  // share of wall time a package was heat throttled, %
	Potential  *float64 `json:"p,omitempty" cbor:"3,keyasint,omitempty"`  // cycles run / cycles at the reference clocks, all cores, %
	PotentialP *float64 `json:"pp,omitempty" cbor:"4,keyasint,omitempty"` // the same for performance cores
	PotentialE *float64 `json:"pe,omitempty" cbor:"5,keyasint,omitempty"` // the same for efficiency cores
}

// Fields returns every reading in a fixed order.
func (c *CpuCapacity) Fields() []**float64 {
	return []**float64{&c.Clock, &c.MaxClock, &c.Throttled, &c.Potential, &c.PotentialP, &c.PotentialE}
}
