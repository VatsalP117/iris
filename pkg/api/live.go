package api

import (
	"crypto/sha256"
	"encoding/hex"
	"sync"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

const (
	liveActiveWindow = 5 * time.Minute
	liveRingSize     = 30
)

type siteLiveState struct {
	visitors map[string]time.Time
	recent   []core.LiveEvent
	subs     map[chan core.LiveEvent]struct{}
}

// LiveHub tracks real-time active visitors and broadcasts live events over SSE.
type LiveHub struct {
	mu    sync.RWMutex
	sites map[string]*siteLiveState
}

func NewLiveHub() *LiveHub {
	return &LiveHub{
		sites: map[string]*siteLiveState{},
	}
}

func (h *LiveHub) Publish(event *core.Event) {
	if h == nil || event == nil {
		return
	}
	now := time.Now().UTC()
	ts := event.Timestamp
	if ts.IsZero() {
		ts = now
	}
	device := "Desktop"
	if event.ScreenWidth > 0 && event.ScreenWidth < 768 {
		device = "Mobile"
	} else if event.ScreenWidth >= 768 && event.ScreenWidth < 1024 {
		device = "Tablet"
	}

	visitorHash := ""
	if event.VisitorID != "" {
		sum := sha256.Sum256([]byte(event.VisitorID))
		visitorHash = hex.EncodeToString(sum[:4])
	}

	liveEvt := core.LiveEvent{
		ID:          event.ID,
		SiteID:      event.SiteID,
		EventName:   event.EventName,
		Pathname:    event.Pathname,
		Referrer:    event.ReferrerHost,
		Device:      device,
		Timestamp:   ts,
		VisitorHash: visitorHash,
	}

	h.mu.Lock()
	state := h.sites[event.SiteID]
	if state == nil {
		state = &siteLiveState{
			visitors: map[string]time.Time{},
			recent:   make([]core.LiveEvent, 0, liveRingSize),
			subs:     map[chan core.LiveEvent]struct{}{},
		}
		h.sites[event.SiteID] = state
	}
	if event.VisitorID != "" && now.Sub(ts) <= liveActiveWindow {
		state.visitors[event.VisitorID] = now
	}
	// Prune stale visitors opportunistically when map grows.
	if len(state.visitors) > 256 {
		cutoff := now.Add(-liveActiveWindow)
		for vid, seen := range state.visitors {
			if seen.Before(cutoff) {
				delete(state.visitors, vid)
			}
		}
	}
	if len(state.recent) >= liveRingSize {
		copy(state.recent, state.recent[1:])
		state.recent[len(state.recent)-1] = liveEvt
	} else {
		state.recent = append(state.recent, liveEvt)
	}
	subs := make([]chan core.LiveEvent, 0, len(state.subs))
	for ch := range state.subs {
		subs = append(subs, ch)
	}
	h.mu.Unlock()

	for _, ch := range subs {
		select {
		case ch <- liveEvt:
		default:
		}
	}
}

func (h *LiveHub) ActiveCount(siteID string) int {
	if h == nil {
		return 0
	}
	cutoff := time.Now().UTC().Add(-liveActiveWindow)
	h.mu.RLock()
	state := h.sites[siteID]
	if state == nil {
		h.mu.RUnlock()
		return 0
	}
	count := 0
	for _, seen := range state.visitors {
		if !seen.Before(cutoff) {
			count++
		}
	}
	h.mu.RUnlock()
	return count
}

func (h *LiveHub) Subscribe(siteID string) (chan core.LiveEvent, []core.LiveEvent, func()) {
	ch := make(chan core.LiveEvent, 32)
	h.mu.Lock()
	state := h.sites[siteID]
	if state == nil {
		state = &siteLiveState{
			visitors: map[string]time.Time{},
			recent:   make([]core.LiveEvent, 0, liveRingSize),
			subs:     map[chan core.LiveEvent]struct{}{},
		}
		h.sites[siteID] = state
	}
	state.subs[ch] = struct{}{}
	snapshot := make([]core.LiveEvent, len(state.recent))
	copy(snapshot, state.recent)
	h.mu.Unlock()

	unsub := func() {
		h.mu.Lock()
		if st := h.sites[siteID]; st != nil {
			delete(st.subs, ch)
		}
		h.mu.Unlock()
	}
	return ch, snapshot, unsub
}
