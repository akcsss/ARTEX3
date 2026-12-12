package db

import (
	"errors"
	"testing"
)

func TestTaskCredentialOperatorOwnership(t *testing.T) {
	d, store, id := planningFixture(t)
	user := TaskCredentialInput{Domain: "example.test", Username: "fixture", Source: "user", Password: "fixture-private", Note: "private note"}
	saved, err := d.UpsertTaskCredential(id, user)
	if err != nil {
		t.Fatal(err)
	}
	agent := TaskCredentialInput{Domain: user.Domain, Username: user.Username, Source: "agent", Password: "fixture-replacement", Note: "replacement"}
	if _, err := store.UpsertTaskCredential(id, agent); !errors.Is(err, ErrTaskCredentialProtected) {
		t.Fatalf("expected protected record error, got %v", err)
	}
	rows, err := d.TaskCredentials(id)
	if err != nil || len(rows) != 1 || rows[0] != saved {
		t.Fatalf("operator record changed after refused update, err=%v", err)
	}
	if visible, err := store.TaskCredentials(id); err != nil || len(visible) != 0 {
		t.Fatalf("protected record visible to agent, err=%v", err)
	}
	user.Password = "fixture-rotated"
	if got, err := d.UpsertTaskCredential(id, user); err != nil || got.ID != saved.ID || got.Password != user.Password {
		t.Fatalf("operator must retain update access, err=%v", err)
	}
	request := TaskCredentialInput{Domain: user.Domain, Username: user.Username, Source: "user"}
	if _, err := d.UpsertTaskCredential(id, request); err != nil {
		t.Fatal(err)
	}
	if visible, err := store.TaskCredentials(id); err != nil || len(visible) != 1 || visible[0].Note != "" || visible[0].Password != "" {
		t.Fatalf("registration request must not inherit private fields, err=%v", err)
	}
	agent.Username = "agent-owned"
	created, err := store.UpsertTaskCredential(id, agent)
	if err != nil {
		t.Fatal(err)
	}
	agent.Password = "fixture-changed"
	if got, err := store.UpsertTaskCredential(id, agent); err != nil || got.ID != created.ID || got.Password != agent.Password {
		t.Fatalf("agent-owned update failed, err=%v", err)
	}
	user.Username = agent.Username
	if _, err := d.UpsertTaskCredential(id, user); err != nil {
		t.Fatal(err)
	}
	if _, err := store.UpsertTaskCredential(id, agent); !errors.Is(err, ErrTaskCredentialProtected) {
		t.Fatalf("operator takeover must protect the existing row, got %v", err)
	}
}
