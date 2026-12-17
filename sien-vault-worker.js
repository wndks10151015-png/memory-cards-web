// Scope is restricted to the embedded study URL. Store public UI code only.
// Never intercept GitHub API calls, raw data, credentials or other websites.
const base=new URL('./',self.location.href);
const start=new URL('?embedded=obsidian&notes=3',base).href;
const key='sien-embedded-shell-v1';
async function shell(){
  const response=await fetch(start,{cache:'reload',credentials:'omit'});
  if(!response.ok)throw Error('Study UI unavailable');
  const text=await response.clone().text();
  const links=[...text.matchAll(/(?:src|href)="(sien[-a-z0-9]*\.(?:js|css)\?v=[\d-]+)"/g)].map(m=>new URL(m[1],base).href);
  if(!links.some(url=>url.includes('sien-embed.js?'))||!links.some(url=>url.includes('sien-app.js?')))throw Error('Incomplete study UI');
  const cache=await caches.open(key);
  const missing=[];
  for(const url of new Set(links))if(!await cache.match(url))missing.push(url);
  await cache.addAll(missing);
  await cache.put(start,response.clone());
  return response;
}
self.addEventListener('install',event=>event.waitUntil(shell().then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==base.origin||!req.url.startsWith(base.href))return;
  if(req.url===start&&req.mode==='navigate'){
    const update=shell();
    event.waitUntil(update.then(()=>{},()=>{}));
    event.respondWith((async()=>{
      const existing=await (await caches.open(key)).match(start);
      if(!existing)return update;
      return Promise.race([update.catch(()=>existing),new Promise(r=>setTimeout(()=>r(existing),2000))]);
    })());return;
  }
  if(!/^sien[-a-z0-9]*\.(js|css)\?v=[\d-]+$/.test(req.url.slice(base.href.length)))return;
  event.respondWith((async()=>{
    const cache=await caches.open(key),saved=await cache.match(req);
    if(saved)return saved;
    const response=await fetch(req);
    if(response.ok)await cache.put(req,response.clone());
    return response;
  })());
});
