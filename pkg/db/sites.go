package db

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

func (r *SqliteRepository) CreateSite(ctx context.Context, site *core.Site) error {
	if site == nil {
		return fmt.Errorf("site is required")
	}
	siteID := strings.TrimSpace(site.ID)
	if siteID == "" {
		return fmt.Errorf("site id is required")
	}
	name := strings.TrimSpace(site.Name)
	if name == "" {
		name = siteID
	}
	timezone := strings.TrimSpace(site.Timezone)
	if timezone == "" {
		timezone = "UTC"
	}
	if _, err := time.LoadLocation(timezone); err != nil {
		return fmt.Errorf("invalid timezone %q: %w", timezone, err)
	}
	retentionDays := site.RetentionDays
	if retentionDays <= 0 {
		retentionDays = 365
	}

	domains, err := normalizedDomains(site.Domains)
	if err != nil {
		return err
	}
	if len(domains) == 0 {
		return fmt.Errorf("at least one domain is required")
	}
	now := time.Now().UTC().UnixMicro()
	tx, err := r.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var existingTimezone string
	var hasEvents int
	err = tx.QueryRowContext(ctx, `
		SELECT timezone, EXISTS(SELECT 1 FROM events WHERE site_id = sites.id LIMIT 1)
		FROM sites WHERE id = ?
	`, siteID).Scan(&existingTimezone, &hasEvents)
	if err != nil && err != sql.ErrNoRows {
		return err
	}
	if err == nil && hasEvents == 1 && existingTimezone != timezone {
		return fmt.Errorf("%w: %s uses %s", core.ErrTimezoneImmutable, siteID, existingTimezone)
	}

	// Friendly check before hitting UNIQUE(hostname) constraint
	for _, domain := range domains {
		var owner string
		ownerErr := tx.QueryRowContext(ctx, `
			SELECT site_id FROM site_domains WHERE hostname = ? AND site_id != ?
		`, domain, siteID).Scan(&owner)
		if ownerErr == nil {
			return fmt.Errorf("%w: %s", core.ErrDomainTaken, domain)
		}
		if ownerErr != sql.ErrNoRows {
			return ownerErr
		}
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO sites(id, name, timezone, retention_days, created_at_us, disabled_at_us)
		VALUES (?, ?, ?, ?, ?, NULL)
		ON CONFLICT(id) DO UPDATE SET
			name = excluded.name,
			timezone = excluded.timezone,
			retention_days = excluded.retention_days,
			disabled_at_us = NULL
	`, siteID, name, timezone, retentionDays, now); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM site_domains WHERE site_id = ?", siteID); err != nil {
		return err
	}
	for index, domain := range domains {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO site_domains(site_id, hostname, is_primary, created_at_us)
			VALUES (?, ?, ?, ?)
			ON CONFLICT(site_id, hostname) DO UPDATE SET is_primary = excluded.is_primary
		`, siteID, domain, boolToInt(index == 0), now); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	site.ID = siteID
	site.Name = name
	site.Timezone = timezone
	site.RetentionDays = retentionDays
	site.Domains = domains
	r.invalidateSiteCache(siteID)
	return nil
}

func (r *SqliteRepository) DeleteSite(ctx context.Context, siteID string) error {
	siteID = strings.TrimSpace(siteID)
	if siteID == "" {
		return fmt.Errorf("%w: site id is required", core.ErrInvalidQuery)
	}
	tx, err := r.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, "DELETE FROM events WHERE site_id = ?", siteID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, "DELETE FROM sites WHERE id = ?", siteID)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return fmt.Errorf("%w: %s", core.ErrSiteNotFound, siteID)
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.invalidateSiteCache(siteID)
	r.invalidateFlagCache(siteID)
	return nil
}

func (r *SqliteRepository) ValidateSite(ctx context.Context, siteID, domain string) error {
	siteID = strings.TrimSpace(siteID)
	domain = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(domain)), ".")
	site, err := r.loadSiteCached(ctx, siteID)
	if err != nil {
		return err
	}
	if _, ok := site.domains[domain]; !ok {
		return fmt.Errorf("%w: %s", core.ErrDomainNotAllowed, domain)
	}
	return nil
}

func normalizedDomains(domains []string) ([]string, error) {
	seen := map[string]struct{}{}
	result := make([]string, 0, len(domains))
	for _, domain := range domains {
		domain = strings.TrimSpace(strings.ToLower(domain))
		domain = strings.TrimSuffix(domain, ".")
		if domain == "" {
			continue
		}
		if err := validateHostname(domain); err != nil {
			return nil, err
		}
		if _, ok := seen[domain]; ok {
			continue
		}
		seen[domain] = struct{}{}
		result = append(result, domain)
	}
	return result, nil
}

func validateHostname(hostname string) error {
	if len(hostname) > 253 || strings.ContainsAny(hostname, " /:@*?#\t\r\n") {
		return fmt.Errorf("invalid hostname %q", hostname)
	}
	for _, label := range strings.Split(hostname, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return fmt.Errorf("invalid hostname %q", hostname)
		}
		for _, character := range label {
			if (character < 'a' || character > 'z') &&
				(character < '0' || character > '9') && character != '-' {
				return fmt.Errorf("invalid hostname %q", hostname)
			}
		}
	}
	return nil
}

func boolToInt(value bool) int {
	if value {
		return 1
	}
	return 0
}
