package systemd

import "syscall"

func init() {
	// An export replaced between the metadata check and open must never
	// redirect the agent or leave it waiting for a pipe writer.
	snapshotFlags = syscall.O_NOFOLLOW | syscall.O_NONBLOCK
}
