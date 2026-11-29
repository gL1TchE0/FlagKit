// FlagKit Go backend (net/http). Same API as every FlagKit backend:
//
//	GET  /api/health              Flagsmith connection status
//	GET  /api/flags               server-side local evaluation snapshot
//	GET  /api/flags/stream        SSE: pushes `flag_update` on every change
//	POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
//	POST /api/launch              Mission Control only: ignition, guarded by `launch_enabled`
//	GET  /api/launches            Mission Control only: mission log (in-memory)
//
// The Mission Control routes are registered when the project's
// flags.schema.json contains `launch_enabled` (Full Showcase template).
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// cors allows the React (:5173) and Next.js (:3000) dev servers.
func cors(next http.Handler) http.Handler {
	allowed := map[string]bool{}
	for _, o := range strings.Split(config("CORS_ORIGIN", "http://localhost:5173,http://localhost:3000"), ",") {
		allowed[strings.TrimSpace(o)] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); allowed[origin] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// requireFlag is the reusable route guard: 403 unless the flag is ON.
func requireFlag(flags *FlagService, name string, next func(http.ResponseWriter, *http.Request, map[string]any)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		evaluated := flags.Evaluate()["flags"].(map[string]any)
		if f, ok := evaluated[name].(map[string]any); !ok || f["enabled"] != true {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "Feature disabled", "flag": name})
			return
		}
		next(w, r, evaluated)
	}
}

func main() {
	flags := NewFlagService()
	flags.Start()
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"status": "ok", "flagsmithConnected": flags.Connected(), "cacheLoadedAt": flags.CacheLoadedAt()})
	})

	mux.HandleFunc("GET /api/flags", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, flags.Evaluate())
	})

	mux.HandleFunc("GET /api/flags/stream", func(w http.ResponseWriter, r *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", 500)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		ch := flags.Hub.Subscribe()
		defer flags.Hub.Unsubscribe(ch)
		fmt.Fprint(w, "retry: 3000\n\n"+flags.Frame("connect", nil, 0))
		flusher.Flush()
		heartbeat := time.NewTicker(20 * time.Second)
		defer heartbeat.Stop()
		for {
			select {
			case frame := <-ch:
				fmt.Fprint(w, frame)
			case <-heartbeat.C:
				fmt.Fprint(w, ": ping\n\n")
			case <-r.Context().Done():
				return
			}
			flusher.Flush()
		}
	})

	mux.HandleFunc("POST /api/flagsmith/webhook", func(w http.ResponseWriter, r *http.Request) {
		receivedAt := time.Now().UnixMilli()
		body, _ := io.ReadAll(r.Body)
		if !SignatureValid(body, r.Header.Get("X-Flagsmith-Signature")) {
			writeJSON(w, 401, map[string]any{"error": "Invalid webhook signature"})
			return
		}
		changed := ChangedFlagName(body)
		refreshed := flags.Refresh()
		clients := flags.Hub.Broadcast(flags.Frame("webhook", changed, receivedAt))
		log.Printf("[webhook] %v: refreshed=%v, pushed to %d client(s)", changed, refreshed, clients)
		writeJSON(w, 200, map[string]any{"ok": true, "refreshed": refreshed, "changedFlag": changed, "clients": clients})
	})

	// ---- Mission Control (Full Showcase) ----------------------------------------
	if _, showcase := flags.Schema["launch_enabled"]; showcase {
		var mu sync.Mutex
		var launches []map[string]any

		mux.HandleFunc("GET /api/launches", func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			defer mu.Unlock()
			latest := []map[string]any{}
			for i := len(launches) - 1; i >= 0 && len(latest) < 10; i-- {
				latest = append(latest, launches[i])
			}
			writeJSON(w, 200, latest)
		})

		// Ignition at T-0: the go/no-go is re-checked here by server-side local evaluation.
		mux.HandleFunc("POST /api/launch", requireFlag(flags, "launch_enabled", func(w http.ResponseWriter, r *http.Request, evaluated map[string]any) {
			var body struct {
				Mission string `json:"mission"`
				Role    string `json:"role"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			mission := strings.TrimSpace(body.Mission)
			if mission == "" {
				mission = "Hello Flagsmith"
			} else if len([]rune(mission)) > 60 {
				mission = string([]rune(mission)[:60])
			}
			role := "visitor"
			if body.Role == "crew" {
				role = "crew"
			}
			var countdown any = 5
			if f, ok := evaluated["countdown_seconds"].(map[string]any); ok {
				countdown = f["value"]
				if f["enabled"] != true {
					countdown = 0 // countdown_seconds OFF = instant launch
				}
			}
			mu.Lock()
			record := map[string]any{"id": len(launches) + 1, "mission": mission, "countdownSeconds": countdown, "role": role, "createdAt": time.Now().UnixMilli()}
			launches = append(launches, record)
			mu.Unlock()
			writeJSON(w, 201, record)
		}))
	}

	log.Println("[http] FlagKit Go listening on http://localhost:4000")
	log.Fatal(http.ListenAndServe(":4000", cors(mux)))
}
