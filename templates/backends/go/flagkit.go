// FlagKit helpers for Go: Flagsmith local evaluation + webhook -> SSE.
//
//   - Uses the official flagsmith-go-client with local evaluation, so flags are
//     evaluated in-process from a cached environment document.
//   - The server-side key (ser.…) is read from the shared env file and picked up
//     (or switched) as soon as bootstrap writes it.
//   - Until the first fetch, flags fall back to flags.schema.json defaults.
package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	flagsmith "github.com/Flagsmith/flagsmith-go-client/v4"
)

// config returns process env first, then the project/shared env file (re-read every call).
func config(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	for _, path := range []string{os.Getenv("FLAGKIT_ENV_FILE"), ".env", "../.env"} {
		if path == "" {
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(data), "\n") {
			if name, value, ok := strings.Cut(line, "="); ok && strings.TrimSpace(name) == key {
				return strings.Trim(strings.TrimSpace(value), `"'`)
			}
		}
	}
	return fallback
}

// FlagDef is one entry of flags.schema.json.
type FlagDef struct {
	Type           string `json:"type"`
	DefaultEnabled bool   `json:"defaultEnabled"`
	DefaultValue   any    `json:"defaultValue"`
}

func loadSchema() map[string]FlagDef {
	for _, path := range []string{os.Getenv("FLAGKIT_SCHEMA_PATH"), "flags.schema.json", "../flags.schema.json"} {
		if path == "" {
			continue
		}
		if data, err := os.ReadFile(path); err == nil {
			schema := map[string]FlagDef{}
			if err := json.Unmarshal(data, &schema); err == nil {
				return schema
			}
		}
	}
	log.Println("[flagkit] flags.schema.json not found: no offline defaults")
	return map[string]FlagDef{}
}

// coerce converts a raw Flagsmith value to the schema type.
func coerce(def FlagDef, raw any) any {
	if def.Type == "boolean" {
		return nil
	}
	s := ""
	if raw != nil {
		s = fmt.Sprint(raw)
	}
	if s == "" {
		return def.DefaultValue
	}
	switch def.Type {
	case "json":
		var v any
		if err := json.Unmarshal([]byte(s), &v); err != nil {
			return def.DefaultValue
		}
		return v
	case "number":
		if n, err := strconv.ParseFloat(s, 64); err == nil {
			return n
		}
		return def.DefaultValue
	default:
		return s
	}
}

// FlagService owns the Flagsmith client and the cached-evaluation status.
type FlagService struct {
	mu        sync.RWMutex
	client    *flagsmith.Client
	cancel    context.CancelFunc
	key       string
	connected atomic.Bool
	loadedAt  atomic.Int64 // unix ms of the last successful fetch
	Schema    map[string]FlagDef
	Hub       *SSEHub
}

func NewFlagService() *FlagService {
	return &FlagService{Schema: loadSchema(), Hub: &SSEHub{clients: map[chan string]bool{}}}
}

// Start watches the env file: creates the client once the key exists, switches it
// when the key changes (another project), and retries quickly while Flagsmith is down.
func (s *FlagService) Start() {
	go func() {
		for tick := 0; ; tick++ {
			key := config("FLAGSMITH_SERVER_KEY", "")
			if key != "" && key != s.key {
				s.switchClient(key)
			} else if s.key != "" && (!s.connected.Load() || tick%10 == 0) {
				s.Refresh()
			}
			time.Sleep(3 * time.Second)
		}
	}()
}

func (s *FlagService) switchClient(key string) {
	apiURL := config("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/")
	log.Printf("[flagkit] Local evaluation client -> %s", apiURL)
	ctx, cancel := context.WithCancel(context.Background())
	client := flagsmith.NewClient(key,
		flagsmith.WithBaseURL(apiURL),
		flagsmith.WithLocalEvaluation(ctx),
		flagsmith.WithEnvironmentRefreshInterval(30*time.Second),
		flagsmith.WithRequestTimeout(5*time.Second),
	)
	s.mu.Lock()
	if s.cancel != nil {
		s.cancel() // stop the previous project's poller
	}
	s.client, s.cancel, s.key = client, cancel, key
	s.mu.Unlock()
	s.connected.Store(false)
	s.loadedAt.Store(0)
	s.Refresh()
}

