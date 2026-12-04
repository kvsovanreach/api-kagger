package kagger

import (
	"encoding/json"
	"net/http"
	"os"
	"reflect"
	"strings"
	"testing"
)

// The cases every implementation of the filter must agree on (see scripts/make-filter-cases.mjs
// in the repository). A copy sits in testdata so the module tests on its own.
type filterCase struct {
	Name     string `json:"name"`
	Audience struct {
		Roles        []string `json:"roles"`
		ShowInternal bool     `json:"showInternal"`
	} `json:"audience"`
	Document json.RawMessage `json:"document"`
	Expected any             `json:"expected"`
}

func TestFilterSpecMatchesTheReferenceImplementation(t *testing.T) {
	data, err := os.ReadFile("testdata/filter-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []filterCase
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) < 8 {
		t.Fatalf("only %d cases", len(cases))
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			before := string(c.Document)
			out, err := FilterSpec(c.Document, Audience{Roles: c.Audience.Roles, ShowInternal: c.Audience.ShowInternal})
			if err != nil {
				t.Fatal(err)
			}
			var got any
			if err := json.Unmarshal(out, &got); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, c.Expected) {
				want, _ := json.Marshal(c.Expected)
				t.Errorf("got\n%s\nwant\n%s", out, want)
			}
			if string(c.Document) != before {
				t.Error("the input was modified")
			}
		})
	}
	if _, err := FilterSpec([]byte("not json"), Audience{}); err == nil {
		t.Error("invalid JSON should be an error")
	}
}

func TestHandlerFiltersTheDocumentForItsAudience(t *testing.T) {
	spec := []byte(`{"openapi":"3.0.3","info":{"title":"T","version":"1"},"paths":{
		"/open":{"get":{"responses":{"200":{"description":"ok"}}}},
		"/refunds":{"post":{"x-kagger-roles":["support"],"responses":{"200":{"description":"ok"}}}},
		"/debug":{"get":{"x-internal":true,"responses":{"200":{"description":"ok"}}}}}}`)
	h := mounted("/docs", Options{Spec: spec, AssetsURL: "/static", Audience: func(r *http.Request) Audience {
		return Audience{Roles: strings.Fields(r.Header.Get("X-Roles"))}
	}})
	res, body := get(t, h, "GET", "/docs/openapi.json")
	if strings.Contains(body, "refunds") || strings.Contains(body, "debug") || !strings.Contains(body, "/open") {
		t.Errorf("nothing should be visible but /open: %s", body)
	}
	if res.Header.Get("Cache-Control") != "private, no-store" {
		t.Errorf("a per-visitor document must not be cached: %q", res.Header.Get("Cache-Control"))
	}
	req, _ := http.NewRequest("GET", "/docs/openapi.json", nil)
	req.Header.Set("X-Roles", "support")
	rec := newRecorder(h, req)
	if !strings.Contains(rec, "refunds") || strings.Contains(rec, "x-kagger-roles") || strings.Contains(rec, "debug") {
		t.Errorf("support should see refunds and not debug: %s", rec)
	}
}
