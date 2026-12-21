package core

import (
	"context"
	"errors"
	"time"
)

var (
	ErrSiteNotFound      = errors.New("site not found")
	ErrDomainNotAllowed  = errors.New("domain not allowed")
	ErrDomainTaken       = errors.New("domain is already registered to another site")
	ErrTimezoneImmutable = errors.New("site timezone cannot change after events are stored")
	ErrInvalidQuery      = errors.New("invalid query parameter")
	ErrNotFound          = errors.New("resource not found")
)

type Event struct {
	ID            string         `json:"id"           db:"id"`
	EventName     string         `json:"n"            db:"event_name"`
	URL           string         `json:"u"            db:"url"`
	Domain        string         `json:"d"            db:"domain"`
	Referrer      string         `json:"r,omitempty"  db:"referrer"`
	ScreenWidth   int            `json:"w"            db:"screen_width"`
	SiteID        string         `json:"s"            db:"site_id"`
	SessionID     string         `json:"sid"          db:"session_id"`
	VisitorID     string         `json:"vid"          db:"visitor_id"`
	Properties    map[string]any `json:"p,omitempty"  db:"properties"`
	Timestamp     time.Time      `json:"ts,omitempty" db:"timestamp"`
	ReceivedAt    time.Time      `json:"-"            db:"received_at"`
	Pathname      string         `json:"-"            db:"pathname"`
	ReferrerHost  string         `json:"-"            db:"referrer_host"`
	LocalDay      string         `json:"-"            db:"local_day"`
	SchemaVersion int            `json:"v,omitempty"  db:"schema_version"`
	SDKVersion    string         `json:"sv,omitempty" db:"sdk_version"`
}

type QueryFilter struct {
	Page        string `json:"page,omitempty"`
	Referrer    string `json:"referrer,omitempty"`
	Device      string `json:"device,omitempty"` // Mobile, Tablet, Desktop
	Granularity string `json:"granularity,omitempty"` // day, hour
}

func (f QueryFilter) HasDimensionFilter() bool {
	return f.Page != "" || f.Referrer != "" || f.Device != ""
}

type Site struct {
	ID            string   `json:"site_id"`
	Name          string   `json:"name"`
	Timezone      string   `json:"timezone"`
	RetentionDays int      `json:"retention_days"`
	Domains       []string `json:"domains"`
}

type SystemStatus struct {
	Database          string `json:"database"`
	ProjectionLastSeq int64  `json:"projection_last_seq"`
	ProjectionVersion int    `json:"projection_version"`
	EventLastSeq      int64  `json:"event_last_seq"`
	ProjectionLag     int64  `json:"projection_lag"`
}

type StatsResult struct {
	Pageviews       int     `json:"pageviews"`
	UniqueVisitors  int     `json:"unique_visitors"`
	Sessions        int     `json:"sessions"`
	BounceRate      float64 `json:"bounce_rate"`
	AvgDurationSec  float64 `json:"avg_duration_sec"`
	ViewsPerSession float64 `json:"views_per_session"`
}

type StatsChange struct {
	Pageviews      float64 `json:"pageviews"`
	UniqueVisitors float64 `json:"unique_visitors"`
	Sessions       float64 `json:"sessions"`
	BounceRate     float64 `json:"bounce_rate,omitempty"`
	AvgDurationSec float64 `json:"avg_duration_sec,omitempty"`
}

type SiteTrendResult struct {
	Current  StatsResult `json:"current"`
	Previous StatsResult `json:"previous"`
	Change   StatsChange `json:"change"`
}

type PageStat struct {
	URL        string  `json:"url"`
	Pageviews  int     `json:"pageviews"`
	Visitors   int     `json:"visitors,omitempty"`
	Entries    int     `json:"entries,omitempty"`
	Exits      int     `json:"exits,omitempty"`
	BounceRate float64 `json:"bounce_rate,omitempty"`
}

type ReferrerStat struct {
	Referrer string `json:"referrer"`
	Visitors int    `json:"visitors"`
}

