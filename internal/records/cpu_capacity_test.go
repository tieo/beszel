package records

import (
	"testing"

	"github.com/henrygd/beszel/internal/entities/system"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAverageKeepsCpuCapacityAndUnknowns(t *testing.T) {
	value := func(v float64) *float64 { return &v }
	average := AverageSystemStatsSlice([]system.Stats{
		{CpuCapacity: &system.CpuCapacity{Clock: value(2000), Throttled: value(10)}},
		{CpuCapacity: &system.CpuCapacity{Clock: value(3000)}},
		{},
	})
	require.NotNil(t, average.CpuCapacity)
	assert.Equal(t, 2500.0, *average.CpuCapacity.Clock)
	assert.Equal(t, 10.0, *average.CpuCapacity.Throttled, "a record without the counter is not a zero")
	assert.Nil(t, average.CpuCapacity.Potential)
	assert.Nil(t, AverageSystemStatsSlice([]system.Stats{{}}).CpuCapacity)
}
