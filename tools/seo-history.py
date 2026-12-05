import subprocess,re,json,pathlib,collections
def git(*a):return subprocess.check_output(['git',*a],encoding='utf8',errors='replace')
rows=[]
patterns={'canonical/hreflang':r'canonical|hreflang','indexing/meta':r'noindex|name=["\x27](?:robots|description)|<title|<h1','navigation':r'<a\b|href=','forms':r'<form|form-name|data-netlify|honeypot|bot-field','tracking':r'GTM-|gtag|google-analytics|lead_source|generate_lead'}
for line in git('log','--since=2026-10-01','--no-merges','--format=%H%x09%aI%x09%s','--','ik-v4').splitlines():
 sha,date,subject=line.split('\t',2);patch=git('show','--format=','--unified=0',sha,'--','ik-v4');files=git('diff-tree','--no-commit-id','--name-only','-r',sha,'--','ik-v4').splitlines()
 changed='\n'.join(l for l in patch.splitlines() if l[:1] in '+-' and not l.startswith(('+++','---')))
 cats=[k for k,p in patterns.items() if re.search(p,changed,re.I)]
 special=[p for p in files if re.search(r'(netlify.toml|_redirects|_headers|robots.txt|sitemap.xml|lead-source.js|brief-form.js|guide-form.js|cookie-consent.js)$',p)]
 if special:cats+=['config/scripts: '+', '.join(special)]
 if cats:rows.append({'sha':sha,'date':date,'subject':subject,'categories':cats,'files':files,'evidence':[l[:700] for l in changed.splitlines() if re.search('|'.join(patterns.values()),l,re.I)][:30]})
pathlib.Path('seo-evidence/history.json').write_text(json.dumps(rows,indent=2),encoding='utf8')
md=['# Complete relevant non-merge commit inventory since 1 October 2026','Dates are Git author timestamps, not proof of production publication. Merge commits are listed separately below. Full changed file lists and before/after excerpts: history.json.','| Commit | Date | Change | SEO/lead surface |','|---|---|---|---|']
for r in rows:md.append('| ['+r['sha'][:7]+'](https://github.com/saijkp/IK-Arbitrage-SaaS/commit/'+r['sha']+') | '+r['date']+' | '+r['subject']+' | '+'; '.join(r['categories'])+' |')
md+=['','## All commits including merge integration points','```',git('log','--since=2026-10-01','--date=iso-strict','--format=%h %ad %s','--','ik-v4'),'```','## Deleted/renamed paths','```',git('log','--since=2026-10-01','--diff-filter=DR','--summary','--','ik-v4'),'```']
pathlib.Path('seo-evidence/commit-inventory.md').write_text('\n'.join(md),encoding='utf8')
print(len(rows),'relevant commits')