type VitalStat struct {
	Name  string  `json:"name"`
	Value float64 `json:"value"`
}

type VitalDistribution struct {
	Name             string `json:"name"`
	Total            int    `json:"total"`
	Good             int    `json:"good"`
	NeedsImprovement int    `json:"needs_improvement"`
	Poor             int    `json:"poor"`
}

type PagePerformanceStat struct {
	URL     string   `json:"url"`
	LCP     *float64 `json:"lcp"`
	INP     *float64 `json:"inp"`
	CLS     *float64 `json:"cls"`
	Traffic int      `json:"traffic"`
}

type PerformanceScore struct {
	Score        int            `json:"score"`
	Rating       string         `json:"rating"`
	MetricScores map[string]int `json:"metric_scores"`
	SampleSize   int            `json:"sample_size"`
}

type CustomEventSummary struct {
	TotalEvents    int     `json:"total_events"`
	UniqueUsers    int     `json:"unique_users"`
	ConversionRate float64 `json:"conversion_rate"`
	ChangePercent  float64 `json:"change_percent"`
}

type CustomEventStat struct {
	EventName     string  `json:"event_name"`
	TotalCount    int     `json:"total_count"`
	UniqueUsers   int     `json:"unique_users"`
	ChangePercent float64 `json:"change_percent"`
}

type CustomEventsResult struct {
	Summary CustomEventSummary `json:"summary"`
	Events  []CustomEventStat  `json:"events"`
}

type CustomEventTimeSeriesBucket struct {
	Date  string `json:"date"`
	Count int    `json:"count"`
}

type PropertyValueStat struct {
	Value       string  `json:"value"`
	Count       int     `json:"count"`
	UniqueUsers int     `json:"unique_users"`
	Share       float64 `json:"share"`
}

type PropertyBreakdown struct {
	Key    string              `json:"key"`
	Total  int                 `json:"total"`
	Values []PropertyValueStat `json:"values"`
}

type DeviceStat struct {
	Device string `json:"device"`
	Count  int    `json:"count"`
}

type SiteStat struct {
	SiteID        string   `json:"site_id"`
	Name          string   `json:"name"`
	Domain        string   `json:"domain"`
	Domains       []string `json:"domains,omitempty"`
	Timezone      string   `json:"timezone"`
	RetentionDays int      `json:"retention_days"`
}

type SiteSummaryStat struct {
	SiteStat
	Trends        SiteTrendResult   `json:"trends"`
	Sparkline     []int             `json:"sparkline"`
	VitalsSummary map[string]string `json:"vitals_summary"`
	ActiveNow     int               `json:"active_now"`
}

type TimeSeriesBucket struct {
	Date           string `json:"date"` // "YYYY-MM-DD" or "YYYY-MM-DD HH:00"
	Pageviews      int    `json:"pageviews"`
	UniqueVisitors int    `json:"uniqueVisitors,omitempty"`
	Sessions       int    `json:"sessions,omitempty"`
}

// --- PostHog-in-1-Binary Product OS Types ---

type FunnelStep struct {
	Type  string `json:"type"`            // "pageview" or "event"
	Match string `json:"match"`           // pathname (for pageview) or event_name (for event)
	Label string `json:"label,omitempty"` // display label
}

type FunnelQuery struct {
	SiteID        string       `json:"site_id"`
	From          string       `json:"from"`
	To            string       `json:"to"`
	Steps         []FunnelStep `json:"steps"`
	WindowMinutes int          `json:"window_minutes,omitempty"`
}

type FunnelStepResult struct {
	Index           int     `json:"index"`
	Label           string  `json:"label"`
	Type            string  `json:"type"`
	Match           string  `json:"match"`
	Count           int     `json:"count"`
	ConversionRate  float64 `json:"conversion_rate"`   // % of step 0
	StepConversion  float64 `json:"step_conversion"`   // % of previous step
	DropOffCount    int     `json:"drop_off_count"`    // users dropped from previous step
	MedianSecondsTo float64 `json:"median_seconds_to"` // median seconds from previous step
}

