package records

import "github.com/henrygd/beszel/internal/entities/system"

// averageCpuCapacity averages each reading over the records that have it.
// Records without a reading are unknown, so they do not count as zero.
func averageCpuCapacity(records []system.Stats) *system.CpuCapacity {
	var result system.CpuCapacity
	found := false
	for i, out := range result.Fields() {
		var sum, count float64
		for j := range records {
			if records[j].CpuCapacity == nil {
				continue
			}
			if value := *records[j].CpuCapacity.Fields()[i]; value != nil {
				sum += *value
				count++
			}
		}
		if count > 0 {
			average := twoDecimals(sum / count)
			*out = &average
			found = true
		}
	}
	if !found {
		return nil
	}
	return &result
}
