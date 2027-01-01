package db

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

func TestBackup_CopiesLiveDatabase(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	source := filepath.Join(dir, "live data.db")
	repo, err := NewSqliteDB(source)
	if err != nil {
		t.Fatalf("NewSqliteDB: %v", err)
	}
	defer repo.Close()
	if err := repo.CreateSite(ctx, &core.Site{ID: "acme", Name: "Acme", Timezone: "UTC", RetentionDays: 365, Domains: []string{"acme.dev"}}); err != nil {
		t.Fatalf("CreateSite: %v", err)
	}

	// Keep writing during the backup so it has to read a live WAL.
	stop, writerDone := make(chan struct{}), make(chan error, 1)
	insert := func(id string) error {
		return repo.Insert(ctx, &core.Event{
			ID: id, EventName: "$pageview", SiteID: "acme", Domain: "acme.dev",
			URL: "https://acme.dev/", Pathname: "/", SessionID: "s", VisitorID: "v",
			Timestamp: time.Now().UTC(), Properties: map[string]any{},
		})
	}
	if err := insert("before"); err != nil {
		t.Fatalf("Insert: %v", err)
	}
	go func() {
		for i := 0; ; i++ {
			select {
			case <-stop:
				writerDone <- nil
				return
			default:
				if err := insert("live-" + time.Now().Format(time.RFC3339Nano)); err != nil {
					writerDone <- err
					return
				}
			}
		}
	}()

	destination := filepath.Join(dir, "backup.db")
	backupErr := Backup(ctx, source, destination)
	close(stop)
	if err := <-writerDone; err != nil {
		t.Fatalf("write during backup: %v", err)
	}
	if backupErr != nil {
		t.Fatalf("Backup: %v", backupErr)
	}

	restored, err := NewSqliteDB(destination)
	if err != nil {
		t.Fatalf("open backup: %v", err)
	}
	defer restored.Close()
	var count int
	if err := restored.db.QueryRow("SELECT COUNT(*) FROM events WHERE id = 'before'").Scan(&count); err != nil || count != 1 {
		t.Errorf("committed event count = %d, err = %v", count, err)
	}
	if _, err := restored.ProjectPending(ctx, 1000); err != nil {
		t.Errorf("backup cannot be used by the server: %v", err)
	}
	info, err := os.Stat(destination)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Errorf("backup mode = %v, err = %v", info.Mode(), err)
	}
}

func TestBackup_Failures(t *testing.T) {
	dir := t.TempDir()
	missing := filepath.Join(dir, "missing.db")
	if err := Backup(context.Background(), missing, filepath.Join(dir, "out.db")); err == nil {
		t.Error("expected an error for a missing database")
	}
	if _, err := os.Stat(missing); !os.IsNotExist(err) {
		t.Error("backup created the missing source database")
	}

	source := filepath.Join(dir, "iris.db")
	repo, err := NewSqliteDB(source)
	if err != nil {
		t.Fatalf("NewSqliteDB: %v", err)
	}
	defer repo.Close()
	existing := filepath.Join(dir, "existing.db")
	if err := os.WriteFile(existing, []byte("keep"), 0600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	if err := Backup(context.Background(), source, existing); err == nil {
		t.Error("expected an error for an existing destination")
	}
	if content, _ := os.ReadFile(existing); string(content) != "keep" {
		t.Error("backup overwrote an existing file")
	}
}
