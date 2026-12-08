/* Send to Notion. Plain ES2019 script. Needs the BC global (app.js).
   Call shape (artifacts "mcp" capability docs): const mcp = await BC.cap("mcp");
   await mcp.callTool("Notion", tool, input); result.payload holds the answer.

   Where a note goes is set per tab in BC.store.settings "notionDest":
     {thoughts: dest, outlines: dest, scripts: dest}, each dest one of
       {mode:"page", id, url, title}   a plain Notion page of Paul's (new item = child page)
       {mode:"scripts"}                Outlines and Scripts: a new entry in Mike's Scripts list
                                       (Name, Writer = Paul, The Script, words in the page),
                                       linked to the Video (or, for a script, reel shoot) Paul taps;
                                       an outline may also start a new Video at status Idea
   Decided 2026-12-08 (Paul): a finished outline counts as a finished script; one Scripts entry
   per script or outline; entries under Paul's name are fine. So Outlines and Scripts DEFAULT to
   the Scripts list; Thoughts default to the private test page and never go to the pipeline.
   Re-sending a note updates the same Notion page (never a duplicate) while the tab's
   destination is unchanged. Only fields that already exist in Mike's lists are used. */
(function () {
  "use strict";

  var root = typeof window !== "undefined" ? window : this;
  var BC = root.BC;
  if (!BC) {
    if (typeof console !== "undefined") console.warn("handoff.js: BC is missing; Send to Notion is not registered.");
    return;
  }

  var SERVER = "Notion";
  var SHELF_WORD = { thoughts: "Thought", outlines: "Outline", scripts: "Script" };
  var SHELF_NAME = { thoughts: "Thoughts", outlines: "Outlines", scripts: "Scripts" };

  // Paul's private test page: the default destination for every tab.
  var TEST_PAGE = {
    mode: "page",
    id: "00000000-0000-0000-0000-000000000000",
    url: "https://app.notion.com/p/00000000000000000000000000000000",
    title: "Content workspace: private test inbox",
  };
  // Mike's BCET Production Pipeline (read 2026-12-08; never change its setup).
  var VIDEOS = "collection://00000000-0000-0000-0000-000000000000";
  var SCRIPTS = "collection://00000000-0000-0000-0000-000000000000";
  var REELS = "collection://00000000-0000-0000-0000-000000000000";
  var PAUL = "user://00000000-0000-0000-0000-000000000000"; // Writer on Paul's existing Scripts entries
  var SCRIPT_FIELD_MAX = 1900; // Notion caps one text value near 2000 characters

  // Which modes each tab may use (first = the safe default).
  var MODES = { thoughts: ["page"], outlines: ["scripts", "page"], scripts: ["scripts", "page"] };

  /* ---------- pure helpers ---------- */

  // Last 32 hex chars of the link path (dashes allowed), or a bare id. Returns dashed id or null.
  function parsePageId(link) {
    var s = String(link == null ? "" : link).trim();
    s = s.split("#")[0].split("?")[0].replace(/\/+$/, "").replace(/-/g, "");
    var m = s.match(/([0-9a-fA-F]{32})$/);
    if (!m) return null;
    var x = m[1].toLowerCase();
    return x.slice(0, 8) + "-" + x.slice(8, 12) + "-" + x.slice(12, 16) + "-" + x.slice(16, 20) + "-" + x.slice(20);
  }

  function titleOf(note) {
    return String(BC.util.title(note)).replace(/^#+\s+/, "") || "New note";
  }

  function dateWord(ms) {
    try { return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); }
    catch (e) { return new Date(ms).toISOString().slice(0, 10); }
  }

  // Keep Paul's words literal in Notion: *x* would turn italic, <b> into markup, etc.
  // Line-start "- ", "1. " and "> " are left alone so his bullets and lists stay lists.
  function escapeInline(t) {
    return String(t).replace(/([\\*_`~<>\[\]$])/g, function (m, c, off, str) {
      if (c === ">" && /^\s*$/.test(str.slice(0, off))) return c; // quote marker at line start
      return "\\" + c;
    });
  }

  function bodyLines(note) {
    var lines = String(note.text || "").split("\n");
    var i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    return lines.slice(i + 1).map(function (l) { return l.replace(/\s+$/, ""); }).filter(function (l) { return l.trim(); });
  }

  function buildContent(note, now, extra) {
    var word = SHELF_WORD[note.shelf] || "Thought";
    var head = word + " \u00b7 from Paul's content workspace \u00b7 " + dateWord(now || Date.now()) + (extra ? " \u00b7 " + extra : "");
    var paras = bodyLines(note).map(function (t) {
      if (/^#\s+/.test(t)) return "## " + escapeInline(t.replace(/^#\s+/, ""));
      if (/^#{2,3}\s+/.test(t)) return t.match(/^#{2,3}/)[0] + " " + escapeInline(t.replace(/^#{2,3}\s+/, "")); // editor headings
      if (/^`\s/.test(t)) return escapeInline(t.replace(/^`\s/, ""));  // editor mono line: plain words
      return escapeInline(t);
    });
    return [head, ""].concat([paras.join("\n\n")]).join("\n").replace(/\n+$/, "");
  }

  // The plain script text for the Scripts list's "The Script" field: Paul's lines, no section labels.
  function scriptFieldText(note) {
    var lines = bodyLines(note);
    lines = note.shelf === "outlines" ? lines.map(function (l) { return l.replace(/^#\s+/, ""); })
      : lines.filter(function (l) { return !/^#\s+/.test(l); });
    var t = lines.join("\n");
    return t.length <= SCRIPT_FIELD_MAX ? t : "";
  }

  function findUrl(payload) {
    var s;
    if (typeof payload === "string") s = payload;
    else { try { s = JSON.stringify(payload); } catch (e) { s = ""; } }
    var m = (s || "").match(/https:\/\/(?:www\.)?(?:notion\.so|app\.notion\.com)\/[^\s"'\\)<>]+/);
    return m ? m[0].replace(/\?pvs=\d+$/, "") : null;
  }

  // First created page {id, url} from a notion-create-pages payload.
  function createdPage(payload) {
    var p = payload;
    if (typeof p === "string") { try { p = JSON.parse(p); } catch (e) { p = null; } }
    var first = p && p.pages && p.pages[0];
    var url = (first && typeof first.url === "string" ? first.url.replace(/\?pvs=\d+$/, "") : null) || findUrl(payload);
    var id = (first && first.id) || parsePageId(url || "");
    return { id: id || null, url: url };
  }

  function findTitle(payload) {
    if (payload && typeof payload === "object") {
      if (typeof payload.title === "string" && payload.title) return payload.title;
      if (payload.properties && typeof payload.properties.title === "string") return payload.properties.title;
    }
    var s = typeof payload === "string" ? payload : "";
    if (!s && payload) { try { s = JSON.stringify(payload); } catch (e) {} }
    var m = s.match(/"title"\s*:\s*"((?:[^"\\]|\\.)+)"/);
    if (m) { try { return JSON.parse('"' + m[1] + '"'); } catch (e) { return m[1]; } }
    return null;
  }

  function rowsOf(payload) {
    var p = payload;
    if (typeof p === "string") { try { p = JSON.parse(p); } catch (e) { p = null; } }
    return p && Array.isArray(p.results) ? p.results : [];
  }

  function destFor(shelf, settings) {
    var all = settings.get("notionDest") || {};
    var d = all[shelf];
    var allowed = MODES[shelf] || ["page"];
    if (d && allowed.indexOf(d.mode) >= 0 && (d.mode !== "page" || d.id)) return d;
    if (allowed[0] === "scripts") return { mode: "scripts" };
    var legacy = settings.get("notionParent"); // older single-destination setting
    if (legacy && legacy.id) return { mode: "page", id: legacy.id, url: legacy.url, title: legacy.title };
    return TEST_PAGE;
  }

  function destKey(d) { return d.mode === "page" ? "page:" + d.id : d.mode; }

  function destLabel(d) {
    if (d.mode === "scripts") return "Mike's Scripts list (the team sees it)";
    if (d.id === TEST_PAGE.id) return "Your private test page (only you)";
    return "Your page: " + (d.title || d.url || d.id);
  }

  // The exact connector calls, built in one place so the tests can check them.
  var calls = {
    createUnderPage: function (pageId, title, content) {
      return ["notion-create-pages", { parent: { type: "page_id", page_id: pageId }, pages: [{ properties: { title: title }, content: content }], allow_async: false }];
    },
    createVideo: function (title) {
      return ["notion-create-pages", { parent: { type: "data_source_id", data_source_id: VIDEOS.replace("collection://", "") }, pages: [{ properties: { "Video Title": title, Status: "Idea" } }], allow_async: false }];
    },
    createScript: function (note, title, content, target) {
      var props = { Name: title, Writer: [PAUL] };
      var field = scriptFieldText(note);
      if (field) props["The Script"] = field;
      if (target && target.kind === "video") props["Related VIdeo"] = [target.id];
      if (target && target.kind === "reels") props["Related Batch of Reels"] = [target.id];
      return ["notion-create-pages", { parent: { type: "data_source_id", data_source_id: SCRIPTS.replace("collection://", "") }, pages: [{ properties: props, content: content }], allow_async: false }];
    },
    replaceBody: function (pageId, content) {
      return ["notion-update-page", { page_id: pageId, command: "replace_content", new_str: content, allow_async: false }];
    },
    setProps: function (pageId, props) {
      return ["notion-update-page", { page_id: pageId, command: "update_properties", properties: props }];
    },
    openVideos: function (forScripts) {
      var statuses = forScripts ? ["Idea", "Script", "Ready to Film", "Filming"] : ["Idea", "Script", "Ready to Film"];
      return ["notion-query-data-sources", { data: {
        mode: "rows", data_source_url: VIDEOS, limit: 40, filter_properties: ["Video Title", "Status"],
        sort: [{ property: "Last edited time", direction: "descending" }],
        filter: { type: "group", operator: "or", filters: [{ type: "property", property: "Status", propertyType: "select", operator: "enum_is",
          value: statuses.map(function (s) { return { type: "exact", value: s }; }) }] },
      } }];
    },
    openShoots: function () {
      return ["notion-query-data-sources", { data: {
        mode: "rows", data_source_url: REELS, limit: 10, filter_properties: ["Name", "Status"],
        filter: { type: "group", operator: "or", filters: [{ type: "property", property: "Status", propertyType: "status", operator: "status_is",
          value: [{ type: "is_option", value: "Scripting" }, { type: "is_option", value: "Filming" }] }] },
      } }];
    },
  };

  BC.handoffCheck = {
    parsePageId: parsePageId, buildContent: buildContent, findUrl: findUrl, findTitle: findTitle,
    createdPage: createdPage, rowsOf: rowsOf, destFor: destFor, destKey: destKey, escapeInline: escapeInline,
    scriptFieldText: scriptFieldText, calls: calls, TEST_PAGE: TEST_PAGE,
  };

  /* ---------- DOM helpers ---------- */

  function h(tag, cls, text, attrs) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    return e;
  }
  function btn(label, cls, id, onClick) {
    var b = h("button", "ho-btn" + (cls ? " " + cls : ""), label, { type: "button" });
    if (id) b.id = id;
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function safeLink(url, label) {
    var a = h("a", "ho-open", label, { target: "_blank", rel: "noopener" });
    if (typeof url === "string" && url.indexOf("https://") === 0) a.setAttribute("href", url);
    return a;
  }
  function stack() {
    var d = h("div", "ho-picks");
    d.style.display = "flex"; d.style.flexDirection = "column"; d.style.gap = "8px"; d.style.margin = "0 0 12px";
    return d;
  }
  function pickBtn(main, sub, onClick) {
    var b = btn(main, null, null, onClick);
    b.style.textAlign = "left"; b.style.width = "100%"; b.style.whiteSpace = "normal";
    if (sub) {
      var s = h("span", null, " \u00b7 " + sub);
      s.style.opacity = ".65"; s.style.fontWeight = "400";
      b.appendChild(s);
    }
    return b;
  }

  function errText(err) {
    var code = err && err.code;
    if (code === "server_unavailable" || (err && err.retryable === true) || /time[d ]?-?out/i.test(String(err && err.message || ""))) {
      return "Notion didn't answer in time. It may still have gone through: check Notion before sending again.";
    }
    var msg = err && err.message ? String(err.message) : "";
    if (code === "approval_required") return "Notion needs your approval. Tap again and allow it when asked.";
    if (code === "needs_reauth") return "Notion needs you to reconnect it in Claude settings, under Connectors.";
    if (code === "server_not_connected" || code === "not_granted" || code === "capability_disabled") return "Notion isn't connected in this view. Open the page in Claude with Notion connected.";
    if (code === "not_in_manifest" || code === "blocked_by_policy") return "This page isn't allowed to use that Notion step yet. Nothing was changed in Notion.";
    return msg || "That didn't work. Try again.";
  }

  function call(pair, opts) {
    return BC.cap("mcp").then(function (mcp) {
      if (!mcp) { var e = new Error("Notion isn't connected in this view. Open the page in Claude with Notion connected."); e.code = "not_granted"; throw e; }
      return mcp.callTool(SERVER, pair[0], pair[1], opts);
    });
  }

  /* ---------- the panel ---------- */

  function openSend(noteIn) {
    BC.ui.flushEditor();
    var noteId = noteIn.id;
    var body = h("div", "ho-body");
    var closed = false;
    var busy = false;
    var panel = BC.ui.openPanel({ title: "Send to Notion", body: body, onClose: function () { closed = true; } });
    var settings = BC.store.settings;

    function current() { return BC.store.get(noteId) || noteIn; }
    function dest() { return destFor(current().shelf, settings); }
    function setDest(d) {
      var all = JSON.parse(JSON.stringify(settings.get("notionDest") || {}));
      all[current().shelf] = d;
      settings.set("notionDest", all);
    }

    function header(note, d) {
      clear(body);
      body.appendChild(h("p", "ho-title", titleOf(note)));
      var where = h("p", "ho-meta");
      where.appendChild(document.createTextNode((SHELF_NAME[note.shelf] || "Thoughts") + " go to: " + destLabel(d) + " "));
      where.appendChild(btn("Change", "ho-linkbtn", "ho-notion-change", function () { if (!busy) renderChoose(); }));
      body.appendChild(where);
    }

    /* Change where this tab's notes go. */
    function renderChoose(message) {
      var note = current();
      var d = dest();
      clear(body);
      body.appendChild(h("p", "ho-lead", "Where should " + (SHELF_NAME[note.shelf] || "Thoughts") + " go?"));
      if (message) body.appendChild(h("p", "ho-error", message));
      var list = stack();
      var pageDest = d.mode === "page" ? d : destFor("thoughts", settings);
      if (note.shelf !== "thoughts") {
        list.appendChild(pickBtn("Mike's Scripts list", "a new entry with you as Writer, linked to its video; the team sees it", function () { setDest({ mode: "scripts" }); renderSend(); }));
      }
      list.appendChild(pickBtn(destLabel(pageDest.mode === "page" ? pageDest : TEST_PAGE), "a page of yours, nobody else sees it", function () {
        setDest(pageDest.mode === "page" ? pageDest : TEST_PAGE); renderSend();
      }));
      list.appendChild(pickBtn("Another Notion page", "paste its link", function () { renderSetup(); }));
      body.appendChild(list);
      body.appendChild(btn("Back", null, null, function () { renderSend(); }));
    }

    function renderSetup(message) {
      clear(body);
      body.appendChild(h("p", "ho-lead", "Which Notion page should new items go under?"));
      if (message) body.appendChild(h("p", "ho-error", message));
      var label = h("label", "ho-label", "Paste the link of the Notion page new items should go under", { for: "ho-notion-link" });
      var input = h("input", "ho-input", null, { id: "ho-notion-link", type: "text", inputmode: "url", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
      body.appendChild(label);
      body.appendChild(input);
      var save = btn("Save", "ho-btn-gold", "ho-notion-save", function () {
        var raw = input.value.trim();
        var id = parsePageId(raw);
        if (!id) return renderSetup("That doesn't look like a Notion page link. It should end in 32 letters and numbers.");
        var d = { mode: "page", id: id, url: raw, title: raw };
        setDest(d);
        save.disabled = true;
        save.textContent = "Checking the page\u2026";
        call(["notion-fetch", { id: id }]).then(function (r) {
          var t = findTitle(r && r.payload);
          if (t) { d = { mode: "page", id: id, url: raw, title: t }; setDest(d); }
        }).catch(function () { /* keep the link as the label */ }).then(function () {
          if (!closed) renderSend();
        });
      });
      body.appendChild(save);
      body.appendChild(btn("Back", null, null, function () { renderChoose(); }));
    }

    /* The main view. */
    function renderSend(errorMsg, offerNew) {
      var note = current();
      var d = dest();
      header(note, d);
      var sent = note.notion;
      var here = sent && sent.id && sent.dest === destKey(d);
      var status = h("p", errorMsg ? "ho-error" : "ho-meta", errorMsg || "");

      if (here) {
        var unchanged = sent.hash === BC.util.hash(note.text || "");
        var line = h("p", "ho-lead", (unchanged ? "In Notion" : "Changed since you sent it") + " (sent " + dateWord(sent.sentAt) +
          (sent.target && sent.target.title ? ", in \u201c" + sent.target.title + "\u201d" : "") + ").");
        body.appendChild(line);
        if (sent.url) body.appendChild(safeLink(sent.url, "Open in Notion"));
        var up = btn(unchanged ? "Send again" : "Update in Notion", "ho-btn-gold", "ho-notion-send", function () { doUpdate(up, status); });
        body.appendChild(up);
        body.appendChild(status);
        if (offerNew) body.appendChild(btn("Send as a new page instead", null, "ho-notion-new", function () { startCreate(status); }));
        return;
      }
      if (sent && sent.url) {
        var prev = h("p", "ho-meta", "Sent before to another place. This sends a new copy here. ");
        prev.appendChild(safeLink(sent.url, "Open the earlier one"));
        body.appendChild(prev);
      }
      if (d.mode === "page") {
        var send = btn("Send", "ho-btn-gold", "ho-notion-send", function () { doCreate(send, status, null); });
        body.appendChild(send);
        body.appendChild(status);
        return;
      }
      body.appendChild(status);
      renderPicks(d, status);
    }

    function startCreate(status) {
      var d = dest();
      if (d.mode === "page") return doCreate(null, status, null);
      renderPicks(d, status);
    }

    /* The one extra pick: which video (or shoot) this belongs to, read live. */
    function renderPicks(d, status) {
      var wrap = h("div");
      var isOutline = current().shelf === "outlines";
      wrap.appendChild(h("p", "ho-lead", isOutline ? "Which video is this outline for?" : "Which video or reel shoot is this script for?"));
      var list = stack();
      list.appendChild(h("p", "ho-meta", "Loading from Notion\u2026"));
      wrap.appendChild(list);
      body.insertBefore(wrap, status);
      var forScripts = !isOutline;
      var reads = [call(calls.openVideos(forScripts), { cache: { staleTime: 60000, gcTime: 300000 } })];
      if (forScripts) reads.push(call(calls.openShoots(), { cache: { staleTime: 60000, gcTime: 300000 } }));
      Promise.all(reads).then(function (res) {
        if (closed) return;
        clear(list);
        function add(target, sub) {
          list.appendChild(pickBtn(target.title, sub, function () { doCreate(null, status, target); }));
        }
        if (forScripts) add({ kind: "none", id: null, title: "Not linked yet" }, "link it in Notion later");
        rowsOf(res[0] && res[0].payload).forEach(function (r) {
          var id = parsePageId(r.url || "");
          if (id) add({ kind: "video", id: id, title: String(r["Video Title"] || "Untitled video").trim() }, "Video \u00b7 " + (r.Status || ""));
        });
        if (forScripts) rowsOf(res[1] && res[1].payload).forEach(function (r) {
          var id = parsePageId(r.url || "");
          if (id) add({ kind: "reels", id: id, title: String(r.Name || "Reel shoot").trim() }, "Reel shoot \u00b7 " + (r.Status || ""));
        });
        if (!forScripts) add({ kind: "new", id: null, title: "A new video idea" }, "adds a Video at status Idea, named like this note");
      }).catch(function (err) {
        if (closed) return;
        clear(list);
        list.appendChild(h("p", "ho-error", "Couldn't load the video list. " + errText(err)));
        list.appendChild(pickBtn("Send without linking", "link it to its video in Notion later", function () { doCreate(null, status, { kind: "none", id: null, title: "" }); }));
      });
    }

    function lockAll(on) {
      busy = on;
      Array.prototype.forEach.call(body.querySelectorAll("button"), function (b) { b.disabled = on; });
    }

    function doCreate(sendBtn, status, target) {
      if (busy) return;
      BC.ui.flushEditor();
      var note = current();
      var d = dest();
      var title = titleOf(note);
      var textAtSend = note.text || "";
      lockAll(true);
      status.className = "ho-meta";
      status.textContent = "Sending\u2026";
      var step;
      if (d.mode === "page") {
        step = call(calls.createUnderPage(d.id, title, buildContent(note, Date.now())));
      } else {
        var linked = target && target.kind === "new"
          ? call(calls.createVideo(title)).then(function (r) {
              var v = createdPage(r && r.payload);
              if (!v.id) throw new Error("Notion made the video but didn't say where. Check the Videos list before sending again.");
              target = { kind: "video", id: v.id, title: title };
              return target;
            })
          : Promise.resolve(target);
        step = linked.then(function (t) { return call(calls.createScript(note, title, buildContent(note, Date.now()), t)); });
      }
      step.then(function (res) {
        var pg = createdPage(res && res.payload);
        BC.store.update(noteId, { notion: {
          url: pg.url, id: pg.id, sentAt: Date.now(), hash: BC.util.hash(textAtSend), dest: destKey(d),
          target: target && target.id ? { kind: target.kind, id: target.id, title: target.title } : null,
        } });
        lockAll(false);
        BC.ui.toast("Sent to Notion.", pg.url ? { actionLabel: "Open", href: pg.url } : undefined);
        if (!closed) panel.close();
      }).catch(function (err) {
        lockAll(false);
        if (closed) return;
        status.className = "ho-error";
        status.textContent = errText(err);
      });
    }

    function doUpdate(upBtn, status) {
      if (busy) return;
      BC.ui.flushEditor();
      var note = current();
      var d = dest();
      var sent = note.notion;
      var title = titleOf(note);
      var textAtSend = note.text || "";
      lockAll(true);
      status.className = "ho-meta";
      status.textContent = "Updating\u2026";
      var props = d.mode === "scripts" ? { Name: title, "The Script": scriptFieldText(note) || null }
        : { title: title };
      call(calls.replaceBody(sent.id, buildContent(note, Date.now(), "updated")))
        .then(function () { return call(calls.setProps(sent.id, props)); })
        .then(function () {
          BC.store.update(noteId, { notion: {
            url: sent.url, id: sent.id, sentAt: Date.now(), hash: BC.util.hash(textAtSend), dest: sent.dest, target: sent.target || null,
          } });
          lockAll(false);
          BC.ui.toast("Updated in Notion.", sent.url ? { actionLabel: "Open", href: sent.url } : undefined);
          if (!closed) panel.close();
        }).catch(function (err) {
          lockAll(false);
          if (closed) return;
          var code = err && err.code;
          var msg = errText(err);
          if (code === "not_in_manifest" || code === "blocked_by_policy") {
            msg = "Updating isn't switched on for this page yet, so nothing changed in Notion.";
          } else if (code === "tool_error") {
            msg = "Notion couldn't update that page (it may have been moved or deleted). " + (err.message || "");
          }
          renderSend(msg, code === "tool_error" || code === "not_in_manifest" || code === "blocked_by_policy");
        });
    }

    renderSend();
  }

  BC.actions.register({
    id: "send-notion",
    label: "Send to Notion",
    description: "Adds it to Notion",
    order: 50,
    primary: false,
    run: function (note) { openSend(note); },
  });
})();
