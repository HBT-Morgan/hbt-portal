// Self-contained website opt-in form for Free Tools templates. No secrets: the
// intake endpoint is browser-called and gated by the allowed-origins list.
export function buildOptInSnippet(endpoint: string, smsConsent: string, slug = 'apology-template') {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return `<!-- Healing Broken Trust Free Tools opt-in. Set data-slug per page. -->
<form class="hbt-optin" data-slug="${esc(slug)}" novalidate style="max-width:420px;font-family:inherit">
  <input type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">
  <label style="display:block;margin:0 0 10px">First name<br><input name="first_name" required autocomplete="given-name" style="width:100%;padding:10px"></label>
  <label style="display:block;margin:0 0 10px">Last name<br><input name="last_name" required autocomplete="family-name" style="width:100%;padding:10px"></label>
  <label style="display:block;margin:0 0 10px">Email<br><input name="email" type="email" required autocomplete="email" style="width:100%;padding:10px"></label>
  <label style="display:block;margin:0 0 10px">Mobile phone<br><input name="phone" type="tel" inputmode="tel" required autocomplete="tel" placeholder="10-digit US number" style="width:100%;padding:10px"></label>
  <label style="display:flex;gap:8px;align-items:flex-start;margin:0 0 12px;font-size:13px"><input type="checkbox" name="sms_optin" style="margin-top:3px"><span>${esc(smsConsent)}</span></label>
  <p class="hbt-optin-error" role="alert" style="color:#b42318;margin:0 0 10px;display:none"></p>
  <button type="submit" style="background:#E93D3D;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-weight:600;cursor:pointer">Get my free guide</button>
</form>
<script>
(function () {
  var ENDPOINT = ${JSON.stringify(endpoint)};
  document.querySelectorAll('form.hbt-optin').forEach(function (form) {
    if (form.dataset.hbtReady) return; form.dataset.hbtReady = '1';
    var err = form.querySelector('.hbt-optin-error'), btn = form.querySelector('button[type=submit]'); btn.dataset.label = btn.textContent;
    function fail(msg) { err.textContent = msg; err.style.display = 'block'; btn.disabled = false; btn.textContent = btn.dataset.label; }
    form.addEventListener('submit', function (e) {
      e.preventDefault(); err.style.display = 'none';
      var f = form.elements, first = f.first_name.value.trim(), last = f.last_name.value.trim(), email = f.email.value.trim();
      var digits = f.phone.value.replace(/\\D/g, '').replace(/^1(?=\\d{10}$)/, '');
      if (!first || !last) return fail('Please enter your first and last name.');
      if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(email)) return fail('Please enter a valid email address.');
      if (!/^[2-9]\\d{2}[2-9]\\d{6}$/.test(digits)) return fail('Enter a 10-digit US phone number.');
      if (f.website.value) return;
      btn.disabled = true; btn.textContent = 'Sending...';
      var q = new URLSearchParams(location.search), body = { form_type: 'template', lead_magnet: form.dataset.slug, first_name: first, last_name: last, full_name: first + ' ' + last, email: email, phone: '+1' + digits, sms_optin: f.sms_optin.checked, source: 'free-tools', page_url: location.href.split('#')[0], submitted_at: new Date().toISOString() };
      ['utm_source','utm_medium','utm_campaign','utm_term','utm_content','gclid','fbclid'].forEach(function (k) { if (q.get(k)) body[k] = q.get(k); });
      fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); })
        .then(function (res) {
          if (res.ok && (res.d.login_url || res.d.redirect_url)) { window.location = res.d.login_url || res.d.redirect_url; return; }
          fail(res.status === 429 ? 'Too many attempts. Please wait a minute and try again.' : (res.d.error || 'Something went wrong. Please try again.'));
        })
        .catch(function () { fail('We could not reach the portal. Check your connection and try again.'); });
    });
  });
})();
</script>`;
}
