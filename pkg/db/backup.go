package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
)

// Backup writes a consistent copy of the database at dbPath to destination.
// It is safe to run while another process is serving and writing events.
// An existing destination is never overwritten.
func Backup(ctx context.Context, dbPath, destination string) (err error) {
	if _, err := os.Stat(dbPath); err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	if _, err := os.Lstat(destination); err == nil {
		return fmt.Errorf("%s already exists", destination)
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("check destination: %w", err)
	}

	// Work in a private directory so a failed backup never looks complete.
	workDir, err := os.MkdirTemp(filepath.Dir(destination), ".iris-backup-")
	if err != nil {
		return fmt.Errorf("create backup directory: %w", err)
	}
	defer os.RemoveAll(workDir)
	partial := filepath.Join(workDir, "iris.db")

	// mode=rw reads the live WAL without creating a missing database.
	source, err := openBackupDB(dbPath, "mode=rw&_busy_timeout=5000")
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer source.Close()
	// VACUUM INTO copies one snapshot, including changes still in the WAL.
	if _, err := source.ExecContext(ctx, "VACUUM INTO ?", partial); err != nil {
		return fmt.Errorf("copy database: %w", err)
	}

	if err := checkIntegrity(ctx, partial); err != nil {
		return err
	}
	if err := os.Chmod(partial, 0600); err != nil {
		return fmt.Errorf("protect backup: %w", err)
	}
	// Link never replaces a file that appeared meanwhile, unlike Rename.
	linkErr := os.Link(partial, destination)
	if linkErr == nil {
		return nil
	}
	if errors.Is(linkErr, os.ErrExist) {
		return fmt.Errorf("%s already exists", destination)
	}
	// Some filesystems, such as exFAT, do not support links.
	if err := os.Rename(partial, destination); err != nil {
		return fmt.Errorf("save backup: %w", err)
	}
	return nil
}

func checkIntegrity(ctx context.Context, path string) error {
	backup, err := openBackupDB(path, "mode=ro")
	if err != nil {
		return fmt.Errorf("check backup: %w", err)
	}
	defer backup.Close()
	var result string
	if err := backup.QueryRowContext(ctx, "PRAGMA quick_check(1)").Scan(&result); err != nil {
		return fmt.Errorf("check backup: %w", err)
	}
	if result != "ok" {
		return fmt.Errorf("check backup: %s", result)
	}
	return nil
}

func openBackupDB(path, params string) (*sql.DB, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	location := url.URL{Scheme: "file", Path: absolute, RawQuery: params}
	return sql.Open("sqlite3", location.String())
}
