# FlagKit Ruby backend (Sinatra on Puma). Same API as every FlagKit backend:
#
#   GET  /api/health              Flagsmith connection status
#   GET  /api/flags               server-side local evaluation snapshot
#   GET  /api/flags/stream        SSE: pushes `flag_update` on every change
#   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
#   POST /api/launch              Mission Control only: ignition, guarded by `launch_enabled`
#   GET  /api/launches            Mission Control only: mission log (in-memory)
#
# The Mission Control routes are enabled when the project's flags.schema.json
# contains `launch_enabled` (Full Showcase template).
require "sinatra/base"
require_relative "flagkit"

class App < Sinatra::Base
  FLAGS = FlagKit::FlagService.new.tap(&:start)
  SHOWCASE = FLAGS.schema.key?("launch_enabled")
  LAUNCHES = []
  LAUNCH_LOCK = Mutex.new
  CORS_ORIGINS = FlagKit.config("CORS_ORIGIN", "http://localhost:5173,http://localhost:3000").split(",").map(&:strip)

  set :show_exceptions, false
  set :host_authorization, { permitted_hosts: [] }

  helpers do
    def json(status_code, body)
      halt status_code, { "Content-Type" => "application/json" }, JSON.generate(body)
    end

    def now_ms = (Time.now.to_f * 1000).to_i

    # Reusable route guard: 403 unless the flag is ON (server-side local evaluation).
    def require_flag!(name)
      flags = FLAGS.evaluate["flags"]
      json(403, { error: "Feature disabled", flag: name }) unless flags.dig(name, "enabled")
      flags
    end
  end

  before do
    origin = request.env["HTTP_ORIGIN"]
    if CORS_ORIGINS.include?(origin)
      headers "Access-Control-Allow-Origin" => origin, "Access-Control-Allow-Headers" => "Content-Type",
              "Access-Control-Allow-Methods" => "GET, POST, OPTIONS"
    end
  end

  options("*") { 204 }

  get "/api/health" do
    json 200, { status: "ok", flagsmithConnected: FLAGS.connected?, cacheLoadedAt: FLAGS.cache_loaded_at }
  end

  get "/api/flags" do
    json 200, FLAGS.evaluate
  end

  get "/api/flags/stream" do
    content_type "text/event-stream"
    headers "Cache-Control" => "no-cache", "X-Accel-Buffering" => "no"
    queue = FLAGS.subscribe
    stream do |out|
      out << "retry: 3000\n\n" << FLAGS.frame("connect")
      loop do
        frame = queue.pop(timeout: 20) # wake up every 20s for a heartbeat
        out << (frame || ": ping\n\n")
      end
    rescue StandardError # client went away
      nil
    ensure
      FLAGS.unsubscribe(queue)
    end
  end

  post "/api/flagsmith/webhook" do
    received_at = now_ms
    body = request.body.read
    json 401, { error: "Invalid webhook signature" } unless FlagKit.signature_valid?(body, request.env["HTTP_X_FLAGSMITH_SIGNATURE"])
    changed = FlagKit.changed_flag_name(body)
    refreshed = FLAGS.refresh
    clients = FLAGS.broadcast(FLAGS.frame("webhook", changed, received_at))
    FlagKit::LOG.info("[webhook] #{changed}: refreshed=#{refreshed}, pushed to #{clients} client(s)")
    json 200, { ok: true, refreshed: refreshed, changedFlag: changed, clients: clients }
  end

  # ---- Mission Control (Full Showcase) --------------------------------------------
  if SHOWCASE
    get "/api/launches" do
      json 200, LAUNCH_LOCK.synchronize { LAUNCHES.last(10).reverse }
    end

    # Ignition at T-0: the go/no-go is re-checked here by server-side local evaluation.
    post "/api/launch" do
      flags = require_flag!("launch_enabled")
      body = begin
        JSON.parse(request.body.read)
      rescue JSON::ParserError
        {}
      end
      mission = body["mission"].to_s.strip[0, 60]
      record = LAUNCH_LOCK.synchronize do
        LAUNCHES << {
          id: LAUNCHES.size + 1, mission: mission.empty? ? "Hello Flagsmith" : mission,
          # countdown_seconds OFF = instant launch
          countdownSeconds: flags.dig("countdown_seconds", "enabled") ? flags.dig("countdown_seconds", "value") : 0,
          role: body["role"] == "crew" ? "crew" : "visitor", createdAt: now_ms
        }
        LAUNCHES.last
      end
      json 201, record
    end
  end

  not_found { json 404, { error: "Not found" } }
end
