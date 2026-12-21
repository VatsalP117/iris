package sdkembed

import _ "embed"

// TrackerJS is the minified IIFE drop-in script served by the Iris server at /t.js.
//
//go:embed dist/script.global.js
var TrackerJS []byte
