package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// validateSearchRequest caps the keyword at 500 characters (runes, after
// trimming). This is the same function the MCP tool calls after its own
// stricter check, so both entry points share the rule.
func TestSearchQueryLength(t *testing.T) {
	for _, c := range []struct {
		name string
		q    string
		ok   bool
	}{
		{"500 characters", strings.Repeat("a", 500), true},
		// 500 two-byte characters are 1000 bytes: the limit counts characters.
		{"500 accented characters", strings.Repeat("á", 500), true},
		{"trimmed spaces do not count", "  " + strings.Repeat("a", 500) + "  ", true},
		{"501 characters", strings.Repeat("a", 501), false},
		{"501 accented characters", strings.Repeat("á", 501), false},
	} {
		code, msg := validateSearchRequest(&searchRequest{Query: c.q})
		if c.ok && msg != "" {
			t.Errorf("%s: unexpected error %d %q", c.name, code, msg)
		}
		if !c.ok {
			if code != http.StatusBadRequest || msg != "query is too long (max 500 characters)" {
				t.Errorf("%s: got %d %q", c.name, code, msg)
			}
		}
	}
}

// Through the real handler: an over-long keyword is a 400 with the message, and
// it is refused before any upstream (OpenAlex) request could be made, because
// the handler has no network to reach in this test and answers 400 first.
func TestHandleSearchRejectsLongQuery(t *testing.T) {
	body := `{"query":"` + strings.Repeat("a", 501) + `"}`
	rec := httptest.NewRecorder()
	handleSearch(rec, httptest.NewRequest(http.MethodPost, "/api/search", strings.NewReader(body)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status %d, want 400", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "query is too long (max 500 characters)") {
		t.Errorf("body %q", rec.Body.String())
	}
}
