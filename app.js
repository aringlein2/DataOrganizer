"use strict";
(() => {
  const C = window.CONFIG, $ = (id) => document.getElementById(id);
  const LOOK = [["#3d5fb5", "#fff", "#212b47", "#a9c0f5"], ["#cf9a3a", "#17181b", "#3b2f1a", "#f0c675"],
    ["#a8475c", "#fff", "#3e222b", "#f5a9b6"], ["#2c7a6f", "#fff", "#1a3733", "#86d3c5"]];
  const PURPLE = ["#6d57b0", "#fff", "#2b2444", "#c5b5f7"];
  // drive.readonly covers file names, dates, previews and reading the two spreadsheets.
  const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
  const FOLDER = "application/vnd.google-apps.folder", SHEET = "application/vnd.google-apps.spreadsheet";
  const TOKEN = "organizer.token", VISIT = "organizer.visit";
  const rootId = ((C.folder || "").match(/folders\/([\w-]+)/) || [, (C.folder || "").trim()])[1];
  const demo = !C.clientId || !rootId;

  let token = null, client = null, month = 0, data = null;

  /* ---------- small helpers ---------- */
  // Everything from Drive goes in as text, never as HTML.
  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...kids.filter((k) => k != null));
    return n;
  };
  const link = (cls, href, ...kids) => {
    const a = el("a", cls, ...kids);
    a.href = href;
    if (!href.startsWith("#")) { a.target = "_blank"; a.rel = "noopener"; }
    return a;
  };
  const webLink = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const store = (s, k, v) => { try { return v === undefined ? s.getItem(k) : v === null ? s.removeItem(k) : s.setItem(k, v); } catch { return null; } };
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const parseDate = (s) => {
    if (!s) return null;
    const p = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(s.trim());
    const d = p ? new Date(+p[1], p[2] - 1, +p[3]) : new Date(s);
    return isNaN(d) ? null : d;
  };
  const day = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  const monthKey = (d) => d.getFullYear() * 12 + d.getMonth() + 1;
  const monthName = (k) => { const d = new Date(Math.floor((k - 1) / 12), (k - 1) % 12, 1); return d.toLocaleDateString("en-US", { month: "long", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }); };
  const notice = (t) => { $("notice").textContent = t || ""; $("notice").hidden = !t; };

  /* ---------- last visit: decides what counts as new ---------- */
  const lastVisit = (() => {
    let v = {}; try { v = JSON.parse(store(localStorage, VISIT)) || {}; } catch {}
    const now = Date.now();
    // Reloading within an hour is the same visit, so "New" labels stay put.
    if (!v.seen || now - v.seen > 36e5) v = { since: v.seen || now - 7 * 864e5 };
    v.seen = now;
    return v;
  })();
  const since = new Date(lastVisit.since);

  /* ---------- Google ---------- */
  async function api(url) {
    const r = await fetch(url, { headers: { Authorization: "Bearer " + token } });
    if (r.ok) return r.json();
    const msg = (await r.json().catch(() => ({}))).error?.message || "Google returned error " + r.status;
    throw Object.assign(new Error(msg), { status: r.status });
  }
  async function children(id) {
    const out = []; let page = "";
    do {
      const p = new URLSearchParams({
        q: `'${id}' in parents and trashed = false`, pageSize: "1000", orderBy: "modifiedTime desc",
        fields: "nextPageToken,files(id,name,mimeType,description,createdTime,modifiedTime,webViewLink,thumbnailLink)",
        supportsAllDrives: "true", includeItemsFromAllDrives: "true"
      });
      if (page) p.set("pageToken", page);
      const r = await api("https://www.googleapis.com/drive/v3/files?" + p);
      out.push(...r.files); page = r.nextPageToken;
    } while (page);
    return out;
  }
  // Files in subfolders count too.
  async function allFiles(id, seen = new Set([id])) {
    const kids = await children(id);
    const subs = kids.filter((f) => f.mimeType === FOLDER && !seen.has(f.id));
    subs.forEach((f) => seen.add(f.id));
    return kids.filter((f) => f.mimeType !== FOLDER).concat(...await Promise.all(subs.map((f) => allFiles(f.id, seen))));
  }
  // Reads the whole first tab by its name, however many rows it has.
  const rows = async (f) => {
    const base = "https://sheets.googleapis.com/v4/spreadsheets/" + f.id;
    const tab = (await api(base + "?fields=sheets.properties.title")).sheets[0].properties.title;
    return (await api(base + "/values/" + encodeURIComponent("'" + tab.replace(/'/g, "''") + "'"))).values || [];
  };

  // Reads the project sheet by its headings, wherever they start and whatever order they're in.
  const PROJECT_HEADS = {
    name: /^(projects?|name|title)$/i, status: /^(status|stage|state)$/i, pct: /progress|percent|complete|^%/i,
    note: /next|notes?$|description|details/i, due: /due|timeline|deadline|eta|target|when|date/i
  };
  function readProjects(values) {
    const cells = values.map((r) => r.map((c) => String(c ?? "").trim()));
    const top = cells.slice(0, 15).findIndex((r) => r.some((c) => PROJECT_HEADS.name.test(c)) && r.filter(Boolean).length > 1);
    if (top < 0) return { list: [], heads: {} };
    const at = {}, heads = {};
    for (const k in PROJECT_HEADS) {
      const i = cells[top].findIndex((c, n) => c && PROJECT_HEADS[k].test(c) && !Object.values(at).includes(n));
      if (i >= 0) { at[k] = i; heads[k] = cells[top][i]; }
    }
    const list = cells.slice(top + 1).map((r) => {
      const get = (k) => (k in at ? r[at[k]] || "" : ""), raw = parseFloat(get("pct"));
      const pct = isNaN(raw) ? null : Math.round(Math.min(100, Math.max(0, !get("pct").includes("%") && raw <= 1 ? raw * 100 : raw)));
      return { name: get("name"), status: get("status"), pct, note: get("note"), due: get("due") };
    }).filter((p) => p.name);
    return { list, heads };
  }
  // Reads an app list with any layout: finds the heading row, the link column and the name column by itself.
  // Links can be typed out, attached to the text, or written without https://.
  const asUrl = (t) => /^https?:\/\//i.test(t) ? webLink(t) : /^(?!.*@)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(t) ? webLink("https://" + t) : null;
  const HEADS = {
    url: /^(link|url|web ?link|website|web ?address|address|web ?page)s?$|\b(link|url)s?\b/i,
    name: /^(apps?|application|name|title|tool|system|program|software|project)s?$|\b(app|application|tool)s?\b.*\bname\b|\bname\b/i,
    note: /what changed|description|notes?$|purpose|what it does|details|comments?|summary/i,
    updated: /updated|modified|last change|^date$/i, added: /added|created|launched/i
  };
  function readApps(sheet) {
    const grid = (sheet.data?.[0]?.rowData || []).map((r) => (r.values || []).map((c) => {
      const text = String(c.formattedValue ?? "").trim();
      const linked = c.hyperlink || c.textFormatRuns?.map((x) => x.format?.link?.uri).find(Boolean) || c.chipRuns?.map((x) => x.chip?.richLinkProperties?.uri).find(Boolean);
      return { text, url: (linked && webLink(linked)) || asUrl(text), typed: !!asUrl(text) };
    })).filter((r) => r.some((c) => c.text));
    let col = {}, first = 0;
    for (let i = 0; i < Math.min(10, grid.length); i++) {
      const found = {}, cells = grid[i];
      if (cells.some((c) => c.url)) break; // already at the data
      for (const k of ["url", "note", "updated", "added", "name"]) {
        const at = cells.findIndex((c, j) => c.text && c.text.length < 40 && HEADS[k].test(c.text) && !Object.values(found).includes(j));
        if (at >= 0) found[k] = at;
      }
      if (("name" in found || "url" in found) && cells.filter((c) => c.text).length > 1) { col = found; first = i + 1; break; }
      const dates = found.updated ?? found.added;
      if (dates > 0 && parseDate(grid[i + 1]?.[dates]?.text)) { col = found; first = i + 1; break; }
    }
    const body = grid.slice(first), width = Math.max(0, ...body.map((r) => r.length));
    const used = () => Object.values(col);
    if (!("name" in col)) { // the first column that is mostly plain words
      for (let j = 0; j < width; j++) if (!used().includes(j) && body.filter((r) => /[a-z]/i.test(r[j]?.text || "") && !r[j].typed).length > body.length / 3) { col.name = j; break; }
    }
    return body.map((r) => {
      const at = (k) => (k in col ? r[col[k]] : null) || { text: "", url: null };
      const url = at("url").url || at("name").url || r.find((c) => c.url)?.url || null;
      const up = parseDate(at("updated").text), add = parseDate(at("added").text);
      const name = at("name").text && !at("name").typed ? at("name").text : url ? new URL(url).host + new URL(url).pathname.replace(/\/$/, "") : at("name").text;
      return { name, url, note: at("note").typed ? "" : at("note").text, updated: up || add, added: add };
    }).filter((a) => a.name);
  }
  const CELLS = "sheets(properties(sheetId,title,hidden),data(rowData(values(formattedValue,hyperlink,textFormatRuns(format(link(uri))),chipRuns(chip(richLinkProperties(uri)))))))";
  async function appsFrom(id, gid) {
    const all = (await api(`https://sheets.googleapis.com/v4/spreadsheets/${id}?includeGridData=true&fields=${encodeURIComponent(CELLS)}`)).sheets;
    if (gid) return readApps(all.find((t) => String(t.properties.sheetId) === gid) || all[0]);
    const lists = all.filter((t) => !t.properties.hidden).map(readApps);
    return lists.find((l) => l.some((a) => a.url)) || lists[0] || []; // the first tab that has links in it
  }
  const appsLink = (C.appsSheet.match(/spreadsheets\/d\/([\w-]+)/) || [])[1], appsTab = (C.appsSheet.match(/[#?&]gid=(\d+)/) || [])[1];
  const toFile = (f) => ({ id: f.id, name: f.name.replace(/\.(pptx?|docx?|xlsx?|pdf|csv)$/i, ""), note: f.description || "", url: webLink(f.webViewLink), thumb: webLink(f.thumbnailLink), updated: parseDate(f.modifiedTime), added: parseDate(f.createdTime) });

  async function load() {
    const top = await children(rootId), problems = [], isSheet = (n) => (f) => f.mimeType === SHEET && same(f.name, n);
    const out = { cats: {}, projects: [], heads: {}, tracker: null };
    if (!top.length) problems.push("The main folder looks empty. Check that it is shared with this Google account and that the folder link in config.js is right.");
    await Promise.all([
      ...C.categories.map(async (name) => {
        const dir = top.find((f) => f.mimeType === FOLDER && same(f.name, name));
        out.cats[name] = [];
        const mine = name === "Apps";
        if (!dir && !(mine && appsLink)) { if (top.length) problems.push(`There is no folder named "${name}" yet.`); return; }
        const files = dir ? await allFiles(dir.id) : [];
        // The app list can be the linked sheet or one in the Apps folder. The list itself is never shown as an app.
        const isList = (f) => mine && (f.id === appsLink || [C.appsSheet, "App List", "Apps"].some((n) => same(f.name.replace(/\.xlsx?$/i, ""), n)));
        const items = files.filter((f) => !isList(f)).map(toFile);
        const lists = mine ? [...new Set([appsLink, ...files.filter((f) => isList(f) && f.mimeType === SHEET).map((f) => f.id)])].filter(Boolean) : [];
        let failed = null, found = [];
        for (const id of lists) {
          try { found = await appsFrom(id, id === appsLink ? appsTab : null); if (found.length) break; }
          catch (e) { if (e.status === 401) throw e; failed = failed || e; }
        }
        items.push(...found);
        if (mine && !found.length) problems.push(!lists.length ? "There is no app list spreadsheet yet."
          : !failed ? "The app list spreadsheet opened, but no apps were found in it."
          : failed.status === 403 || failed.status === 404 ? "The app list spreadsheet couldn't be opened with this Google account. (" + failed.message + ")"
          : "The app list spreadsheet couldn't be read. " + failed.message);
        out.cats[name] = items;
      }),
      (async () => {
        // The tracker can sit in the Projects folder or directly in the main folder.
        const dir = top.find((f) => f.mimeType === FOLDER && same(f.name, "Projects"));
        const inside = dir ? await children(dir.id) : [], named = (list) => [C.trackerSheet, "Projects"].map((n) => list.find(isSheet(n))).find(Boolean);
        const t = named(inside) || inside.find((f) => f.mimeType === SHEET) || named(top);
        if (!t) { if (top.length) problems.push("There is no project spreadsheet in the Projects folder yet."); return; }
        out.tracker = webLink(t.webViewLink);
        try {
          const read = readProjects(await rows(t));
          out.projects = read.list; out.heads = read.heads;
          if (!read.list.length) problems.push(`No projects were found in "${t.name}". It needs a heading row with Name and Status.`);
        } catch (e) { if (e.status === 401) throw e; problems.push("The project spreadsheet couldn't be read. " + e.message); }
      })()
    ]);
    return { ...out, problems };
  }

  function sample() {
    const ago = (n) => new Date(Date.now() - n * 864e5), cats = {};
    for (const c of C.categories) cats[c] = (window.SAMPLE[c] || []).map(([name, note, u, a]) => ({ name, note, url: null, updated: ago(u), added: ago(a) }));
    const read = readProjects(window.SAMPLE.tracker);
    return { cats, projects: read.list, heads: read.heads, tracker: null, problems: ["These are sample files. Add your Google details to config.js to show the real ones."] };
  }

  async function start() {
    $("signin").hidden = true; notice(""); $("summary").textContent = "Loading your files…";
    try {
      const d = demo ? sample() : await load();
      for (const list of Object.values(d.cats)) {
        list.forEach((f) => { f.badge = f.added && f.added > since ? "New" : f.updated && f.updated > since ? "Updated" : ""; });
        list.sort((a, b) => (b.updated || 0) - (a.updated || 0));
      }
      data = d; notice(d.problems.join(" "));
      if (!demo) store(localStorage, VISIT, JSON.stringify(lastVisit));
      $("find").hidden = false; render();
    } catch (e) {
      $("summary").textContent = "";
      if (e.status === 401) { store(sessionStorage, TOKEN, null); askSignIn("Your sign-in ran out. Sign in again to continue."); }
      else if (e.status === 404) askSignIn("This Google account can't open the folder. Sign in with the account it was shared with.");
      else askSignIn("The files couldn't be loaded. " + e.message);
    }
  }

  function askSignIn(msg) { notice(msg); $("signin").hidden = false; $("find").hidden = true; $("months").hidden = true; $("view").replaceChildren(); }

  function setupGoogle() {
    const btn = $("signinBtn"); btn.disabled = true;
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onerror = () => notice("Google sign-in couldn't load. Check your connection or ad blocker, then reload.");
    s.onload = () => {
      client = google.accounts.oauth2.initTokenClient({
        client_id: C.clientId, scope: SCOPE,
        callback: (r) => {
          if (r.error) return notice("Google didn't sign you in: " + (r.error_description || r.error));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return notice("The page needs permission to view your Drive files. Sign in again and tick that box.");
          token = r.access_token;
          store(sessionStorage, TOKEN, JSON.stringify({ t: token, until: Date.now() + (r.expires_in - 60) * 1000 }));
          start();
        },
        error_callback: (e) => notice(e.type === "popup_failed_to_open" ? "Your browser blocked the Google window. Allow pop-ups for this page and try again." : "The Google window closed before sign-in finished. Try again.")
      });
      btn.disabled = false;
    };
    document.head.append(s);
    btn.onclick = () => client.requestAccessToken({ prompt: "" });
  }

  /* ---------- drawing the page ---------- */
  const paint = (n, look) => { ["--c", "--f", "--t", "--s"].forEach((v, i) => n.style.setProperty(v, look[i])); return n; };
  const lookOf = (name) => name === "Projects" ? PURPLE : LOOK[C.categories.indexOf(name) % LOOK.length];
  const isNext = (p) => /up next|not started|planned/i.test(p.status), isDone = (p) => /^(done|completed?|finished)/i.test(p.status), isReady = (p) => /^(ready|live|launched)/i.test(p.status);
  const bar = (pct) => { const i = el("i"); i.style.width = pct + "%"; const b = el("span", "bar", i); b.setAttribute("aria-hidden", "true"); return b; };
  const heading = (n, name) => el("h2", "", el("b", "", String(n)), name);

  function render() {
    const q = $("q").value.trim().toLowerCase();
    const hit = (...t) => !q || t.join(" ").toLowerCase().includes(q);
    const files = Object.values(data.cats).flat();
    const active = data.projects.filter((p) => !isNext(p) && !isDone(p)).sort((a, b) => isReady(b) - isReady(a));
    const ready = active.filter(isReady).length;
    const fresh = files.filter((f) => f.badge).length;
    $("summary").textContent = `${files.length} files from ${C.sender}, ${fresh} new or updated since ${day(since)}. ${active.length - ready} projects in progress${ready ? `, ${ready} ready` : ""}.`;

    const here = [...C.categories, "Projects"].find((n) => "#" + slug(n) === location.hash);
    const keys = [...new Set(files.filter((f) => f.updated).map((f) => monthKey(f.updated)))].sort((a, b) => b - a).slice(0, 12);
    $("months").hidden = here === "Projects" || !keys.length;
    $("months").replaceChildren(...[0, ...keys].map((k) => {
      const b = el("button", "", k ? monthName(k) : "All months");
      b.type = "button"; b.setAttribute("aria-pressed", String(k === month));
      b.onclick = () => { month = k; render(); $("months").querySelector("[aria-pressed=true]").focus(); };
      return b;
    }));
    const pick = (name) => data.cats[name].filter((f) => (!month || (f.updated && monthKey(f.updated) === month)) && hit(f.name, f.note));
    const findP = (list) => list.filter((p) => hit(p.name, p.note, p.status));

    $("view").replaceChildren(!here ? overview(pick, findP(active)) : here === "Projects" ? projects(findP) : category(here, pick(here)));
  }

  function overview(pick, active) {
    const col = (name, count, items) => {
      const head = link("cat", "#" + slug(name), el("span", "", el("b", "", String(count)), el("strong", "", name)));
      head.insertAdjacentHTML("beforeend", '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M9 5l7 7-7 7"/></svg>');
      return paint(el("section", "col", head, count ? el("ul", "", ...items) : el("p", "none", "Nothing to show here.")), lookOf(name));
    };
    return el("div", "cols",
      ...C.categories.map((name) => {
        const list = pick(name);
        return col(name, list.length, list.map((f) => {
          const kids = [el("span", "n", f.name), el("span", "tag" + (f.badge ? " hot" : ""), f.badge || (f.updated ? day(f.updated) : ""))];
          return el("li", "", f.url ? link("line", f.url, ...kids) : el("span", "line", ...kids));
        }));
      }),
      col("Projects", active.length, active.map((p) => el("li", "", link("line", "#projects", el("span", "n", p.name, p.pct === null ? el("span", "sub", [p.status, p.due].filter(Boolean).join(", ")) : bar(p.pct)), p.pct === null ? null : el("span", "tag hot", p.pct + "%"))))));
  }

  function shell(name, count, ...body) {
    return paint(el("section", "open", el("header", "", heading(count, name), link("pill", "#all", "Back to all categories")), el("div", "", ...body)), lookOf(name));
  }

  function thumb(f, name) {
    const box = el("span", "thumb"); box.setAttribute("aria-hidden", "true");
    const tries = [f.thumb, f.id && `https://drive.google.com/thumbnail?id=${encodeURIComponent(f.id)}&sz=w400`].filter(Boolean);
    const next = () => {
      const src = tries.shift();
      if (!src) return box.replaceChildren(name[0]);
      const img = el("img"); img.alt = ""; img.referrerPolicy = "no-referrer"; img.onerror = next; img.src = src; box.replaceChildren(img);
    };
    next(); return box;
  }

  function category(name, list) {
    const groups = new Map();
    list.forEach((f) => { const k = f.updated ? monthKey(f.updated) : 0; groups.set(k, [...(groups.get(k) || []), f]); });
    const row = (f) => {
      const when = el("span", "when", f.updated && el("b", "", (f.badge === "New" ? "New, " : "Updated ") + day(f.updated)), f.added && "First added " + day(f.added));
      const kids = [thumb(f, name), el("span", "info", el("span", "n", f.name), f.note && el("span", "d", f.note)), when, f.url && el("span", "go", "Open")].filter(Boolean);
      return el("li", "", f.url ? link("row", f.url, ...kids) : el("span", "row", ...kids));
    };
    return shell(name, list.length, ...(list.length ? [...groups].map(([k, fs]) => el("section", "", k || groups.size > 1 ? el("h3", "", k ? monthName(k) : "No date listed") : null, el("ul", "", ...fs.map(row)))) : [el("p", "none", "Nothing to show here.")]));
  }

  function projects(findP) {
    const all = findP(data.projects), open = all.filter((p) => !isNext(p) && !isDone(p)), H = data.heads;
    const tone = (s) => /wait/i.test(s) ? " wait" : /behind|late|stuck|risk|blocked/i.test(s) ? " bad" : /track|done|complete|ready|live|launched/i.test(s) ? " good" : "";
    const cell = (tag, ...k) => el(tag, "", ...k);
    // Only the columns the spreadsheet has, under its own headings.
    const cols = [
      ["name", 30, (p) => p.name], ["status", 20, (p) => p.status ? el("span", "st" + tone(p.status), p.status) : ""],
      ["pct", 20, (p) => p.pct === null ? "" : el("span", "prog", bar(p.pct), p.pct + "%")], ["note", 34, (p) => p.note], ["due", 22, (p) => p.due]
    ].filter(([k]) => H[k]), wide = cols.reduce((n, c) => n + c[1], 0);
    const block = (title, list) => {
      if (!list.length) return null;
      const head = cell("tr", ...cols.map(([k, w]) => { const th = cell("th", H[k]); th.scope = "col"; th.style.width = (100 * w) / wide + "%"; return th; }));
      const body = list.map((p) => cell("tr", ...cols.map(([k, , draw]) => { const c = cell(k === "name" ? "th" : "td", draw(p)); if (k === "name") c.scope = "row"; return c; })));
      const t = cell("table", cell("thead", head), cell("tbody", ...body)); if (cols.length < 4) t.className = "slim";
      return el("section", "", el("h3", "", title), el("div", "scroll", t));
    };
    return shell("Projects", open.length, block("Ready", open.filter(isReady)), block("In progress", open.filter((p) => !isReady(p))), block("Up next", all.filter(isNext)), block("Done", all.filter(isDone)),
      !all.length ? el("p", "none", "Nothing to show here.") : null,
      data.tracker ? el("div", "foot", link("pill", data.tracker, "Open the spreadsheet")) : null);
  }

  /* ---------- go ---------- */
  document.title = $("title").textContent = C.title;
  $("q").oninput = () => data && render();
  addEventListener("hashchange", () => { if (data) { render(); scrollTo(0, 0); } });
  if (demo) start();
  else {
    setupGoogle();
    let saved = null; try { saved = JSON.parse(store(sessionStorage, TOKEN)); } catch {}
    if (saved && saved.until > Date.now()) { token = saved.t; start(); } else askSignIn("");
  }
})();
