//go:build embedassets

package sdkembed

import _ "embed"

// TrackerJS is the minified IIFE drop-in script embedded when built with -tags embedassets.
//
//go:embed dist/script.global.js
var TrackerJS []byte
