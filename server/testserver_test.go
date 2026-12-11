package server

import (
	"context"
	"strconv"
	"testing"
	"time"

	"github.com/Autumn-27/artex/db"
)

// stopTestServer cancels a test server's context and joins what New started.
// New restores every unfinished task in the shared database and runs its
// planner, worker and deadline loops, which write under m.dir. Call it with
// defer right after New, so it runs before m.Close and the TempDir cleanups.
func stopTestServer(t *testing.T, s *Server, cancel context.CancelFunc) {
	t.Helper()
	cancel()
	for _, task := range s.m.List() {
		s.engine.BeginDelete(task.ID)
		waitCtx, waitCancel := context.WithTimeout(context.Background(), 30*time.Second)
		if err := s.waitTaskQuiescent(waitCtx, task.ID); err != nil {
			t.Errorf("task %s still running at teardown: %v", task.ID, err)
		}
		waitCancel()
		s.engine.StopTask(task.ID)
	}
	s.archiveWG.Wait()
	<-s.side.done
}

// mkGateTask creates a task (and its exploration) for an intercept fixture.
// intercept_pending.task_id is BIGINT with a foreign key to tasks since
// migration 0007, so a synthetic string id no longer stands in for a task.
// Returns the task id as the string the HTTP layer passes around.
func mkGateTask(t *testing.T, d *db.DB, name string) string {
	t.Helper()
	var expID int64
	if err := d.QueryRow(`INSERT INTO explorations(description, goal) VALUES ($1,$1) RETURNING id`, name).Scan(&expID); err != nil {
		t.Fatalf("create exploration: %v", err)
	}
	var id int64
	if err := d.QueryRow(`INSERT INTO tasks(name, description, goal, exploration_id) VALUES ($1,$1,$1,$2) RETURNING id`,
		name, expID).Scan(&id); err != nil {
		t.Fatalf("create task: %v", err)
	}
	t.Cleanup(func() {
		_, _ = d.Exec(`DELETE FROM intercept_pending WHERE task_id=$1`, id)
		_, _ = d.Exec(`DELETE FROM tasks WHERE id=$1`, id)
		_, _ = d.Exec(`DELETE FROM explorations WHERE id=$1`, expID)
	})
	return strconv.FormatInt(id, 10)
}
