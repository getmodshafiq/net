(() => {
  const cfg = window.APP_CONFIG || {};
  const grid = document.getElementById("app-grid");
  const count = document.getElementById("app-count");
  const search = document.getElementById("search");
  const secondarySearch = document.getElementById("search-secondary");
  const latestList = document.getElementById("latest-list");
  const year = document.getElementById("year");
  if (year) year.textContent = new Date().getFullYear();

  const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("PASTE_") && !cfg.SUPABASE_ANON_KEY.includes("PASTE_");
  if (!configured || !window.supabase) {
    const message = '<div class="empty-state">Website setup is not complete yet. Add your Supabase URL and public key in <b>config.js</b>.</div>';
    grid.innerHTML = message;
    if (latestList) latestList.innerHTML = '<p class="loading-copy">Connect Supabase to show the latest apps.</p>';
    count.textContent = "Setup required";
    return;
  }

  const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  let apps = [];
  const params = new URLSearchParams(window.location.search);
  const requestedAppId = params.get("app");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  function makeShareUrl(app) {
    const url = new URL(window.location.href);
    url.searchParams.set("app", app.id);
    url.hash = "apps";
    return url.toString();
  }

  async function shareApp(app, statusEl) {
    const shareUrl = makeShareUrl(app);
    const shareData = { title: `${app.name} — GETMODSHAFIQ`, text: `Check out ${app.name} on GETMODSHAFIQ`, url: shareUrl };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        if (statusEl) statusEl.textContent = "Share sheet opened.";
        return;
      }
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const field = document.createElement("textarea");
        field.value = shareUrl;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Copy unavailable");
      }
      if (statusEl) statusEl.textContent = "App link copied.";
    } catch (error) {
      if (error && error.name === "AbortError") return;
      if (statusEl) statusEl.textContent = "Could not share automatically. Copy this link: " + shareUrl;
    }
  }

  function renderLatest() {
    if (!latestList) return;
    const recent = apps.slice(0, 5);
    latestList.innerHTML = recent.length ? recent.map((a, i) => `
      <a class="latest-item" href="${esc(makeShareUrl(a))}">
        <span class="latest-rank">${String(i + 1).padStart(2, "0")}</span>
        <img src="${esc(a.icon_url)}" alt="" loading="lazy">
        <span class="latest-info"><b>${esc(a.name)}</b><small>Recently published</small></span>
        <span class="latest-arrow">↗</span>
      </a>`).join("") : '<p class="loading-copy">No apps published yet. New additions will appear here.</p>';
  }

  function render() {
    const q = (search?.value || secondarySearch?.value || "").trim().toLowerCase();
    let shown = apps.filter(a => String(a.name || "").toLowerCase().includes(q));
    if (requestedAppId) shown.sort((a, b) => Number(b.id === requestedAppId) - Number(a.id === requestedAppId));
    count.textContent = `${shown.length} ${shown.length === 1 ? "app" : "apps"}`;
    grid.innerHTML = shown.length ? shown.map(a => `
      <article class="app-card${a.id === requestedAppId ? " shared-app-highlight" : ""}" id="app-${esc(a.id)}" data-app-id="${esc(a.id)}">
        <div class="app-card-top"><img class="app-icon" src="${esc(a.icon_url)}" alt="${esc(a.name)} icon" loading="lazy"><span class="app-type">${a.id === requestedAppId ? "SHARED APP" : "ANDROID APP"}</span></div>
        <div class="app-info"><h3>${esc(a.name)}</h3><span>Available to download</span><small class="download-count">↓ ${Number(a.downloads || 0).toLocaleString()} downloads</small></div>
        <div class="app-card-actions">
          <a class="download-button" data-download-app="${esc(a.id)}" href="${esc(a.app_url)}" target="_blank" rel="noopener noreferrer">Download <span>↓</span></a>
          <button class="share-button" type="button" data-share-app="${esc(a.id)}" aria-label="Share ${esc(a.name)}">↗ Share</button>
        </div>
        <span class="share-status" aria-live="polite"></span>
      </article>`).join("") : '<div class="empty-state">No apps found. Try another search.</div>';

    if (requestedAppId && !q) {
      const selected = document.getElementById(`app-${CSS.escape(requestedAppId)}`);
      if (selected && !selected.dataset.focused) {
        selected.dataset.focused = "true";
        window.setTimeout(() => selected.scrollIntoView({ behavior: "smooth", block: "center" }), 180);
      }
    }
  }

  function syncSearch(source, target) {
    if (!source || !target) return;
    source.addEventListener("input", () => { target.value = source.value; render(); });
  }
  syncSearch(search, secondarySearch);
  syncSearch(secondarySearch, search);

  document.addEventListener("click", event => {
    const shareButton = event.target.closest("[data-share-app]");
    if (shareButton) {
      const app = apps.find(item => item.id === shareButton.dataset.shareApp);
      if (app) shareApp(app, shareButton.closest(".app-card")?.querySelector(".share-status"));
      return;
    }

    const downloadLink = event.target.closest("[data-download-app]");
    if (downloadLink) {
      const app = apps.find(item => item.id === downloadLink.dataset.downloadApp);
      if (!app) return;
      // The link opens normally; this atomic RPC records the button click without delaying navigation.
      db.rpc("record_app_download", { p_app_id: app.id }).then(({ data, error }) => {
        if (error) return;
        const total = Number(data);
        if (Number.isFinite(total)) {
          app.downloads = total;
          const card = downloadLink.closest(".app-card");
          const label = card?.querySelector(".download-count");
          if (label) label.textContent = `↓ ${total.toLocaleString()} downloads`;
        }
      }).catch(() => {});
    }
  });

  async function load() {
    const { data, error } = await db.from("apps")
      .select("id,name,icon_url,app_url,created_at,downloads")
      .order("created_at", { ascending: false });
    if (error) {
      grid.innerHTML = '<div class="empty-state">Could not load apps. Check your Supabase setup and public read policy.</div>';
      if (latestList) latestList.innerHTML = '<p class="loading-copy">Latest apps are temporarily unavailable.</p>';
      count.textContent = "Unavailable";
      return;
    }
    apps = data || [];
    renderLatest();
    render();
  }
  load();
})();
