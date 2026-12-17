// The public website widget, served at /widget/healing-guide.js. Vanilla JS in a shadow DOM so the
// host site's styles cannot leak in. Keep it dependency-free and small; the panel lazy-loads nothing.
export const WIDGET_JS = String.raw`
(function () {
  var script = document.currentScript;
  if (!script) return;
  var key = script.getAttribute("data-key") || "";
  if (!key) return;
  var base;
  try { base = new URL(script.src).origin; } catch (e) { return; }
  var LS = "hbtGuideToken";
  var BOOK_CALL = "https://healingbrokentrust.com/speak-with-someone-now";
  var HEART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 4.5h13.6a2.7 2.7 0 0 1 2.7 2.7v8.1a2.7 2.7 0 0 1-2.7 2.7H9l-4.8 3v-3.7a2.7 2.7 0 0 1-1.7-2.5V7.2a2.7 2.7 0 0 1 2.7-2.7Z"/><path d="M12 15.8 7.7 12a2.8 2.8 0 0 1 3.9-4l.4.5.4-.5a2.8 2.8 0 0 1 3.9 4L12 15.8Z"/><path d="m11.1 9.8 1.8 3.2M11.25 11.1l1-.55M11.9 12.25l1-.55"/></svg>';
  var CSS = ''
    + ':host{all:initial;font-family:"Public Sans",system-ui,sans-serif;}'
    + '*{box-sizing:border-box;margin:0;padding:0;}'
    + '@media (prefers-reduced-motion: reduce){*{transition:none !important;animation:none !important;}}'
    + '.launcher{position:fixed;bottom:20px;right:20px;z-index:2147483000;width:56px;height:56px;border-radius:50%;background:#c26b3f;color:#fff;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(28,32,56,.35);transition:transform .15s ease;}'
    + '.launcher:hover{transform:scale(1.06);background:#ab5a30;}'
    + '.launcher svg{width:30px;height:30px;}'
    + '.panel{position:fixed;bottom:88px;right:20px;z-index:2147483001;width:400px;max-width:calc(100vw - 24px);height:640px;max-height:calc(100vh - 110px);background:#fff;border:1px solid #ece5d8;border-radius:16px;box-shadow:0 16px 48px rgba(28,32,56,.28);display:flex;flex-direction:column;overflow:hidden;color:#232742;}'
    + '.panel[hidden]{display:none;}'
    + '.inline .panel{position:relative;bottom:auto;right:auto;width:100%;max-width:100%;height:600px;max-height:none;box-shadow:0 4px 16px rgba(28,32,56,.12);}'
    + '@media (max-width:520px){.panel:not(.inl){top:0;left:0;right:0;bottom:0;width:100%;max-width:100%;height:100%;max-height:100%;border-radius:0;}}'
    + '.head{display:flex;align-items:center;gap:10px;padding:12px 14px;background:#232742;color:#f7f4ee;}'
    + '.head .mark{width:30px;height:30px;color:#d8b98a;flex:none;}'
    + '.head h2{font-family:Newsreader,Georgia,serif;font-size:18px;font-weight:600;}'
    + '.head p{font-size:11px;color:#c3c6d6;}'
    + '.head .x{margin-left:auto;background:none;border:none;color:#c3c6d6;font-size:20px;cursor:pointer;line-height:1;padding:4px;}'
    + '.notice{padding:8px 14px;background:#fbf3ec;font-size:11px;color:#55596b;border-bottom:1px solid #ece5d8;}'
    + '.notice a{color:#c26b3f;}'
    + '.msgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#f7f4ee;}'
    + '.m{max-width:85%;padding:9px 12px;border-radius:12px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word;}'
    + '.m.user{align-self:flex-end;background:#232742;color:#f7f4ee;border-bottom-right-radius:4px;}'
    + '.m.bot{align-self:flex-start;background:#fff;border:1px solid #ece5d8;border-bottom-left-radius:4px;}'
    + '.m .content p:empty{height:8px}.m .content ul,.m .content ol{padding-left:20px}.m a{color:#c26b3f}.handoff{display:flex;flex-direction:column;gap:6px;margin-top:10px}.handoff a{text-decoration:none;color:#fff;white-space:normal;text-align:center}.src a,.src span{display:block}.head [hidden]{display:none}'
    + '.m .src{display:block;margin-top:6px;padding-top:6px;border-top:1px solid #ece5d8;font-size:11px;color:#55596b;}'
    + '.hint{align-self:center;font-size:12px;color:#8f93a8;font-style:italic;}'
    + '.gate{padding:14px;border-top:1px solid #ece5d8;background:#fff;display:flex;flex-direction:column;gap:8px;}'
    + '.gate[hidden]{display:none;}'
    + '.gate h3{font-family:Newsreader,Georgia,serif;font-size:17px;}'
    + '.gate p{font-size:12px;color:#55596b;}'
    + '.gate input{padding:9px 10px;border:1px solid #ece5d8;border-radius:8px;font-size:14px;font-family:inherit;}'
    + '.gate label.cb{display:flex;gap:8px;font-size:11px;color:#55596b;align-items:flex-start;}'
    + '.gate .hp{position:absolute;left:-9999px;top:-9999px;}'
    + '.btn{background:#c26b3f;color:#fff;border:none;border-radius:8px;padding:10px 14px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;}'
    + '.btn:hover{background:#ab5a30;}'
    + '.btn.alt{background:#232742;}'
    + '.composer{display:flex;gap:8px;padding:10px;border-top:1px solid #ece5d8;background:#fff;}'
    + '.composer textarea{flex:1;resize:none;border:1px solid #ece5d8;border-radius:8px;padding:9px 10px;font-size:14px;font-family:inherit;max-height:90px;}'
    + '.composer button{flex:none;}'
    + '.nudge{display:flex;gap:8px;padding:10px 14px;background:#fbf3ec;border-top:1px solid #ece5d8;}'
    + '.nudge[hidden]{display:none;}'
    + '.nudge a{flex:1;text-align:center;text-decoration:none;font-size:13px;font-weight:600;padding:9px 6px;border-radius:8px;}'
    + '.nudge .a1{background:#E93D3D;color:#fff;}'
    + '.nudge .a2{background:#232742;color:#f7f4ee;}'
    + '.foot{display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:center;padding:8px 12px;font-size:11px;color:#8f93a8;background:#fff;border-top:1px solid #ece5d8;}'
    + '.foot a,.foot button{color:#55596b;text-decoration:underline;background:none;border:none;font-size:11px;cursor:pointer;font-family:inherit;padding:0;}'
    + '.delform{padding:10px 14px;border-top:1px solid #ece5d8;display:flex;gap:8px;background:#fff;}'
    + '.delform[hidden]{display:none;}'
    + '.delform input{flex:1;padding:8px 10px;border:1px solid #ece5d8;border-radius:8px;font-size:13px;font-family:inherit;}';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function createWidget(mount, inline) {
    var root = mount.attachShadow({ mode: "open" });
    var style = el("style"); style.textContent = CSS; root.appendChild(style);
    var wrap = el("div", inline ? "inline" : "");
    root.appendChild(wrap);

    var state = { token: null, loaded: false, identified: false, visitor: null, free: 3, used: 0, name: "Healing Guide", busy: false, gated: false, dead: false };
    try {
      var carry = new URLSearchParams(window.location.hash.slice(1)).get("hbt-guide-session");
      state.token = carry && /^[a-f0-9]{48}$/.test(carry) ? carry : window.localStorage.getItem(LS);
      if (carry) { window.localStorage.setItem(LS, state.token); history.replaceState(null, "", window.location.pathname + window.location.search); }
    } catch (e) {}

    var launcher = el("button", "launcher");
    launcher.setAttribute("aria-label", "Chat with the Healing Guide");
    launcher.innerHTML = HEART;

    var panel = el("div", "panel" + (inline ? " inl" : ""));
    panel.hidden = !inline;
    var head = el("div", "head");
    var mark = el("span", "mark"); mark.innerHTML = HEART; head.appendChild(mark);
    var titleWrap = el("div");
    var title = el("h2", null, "Healing Guide");
    var tagline = el("p", null, "A steady guide through healing");
    titleWrap.appendChild(title); titleWrap.appendChild(tagline); head.appendChild(titleWrap);
    var expand = el("a", "x"); expand.hidden = true; expand.setAttribute("aria-label", "Expand Healing Guide"); expand.title = "Expand Healing Guide";
    expand.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 3l6 6m12-6-6 6M3 21l6-6m12 6-6-6"/></svg>';
    expand.rel = "noreferrer"; head.appendChild(expand);
    var close = el("button", "x", "×"); close.setAttribute("aria-label", "Close chat");
    if (!inline) head.appendChild(close);
    var notice = el("div", "notice");
    notice.innerHTML = "";
    notice.appendChild(document.createTextNode("AI guide, not a therapist. Conversations are stored with the contact details you give us. In crisis, call or text 988. "));
    var secLink = el("a", null, "Privacy & security"); secLink.href = base + "/security"; secLink.target = "_blank"; secLink.rel = "noreferrer";
    notice.appendChild(secLink);
    var msgs = el("div", "msgs");

    var gate = el("form", "gate"); gate.hidden = true;
    gate.appendChild(el("h3", null, "Keep going: save your conversation"));
    gate.appendChild(el("p", null, "Your first name, email and phone unlock more questions and let you keep this conversation in a free Healing Broken Trust account. No spam."));
    var gFirst = el("input"); gFirst.placeholder = "First name"; gFirst.required = true; gFirst.autocomplete = "given-name";
    var gEmail = el("input"); gEmail.type = "email"; gEmail.placeholder = "Email"; gEmail.required = true; gEmail.autocomplete = "email";
    var gPhone = el("input"); gPhone.type = "tel"; gPhone.placeholder = "Mobile phone (10-digit US)"; gPhone.autocomplete = "tel"; gPhone.required = true; gPhone.inputMode = "tel";
    var gHp = el("input"); gHp.className = "hp"; gHp.type = "text"; gHp.name = "company"; gHp.tabIndex = -1; gHp.autocomplete = "off";
    var cbLabel = el("label", "cb");
    var gConsent = el("input"); gConsent.type = "checkbox"; gConsent.required = true;
    var cbText = el("span"); cbText.textContent = "I agree to the privacy notice and to being contacted about HBT programs.";
    var consentLink = el("a", null, " Privacy notice"); consentLink.href = base + "/security"; consentLink.target = "_blank"; consentLink.rel = "noopener noreferrer"; cbText.appendChild(consentLink);
    cbLabel.appendChild(gConsent); cbLabel.appendChild(cbText);
    var gBtn = el("button", "btn", "Continue the conversation"); gBtn.type = "submit";
    gate.appendChild(gFirst); gate.appendChild(gEmail); gate.appendChild(gPhone); gate.appendChild(gHp); gate.appendChild(cbLabel); gate.appendChild(gBtn);

    var composer = el("form", "composer");
    var input = el("textarea"); input.rows = 1; input.placeholder = "Ask the Healing Guide…"; input.title = "Please don't share medical or identifying details about yourself or others.";
    var sendBtn = el("button", "btn", "Send"); sendBtn.type = "submit";
    composer.appendChild(input); composer.appendChild(sendBtn);

    var nudge = el("div", "nudge"); nudge.hidden = true;
    var nudgeSignup = el("a", "a1", "Create a free account to keep this conversation"); nudgeSignup.target = "_blank"; nudgeSignup.rel = "noreferrer";
    var nudgeCall = el("a", "a2", "Book a call with our team"); nudgeCall.href = BOOK_CALL; nudgeCall.target = "_blank"; nudgeCall.rel = "noreferrer";
    nudge.appendChild(nudgeSignup);

    var delform = el("form", "delform"); delform.hidden = true;
    var delEmail = el("input"); delEmail.type = "email"; delEmail.placeholder = "Your email"; delEmail.required = true;
    var delBtn = el("button", "btn alt", "Request deletion"); delBtn.type = "submit";
    delform.appendChild(delEmail); delform.appendChild(delBtn);

    var foot = el("div", "foot");
    var fPrivacy = el("a", null, "Privacy & security"); fPrivacy.href = base + "/security"; fPrivacy.target = "_blank"; fPrivacy.rel = "noreferrer";
    var fCall = el("a", null, "Book a call"); fCall.href = BOOK_CALL; fCall.target = "_blank"; fCall.rel = "noreferrer";
    var fDel = el("button", null, "Delete my data"); fDel.type = "button";
    var fCaution = el("span", null, "No medical or identifying details, please.");
    foot.appendChild(fCaution); foot.appendChild(fPrivacy); foot.appendChild(fCall); foot.appendChild(fDel);

    panel.appendChild(head); panel.appendChild(notice); panel.appendChild(msgs); panel.appendChild(gate); panel.appendChild(composer); panel.appendChild(nudge); panel.appendChild(delform); panel.appendChild(foot);
    wrap.appendChild(panel);
    if (!inline) wrap.appendChild(launcher);

    function api(path, body) {
      body = body || {}; body.key = key;
      return fetch(base + "/api/public/guide/" + path + "?key=" + encodeURIComponent(key), {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
    }
    function safeUrl(value) {
      try { var u = new URL(value); return u.protocol === "https:" ? u.href : null; } catch(e) { return null; }
    }
    // Construct DOM nodes, never parse untrusted HTML. Supports the same basic markdown as portal messages.
    function inlineMarkdown(parent, text) {
      var pattern = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^\s)]+)\)/g;
      var end = 0, match;
      while ((match = pattern.exec(text))) {
        parent.appendChild(document.createTextNode(text.slice(end, match.index)));
        if (match[1]) parent.appendChild(el("strong", null, match[1]));
        else if (match[2]) parent.appendChild(el("em", null, match[2]));
        else { var href = safeUrl(match[4]); if (href) { var a = el("a", null, match[3]); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; parent.appendChild(a); } else parent.appendChild(document.createTextNode(match[3])); }
        end = pattern.lastIndex;
      }
      parent.appendChild(document.createTextNode(text.slice(end)));
    }
    function markdown(parent, text) {
      parent.textContent = ""; var list = null;
      text.split("\n").forEach(function(line) {
        var bullet = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.+)$/);
        if (bullet) { if (!list) { list = el(/^\s*\d/.test(line) ? "ol" : "ul"); parent.appendChild(list); } var li = el("li"); inlineMarkdown(li, bullet[1]); list.appendChild(li); }
        else { list = null; var p = el("p"); inlineMarkdown(p, line); parent.appendChild(p); }
      });
    }
    function handoffCard(d) {
      if (d.querySelector(".handoff")) return;
      var card = el("div", "handoff");
      var call = el("a", "btn", "Book a call with our team"); call.href = BOOK_CALL; call.target = "_blank"; call.rel = "noopener noreferrer"; card.appendChild(call);
      if (state.identified) { var signup = el("a", "btn alt", "Create a free account"); signup.href = nudgeSignup.href; signup.target = "_blank"; signup.rel = "noopener noreferrer"; card.appendChild(signup); }
      d.appendChild(card);
    }
    function addSources(d, sources) {
      if (!sources || !sources.length) return;
      var s = el("span", "src");
      sources.forEach(function(x) {
        if (!x || x.locked || x.type === "programs" || /Programs\s*&\s*portal/i.test(x.title || "")) return;
        var title = (x.title || "").replace(/\.(txt|pdf|docx?|md|rtf|csv|html?|mp3|mp4|wav)\b/gi, "");
        if (!title) return;
        var href = safeUrl(x.url); var item = el(href ? "a" : "span", null, title);
        if (href) { item.href = href; item.target = "_blank"; item.rel = "noopener noreferrer"; }
        s.appendChild(item);
      });
      if (s.childNodes.length) d.appendChild(s);
    }
    function inferredHandoff(text) { return /book a call|discovery call|(?:don.t|do not|no|not|lack)[\s\S]{0,90}(?:HBT material|Healing Broken Trust material|material|excerpts|sources)/i.test(text); }
    function addMsg(role, text, sources, handoff) {
      var d = el("div", "m " + (role === "user" ? "user" : "bot"));
      var content = el("div", "content"); d.appendChild(content);
      if (role === "user") content.textContent = text; else markdown(content, text);
      addSources(d, sources);
      if (role !== "user" && (handoff || inferredHandoff(text))) handoffCard(d);
      msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight;
      return d;
    }
    var OUTAGE = "The Healing Guide is having trouble right now. Please try again in a few minutes.";
    function addHint(text) { var h = el("div", "hint", text); msgs.appendChild(h); msgs.scrollTop = msgs.scrollHeight; return h; }
    function setGated(on) {
      state.gated = on;
      gate.hidden = !on;
      composer.style.display = on ? "none" : "";
      if (on) { var h = addHint("You've used your " + state.free + " free questions."); }
    }
    function refreshNudge() {
      nudge.hidden = !state.identified;
      if (state.identified && state.visitor) {
        var q = "?email=" + encodeURIComponent(state.visitor.email || "") + "&first_name=" + encodeURIComponent(state.visitor.first_name || "") + "&last_name=" + encodeURIComponent(state.visitor.last_name || "");
        nudgeSignup.href = base + "/signup" + q;
      }
    }
    function ensureSession() {
      if (state.loaded) return Promise.resolve();
      return api("session", { token: state.token }).then(function (r) { return r.json().catch(function () { return null; }); }).then(function (d) {
        if (d && d.error === "not_allowed") { state.dead = true; addHint("The Healing Guide isn't set up for this web address yet."); return; }
        if (d && d.error === "rate_limited") { addHint("Please wait a moment, then reopen the Healing Guide."); return; }
        if (!d || !d.token) { state.dead = true; addHint(OUTAGE); return; }
        state.loaded = true; state.token = d.token;
        try { window.localStorage.setItem(LS, d.token); } catch (e) {}
        state.name = d.name || state.name; title.textContent = state.name;
        if (d.tagline) tagline.textContent = d.tagline;
        state.free = d.freeQuestions; state.used = d.questionsUsed;
        state.identified = !!d.identified; state.visitor = d.visitor || null;
        if (d.fullPageUrl) { try { var full = new URL(d.fullPageUrl); full.hash = "hbt-guide-session=" + encodeURIComponent(state.token); expand.href = full.href; expand.hidden = false; } catch(e) {} }
        refreshNudge();
        (d.messages || []).forEach(function (m) { addMsg(m.role, m.content, m.sources, m.handoff); });
        if (!state.identified && state.used >= state.free) setGated(true);
        else if (!state.identified) addHint((state.free - state.used) + " free question" + (state.free - state.used === 1 ? "" : "s") + ". No account needed.");
        refreshNudge();
      }).catch(function () { addHint(OUTAGE); });
    }
    function collectTracking() {
      var out = {}; try {
        var p = new URLSearchParams(window.location.search);
        ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"].forEach(function (k) { var v = p.get(k); if (v) out[k] = v.slice(0, 200); });
      } catch (e) {}
      return out;
    }
    function send(text) {
      if (state.busy || state.gated || state.dead) return;
      state.busy = true; sendBtn.disabled = true;
      addMsg("user", text);
      var thinking = addHint(state.name + " is finding the right HBT material…");
      api("chat", { token: state.token, message: text }).then(function (r) {
        thinking.remove();
        if (r.status === 403) { setGated(true); return null; }
        if (r.status === 404) { try { window.localStorage.removeItem(LS); } catch (e) {} state.token = null; state.loaded = false; addHint("Starting a fresh conversation…"); return ensureSession().then(function () { state.busy = false; sendBtn.disabled = false; send(text); }); }
        if (r.status === 429) { addHint("Please wait a moment before sending another message."); return null; }
        if (r.status === 503) { addHint(OUTAGE); return null; }
        if (!r.ok || !r.body) { addHint("Something went wrong. Please try again."); return null; }
        var counted = true; var text = "";
        var bot = addMsg("bot", "");
        var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = "";
        function pump() {
          return reader.read().then(function (step) {
            if (step.done) return;
            buf += dec.decode(step.value, { stream: true });
            var parts = buf.split("\n\n"); buf = parts.pop() || "";
            parts.forEach(function (chunk) {
              chunk.split("\n").forEach(function (line) {
                if (line.indexOf("data: ") !== 0) return;
                try {
                  var evt = JSON.parse(line.slice(6));
                  if (evt.type === "text-delta" && evt.delta) { text += evt.delta; markdown(bot.firstChild, text); msgs.scrollTop = msgs.scrollHeight; }
                  if (evt.type === "data-widget") { counted = evt.data.counted !== false; addSources(bot, evt.data.sources); if (evt.data.handoff) handoffCard(bot); }
                } catch (e) {}
              });
            });
            return pump();
          });
        }
        return pump().then(function() { if (counted) state.used += 1; if (inferredHandoff(text)) handoffCard(bot); }).catch(function () { addHint("The connection was interrupted. Please try again."); });
      }).catch(function () { thinking.remove(); addHint(OUTAGE); })
        .then(function () {
          state.busy = false; sendBtn.disabled = false;
          if (!state.identified && state.used >= state.free && !state.gated) setGated(true);
        });
    }
    composer.addEventListener("submit", function (e) {
      e.preventDefault();
      var t = input.value.trim(); if (!t) return;
      input.value = ""; send(t);
    });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); composer.requestSubmit(); }
    });
    gate.addEventListener("submit", function (e) {
      e.preventDefault();
      if (state.busy) return;
      var digits = gPhone.value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) { addHint("Enter a 10-digit US phone number."); gPhone.focus(); return; }
      state.busy = true; gBtn.disabled = true;
      api("gate", {
        token: state.token, firstName: gFirst.value.trim(), email: gEmail.value.trim(),
        phone: "+1" + digits, consent: true, company: gHp.value,
        utm: collectTracking(), landingPage: String(window.location.href).slice(0, 500),
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); }).then(function (res) {
        if (res.ok && res.d && res.d.ok) {
          state.identified = true;
          state.visitor = { email: gEmail.value.trim(), first_name: gFirst.value.trim(), last_name: "" };
          gate.hidden = true; composer.style.display = ""; state.gated = false;
          addHint("Thank you, " + gFirst.value.trim() + ". You now have " + (res.d.dailyLimit || 25) + " questions a day.");
          refreshNudge();
        } else {
          addHint(res.d && res.d.error === "rate_limited" ? "Too many attempts. Please try again later." : res.d && res.d.error === "phone" ? "Enter a 10-digit US phone number." : "Something went wrong. Please try again.");
        }
      }).catch(function () { addHint("Something went wrong. Please try again."); })
        .then(function () { state.busy = false; gBtn.disabled = false; });
    });
    fDel.addEventListener("click", function () { delform.hidden = !delform.hidden; });
    delform.addEventListener("submit", function (e) {
      e.preventDefault();
      api("delete-request", { email: delEmail.value.trim() }).then(function () {
        delform.hidden = true; addHint("If we hold conversations for that email, the HBT team will delete them and confirm.");
      }).catch(function () { addHint("Something went wrong. Please try again."); });
    });
    function open() { panel.hidden = false; launcher.style.display = "none"; ensureSession(); input.focus(); }
    function shut() { panel.hidden = true; launcher.style.display = ""; }
    if (!inline) {
      launcher.addEventListener("click", open);
      close.addEventListener("click", shut);
    } else {
      ensureSession();
    }
  }

  var inlineMounts = document.querySelectorAll("[data-healing-guide-inline]");
  for (var i = 0; i < inlineMounts.length; i++) createWidget(inlineMounts[i], true);
  if (!inlineMounts.length) {
    var holder = document.createElement("div");
    document.body.appendChild(holder);
    createWidget(holder, false);
  }
})();
`;
