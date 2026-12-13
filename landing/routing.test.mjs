import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
const source = (await readFile(new URL('./worker.mjs', import.meta.url),'utf8')).replace('import page from "./page.html";','const page = "<script></script>";');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const env={APP:{fetch(req){return new Response('preserved',{headers:{'Content-Type':req.url.includes('/api/')?'application/json':'text/html'}})}}};
const run=(path,init)=>worker.fetch(new Request('https://ocade.in'+path,init),env);
for(const path of ['/chat','/chat/1','/library','/ocade-jarvis','/offline.html','/?new=true','/?utm_source=test','/unknown','/enter','/settings/']) {
  test(path+' opens desktop', async()=>{
    const r=await run(path);
    assert.equal(r.status,302);
    assert.equal(r.headers.get('location'),'/home/desktop/');
  });
}
for(const path of ['/auth/callback','/?code=fixture','/privacy','/terms','/api/health','/admin','/account/profile']) {
  test(path+' keeps backend',async()=>assert.equal(await (await run(path)).text(),'preserved'));
}
test('non-navigation requests, desktop and retirement',async()=>{
  assert.equal(await (await run('/chat',{method:'POST'})).text(),'preserved');
  assert.match(await (await run('/home/desktop/')).text(),/__OCADE_UI_SURFACE__/);
  assert.match(await (await run('/sw.js')).text(),/registration.unregister/);
  assert.equal((await run('/sw.js',{method:'HEAD'})).body,null);
  assert.equal((await run('/home/desktop/api/health')).status,503);
  assert.equal((await run('/')).status,200);
});
