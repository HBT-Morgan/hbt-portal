// Website quiz widget, served at /widget/quiz.js. Vanilla JS in a shadow DOM per
// <div data-hbt-quiz="slug">. Questions come from the portal; results are only shown in the portal.
export const QUIZ_WIDGET_JS = String.raw`
(function () {
  var script = document.currentScript, base;
  try { base = new URL(script ? script.src : "https://portal.healingbrokentrust.com/widget/quiz.js").origin; } catch (e) { return; }
  if (!document.getElementById("hbt-quiz-fonts")) { var l = document.createElement("link"); l.id = "hbt-quiz-fonts"; l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,500&family=Public+Sans:wght@400;600&display=swap"; document.head.appendChild(l); }
  var CSS = ':host{all:initial;display:block;font-family:"Public Sans",system-ui,sans-serif;color:#232742}'
    + '*{box-sizing:border-box;margin:0;padding:0;font-family:inherit}'
    + '.card{font-family:"Public Sans",system-ui,sans-serif;color:#232742;font-size:16px;background:#f7f4ee;border:1px solid #ece5d8;border-radius:16px;padding:24px 20px;max-width:640px;margin:0 auto;line-height:1.5}'
    + 'h2,h3{font-family:Newsreader,Georgia,serif;font-weight:500;color:#232742}h2{font-size:24px}h3{font-size:22px;margin:14px 0 18px}'
    + '.eyebrow{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#b39264;font-weight:600}'
    + '.bar{height:6px;background:#ece5d8;border-radius:99px;overflow:hidden;margin-top:12px}.bar i{display:block;height:100%;background:#c26b3f;transition:width .25s}'
    + '.meta{font-size:13px;color:#55596b;margin-top:6px}'
    + '.opts{display:grid;gap:10px}.opt{width:100%;text-align:left;font-size:16px;padding:14px 16px;border:1px solid #ece5d8;background:#fff;border-radius:12px;cursor:pointer;color:#232742}'
    + '.opt:hover{background:#faf6ef}.opt[aria-pressed=true]{border-color:#c26b3f;background:#fbf3ec}'
    + 'button:focus-visible,input:focus-visible{outline:3px solid #c26b3f;outline-offset:2px}'
    + '.row{display:flex;justify-content:space-between;align-items:center;margin-top:18px;gap:12px}'
    + '.back{background:none;border:none;color:#232742;font-size:15px;cursor:pointer;text-decoration:underline;padding:8px 0}'
    + '.cta{background:#E93D3D;color:#fff;border:none;border-radius:10px;padding:14px 22px;font-size:16px;font-weight:600;cursor:pointer;width:100%}.cta:hover{background:#d22f2f}.cta[disabled]{opacity:.6;cursor:wait}'
    + '.notice{background:#fff;border:2px solid #E93D3D;border-radius:12px;padding:16px;margin:12px 0 18px;font-weight:600}'
    + 'label{display:block;font-size:14px;margin-top:12px}input[type=text],input[type=email],input[type=tel]{display:block;width:100%;margin-top:4px;padding:12px;border:1px solid #d9d0bf;border-radius:10px;font-size:16px;background:#fff;color:#232742}'
    + '.consent{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:#55596b}.consent input{margin-top:3px}'
    + '.err{color:#b42318;font-size:14px;margin-top:12px}.hp{position:absolute;left:-9999px}';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mount(el) {
    if (el.getAttribute("data-hbt-ready")) return; el.setAttribute("data-hbt-ready", "1");
    var slug = el.getAttribute("data-hbt-quiz") || "", root = el.attachShadow({ mode: "open" }), KEY = "hbtQuiz:" + slug, quiz;
    var st; try { st = JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (e) {} st = st || { i: 0, a: {}, safety: false, seen: false };
    function save() { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
    function paint(html, focus) { root.innerHTML = "<style>" + CSS + "</style><div class=card role=region aria-label='" + esc(quiz ? quiz.title : "Quiz") + "'>" + html + "</div>"; var f = root.querySelector(focus || "h3,h2"); if (f) { f.setAttribute("tabindex", "-1"); if (st.started) f.focus({ preventScroll: true }); } }
    function head() { var n = quiz.questions.length, done = Math.min(st.i, n); return "<p class=eyebrow>Free quiz</p><h2>" + esc(quiz.title) + "</h2><div class=bar role=progressbar aria-valuemin=0 aria-valuemax=" + n + " aria-valuenow=" + done + " aria-label='Progress'><i style='width:" + Math.round(done / n * 100) + "%'></i></div>"; }
    function question() {
      var q = quiz.questions[st.i], n = quiz.questions.length;
      paint(head() + "<p class=meta>Question " + (st.i + 1) + " of " + n + "</p><h3 id=q>" + esc(q.text) + "</h3><div class=opts role=group aria-labelledby=q>" + q.options.map(function (o, k) { return "<button type=button class=opt data-k=" + k + " aria-pressed=" + (String(st.a[q.id]) === String(k)) + ">" + esc(o) + "</button>"; }).join("") + "</div><div class=row>" + (st.i > 0 ? "<button type=button class=back>Back</button>" : "<span></span>") + "</div>");
      root.querySelectorAll(".opt").forEach(function (b) { b.onclick = function () {
        var k = Number(b.getAttribute("data-k")); st.a[q.id] = k; st.started = true;
        var isSafety = q.safety && q.safety.indexOf(k) >= 0; if (q.safety) st.safety = isSafety;
        if (isSafety) { save(); return notice(); }
        st.i++; save(); next();
      }; });
      var bk = root.querySelector(".back"); if (bk) bk.onclick = function () { st.i--; st.started = true; save(); next(); };
    }
    function notice() {
      paint(head() + "<h3>Your safety comes first</h3><div class=notice role=alert>" + esc(quiz.safety_notice) + "</div><button type=button class=cta id=go>Continue</button><div class=row><button type=button class=back>Back</button></div>", "#go");
      root.getElementById("go").onclick = function () { st.i++; save(); next(); };
      root.querySelector(".back").onclick = function () { question(); };
    }
    function gate(msg) {
      var g = st.g || {};
      paint(head() + "<h3>Your results are ready. Create your free account to see them.</h3>" + (st.safety ? "<div class=notice role=alert>" + esc(quiz.safety_notice) + "</div>" : "")
        + "<form novalidate><input class=hp name=website tabindex=-1 autocomplete=off aria-hidden=true>"
        + "<label>First name<input type=text name=first_name autocomplete=given-name required value='" + esc(g.f || "") + "'></label>"
        + "<label>Last name<input type=text name=last_name autocomplete=family-name required value='" + esc(g.l || "") + "'></label>"
        + "<label>Email<input type=email name=email autocomplete=email required value='" + esc(g.e || "") + "'></label>"
        + "<label>Mobile phone<input type=tel name=phone inputmode=tel required autocomplete=tel placeholder='10-digit US number' value='" + esc(g.p || "") + "'></label>"
        + "<label class=consent><input type=checkbox name=sms_optin><span>" + esc(quiz.sms_consent) + "</span></label>"
        + "<p class=err role=alert>" + esc(msg || "") + "</p><div class=row><button type=submit class=cta>See my results</button></div>"
        + "<div class=row><button type=button class=back>Back</button></div></form>");
      var form = root.querySelector("form"), btn = form.querySelector(".cta"), err = form.querySelector(".err");
      form.querySelector(".back").onclick = function () { st.i = quiz.questions.length - 1; save(); question(); };
      form.onsubmit = function (e) {
        e.preventDefault(); var f = form.elements, first = f.first_name.value.trim(), last = f.last_name.value.trim(), email = f.email.value.trim();
        var digits = f.phone.value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); st.g = { f: first, l: last, e: email, p: f.phone.value }; save();
        function fail(m) { err.textContent = m; btn.disabled = false; btn.textContent = "See my results"; }
        if (!first || !last) return fail("Please enter your first and last name.");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Please enter a valid email address.");
        if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return fail("Enter a 10-digit US phone number.");
        if (f.website.value) return;
        btn.disabled = true; btn.textContent = "Saving..."; err.textContent = "";
        var body = { form_type: "quiz", quiz: slug, quiz_name: quiz.title, answer_format: "index", first_name: first, last_name: last, full_name: first + " " + last, email: email, phone: "+1" + digits, sms_optin: f.sms_optin.checked, source: "free-tools", page_url: location.href.split("#")[0], submitted_at: new Date().toISOString() };
        quiz.questions.forEach(function (q) { body[q.id] = String(st.a[q.id]); });
        var sp = new URLSearchParams(location.search); ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","fbclid"].forEach(function (k) { if (sp.get(k)) body[k] = sp.get(k); });
        fetch(base + "/api/public/free-tools/intake", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, s: r.status, d: d }; }); })
          .then(function (r) {
            if (r.ok && (r.d.login_url || r.d.redirect_url)) { try { sessionStorage.removeItem(KEY); } catch (e) {} window.location = r.d.login_url || r.d.redirect_url; return; }
            fail(r.s === 429 ? "Too many attempts. Please wait a minute and try again." : (r.d.error || "Something went wrong. Please try again."));
          }).catch(function () { fail("We could not reach the portal. Check your connection and try again."); });
      };
    }
    function next() {
      var n = quiz.questions.length; st.i = Math.max(0, Math.min(st.i, n));
      for (var k = 0; k < st.i; k++) if (st.a[quiz.questions[k].id] === undefined) { st.i = k; break; }
      if (st.i >= n) gate(); else question();
    }
    fetch(base + "/api/public/free-tools/quiz/" + encodeURIComponent(slug)).then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (d) { quiz = d; next(); })
      .catch(function () { root.innerHTML = "<style>" + CSS + "</style><div class=card><p>This quiz is not available here right now.</p></div>"; });
  }
  function scan() { document.querySelectorAll("[data-hbt-quiz]").forEach(mount); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan); else scan();
})();
`;
