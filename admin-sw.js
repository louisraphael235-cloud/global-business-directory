const CACHE="gbd-admin-shell-v2";
const SHELL=["/admin-app.html","/admin-manifest.json","/admin-icon.svg"];
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith("gbd-admin-shell-")&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=="GET"||url.origin!==self.location.origin)return;
  if(url.pathname==="/admin-app.html"||url.pathname==="/admin-manifest.json"){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      try{
        const fresh=await fetch(request,{cache:"no-store"});
        if(fresh&&fresh.ok)await cache.put(request,fresh.clone());
        return fresh;
      }catch(error){
        const saved=await cache.match(request);
        if(saved)return saved;
        return new Response("GBD Admin is offline. Connect to the internet and try again.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
      }
    })());
    return;
  }
  if(url.pathname==="/admin-icon.svg"){
    event.respondWith(caches.match(request).then(saved=>saved||fetch(request)));
  }
});