//go:build !embedassets

package dashboard

import "io/fs"

// DistFS returns nil when built without -tags embedassets (falls back to DASHBOARD_DIR).
func DistFS() fs.FS {
	return nil
}
