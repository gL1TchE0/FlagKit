# FlagKit helpers for Ruby: Flagsmith local evaluation + webhook -> SSE.
#
# - Uses the official `flagsmith` gem with enable_local_evaluation, so flags are
#   evaluated in-process from a cached environment document.
# - The server-side key (ser.…) is read from the shared env file and picked up
#   (or switched) as soon as bootstrap writes it.
# - Until the first fetch, flags fall back to flags.schema.json defaults.
require "flagsmith"
require "json"
require "openssl"
require "logger"

module FlagKit
  LOG = Logger.new($stdout, progname: "flagkit", formatter: ->(_, _, prog, msg) { "[#{prog}] #{msg}\n" })

  # process env first, then the project/shared env file (re-read every call)
  def self.config(key, default = "")
    return ENV[key] if ENV[key] && !ENV[key].empty?

    [ENV["FLAGKIT_ENV_FILE"], ".env", "../.env"].compact.each do |path|
      next unless File.exist?(path)

      File.foreach(path) do |line|
        name, value = line.strip.split("=", 2)
        return value.to_s.strip.delete("\"'") if name == key
      end
    end
    default
  end

  def self.load_schema
    path = [ENV["FLAGKIT_SCHEMA_PATH"], "flags.schema.json", "../flags.schema.json"].compact.find { |p| File.exist?(p) }
    path ? JSON.parse(File.read(path)) : {}
  end

  # Flagsmith value -> schema type (JSON strings parsed, numbers cast)
  def self.coerce(defn, raw)
    return raw unless defn
    return nil if defn["type"] == "boolean"
    return defn["defaultValue"] if raw.nil? || raw.to_s.empty?

    case defn["type"]
    when "json" then raw.is_a?(String) ? JSON.parse(raw) : raw
    when "number" then raw.to_s.include?(".") ? Float(raw) : Integer(raw)
    else raw.to_s
    end
  rescue ArgumentError, JSON::ParserError
    defn["defaultValue"]
  end

  class FlagService
    attr_reader :schema, :cache_loaded_at

    def initialize
      @schema = FlagKit.load_schema
      @mutex = Mutex.new
      @client = nil
      @key = nil
      @connected = false
      @cache_loaded_at = nil
      @subscribers = []
    end

    def connected? = @connected

    # Watches the env file: creates the client once the key exists, switches it
    # when the key changes (another project), retries while Flagsmith is down.
    def start
      Thread.new do
        tick = 0
        loop do
          key = FlagKit.config("FLAGSMITH_SERVER_KEY")
          if !key.empty? && key != @key
            switch_client(key)
          elsif @key && (!@connected || (tick % 10).zero?)
            refresh
          end
          tick += 1
          sleep 3
        end
      end
    end

    def switch_client(key)
      api_url = FlagKit.config("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/")
      LOG.info("Local evaluation client -> #{api_url}")
      @key = key
      @connected = false
      @cache_loaded_at = nil
      client = Flagsmith::Client.new(
        environment_key: key, api_url: api_url, enable_local_evaluation: true,
        environment_refresh_interval_seconds: 30, request_timeout_seconds: 5
      )
      @mutex.synchronize { @client = client }
      mark_connected(true)
    rescue StandardError => e # the constructor fetches immediately and raises if Flagsmith is down
      LOG.warn("Flagsmith unreachable (#{e.class}); retrying")
      @key = nil # create the client again on the next tick
    end

    # Re-fetch the environment document now (called by the webhook).
    def refresh
      client = @mutex.synchronize { @client }
      return false unless client

      client.update_environment
      mark_connected(true)
    rescue StandardError => e
      LOG.warn("Refresh failed: #{e.message}")
      mark_connected(false)
    end

    def mark_connected(ok)
      LOG.info("Flagsmith connected=#{ok}") if ok != @connected
      @connected = ok
      @cache_loaded_at = Time.now.utc.iso8601 if ok
      ok
    end

    def evaluate
      flags = @schema.to_h { |name, d| [name, { "enabled" => d["defaultEnabled"], "value" => d["defaultValue"] }] }
      source = "offline_fallback"
      client = @mutex.synchronize { @client }
      if client && @cache_loaded_at
        begin
          client.get_environment_flags.to_a.each do |f|
            flags[f.feature_name] = { "enabled" => f.enabled, "value" => FlagKit.coerce(@schema[f.feature_name], f.value) }
          end
          source = "local_cache"
        rescue StandardError => e
          LOG.warn("Local evaluation failed: #{e.message}")
        end
      end
      { "source" => source, "evaluatedAt" => (Time.now.to_f * 1000).to_i, "flags" => flags }
    end

    # ---- SSE fan-out ------------------------------------------------------------
    def frame(trigger, changed_flag = nil, server_timestamp = nil)
      ev = evaluate
      payload = {
        "source" => "live_sse", "evaluationSource" => ev["source"], "trigger" => trigger, "changedFlag" => changed_flag,
        "serverTimestamp" => server_timestamp || (Time.now.to_f * 1000).to_i, "flags" => ev["flags"]
      }
      "event: flag_update\ndata: #{JSON.generate(payload)}\n\n"
    end

    def subscribe
      queue = Queue.new
      @mutex.synchronize { @subscribers << queue }
      queue
    end

    def unsubscribe(queue) = @mutex.synchronize { @subscribers.delete(queue) }

    def broadcast(frame)
      @mutex.synchronize do
        @subscribers.each { |q| q << frame }
        @subscribers.size
      end
    end
  end

  # Verifies Flagsmith's X-Flagsmith-Signature (hex HMAC-SHA256) if a secret is set.
  def self.signature_valid?(body, received)
    secret = config("FLAGSMITH_WEBHOOK_SECRET")
    return true if secret.empty?
    return false if received.nil?

    expected = OpenSSL::HMAC.hexdigest("SHA256", secret, body)
    Rack::Utils.secure_compare(expected, received)
  end

  def self.changed_flag_name(body)
    data = JSON.parse(body)["data"] || {}
    %w[new_state previous_state].each do |state|
      name = data.dig(state, "feature", "name")
      return name if name
    end
    nil
  rescue JSON::ParserError
    nil
  end
end
