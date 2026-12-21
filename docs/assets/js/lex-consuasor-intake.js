(() => {
  const ALLOWED_MODES = new Set(["behala_office", "video_conference"]);
  const MODE_LABELS = {
    behala_office: "Behala Office",
    video_conference: "Video Conference",
  };

  const form = document.querySelector(".contact-form");
  if (!form) return;

  const apiBaseInput = document.getElementById("medha-api-base");
  const tokenInput = document.getElementById("medha-token");
  const modeSelect = document.getElementById("preferred-mode");
  const modeNote = document.getElementById("medha-mode-note");
  const statusEl = document.getElementById("medha-status");
  const logoEl = document.getElementById("medha-firm-logo");
  const fallbackToggle = document.getElementById("use-formsubmit-fallback");

  function setStatus(message, kind = "") {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.dataset.state = kind;
  }

  function normalizeBase(raw) {
    return String(raw || "").trim().replace(/\/+$/, "");
  }

  function buildAuthHeaders() {
    const token = tokenInput ? tokenInput.value.trim() : "";
    if (!token) return {};
    return {
      Authorization: `Bearer ${token}`,
      "X-Medha-Token": token,
    };
  }

  function syncModeOptions(modes) {
    if (!modeSelect) return;
    const filtered = Array.isArray(modes)
      ? modes.filter((m) => ALLOWED_MODES.has(m))
      : [];
    const list = filtered.length ? filtered : ["behala_office", "video_conference"];
    const current = modeSelect.value;
    modeSelect.replaceChildren();
    for (const mode of list) {
      const opt = document.createElement("option");
      opt.value = mode;
      opt.textContent = MODE_LABELS[mode] || mode;
      modeSelect.appendChild(opt);
    }
    if (list.includes(current)) {
      modeSelect.value = current;
    }
  }

  async function loadConfig() {
    const base = normalizeBase(apiBaseInput && apiBaseInput.value);
    if (!base) {
      syncModeOptions(["behala_office", "video_conference"]);
      if (modeNote) {
        modeNote.textContent = "Available: Behala Office or Video Conference (FormSubmit fallback active).";
      }
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(`${base}/api/v1/lex-consuasor/config`, {
        method: "GET",
        headers: { Accept: "application/json", ...buildAuthHeaders() },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cfg = await res.json();

      syncModeOptions(cfg.consultation_modes);
      if (logoEl && typeof cfg.logo_url === "string" && cfg.logo_url.startsWith("https://")) {
        logoEl.src = cfg.logo_url;
        logoEl.hidden = false;
      }
      if (modeNote) {
        modeNote.textContent = "Connected to MEDHA: Behala Office or Video Conference.";
      }
    } catch {
      syncModeOptions(["behala_office", "video_conference"]);
      if (modeNote) {
        modeNote.textContent = "MEDHA offline — FormSubmit fallback ready (Behala Office / Video Conference).";
      }
    } finally {
      clearTimeout(timer);
    }
  }

  function submitViaFormSubmitFallback(reason) {
    setStatus(
      reason
        ? `MEDHA unavailable (${reason}); submitting via FormSubmit fallback…`
        : "Submitting via FormSubmit fallback…",
      "fallback"
    );
    HTMLFormElement.prototype.submit.call(form);
  }

  form.addEventListener("submit", async (event) => {
    const forceFallback = Boolean(fallbackToggle && fallbackToggle.checked);
    const base = normalizeBase(apiBaseInput && apiBaseInput.value);

    if (forceFallback || !base) {
      event.preventDefault();
      submitViaFormSubmitFallback(forceFallback ? "manual fallback selected" : "");
      return;
    }

    event.preventDefault();
    const data = new FormData(form);
    const preferredMode = String(data.get("preferred_mode") || "behala_office");
    if (!ALLOWED_MODES.has(preferredMode)) {
      setStatus("Unsupported consultation mode.", "error");
      return;
    }

    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const phone = String(data.get("phone") || "").trim();
    const message = String(data.get("message") || "").trim();
    const contact = phone ? `${email} | ${phone}` : email;

    const payload = {
      client_name: name,
      contact,
      matter_summary: message,
      preferred_mode: preferredMode,
    };

    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    setStatus("Submitting intake to MEDHA…", "pending");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    try {
      const res = await fetch(`${base}/api/v1/lex-consuasor/intake`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const body = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        setStatus(
          body.detail || "Device token rejected by MEDHA. Check your token or enable FormSubmit fallback.",
          "error"
        );
        return;
      }
      if (!res.ok) {
        throw new Error(body.detail || `HTTP ${res.status}`);
      }

      const summary = body.reply || body.speech_text || "Intake recorded in MEDHA.";
      const draftNote = body.email_drafted ? " Draft email created (not sent)." : "";
      setStatus(`${summary}${draftNote}`, "ok");
      form.reset();
      if (apiBaseInput) apiBaseInput.value = base;
      syncModeOptions(["behala_office", "video_conference"]);
    } catch (err) {
      submitViaFormSubmitFallback(err && err.name === "AbortError" ? "timeout" : err.message);
    } finally {
      clearTimeout(timer);
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  if (apiBaseInput) {
    apiBaseInput.addEventListener("change", loadConfig);
  }
  loadConfig();
})();
