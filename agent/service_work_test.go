//go:build linux

package agent

import (
	"os"
	"path/filepath"
	"testing"
	"time"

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
	require.Equal(t, "Index files", installedDescription("index.service", "Index files", dir))
	require.Empty(t, installedDescription("job-123.service", "launcher private arguments", dir))
	require.Empty(t, installedDescription("../index.service", "Outside directory", dir))
}
