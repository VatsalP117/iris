//go:build !embedassets

package sdkembed

// TrackerJS is nil when built without -tags embedassets (server falls back to web/dist/script.global.js).
var TrackerJS []byte
