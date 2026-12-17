"""Run relative-date and Workshops browser fixtures first; cleanup both after this check."""
import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright

OUT = Path('/tmp/browser/workshop-registration')
fixture = json.loads((OUT / 'fixture.json').read_text())
auth = json.loads(Path('/tmp/browser/workshops/fixtures.json').read_text())

async def main():
 async with async_playwright() as p:
  browser = await p.chromium.launch(headless=True)
  context = await browser.new_context(viewport={'width': 390, 'height': 844})
  page = await context.new_page()
  errors = []
  page.on('pageerror', lambda e: errors.append(str(e)))
  async def proxy(route):
   target = route.request.url.replace('https://portal.healingbrokentrust.com', 'http://localhost:8080')
   response = await context.request.get(target, headers={'Origin':'https://heal.healingbrokentrust.com'})
   await route.fulfill(response=response)
  await page.route('https://portal.healingbrokentrust.com/**', proxy)
  html = f'''<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>select{{width:100%;max-width:100%}}body{{margin:12px}}</style></head><body><div data-hbt-workshop-dates="{fixture['slug']}" data-variant="list">Fallback</div><form><select data-hbt-workshop-select="{fixture['slug']}" name="workshop_date"></select><input type="hidden" data-hbt-workshop-date-label></form><span data-hbt-workshop-next="{fixture['slug']}"></span><script src="https://portal.healingbrokentrust.com/widget/workshop-dates.js" async></script></body></html>'''
  await page.route('https://heal.healingbrokentrust.com/qa-registration', lambda r:r.fulfill(body=html,content_type='text/html'))
  await page.goto('https://heal.healingbrokentrust.com/qa-registration')
  await page.locator('select option').nth(4).wait_for(state='attached')
  options = await page.locator('select').evaluate('(s)=>[...s.options].map(o=>({value:o.value,disabled:o.disabled,text:o.text}))')
  assert [o['value'] for o in options] == [''] + fixture['days']
  assert options[1]['disabled'] and options[1]['text'].endswith('(Registration closed)')
  assert not options[2]['disabled'] and not options[3]['disabled'] and options[4]['disabled']
  await page.select_option('select', fixture['days'][1])
  assert await page.locator('input').input_value() == options[2]['text']
  assert await page.locator('[data-hbt-workshop-next]').inner_text() == options[1]['text'].removesuffix(' (Registration closed)')
  assert await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
  await page.screenshot(path=str(OUT/'phone-relative-dates.png'))
  print('PASS 390px relative-date list, next date, disabled picker and readable-label sync')

  staff = await browser.new_context(viewport={'width':1280,'height':1800})
  admin = await staff.new_page()
  await admin.goto('http://localhost:8080')
  await admin.evaluate('([k,v])=>localStorage.setItem(k,v)', [auth['storageKey'],json.dumps(auth['admin'])])
  await admin.goto('http://localhost:8080/admin/workshops/' + fixture['id'])
  row = admin.locator(f'[data-date-row="{fixture["days"][1]}"]')
  await row.get_by_text('Registration open until', exact=False).last.wait_for()
  assert '11:59 PM CT (default)' in await row.inner_text()
  assert 'Close registration on (optional)' in await row.inner_text()
  assert 'Leave blank to use the default: two days before the start date.' in await row.inner_text()
  assert 'Registration closes automatically at 11:59 PM CT two days before each workshop starts.' in await admin.locator('#dates').inner_text()
  status = lambda r: r.locator('[data-date-status]').inner_text()
  assert await status(row) == 'Open'
  assert await status(admin.locator(f'[data-date-row="{fixture["days"][0]}"]')) == 'Closed (day before)'
  assert await status(admin.locator(f'[data-date-row="{fixture["today"]}"]')) == 'Started'
  await row.get_by_label('Close registration on (optional)').fill(fixture['days'][0])
  assert '11:59 PM CT (custom)' in await row.inner_text()
  await row.get_by_role('button',name='Save date',exact=True).click()
  await admin.get_by_text('Date saved',exact=True).wait_for()
  await row.get_by_label('Close registration on (optional)').fill('')
  await row.get_by_role('button',name='Save date',exact=True).click()
  await admin.screenshot(path=str(OUT/'admin-close-date.png'))
  unavailable = await admin.evaluate('''async ({event, dates})=>{
   const {supabase}=await import('/src/integrations/supabase/client.ts');
   const checks=[];
   for(const d of dates.slice(0,3)){
    for(const attendance of [null,'virtual']){
     const args={_event:event,_date:d.id};if(attendance)args._attendance=attendance;
     const r=await supabase.rpc('request_workshop_date',args);checks.push(!!r.error&&r.data===null);
    }
   }
   return checks;
  }''', {'event':fixture['id'],'dates':sorted(fixture['dates'],key=lambda d:d['starts_on'])})
  assert unavailable == [True]*6
  print('PASS signed-in admin effective default/override display, saving and both request overloads refuse started/closed dates')

  member = await browser.new_context(viewport={'width':1280,'height':1800})
  portal = await member.new_page()
  await portal.goto('http://localhost:8080')
  await portal.evaluate('([k,v])=>localStorage.setItem(k,v)', [auth['storageKey'],json.dumps(auth['member'])])
  await portal.goto('http://localhost:8080/workshop')
  await portal.get_by_role('heading',name='Pick Your Weekend').wait_for()
  await portal.wait_for_load_state('networkidle')
  assert 'Nov 20' not in await portal.locator('main').inner_text()
  await portal.screenshot(path=str(OUT/'member-workshop.png'))
  await portal.goto('http://localhost:8080/home')
  await portal.wait_for_load_state('networkidle')
  assert 'Nov 20' not in await portal.locator('body').inner_text()
  await portal.screenshot(path=str(OUT/'member-home.png'))
  print('PASS member Workshop and Home exclude Nov 20–22')
  assert not errors
  await browser.close()

asyncio.run(main())