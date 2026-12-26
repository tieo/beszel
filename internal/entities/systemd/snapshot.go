package systemd

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"time"
)

// A broken optional export must not hold up the system metrics or appear current.
func ReadSnapshot(path string, target any) error {
	const limit = 1 << 20
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return errors.New("invalid service snapshot file")
	}
	file, err := os.OpenFile(path, os.O_RDONLY|snapshotFlags, 0)
	if err != nil {
		return err
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil {
		return err
	}
	if len(raw) > limit {
		return errors.New("oversized service snapshot")
	}
	return json.Unmarshal(raw, target)
}

var snapshotFlags int

func CurrentSnapshot(at int64, now time.Time) bool {
	age := now.Sub(time.UnixMilli(at))
	return age >= -5*time.Second && age <= 3*time.Minute
}