type FunnelResult struct {
	Steps             []FunnelStepResult `json:"steps"`
	OverallConversion float64            `json:"overall_conversion"`
	WindowMinutes     int                `json:"window_minutes"`
}

type SavedFunnel struct {
	ID            int64        `json:"id"`
	SiteID        string       `json:"site_id"`
	Name          string       `json:"name"`
	Steps         []FunnelStep `json:"steps"`
	WindowMinutes int          `json:"window_minutes"`
	CreatedAt     time.Time    `json:"created_at"`
	UpdatedAt     time.Time    `json:"updated_at"`
}

type FeatureFlagRules struct {
	Paths   []string `json:"paths,omitempty"`
	AllowID []string `json:"allow_ids,omitempty"`
	DenyID  []string `json:"deny_ids,omitempty"`
}

type FeatureFlag struct {
	SiteID         string           `json:"site_id"`
	Key            string           `json:"key"`
	Name           string           `json:"name"`
	Description    string           `json:"description"`
	Enabled        bool             `json:"enabled"`
	RolloutPercent int              `json:"rollout_percent"`
	Rules          FeatureFlagRules `json:"rules"`
	CreatedAt      time.Time        `json:"created_at,omitempty"`
	UpdatedAt      time.Time        `json:"updated_at,omitempty"`
}

type FlagEvaluationResult struct {
	SiteID string          `json:"site_id"`
	Flags  map[string]bool `json:"flags"`
}

type Annotation struct {
	ID          int64     `json:"id"`
	SiteID      string    `json:"site_id"`
	Label       string    `json:"label"`
	Description string    `json:"description,omitempty"`
	Category    string    `json:"category"` // deploy, release, incident, marketing
	OccurredAt  time.Time `json:"occurred_at"`
	CreatedAt   time.Time `json:"created_at,omitempty"`
}

type ErrorGroup struct {
	Fingerprint string    `json:"fingerprint"`
	Message     string    `json:"message"`
	ErrorType   string    `json:"error_type"`
	TopURL      string    `json:"top_url"`
	StackSample string    `json:"stack_sample,omitempty"`
	Occurrences int       `json:"occurrences"`
	UniqueUsers int       `json:"unique_users"`
	FirstSeen   time.Time `json:"first_seen"`
	LastSeen    time.Time `json:"last_seen"`
}

type SQLQueryResult struct {
	Columns    []string `json:"columns"`
	Rows       [][]any  `json:"rows"`
	RowCount   int      `json:"row_count"`
	Truncated  bool     `json:"truncated"`
	DurationMs float64  `json:"duration_ms"`
}

type OverviewResult struct {
	Trends         SiteTrendResult    `json:"trends"`
	TimeSeries     []TimeSeriesBucket `json:"timeseries"`
	PreviousSeries []TimeSeriesBucket `json:"previous_timeseries,omitempty"`
	Pages          []PageStat         `json:"pages"`
	EntryPages     []PageStat         `json:"entry_pages"`
	ExitPages      []PageStat         `json:"exit_pages"`
	Referrers      []ReferrerStat     `json:"referrers"`
	Devices        []DeviceStat       `json:"devices"`
	Annotations    []Annotation       `json:"annotations"`
	ActiveNow      int                `json:"active_now"`
	Granularity    string             `json:"granularity"`
}

type LiveEvent struct {
	ID          string    `json:"id"`
	SiteID      string    `json:"site_id"`
	EventName   string    `json:"event_name"`
	Pathname    string    `json:"pathname"`
	Referrer    string    `json:"referrer,omitempty"`
	Device      string    `json:"device"`
	Timestamp   time.Time `json:"timestamp"`
	VisitorHash string    `json:"visitor_hash,omitempty"`
}

