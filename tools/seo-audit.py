import concurrent.futures as cf, requests, json, re, pathlib, collections, subprocess
from urllib.parse import urljoin,urlsplit
from bs4 import BeautifulSoup
ROOT='https://ikeng.co.uk'
out=pathlib.Path('seo-evidence');out.mkdir(exist_ok=True)
def fetch(u):
 try:
  r=requests.get(u,timeout=30); return r
 except Exception as e: return None
sitemap=fetch(ROOT+'/sitemap.xml'); (out/'live-sitemap.xml').write_text(sitemap.text,encoding='utf8')
queue=set(re.findall(r'<loc>(.*?)</loc>',sitemap.text))|{ROOT+'/'}
seen={}; assets=set()
while queue:
 batch=queue-set(seen); queue=set()
 if not batch: break
 with cf.ThreadPoolExecutor(max_workers=12) as pool:
  for u,r in zip(sorted(batch),pool.map(fetch,sorted(batch))):
   if r is None: seen[u]={'error':'request failed'};continue
   d={'status':r.status_code,'final':r.url,'chain':[[x.status_code,x.url,x.headers.get('Location')] for x in r.history],'bytes':len(r.content),'x_robots':r.headers.get('X-Robots-Tag')}
   seen[u]=d
   if 'text/html' not in r.headers.get('Content-Type',''):continue
   s=BeautifulSoup(r.text,'html.parser');can=s.select_one('link[rel=canonical]');desc=s.select_one('meta[name=description]');rob=s.select_one('meta[name=robots]')
   d.update(title=s.title.get_text() if s.title else None,description=desc.get('content') if desc else None,canonical=can.get('href') if can else None,robots=rob.get('content') if rob else None,h1=[x.get_text(' ',strip=True) for x in s.select('h1')],viewport=bool(s.select_one('meta[name=viewport]')),words=len(s.get_text(' ',strip=True).split()),forms=[{'name':f.get('name'),'method':f.get('method'),'action':f.get('action'),'netlify':f.get('data-netlify'),'fields':[x.get('name') for x in f.select('input,select,textarea')]} for f in s.select('form')],blocking_scripts=[x.get('src') for x in s.select('script[src]') if not x.has_attr('defer') and not x.has_attr('async')],schemas=[])
   for x in s.select('script[type="application/ld+json"]'):
    try:d['schemas'].append(json.loads(x.string or x.get_text()))
    except Exception as e:d['schemas'].append({'parse_error':str(e)})
   for a in s.select('a[href]'):
    v=urljoin(r.url,a['href']);p=urlsplit(v)
    if p.hostname in ['ikeng.co.uk','www.ikeng.co.uk']:
     v=p._replace(query='',fragment='').geturl()
     if v not in seen:queue.add(v)
   for x in s.select('img[src],script[src],link[rel=stylesheet]'):
    assets.add(urljoin(r.url,x.get('src') or x.get('href')))
 with (out/'live-pages.json').open('w',encoding='utf8') as f:json.dump(seen,f,indent=2)
 print('crawled',len(seen),'pending',len(queue),flush=True)
with cf.ThreadPoolExecutor(max_workers=12) as pool:
 checks={u:({'status':r.status_code,'bytes':len(r.content),'final':r.url} if r is not None else {'error':'request failed'}) for u,r in zip(sorted(assets),pool.map(fetch,sorted(assets)))}
(out/'live-assets.json').write_text(json.dumps(checks,indent=2),encoding='utf8')
variants=[x+'/' for x in ['http://ikeng.co.uk','http://www.ikeng.co.uk','https://www.ikeng.co.uk']]+[ROOT+'/robots.txt',ROOT+'/.netlify/functions/send-guide']
result={}
for u in variants:
 r=fetch(u);result[u]= {'status':r.status_code,'final':r.url,'chain':[[x.status_code,x.url,x.headers.get('Location')] for x in r.history],'body':r.text[:1500]} if r is not None else {'error':'request failed'}
(out/'live-variants.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print('DONE',len(seen),len(assets))
