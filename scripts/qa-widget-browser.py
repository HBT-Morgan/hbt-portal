"""Self-cleaning widget browser QA; deterministic model response, no real AI/GHL calls. Run python3 scripts/qa-widget-browser.py."""
import asyncio,json,os,uuid
from pathlib import Path
import requests
from playwright.async_api import async_playwright
P=Path("/tmp/browser/widget-fixes"); P.mkdir(parents=True,exist_ok=True)
URL=os.environ['SUPABASE_URL']; KEY=os.environ['SUPABASE_SERVICE_ROLE_KEY']; headers={'apikey':KEY,'Authorization':'Bearer '+KEY}
def db(path, method='GET', body=None):
 r=requests.request(method,URL+'/rest/v1/'+path,headers={**headers,'Prefer':'return=representation'},json=body);r.raise_for_status();return r.json() if r.content else None
original=db('guide_widget_settings?select=*')[0];org=original['org_id'];sid=str(uuid.uuid4());token=uuid.uuid4().hex+uuid.uuid4().hex[:16];tag=uuid.uuid4().hex[:8]
users=[];visitors=[]
def auth(path,method='POST',body=None):
 r=requests.request(method,URL+'/auth/v1/'+path,headers=headers,json=body);r.raise_for_status();return r.json() if r.content else None
