/**
 * Tiny client for Flagsmith's REST Management API (self-hosted).
 * Zero dependencies (Node 20+ global fetch). Shared by cli/ and bootstrap/.
 *
 * Every endpoint below was checked against the official
 * docker.flagsmith.com/flagsmith/flagsmith image.
 */

class FlagsmithApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

class FlagsmithApi {
  /**
   * @param {string} hostUrl  e.g. http://localhost:8000 (no /api/v1)
   * @param {object} auth     { token } (user auth token) or { apiKey } (organisation API key)
   */
  constructor(hostUrl, auth = {}) {
    this.baseUrl = `${hostUrl.replace(/\/+$/, "")}/api/v1`;
    this.auth = auth;
  }

  async request(method, path, body) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.auth.token) headers.Authorization = `Token ${this.auth.token}`;
    else if (this.auth.apiKey) headers.Authorization = `Api-Key ${this.auth.apiKey}`;

    let res;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new FlagsmithApiError(`Cannot reach Flagsmith at ${this.baseUrl} (${err.cause?.code || err.message})`, 0, null);
    }

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      throw new FlagsmithApiError(`${method} ${path} -> ${res.status}: ${typeof data === "string" ? data.slice(0, 200) : JSON.stringify(data)}`, res.status, data);
    }
    return data;
  }

  /** GET that follows Django REST pagination; also accepts plain arrays. */
  async list(path) {
    const items = [];
    let next = path;
    while (next) {
      const page = await this.request("GET", next);
      if (Array.isArray(page)) return page;
      items.push(...(page?.results ?? []));
      next = page?.next ? page.next.slice(page.next.indexOf("/api/v1") + "/api/v1".length) : null;
    }
    return items;
  }

  // ---- auth ---------------------------------------------------------------
  login(email, password) {
    return this.request("POST", "/auth/login/", { email, password });
  }
  signup({ email, password, firstName, lastName }) {
    return this.request("POST", "/auth/users/", {
      email,
      password,
      re_password: password,
      first_name: firstName,
      last_name: lastName,
      sign_up_type: "NO_INVITE",
    });
  }

  // ---- organisations / projects / environments -----------------------------
  listOrganisations() {
    return this.list("/organisations/");
  }
  createOrganisation(name) {
    return this.request("POST", "/organisations/", { name });
  }
  listProjects(organisationId) {
    return this.list(`/projects/?organisation=${organisationId}`);
  }
  createProject(name, organisationId) {
    return this.request("POST", "/projects/", { name, organisation: organisationId });
  }
  listEnvironments(projectId) {
    return this.list(`/environments/?project=${projectId}`);
  }
  createEnvironment(name, projectId) {
    return this.request("POST", "/environments/", { name, project: projectId });
  }

  // ---- features -------------------------------------------------------------
  listFeatures(projectId) {
    return this.list(`/projects/${projectId}/features/`);
  }
  createFeature(projectId, { name, defaultEnabled, initialValue, description }) {
    const body = { name, default_enabled: defaultEnabled, description, type: "STANDARD" };
    if (initialValue !== undefined && initialValue !== null) body.initial_value = initialValue;
    return this.request("POST", `/projects/${projectId}/features/`, body);
  }
  updateFeature(projectId, featureId, patch) {
    return this.request("PATCH", `/projects/${projectId}/features/${featureId}/`, patch);
  }

  /** Environment-level (and segment-override) states for one environment. */
  listFeatureStates(environmentKey, featureId) {
    const q = featureId ? `?feature=${featureId}` : "";
    return this.list(`/environments/${environmentKey}/featurestates/${q}`);
  }
  updateFeatureState(environmentKey, featureStateId, { enabled, value }) {
    const body = {};
    if (enabled !== undefined) body.enabled = enabled;
    if (value !== undefined) body.feature_state_value = value;
    return this.request("PATCH", `/environments/${environmentKey}/featurestates/${featureStateId}/`, body);
  }

  // ---- segments -------------------------------------------------------------
  listSegments(projectId) {
    return this.list(`/projects/${projectId}/segments/`);
  }
  /** Creates a segment matching ALL of the given `{ property, operator, value }` conditions. */
  createSegment(projectId, { name, description, conditions }) {
    return this.request("POST", `/projects/${projectId}/segments/`, {
      name,
      description,
      project: projectId,
      rules: [{ type: "ALL", conditions: [], rules: [{ type: "ALL", rules: [], conditions }] }],
    });
  }
  listFeatureSegments(featureId, environmentId) {
    return this.list(`/features/feature-segments/?feature=${featureId}&environment=${environmentId}`);
  }
  createFeatureSegment(featureId, segmentId, environmentId) {
    return this.request("POST", "/features/feature-segments/", { feature: featureId, segment: segmentId, environment: environmentId });
  }
  createSegmentOverride(environmentKey, { featureId, featureSegmentId, enabled, value }) {
    const body = { feature: featureId, feature_segment: featureSegmentId, enabled };
    if (value !== undefined && value !== null) body.feature_state_value = value;
    return this.request("POST", `/environments/${environmentKey}/featurestates/`, body);
  }

  // ---- keys & webhooks ------------------------------------------------------
  /** Organisation master API key (`Api-Key` auth). The key is only returned once. */
  createMasterApiKey(organisationId, name) {
    return this.request("POST", `/organisations/${organisationId}/master-api-keys/`, { name, is_admin: true });
  }
  listServerKeys(environmentKey) {
    return this.list(`/environments/${environmentKey}/api-keys/`);
  }
  createServerKey(environmentKey, name) {
    return this.request("POST", `/environments/${environmentKey}/api-keys/`, { name });
  }
  listWebhooks(environmentKey) {
    return this.list(`/environments/${environmentKey}/webhooks/`);
  }
  createWebhook(environmentKey, { url, secret }) {
    return this.request("POST", `/environments/${environmentKey}/webhooks/`, { url, enabled: true, secret: secret || "" });
  }
  updateWebhook(environmentKey, webhookId, patch) {
    return this.request("PATCH", `/environments/${environmentKey}/webhooks/${webhookId}/`, patch);
  }
}

/** Polls `${hostUrl}/health` until Flagsmith answers 200. */
async function waitForFlagsmith(hostUrl, { timeoutMs = 300000, log = console.log } = {}) {
  const started = Date.now();
  let delay = 1000;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${hostUrl.replace(/\/+$/, "")}/health`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    if (Date.now() - started > timeoutMs) throw new Error(`Flagsmith not healthy at ${hostUrl} after ${timeoutMs / 1000}s`);
    if (attempt === 1 || attempt % 5 === 0) log(`Waiting for Flagsmith at ${hostUrl}/health …`);
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 5000);
  }
}

module.exports = { FlagsmithApi, FlagsmithApiError, waitForFlagsmith };
