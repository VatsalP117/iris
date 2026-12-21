package db

import (
	"context"
	"fmt"
	"time"
)

const retentionDeleteChunkSize = 5000

// ApplyRetention removes raw and projected data outside each site's configured
// retention window in bounded chunks so live ingestion is never starved.
func (r *SqliteRepository) ApplyRetention(ctx context.Context, now time.Time) (int64, error) {
	now = now.UTC()
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, timezone, retention_days FROM sites
	`)
	if err != nil {
		return 0, err
	}
	type policy struct {
		siteID    string
		cutoff    time.Time
		cutoffDay string
	}
	var policies []policy
	for rows.Next() {
		var siteID, timezone string
		var days int
		if err := rows.Scan(&siteID, &timezone, &days); err != nil {
			rows.Close()
			return 0, err
		}
		loc, locErr := time.LoadLocation(timezone)
		if locErr != nil || timezone == "" {
			loc = time.UTC
		}
		cutoff := now.AddDate(0, 0, -days)
		policies = append(policies, policy{
			siteID:    siteID,
			cutoff:    cutoff,
			cutoffDay: cutoff.In(loc).Format(time.DateOnly),
		})
	}
	if err := rows.Close(); err != nil {
		return 0, err
	}

	var totalDeleted int64
	for _, item := range policies {
		// Delete raw events in bounded chunks to avoid long writer lock holds.
		for {
			tx, err := r.writer.BeginTx(ctx, nil)
			if err != nil {
				return totalDeleted, err
			}
			res, err := tx.ExecContext(ctx, `
				DELETE FROM events
				WHERE seq IN (
					SELECT seq FROM events
					WHERE site_id = ? AND occurred_at_us < ?
					LIMIT ?
				)
			`, item.siteID, item.cutoff.UnixMicro(), retentionDeleteChunkSize)
			if err != nil {
				tx.Rollback()
				return totalDeleted, fmt.Errorf("delete expired events for site %s: %w", item.siteID, err)
			}
			deleted, err := res.RowsAffected()
			if err != nil {
				tx.Rollback()
				return totalDeleted, err
			}
			if err := tx.Commit(); err != nil {
				return totalDeleted, err
			}
			totalDeleted += deleted
			if deleted < retentionDeleteChunkSize {
				break
			}
		}

		// Clean up expired projections and rebuild boundary sessions atomically.
		tx, err := r.writer.BeginTx(ctx, nil)
		if err != nil {
			return totalDeleted, err
		}

		boundaryRows, err := tx.QueryContext(ctx, `
			SELECT session_id FROM sessions
			WHERE site_id = ? AND started_at_us < ? AND ended_at_us >= ?
		`, item.siteID, item.cutoff.UnixMicro(), item.cutoff.UnixMicro())
		if err != nil {
			tx.Rollback()
			return totalDeleted, fmt.Errorf("read boundary sessions for site %s: %w", item.siteID, err)
		}
		var boundarySessions []string
		for boundaryRows.Next() {
			var sessionID string
			if err := boundaryRows.Scan(&sessionID); err != nil {
				boundaryRows.Close()
				tx.Rollback()
				return totalDeleted, err
			}
			boundarySessions = append(boundarySessions, sessionID)
		}
		if err := boundaryRows.Close(); err != nil {
			tx.Rollback()
			return totalDeleted, err
		}

		deletions := []struct {
			statement string
			cutoff    any
		}{
			{"DELETE FROM sessions WHERE site_id = ? AND ended_at_us < ?", item.cutoff.UnixMicro()},
			{"DELETE FROM daily_site_metrics WHERE site_id = ? AND day < ?", item.cutoffDay},
			{"DELETE FROM daily_page_metrics WHERE site_id = ? AND day < ?", item.cutoffDay},
			{"DELETE FROM daily_referrer_visitors WHERE site_id = ? AND day < ?", item.cutoffDay},
			{"DELETE FROM daily_visitors WHERE site_id = ? AND day < ?", item.cutoffDay},
			{"DELETE FROM daily_sessions WHERE site_id = ? AND day < ?", item.cutoffDay},
		}
		for _, deletion := range deletions {
			if _, err := tx.ExecContext(ctx, deletion.statement, item.siteID, deletion.cutoff); err != nil {
				tx.Rollback()
				return totalDeleted, fmt.Errorf("delete expired projections for site %s: %w", item.siteID, err)
			}
		}

		var throughSeq int64
		if err := tx.QueryRowContext(ctx, `
			SELECT COALESCE((SELECT last_seq FROM projection_checkpoints WHERE name = ?), 0)
		`, analyticsProjectionName).Scan(&throughSeq); err != nil {
			tx.Rollback()
			return totalDeleted, err
		}
		for _, sessionID := range boundarySessions {
			if err := rebuildSession(ctx, tx, item.siteID, sessionID, throughSeq); err != nil {
				tx.Rollback()
				return totalDeleted, fmt.Errorf("rebuild retained session %s: %w", sessionID, err)
			}
		}
		if err := tx.Commit(); err != nil {
			return totalDeleted, err
		}
	}

	if totalDeleted > 0 {
		_, _ = r.writer.ExecContext(ctx, "PRAGMA wal_checkpoint(PASSIVE)")
	}
	return totalDeleted, nil
}
