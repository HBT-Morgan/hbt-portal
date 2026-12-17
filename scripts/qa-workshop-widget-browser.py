"""Run after qa-workshop-website.ts; disposable fixtures are cleaned by its cleanup command."""
import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/workshop-widget-followups');OUT.mkdir(parents=True,exist_ok=True)
fixture=json.load(open('/tmp/browser/workshop-dates/fixture.json'))
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True);ctx=await b.new_context(viewport={'width':1280,'height':1800});page=await ctx.new_page();counts={};errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  async def proxy(route):
   url=route.request.url;slug=url.rsplit('/',1)[-1]
   if '/api/public/workshops/' in url:counts[slug]=counts.get(slug,0)+1
   if slug=='failure-workshop':await route.fulfill(status=503,body='{}',headers={'Access-Control-Allow-Origin':'https://heal.healingbrokentrust.com'});return
   path=url.replace('https://portal.healingbrokentrust.com','http://localhost:8080')
   if slug=='filter-workshop':
    r=await ctx.request.get('http://localhost:8080/api/public/workshops/'+fixture['slug'],headers={'Origin':'https://heal.healingbrokentrust.com'});data=await r.json();data['dates'][1]['in_person_available']=False;data['dates'][2]['virtual_available']=False
    await route.fulfill(body=json.dumps(data),content_type='application/json',headers={'Access-Control-Allow-Origin':'https://heal.healingbrokentrust.com'});return
   r=await ctx.request.get(path,headers={'Origin':route.request.headers.get('origin','')});await route.fulfill(response=r)
  await page.route('https://portal.healingbrokentrust.com/**',proxy)
  html=f'''<!doctype html><html><head><style>body{{max-width:720px;margin:16px;font-family:Arial}}form,select{{max-width:100%}}select{{width:100%;margin:8px 0;font:inherit}}</style></head><body><div data-hbt-workshop-dates="{fixture['slug']}">Fallback dates</div><form id="late-form"><input type="hidden" name="workshop_date_label" data-hbt-workshop-date-label><input type="hidden" data-hbt-workshop-select-label></form><script>window.selectChanges=0;document.getElementById('late-form').addEventListener('change',e=>{{if(e.target.matches('select'))window.selectChanges++}});setTimeout(()=>{{const div=document.createElement('div');div.id='late-date';div.setAttribute('data-hbt-workshop-next','{fixture['slug']}');document.body.append(div);const s=document.createElement('select');s.name='workshop_date';s.id='late-select';s.setAttribute('data-hbt-workshop-select','{fixture['slug']}');document.getElementById('late-form').append(s)}},2000)</script><script src="https://portal.healingbrokentrust.com/widget/workshop-dates.js" async></script></body></html>'''
  await page.route('https://heal.healingbrokentrust.com/qa-widget',lambda r:r.fulfill(body=html,content_type='text/html'))
  await page.goto('https://heal.healingbrokentrust.com/qa-widget');await page.locator('#late-select option[value="2098-12-11"]').wait_for(timeout=15000,state="attached")
  assert '2098' in await page.locator('#late-date').inner_text();assert counts.get(fixture['slug'])==1
  options=await page.locator('#late-select').evaluate('(s)=>[...s.options].map(o=>({value:o.value,text:o.text,disabled:o.disabled}))')
  assert [o['value'] for o in options]==['','2098-12-11','2098-12-18','2098-12-25']
  assert options[0]['text']=='Choose a weekend' and not options[1]['disabled']
  assert options[2]['disabled'] and options[2]['text'].endswith('(Sold out)')
  assert options[3]['disabled'] and options[3]['text'].endswith('(Registration closed)')
  assert await page.evaluate('window.selectChanges')==1
  await page.select_option('#late-select','2098-12-11');label=options[1]['text']
  assert await page.locator('input[data-hbt-workshop-date-label]').input_value()==label
  assert await page.locator('input[data-hbt-workshop-select-label]').input_value()==label
  await page.evaluate('window.HBTWorkshopDates.refresh()');assert counts[fixture['slug']]==1;assert await page.locator('#late-select').input_value()=='2098-12-11';assert await page.evaluate('window.selectChanges')==2
  await page.select_option('#late-select','');assert await page.locator('input[data-hbt-workshop-date-label]').input_value()==''
  print('PASS two-second insertion, one fetch, ISO choices, disabled dates, hidden aliases, bubbling change and cached refresh')
  await page.evaluate('''()=>{for(const format of ['in-person','virtual']){const s=document.createElement('select');s.id=format;s.dataset.hbtWorkshopSelect='filter-workshop';s.dataset.format=format;document.body.append(s)}}''')
  await page.locator('#in-person option[value="2098-12-25"]').wait_for(state="attached")
  assert await page.locator('#in-person').evaluate('(s)=>[...s.options].map(o=>o.value)')==['','2098-12-11','2098-12-25']
  assert await page.locator('#virtual').evaluate('(s)=>[...s.options].map(o=>o.value)')==['','2098-12-11','2098-12-18']
  assert counts['filter-workshop']==1
  await page.locator('#in-person').evaluate('(s)=>s.dataset.format="virtual"');await page.locator('#in-person option[value="2098-12-18"]').wait_for(state="attached");assert counts['filter-workshop']==1
  print('PASS format filtering and changing the format without refetching')
  await page.evaluate('''()=>{const s=document.createElement('select');s.id='failure';s.dataset.hbtWorkshopSelect='failure-workshop';const o=new Option('Original fallback weekend','original');s.append(o);document.body.append(s)}''')
  await page.wait_for_load_state('networkidle');assert await page.locator('#failure').evaluate('(s)=>s.options.length===1&&s.options[0].value==="original"&&s.options[0].text==="Original fallback weekend"')
  await page.evaluate('window.HBTWorkshopDates.refresh()');assert counts['failure-workshop']==1
  print('PASS failed request retains original options; refresh does not multiply failed requests')
  await page.set_viewport_size({'width':390,'height':844});await page.screenshot(path=str(OUT/'phone-select.png'));assert not errors;print('Page errors:',errors)
  await b.close()
asyncio.run(main())
