import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path('/tmp/browser/free-tools')
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  ctx=await b.new_context(viewport={'width':1280,'height':1800});page=await ctx.new_page()
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  await page.goto('http://localhost:8080/resources/apology-template',wait_until='networkidle')
  assert '/auth' in page.url and 'next=' in page.url, 'Signed-out route must preserve next'
  print('Signed-out redirect preserves resource destination')
  await page.goto('http://localhost:8080/login?next=%2Fresources&sent=1',wait_until='networkidle')
  await page.get_by_text('Check your email. We sent you a secure link to open it.').wait_for()
  print('Login alias and sent notice verified')
  d=json.loads((ROOT/'session.json').read_text())
  await page.evaluate('([k,v])=>localStorage.setItem(k,v)',[d['storageKey'],json.dumps(d['session'])])
  await page.evaluate("localStorage.setItem('hbt-mend-tip-seen','1')")
  for path in d['destinations']:
   await page.goto('http://localhost:8080'+path,wait_until='networkidle')
   await page.wait_for_url('**'+path)
   if 'emotional' in path:
    await page.get_by_role('heading',name='You answered True to 8 of 24 statements.').wait_for()
   else:
    await page.get_by_role('alert').filter(has_text='If you are in danger right now, call 911.').wait_for()
   assert await page.get_by_role('radiogroup').count()==0, 'Website arrivals must not ask for quiz answers'
   assert await page.get_by_role('button',name='See my result',exact=True).count()==0
   print('Actual website intake login destination rendered saved result without questions:',path)
   await page.screenshot(path=str(ROOT/('website-'+path.split('/')[-1]+'.png')))
  for width,height in [(1280,1800),(390,844)]:
   await page.set_viewport_size({'width':width,'height':height})
   await page.goto('http://localhost:8080/quizzes/emotional-affair-quiz',wait_until='networkidle')
   await page.get_by_role('heading',name='Is It an Emotional Affair?',exact=True).wait_for()
   groups=page.get_by_role('radiogroup')
   assert await groups.count()==24
   approved=json.loads(Path('/dev-server/src/lib/free-tools/approved-questions.json').read_text())
   assert await groups.evaluate_all('(g)=>g.map(x=>x.getAttribute("aria-label"))')==[q['text'] for q in approved['emotional-affair-quiz']]
   assert await page.get_by_role('textbox').count()==0
   for i in range(24):
    await groups.nth(i).get_by_role('radio',name='True' if i<16 else 'False',exact=True).click()
   await page.screenshot(path=str(ROOT/f'{width}-quiz-answered.png'))
   await page.get_by_role('button',name='See my result',exact=True).click()
   await page.wait_for_url('**/results/emotional-affair-quiz')
   await page.get_by_role('heading',name='You answered True to 16 of 24 statements.').wait_for()
   await page.reload(wait_until='networkidle')
   await page.get_by_role('heading',name='You answered True to 16 of 24 statements.').wait_for()
   await page.get_by_text('Past results (',exact=False).click()
   print('Portal quiz submitted and result history read back at',width)
   await page.goto('http://localhost:8080/quizzes/communication-quiz',wait_until='networkidle')
   await page.get_by_role('heading',name='Stuck in a Communication Rut After the Affair?',exact=True).wait_for()
   approved=json.loads(Path('/dev-server/src/lib/free-tools/approved-questions.json').read_text())
   for q in approved['communication-quiz'][:13]:
    group=page.get_by_role('radiogroup',name=q['text'],exact=True)
    await group.get_by_role('radio',name=q['options'][0]['label'],exact=True).click()
   await page.get_by_role('dialog').wait_for()
   await page.get_by_text('Your safety comes first. If you are in danger right now, call 911.',exact=False).wait_for()
   assert await page.get_by_role('radiogroup',name=approved['communication-quiz'][13]['text'],exact=True).count()==0
   await page.get_by_role('dialog').screenshot(path=str(ROOT/f'{width}-safety-screen.png'))
   await page.get_by_role('button',name='Continue the Quiz →',exact=True).click()
   for q in approved['communication-quiz'][13:]:
    await page.get_by_role('radiogroup',name=q['text'],exact=True).get_by_role('radio',name='No',exact=True).click()
   assert not await page.get_by_role('checkbox').is_checked()
   await page.get_by_label('Phone (optional)',exact=True).fill('9185551234')
   await page.get_by_role('checkbox').check()
   await page.get_by_role('button',name='See my result',exact=True).click()
   await page.wait_for_url('**/results/communication-quiz')
   await page.get_by_role('heading',name='withdraw · withdraw',exact=True).wait_for()
   await page.get_by_role('alert').filter(has_text='If you are in danger right now, call 911.').wait_for()
   print('Communication exact questions, safety screen, optional consent and result verified at',width)
   for path,name in [('/resources','resources'),('/resources/apology-template','apology'),('/results/emotional-affair-quiz','emotional'),('/results/communication-quiz','communication')]:
    await page.goto('http://localhost:8080'+path,wait_until='networkidle')
    await page.get_by_role('heading',level=1).wait_for()
    if name=='resources':
     assert await page.get_by_role('link',name='See your result',exact=True).count()==2
     assert await page.get_by_role('link',name='Retake',exact=True).count()==2
     assert await page.get_by_role('link',name='Take the quiz',exact=True).count()==0
     assert sorted(await page.get_by_role('link',name='See your result',exact=True).evaluate_all('(links)=>links.map(a=>a.getAttribute("href"))'))==['/results/communication-quiz','/results/emotional-affair-quiz']
     assert await page.get_by_text('Open resource',exact=True).count()==5
     for title in ["How to Make an Apology That Really Helps Your Partner Heal","Letter to the Affair Partner to End the Affair","21 Things the Unfaithful Want to Tell You But Don't Know How to Say","Starve the Affair So It Ends for Good","Template for Talking to Your Children About the Affair"]:
      await page.get_by_role('heading',name=title,exact=True).wait_for()
    if name=='apology':
     field=page.get_by_label('Your private writing',exact=True)
     await field.fill('QA private apology writing '+str(width))
     await page.get_by_role('status').filter(has_text='Saved privately').wait_for()
     await page.reload(wait_until='networkidle')
     assert await page.get_by_label('Your private writing',exact=True).input_value()=='QA private apology writing '+str(width)
     print('Private draft saved and read back at',width)
    if name=='emotional':print('Result page state:',await page.locator('main').inner_text());await page.get_by_role('heading',name='You answered True to 16 of 24 statements.').wait_for()
    if name=='communication':await page.get_by_role('alert').filter(has_text='If you are in danger right now, call 911.').wait_for()
    assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'Sideways overflow'
    await page.screenshot(path=str(ROOT/f'{width}-{name}.png'))
    print(name,'verified at',width)
  print('Runtime errors:',len(errors))
  if errors:print('\n'.join(errors)[:1200])
  await b.close()
asyncio.run(main())
