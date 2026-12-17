import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path('/tmp/browser/client-round');d=json.loads((ROOT/'fixtures.json').read_text())
async def login(page,session):
 await page.goto('http://localhost:8080')
 await page.evaluate('([k,v])=>localStorage.setItem(k,v)',[d['storageKey'],json.dumps(session)])
 await page.evaluate("localStorage.setItem('hbt-signed-in-at',String(Date.now()))")
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  context=await browser.new_context(viewport={'width':1280,'height':1800});page=await context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  await page.goto('http://localhost:8080');await page.wait_for_timeout(5000);await page.get_by_role('button',name='Therapist login',exact=True).click();await page.get_by_role('heading',name='Therapist sign in').wait_for();await page.screenshot(path=str(ROOT/'signin.png'));print('Therapist sign-in label verified')
  await login(page,d['member']);await page.goto('http://localhost:8080/sessions');await page.get_by_text('Your therapist',exact=True).wait_for();await page.get_by_role('button',name='Join the waiting list',exact=True).last.wait_for()
  await page.get_by_text('Mon',exact=True).click();await page.get_by_text('morning',exact=True).click();await page.get_by_role('button',name='Join the waiting list',exact=True).last.click();await page.get_by_role('button',name='Leave the waiting list',exact=True).wait_for();await page.screenshot(path=str(ROOT/'joined-desktop.png'));print('Member joined waiting list')
  await page.reload();await page.get_by_role('button',name='Leave the waiting list',exact=True).wait_for();print('Entry persisted on reload')
  await page.get_by_role('button',name='Leave the waiting list',exact=True).click();await page.get_by_role('button',name='Join the waiting list',exact=True).last.wait_for();print('Member left waiting list')
  for width in [360,390]:
   await page.set_viewport_size({'width':width,'height':900});await page.screenshot(path=str(ROOT/f'sessions-{width}.png'));assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'Horizontal overflow';print('Sessions fit',width)
  await page.set_viewport_size({'width':1280,'height':1800});await page.goto('http://localhost:8080/healing-guide/'+d['thread']);chip=page.get_by_role('button',name='Steady pause PDF');await chip.wait_for();await chip.screenshot(path=str(ROOT/'source-chip.png'))
  async with page.expect_popup() as popup:await chip.click()
  tab=await popup.value;await tab.wait_for_url('**/storage/v1/object/sign/**');print('Document chip opened signed PDF');await tab.close();await page.screenshot(path=str(ROOT/'guide.png'))
  await context.close();context=await browser.new_context(viewport={'width':1280,'height':1800});page=await context.new_page();await login(page,d['admin']);await page.goto('http://localhost:8080/admin');await page.get_by_role('link',name='Therapists',exact=True).wait_for();await page.screenshot(path=str(ROOT/'admin.png'));print('Admin Therapists navigation verified')
  await page.goto('http://localhost:8080/admin/sessions');await page.get_by_role('tab',name='Waiting list').click();await page.get_by_role('heading',name='Waiting list').wait_for();await page.screenshot(path=str(ROOT/'admin-queue.png'))
  await page.goto('http://localhost:8080/admin/mend');await page.get_by_text('Members can open this file',exact=True).first.wait_for();await page.screenshot(path=str(ROOT/'knowledge.png'));print('Admin file controls verified')
  await context.close();context=await browser.new_context(viewport={'width':360,'height':900});page=await context.new_page();await login(page,d['therapistSession']);await page.goto('http://localhost:8080/partner');await page.wait_for_url('**/therapist');await page.get_by_role('heading',name='Upcoming sessions').wait_for();await page.get_by_role('heading',name='Waiting list').wait_for();await page.screenshot(path=str(ROOT/'therapist-360.png'));print('Legacy partner redirects to therapist; therapist queue verified')
  print('Runtime errors:',errors);await browser.close()
asyncio.run(main())
