package dashboard

import "embed"

// DistFS embeds the built React dashboard into the Iris Go server binary.
//
//go:embed all:dist
var DistFS embed.FS
