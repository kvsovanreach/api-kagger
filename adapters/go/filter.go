package kagger

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
)

// Audience says who is asking for the document.
type Audience struct {
	// Roles this visitor has. Operations restricted with x-kagger-roles need one of them.
	Roles []string
	// ShowInternal keeps operations marked x-internal: true.
	ShowInternal bool
}

var (
	filterMethods = []string{"get", "put", "post", "delete", "options", "head", "patch", "trace"}
	componentRef  = regexp.MustCompile(`^#/(components/[^/]+|definitions|parameters|responses)/([^/]+)`)
)

// FilterSpec returns the OpenAPI document (JSON) without what an audience may
// not see: operations marked x-internal (unless ShowInternal), operations whose
// x-kagger-roles share no role with Roles, and every component and tag that
// only those operations used. x-kagger-roles and x-internal are stripped from
// what remains, so role names do not leak and the page shows all of it.
//
// It is the same filter as filterSpec in the Node adapter, filter_spec in the
// Python one and "kagger filter" on the command line; all are tested against
// one set of cases. Object keys in the result are in alphabetical order.
func FilterSpec(spec []byte, audience Audience) ([]byte, error) {
	var doc map[string]any
	if err := json.Unmarshal(spec, &doc); err != nil {
		return nil, err
	}
	filterDocument(doc, audience)
	return json.Marshal(doc)
}

func visibleTo(operation map[string]any, audience Audience) bool {
	if internal, _ := operation["x-internal"].(bool); internal && !audience.ShowInternal {
		return false
	}
	wanted, _ := operation["x-kagger-roles"].([]any)
	if len(wanted) == 0 {
		return true
	}
	for _, role := range wanted {
		for _, held := range audience.Roles {
			if role == held {
				return true
			}
		}
	}
	return false
}

// references collects every "#/components/<type>/<name>" reference under node, as "type/name".
func references(node any, found map[string]bool) map[string]bool {
	switch value := node.(type) {
	case []any:
		for _, child := range value {
			references(child, found)
		}
	case map[string]any:
		for key, child := range value {
			if text, ok := child.(string); ok && key == "$ref" {
				if match := componentRef.FindStringSubmatch(text); match != nil {
					name, err := url.PathUnescape(match[2])
					if err != nil {
						name = match[2]
					}
					name = strings.ReplaceAll(strings.ReplaceAll(name, "~1", "/"), "~0", "~")
					found[match[1]+"/"+name] = true
				}
			} else if mapping, ok := child.(map[string]any); ok && key == "mapping" {
				// Discriminator mappings reference schemas by plain strings.
				for _, target := range mapping {
					references(map[string]any{"$ref": target}, found)
				}
			} else {
				references(child, found)
			}
		}
	}
	return found
}

func tagNames(operation map[string]any, into map[string]bool) {
	tags, _ := operation["tags"].([]any)
	for _, tag := range tags {
		if name, ok := tag.(string); ok {
			into[name] = true
		}
	}
}

func filterDocument(doc map[string]any, audience Audience) {
	var removed []any
	keptTags, removedTags := map[string]bool{}, map[string]bool{}

	for _, group := range []string{"paths", "webhooks"} {
		items, _ := doc[group].(map[string]any)
		for path, raw := range items {
			item, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			before := len(removed)
			left := false
			for _, method := range filterMethods {
				operation, ok := item[method].(map[string]any)
				if !ok {
					continue
				}
				if visibleTo(operation, audience) {
					tagNames(operation, keptTags)
					// The decision has been made here, so the page is not asked to make it again.
					delete(operation, "x-kagger-roles")
					delete(operation, "x-internal")
					left = true
				} else {
					removed = append(removed, operation)
					tagNames(operation, removedTags)
					delete(item, method)
				}
			}
			// A path with no operations left says nothing, and its name alone may say too much.
			if _, isRef := item["$ref"]; len(removed) > before && !left && !isRef {
				// What the path item itself referenced (shared parameters) goes with it.
				removed = append(removed, item)
				delete(items, path)
			}
		}
	}
	if len(removed) == 0 {
		return
	}

	onlyRemoved := func(tag string) bool { return removedTags[tag] && !keptTags[tag] }
	if tags, ok := doc["tags"].([]any); ok {
		kept := []any{}
		for _, tag := range tags {
			entry, _ := tag.(map[string]any)
			if name, _ := entry["name"].(string); !onlyRemoved(name) {
				kept = append(kept, tag)
			}
		}
		doc["tags"] = kept
	}
	if groups, ok := doc["x-tagGroups"].([]any); ok {
		for _, group := range groups {
			entry, _ := group.(map[string]any)
			tags, ok := entry["tags"].([]any)
			if !ok {
				continue
			}
			kept := []any{}
			for _, tag := range tags {
				if name, _ := tag.(string); !onlyRemoved(name) {
					kept = append(kept, tag)
				}
			}
			entry["tags"] = kept
		}
	}

	stores := map[string]map[string]any{}
	components, _ := doc["components"].(map[string]any)
	for kind, store := range components {
		if entries, ok := store.(map[string]any); ok {
			stores["components/"+kind] = entries
		}
	}
	for _, legacy := range []string{"definitions", "parameters", "responses"} {
		if entries, ok := doc[legacy].(map[string]any); ok {
			stores[legacy] = entries
		}
	}
	lookup := func(id string) any {
		for kind, store := range stores {
			if strings.HasPrefix(id, kind+"/") {
				return store[id[len(kind)+1:]]
			}
		}
		return nil
	}
	// Follow references through the components: a schema used only by a removed schema goes too.
	closure := func(start map[string]bool) map[string]bool {
		queue := make([]string, 0, len(start))
		for id := range start {
			queue = append(queue, id)
		}
		for len(queue) > 0 {
			id := queue[0]
			queue = queue[1:]
			for next := range references(lookup(id), map[string]bool{}) {
				if !start[next] {
					start[next] = true
					queue = append(queue, next)
				}
			}
		}
		return start
	}

	suspect := closure(references(removed, map[string]bool{}))
	rest := map[string]any{}
	for key, value := range doc {
		if key != "components" && key != "definitions" && key != "parameters" && key != "responses" {
			rest[key] = value
		}
	}
	reachable := closure(references(rest, map[string]bool{}))
	// Anything nobody referenced before stays: only what the removed operations brought in is dropped.
	for kind, store := range stores {
		if kind == "components/securitySchemes" {
			continue
		}
		for name := range store {
			if id := kind + "/" + name; suspect[id] && !reachable[id] {
				delete(store, name)
			}
		}
		if strings.HasPrefix(kind, "components/") && len(store) == 0 {
			delete(components, strings.TrimPrefix(kind, "components/"))
		}
	}
}