// Refresh re-fetches the environment document now (called by the webhook).
func (s *FlagService) Refresh() bool {
	s.mu.RLock()
	client := s.client
	s.mu.RUnlock()
	if client == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ok := client.UpdateEnvironment(ctx) == nil
	if ok != s.connected.Swap(ok) {
		log.Printf("[flagkit] Flagsmith connected=%v", ok)
	}
	if ok {
		s.loadedAt.Store(time.Now().UnixMilli())
	}
	return ok
}

func (s *FlagService) Connected() bool { return s.connected.Load() }

func (s *FlagService) CacheLoadedAt() any {
	if t := s.loadedAt.Load(); t > 0 {
		return time.UnixMilli(t).UTC().Format(time.RFC3339)
	}
	return nil
}

// Evaluate returns { source, evaluatedAt, flags }.
func (s *FlagService) Evaluate() map[string]any {
	flags := map[string]any{}
	for name, def := range s.Schema {
		flags[name] = map[string]any{"enabled": def.DefaultEnabled, "value": def.DefaultValue}
	}
	source := "offline_fallback"
	s.mu.RLock()
	client := s.client
	s.mu.RUnlock()
	if client != nil && s.loadedAt.Load() > 0 {
		if evaluated, err := client.GetEnvironmentFlags(context.Background()); err == nil {
			source = "local_cache"
			for _, f := range evaluated.AllFlags() {
				flags[f.FeatureName] = map[string]any{"enabled": f.Enabled, "value": coerce(s.Schema[f.FeatureName], f.Value)}
			}
		}
	}
	return map[string]any{"source": source, "evaluatedAt": time.Now().UnixMilli(), "flags": flags}
}

// Frame builds one `flag_update` SSE event.
func (s *FlagService) Frame(trigger string, changedFlag any, serverTimestamp int64) string {
	ev := s.Evaluate()
	if serverTimestamp == 0 {
		serverTimestamp = time.Now().UnixMilli()
	}
	payload, _ := json.Marshal(map[string]any{
		"source": "live_sse", "evaluationSource": ev["source"], "trigger": trigger,
		"changedFlag": changedFlag, "serverTimestamp": serverTimestamp, "flags": ev["flags"],
	})
	return "event: flag_update\ndata: " + string(payload) + "\n\n"
}

// SSEHub fans `flag_update` frames out to every connected browser.
type SSEHub struct {
	mu      sync.Mutex
	clients map[chan string]bool
}

func (h *SSEHub) Subscribe() chan string {
	ch := make(chan string, 8)
	h.mu.Lock()
	h.clients[ch] = true
	h.mu.Unlock()
	return ch
}

func (h *SSEHub) Unsubscribe(ch chan string) {
	h.mu.Lock()
	delete(h.clients, ch)
	h.mu.Unlock()
}

func (h *SSEHub) Broadcast(frame string) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.clients {
		select {
		case ch <- frame:
		default: // slow client: drop this frame rather than block everyone
		}
	}
	return len(h.clients)
}

// SignatureValid verifies Flagsmith's X-Flagsmith-Signature (hex HMAC-SHA256) if a secret is set.
func SignatureValid(body []byte, received string) bool {
	secret := config("FLAGSMITH_WEBHOOK_SECRET", "")
	if secret == "" {
		return true
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(received))
}

// ChangedFlagName extracts the flag name from a FLAG_UPDATED / FLAG_DELETED payload.
func ChangedFlagName(body []byte) any {
	// `data` also holds non-object fields (changed_by, timestamp), so decode lazily.
	var payload struct {
		Data map[string]json.RawMessage `json:"data"`
	}
	if json.Unmarshal(body, &payload) != nil {
		return nil
	}
	for _, state := range []string{"new_state", "previous_state"} {
		var fs struct {
			Feature struct {
				Name string `json:"name"`
			} `json:"feature"`
		}
		if raw, ok := payload.Data[state]; ok && json.Unmarshal(raw, &fs) == nil && fs.Feature.Name != "" {
			return fs.Feature.Name
		}
	}
	return nil
}