type EventRepository interface {
	CreateSite(ctx context.Context, site *Site) error
	DeleteSite(ctx context.Context, siteID string) error
	ValidateSite(ctx context.Context, siteID, domain string) error
	GetSiteLocation(ctx context.Context, siteID string) (*time.Location, error)
	GetSystemStatus(ctx context.Context) (*SystemStatus, error)
	Insert(ctx context.Context, event *Event) error
	InsertBatch(ctx context.Context, events []*Event) error
	GetStats(ctx context.Context, siteKey, from, to string) (*StatsResult, error)
	GetStatsFiltered(ctx context.Context, siteKey, from, to string, filter QueryFilter) (*StatsResult, error)
	GetTopPages(ctx context.Context, siteKey, from, to string, limit int) ([]PageStat, error)
	GetTopPagesFiltered(ctx context.Context, siteKey, from, to string, limit int, filter QueryFilter) ([]PageStat, error)
	GetEntryExitPages(ctx context.Context, siteKey, from, to string, limit int, filter QueryFilter) (entries []PageStat, exits []PageStat, err error)
	GetTopReferrers(ctx context.Context, siteKey, from, to string, limit int) ([]ReferrerStat, error)
	GetTopReferrersFiltered(ctx context.Context, siteKey, from, to string, limit int, filter QueryFilter) ([]ReferrerStat, error)
	GetVitals(ctx context.Context, siteKey, from, to string) ([]VitalStat, error)
	GetVitalDistributions(ctx context.Context, siteKey, from, to string) ([]VitalDistribution, error)
	GetPagePerformance(ctx context.Context, siteKey, from, to string, limit int) ([]PagePerformanceStat, error)
	GetPerformanceScore(ctx context.Context, siteKey, from, to string) (*PerformanceScore, error)
	GetCustomEvents(ctx context.Context, siteKey, from, to string) (*CustomEventsResult, error)
	GetCustomEventTimeSeries(ctx context.Context, siteKey, eventName, from, to string) ([]CustomEventTimeSeriesBucket, error)
	GetCustomEventProperties(ctx context.Context, siteKey, eventName, from, to string) ([]PropertyBreakdown, error)
	GetDevices(ctx context.Context, siteKey, from, to string) ([]DeviceStat, error)
	GetDevicesFiltered(ctx context.Context, siteKey, from, to string, filter QueryFilter) ([]DeviceStat, error)
	GetPageviewsTimeSeries(ctx context.Context, siteKey, from, to string) ([]TimeSeriesBucket, error)
	GetUniqueVisitorsTimeSeries(ctx context.Context, siteKey, from, to string) ([]TimeSeriesBucket, error)
	GetSessionsTimeSeries(ctx context.Context, siteKey, from, to string) ([]TimeSeriesBucket, error)
	GetCombinedTimeSeries(ctx context.Context, siteKey, from, to string, filter QueryFilter) ([]TimeSeriesBucket, string, error)
	GetSites(ctx context.Context) ([]SiteStat, error)
	QueryFunnel(ctx context.Context, q FunnelQuery) (*FunnelResult, error)
	ListSavedFunnels(ctx context.Context, siteID string) ([]SavedFunnel, error)
	SaveFunnel(ctx context.Context, funnel *SavedFunnel) error
	DeleteFunnel(ctx context.Context, siteID string, id int64) error
	ListFeatureFlags(ctx context.Context, siteID string) ([]FeatureFlag, error)
	UpsertFeatureFlag(ctx context.Context, flag *FeatureFlag) error
	DeleteFeatureFlag(ctx context.Context, siteID, key string) error
	EvaluateFeatureFlags(ctx context.Context, siteID, distinctID, pathname string) (*FlagEvaluationResult, error)
	ListAnnotations(ctx context.Context, siteID, from, to string) ([]Annotation, error)
	CreateAnnotation(ctx context.Context, ann *Annotation) error
	DeleteAnnotation(ctx context.Context, siteID string, id int64) error
	GetErrorGroups(ctx context.Context, siteKey, from, to string, limit int) ([]ErrorGroup, error)
	ExecuteReadOnlySQL(ctx context.Context, query string, maxRows int) (*SQLQueryResult, error)
	Close() error
}