async def main():
 db('guide_widget_settings?org_id=eq.'+org,'PATCH',{'allowed_domains':original['allowed_domains']+['localhost'],'full_page_url':'http://localhost:8080/__widget-test/inline.html'})
 db('guide_sessions','POST',{'id':sid,'org_id':org,'token':token,'question_count':3})
 try:
  async with async_playwright() as p:
   browser=await p.chromium.launch(headless=True)
   js=(requests.get('http://localhost:8080/widget/healing-guide.js').text)
   async def host(route):
    inline='inline' in route.request.url
    html='<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>HBT test host</title></head><body><h1>Healing Broken Trust</h1>'+('<div data-healing-guide-inline></div>' if inline else '')+'<script src="http://localhost:8080/widget/healing-guide.js" data-key="'+original['public_key']+'"></script></body></html>'
    await route.fulfill(status=200,content_type='text/html',body=html)
   for width,height in [(1280,1800),(390,844),(360,800)]:
    db('guide_sessions?id=eq.'+sid,'PATCH',{'visitor_id':None,'question_count':3})
    context=await browser.new_context(viewport={'width':width,'height':height});page=await context.new_page()
    await page.route('http://localhost:8080/__widget-test/**',host)
    async def qa_headers(route):
     print('api',route.request.url.split('?')[0],route.request.headers.get('origin'))
     await route.continue_(headers={**route.request.headers,'x-forwarded-for':'qa-browser-'+tag})
    await page.route('**/api/public/guide/**',qa_headers)
    await page.goto('http://localhost:8080/__widget-test/index.html',wait_until='domcontentloaded');await page.evaluate('(v)=>localStorage.setItem("hbtGuideToken",v)',token);await page.reload(wait_until='domcontentloaded')
    await page.get_by_role('button',name='Chat with the Healing Guide').click()
    await page.wait_for_timeout(1500); print('hints',await page.locator('.hint').all_text_contents())
    await page.get_by_role('heading',name='Keep going: save your conversation').wait_for()
    await page.screenshot(path=str(P/f'gate-{width}.png'))
    print('gate visible',width)
    # Identify via real gate, using a disposable lead. Never process its outbox.
    email=f'qa-widget-browser-{tag}-{width}@hbt.example'
    await page.get_by_placeholder('First name',exact=True).fill('Browser');await page.get_by_placeholder('Email',exact=True).fill(email);await page.locator('input[type=checkbox]').check()
    await page.get_by_role('button',name='Continue the conversation').click()
    await page.get_by_role('link',name='Create a free account to keep this conversation').wait_for()
    rows=db('guide_visitors?email=eq.'+email+'&select=id');visitors.extend([r['id'] for r in rows])
    # Supply a deterministic AI stream at the browser boundary: no real AI/GHL request.
    async def fake_chat(route):
     events=[{'type':'text-start','id':'a'},{'type':'text-delta','id':'a','delta':"**Steady** and *gentle*.\n- First step\n- [Podcast](https://healingbrokentrust.com/podcast)\nI don't have HBT material on that. Tap 'Book a call' below to talk with our team. <img src=x onerror=alert(1)>"},{'type':'text-end','id':'a'},{'type':'data-widget','data':{'counted':True,'handoff':True,'sources':[{'title':'Trust.txt','url':'https://healingbrokentrust.com/podcast','type':'file'}]}}]
     await route.fulfill(status=200,content_type='text/event-stream',body=''.join('data: '+json.dumps(e)+'\n\n' for e in events)+'data: [DONE]\n\n',headers={'access-control-allow-origin':'http://localhost:8080'})
    await page.route('**/api/public/guide/chat**',fake_chat)
    await page.get_by_placeholder('Ask the Healing Guide…').fill('How can we rebuild trust?');await page.get_by_role('button',name='Send',exact=True).click()
    await page.locator('.handoff').wait_for()
    assert await page.locator('.m.bot strong').inner_text()=='Steady'
    assert await page.locator('.m.bot em').inner_text()=='gentle'
    assert await page.locator('.m.bot li').count()==2
    assert await page.locator('.m.bot img').count()==0
    assert await page.locator('.handoff').get_by_role('link',name='Create a free account',exact=True).count()==1
    assert await page.locator('.src').inner_text()=='Trust'
    await page.screenshot(path=str(P/f'answer-{width}.png'))
    assert not await page.evaluate('document.documentElement.scrollWidth>window.innerWidth')
    await page.get_by_role('link',name='Expand Healing Guide',exact=True).click()
    await page.locator('[data-healing-guide-inline] .nudge').wait_for(state='visible')
    assert await page.evaluate('localStorage.getItem("hbtGuideToken")')==token
    assert 'hbt-guide-session' not in page.url
    await page.screenshot(path=str(P/f'inline-{width}.png'));print('markdown, handoff, banner, session continued',width)
    await context.close()
   # Create verified disposable owner/other member, then test real authenticated server functions through UI.
   owner_email=f'qa-widget-owner-{tag}@hbt.example';pw=uuid.uuid4().hex+'Aa1!'
   user=auth('admin/users',body={'email':owner_email,'password':pw,'email_confirm':True});uid=user['id'];users.append(uid)
   db('profiles','POST',{'id':uid,'email':owner_email,'first_name':'QA'});db('org_members','POST',{'org_id':org,'user_id':uid,'role':'member'})
   # Match existing member by verified email (no signup provisioning required).
   db('guide_visitors?id=eq.'+visitors[-1],'PATCH',{'email':owner_email,'member_user_id':None})
   db('guide_messages','POST',{'org_id':org,'session_id':sid,'role':'assistant','content':'Website history ownership probe '+tag})
   owner_session=auth('token?grant_type=password',body={'email':owner_email,'password':pw})
   c=await browser.new_context(viewport={'width':1280,'height':1800});page=await c.new_page();await page.goto('http://localhost:8080')
   storage='sb-'+URL.split('//')[1].split('.')[0]+'-auth-token'
   await page.evaluate('([k,v])=>localStorage.setItem(k,v)',[storage,json.dumps(owner_session)])
   await page.goto('http://localhost:8080/healing-guide');await page.get_by_role('button',name='From the website ·').wait_for(timeout=30000)
   await page.get_by_role('button',name='From the website ·').click();await page.get_by_text('Website history ownership probe '+tag,exact=True).wait_for()
   await page.screenshot(path=str(P/'owner-history.png'));print('linked existing member reads website thread')
   await c.close()
   other=auth('admin/users',body={'email':f'qa-widget-other-{tag}@hbt.example','password':pw,'email_confirm':True});users.append(other['id']);db('profiles','POST',{'id':other['id'],'email':other['email']});db('org_members','POST',{'org_id':org,'user_id':other['id'],'role':'member'})
   other_session=auth('token?grant_type=password',body={'email':other['email'],'password':pw})
   c=await browser.new_context(viewport={'width':1280,'height':1800});page=await c.new_page();await page.goto('http://localhost:8080');await page.evaluate('([k,v])=>localStorage.setItem(k,v)',[storage,json.dumps(other_session)]);await page.goto('http://localhost:8080/healing-guide');await page.get_by_role('heading',name='Healing Guide',exact=True).wait_for();await page.wait_for_timeout(1500)
   assert await page.get_by_role('button',name='From the website ·').count()==0
   assert await page.get_by_text('Website history ownership probe '+tag,exact=True).count()==0
   print('other member cannot view website thread');await c.close()
   # Owner deletes transcript from Healing Guide.
   c=await browser.new_context(viewport={'width':1280,'height':1800});page=await c.new_page();await page.goto('http://localhost:8080');await page.evaluate('([k,v])=>localStorage.setItem(k,v)',[storage,json.dumps(owner_session)]);await page.goto('http://localhost:8080/healing-guide');await page.get_by_role('button',name='From the website ·').wait_for();page.on('dialog',lambda d:d.accept());await page.get_by_role('button',name='Delete website conversation',exact=True).click();await page.get_by_role('button',name='From the website ·').wait_for(state='detached');assert db('guide_sessions?id=eq.'+sid)==[];print('owner deletes website thread');await c.close()
   await browser.close()
 finally:
  db('guide_widget_settings?org_id=eq.'+org,'PATCH',{'allowed_domains':original['allowed_domains'],'full_page_url':original['full_page_url']})
  db('guide_sessions?id=eq.'+sid,'DELETE')
  for v in visitors:
   db('ghl_outbox?dedupe_key=eq.guide-lead:'+v,'DELETE');db('guide_visitors?id=eq.'+v,'DELETE')
  for u in users:
   db('ghl_outbox?user_id=eq.'+u,'DELETE');db('org_members?user_id=eq.'+u,'DELETE');db('profiles?id=eq.'+u,'DELETE');auth('admin/users/'+u,'DELETE')
  print('browser fixtures cleaned')
asyncio.run(main())
