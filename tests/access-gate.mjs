import assert from'node:assert/strict';import{createHash,randomBytes}from'node:crypto';import{gzipSync}from'node:zlib';import{createWorker}from'../worker/gate.mjs';import{localDatabase}from'../scripts/sqlite-preview.mjs';import*as MFA from'../worker/mfa.mjs';
const setup='TESTTESTTESTTEST',hash=s=>createHash('sha256').update(s).digest('hex'),base={ATLAS_ACCESS_HASH:hash(setup),ATLAS_SESSION_KEY:randomBytes(32).toString('hex'),ATLAS_INITIAL_GUEST_CODE:'04820482'},env={...base,DB:localDatabase()},assets={'/index.html':{type:'text/html',body:gzipSync('<main>protected home</main>').toString('base64')},'/data.json':{type:'application/json',body:gzipSync('{"schools":31}').toString('base64')}};
const shell='<html><!--ERROR--><!--CONTENT--></html>',w=createWorker(assets,shell);let ip=0;
const get=(p,c)=>new Request('https://atlas.test'+p,{headers:c?{cookie:c}:{}}),post=(p,body,{cookie,origin='https://atlas.test',address=String(++ip),json=false}={})=>new Request('https://atlas.test'+p,{method:'POST',headers:{origin,'content-type':json?'application/json':'application/x-www-form-urlencoded','CF-Connecting-IP':address,...(cookie?{cookie}:{})},body:json?JSON.stringify(body):new URLSearchParams(body)}),cookie=r=>r.headers.get('set-cookie')?.split(';')[0];
assert.equal((await w.fetch(get('/data.json'),env)).status,401);assert.equal((await w.fetch(get('/api/account'),env)).status,401);assert.equal((await w.fetch(get('/'),{})).status,503);
const landing=await(await w.fetch(get('/'),env)).text();
assert.match(landing,/action="\/access\/guest"/);assert.match(landing,/התחברות לחשבון האישי/);assert.doesNotMatch(landing,/name="email"/);
assert.match(await(await w.fetch(get('/?mode=login'),env)).text(),/action="\/access\/login"/);
assert.match(await(await w.fetch(get('/?mode=setup'),env)).text(),/מייל המנהל/);
const initial={setup,email:'owner@example.test',password:'A long test passphrase 24!',confirm:'A long test passphrase 24!'};
assert.equal((await w.fetch(post('/access/setup',initial,{origin:'https://evil.test'}),env)).status,403);
assert.equal((await w.fetch(post('/access/setup',{...initial,setup:'WRONGWRONGWRONG2'}),env)).status,401);
let r=await w.fetch(post('/access/setup',initial),env);assert.equal(r.status,200);let admin=cookie(r);const recovery=(await r.text()).match(/<code[^>]*>([^<]+)<\/code>/)[1];assert.ok(admin);assert.equal(env.DB.sqlite.prepare('SELECT count(*) n FROM atlas_admin').get().n,1);
assert.equal((await w.fetch(post('/access/setup',{...initial,email:'attacker@example.test'}),env)).status,409);
assert.equal((await w.fetch(post('/access/login',{email:initial.email,password:'wrong'}),env)).status,401);
// Two-step sign-in: the password alone never yields a session.
const both=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]),jar=r=>both(r).join('; ');
r=await w.fetch(post('/access/login',initial),env);assert.equal(r.status,200);let html=await r.text();assert.match(html,/action="\/access\/mfa"/);assert.match(html,/data:image\/svg\+xml;base64,/);assert.ok(!both(r).some(c=>c.startsWith('__Host-nm_access=')&&c.length>20));
let pend=both(r).find(c=>c.startsWith('__Host-nm_mfa='));assert.ok(pend);let secret=html.match(/<code class="recovery-code" dir="ltr">([^<]+)<\/code>/)[1].replace(/\s/g,'');
assert.equal((await w.fetch(post('/access/mfa',{totp:'000000'},{cookie:pend}),env)).status,401);
assert.equal((await w.fetch(post('/access/mfa',{totp:await MFA.totp(secret,MFA.currentStep())}),env)).status,401);
r=await w.fetch(post('/access/mfa',{totp:await MFA.totp(secret,MFA.currentStep())},{cookie:pend}),env);assert.equal(r.status,303);admin=both(r).find(c=>c.startsWith('__Host-nm_access='));for(const s of ['HttpOnly','Secure','SameSite=Strict','Path=/'])assert.ok(r.headers.get('set-cookie').includes(s));
assert.equal((await w.fetch(get('/api/account',admin),env)).status,200);assert.equal((await(await w.fetch(get('/api/account',admin),env)).json()).mfa,true);
const stored=await env.DB.prepare('SELECT totp_secret,totp_pending FROM atlas_admin').first();assert.ok(stored.totp_secret.startsWith('v1.')&&!stored.totp_secret.includes(secret));assert.equal(stored.totp_pending,'');
// Enrolled: next login asks only for the code; a code cannot be reused.
r=await w.fetch(post('/access/login',initial),env);html=await r.text();assert.match(html,/הזינו את הקוד מהטלפון/);assert.doesNotMatch(html,/data:image/);pend=both(r).find(c=>c.startsWith('__Host-nm_mfa='));
assert.equal((await w.fetch(post('/access/mfa',{totp:await MFA.totp(secret,MFA.currentStep())},{cookie:pend}),env)).status,401);
await env.DB.prepare('UPDATE atlas_admin SET totp_last=0').run();r=await w.fetch(post('/access/mfa',{totp:await MFA.totp(secret,MFA.currentStep())},{cookie:pend}),env);assert.equal(r.status,303);admin=both(r).find(c=>c.startsWith('__Host-nm_access='));
assert.equal((await w.fetch(post('/access/mfa',{totp:'123456'},{cookie:'__Host-nm_mfa=m1.1.9999999999.'+'a'.repeat(32)+'.'+'b'.repeat(64)}),env)).status,401);
// Completed sign-ins clear the address's counter: an administrator can sign in many times in a row.
for(let i=0;i<6;i++){await env.DB.prepare('UPDATE atlas_admin SET totp_last=0').run();const a=await w.fetch(post('/access/login',initial,{address:'office'}),env);assert.equal(a.status,200);const p=both(a).find(c=>c.startsWith('__Host-nm_mfa='));const b=await w.fetch(post('/access/mfa',{totp:await MFA.totp(secret,MFA.currentStep())},{cookie:p,address:'office'}),env);assert.equal(b.status,303,'repeat sign-in '+i);admin=both(b).find(c=>c.startsWith('__Host-nm_access='))}
r=await w.fetch(post('/access/guest',{code:'04820482'}),env);assert.equal(r.status,303);let guest=cookie(r);
assert.equal((await w.fetch(post('/access/guest',{code:'0482'}),env)).status,401);

assert.equal((await w.fetch(get('/api/account',guest),env)).status,403);assert.equal((await w.fetch(post('/api/account/guests',{name:'injected',code:'1234'},{cookie:guest,json:true}),env)).status,403);
const identity=await(await w.fetch(get('/api/auth/me',guest),env)).json();assert.deepEqual(Object.keys(identity).sort(),['expiresAt','idleSeconds','name','profession','role']);assert.equal(identity.role,'guest');
r=await w.fetch(get('/data.json',guest),env);assert.equal(r.status,200);assert.equal(await r.text(),'{"schools":31}');
assert.equal((await w.fetch(get('/data.json',guest.slice(0,-1)+'z'),env)).status,401);
assert.equal((await w.fetch(get('/data.json','__Host-nm_access=v1.1234567890.x.x'),env)).status,401);
const api=async(p,b)=>w.fetch(post('/api/account/'+p,b,{cookie:admin,json:true}),env),list=async()=> (await(await w.fetch(get('/api/account',admin),env)).json());
const soon=Math.floor(Date.now()/1000)+30*86400;
assert.equal((await api('guests',{name:'Engineer',profession:'Energy',code:'73167316',expires_at:soon})).status,200);
assert.equal((await api('guests',{name:'Other',code:'73167316',expires_at:soon})).status,409);
assert.equal((await api('guests',{name:'Invalid',code:'12x41234',expires_at:soon})).status,400);
assert.equal((await api('guests',{name:'Short',code:'7317',expires_at:soon})).status,400);
assert.equal((await api('guests',{name:'Forever',code:'73187318'})).status,400);
assert.equal((await api('guests',{name:'TooLong',code:'73187318',expires_at:soon+800*86400})).status,400);
let account=await list();assert.equal(account.email,initial.email);assert.equal(account.guests.length,2);assert.ok(!JSON.stringify(account).includes('password_hash'));assert.ok(!JSON.stringify(account).includes('code_hash'));
assert.equal((await api('guest-access',{id:'general',active:false})).status,200);assert.equal((await w.fetch(get('/data.json',guest),env)).status,401);
assert.equal((await api('guest-access',{id:'general',active:true})).status,200);assert.equal((await w.fetch(get('/data.json',guest),env)).status,401);
assert.equal((await api('guest-code',{id:'general',code:'8394'})).status,400);assert.equal((await api('guest-code',{id:'general',code:'83948394'})).status,200);assert.equal((await w.fetch(post('/access/guest',{code:'04820482'}),env)).status,401);
r=await w.fetch(post('/access/guest',{code:'83948394'}),env);assert.equal(r.status,303);guest=cookie(r);
const oldAdmin=admin;assert.equal((await api('password',{current:'wrong',password:'New long test password 42!',confirm:'New long test password 42!'})).status,401);
r=await api('password',{current:initial.password,password:'New long test password 42!',confirm:'New long test password 42!'});assert.equal(r.status,200);admin=cookie(r);assert.equal((await w.fetch(get('/api/account',oldAdmin),env)).status,401);assert.equal((await w.fetch(get('/api/account',admin),env)).status,200);
r=await w.fetch(post('/access/recover',{email:initial.email,recovery,password:'Recovered secure test 66!',confirm:'Recovered secure test 66!'}),env);assert.equal(r.status,200);assert.equal((await w.fetch(get('/api/account',admin),env)).status,401);assert.match(await r.text(),/href="\/\?mode=login"/);assert.equal((await env.DB.prepare('SELECT totp_secret FROM atlas_admin').first()).totp_secret,'');
r=await w.fetch(post('/access/login',{email:initial.email,password:'Recovered secure test 66!'}),env);assert.match(await r.text(),/הפעלת אימות דו־שלבי/);
assert.equal((await w.fetch(post('/access/recover',{email:initial.email,recovery,password:'Recovered secure test 66!',confirm:'Recovered secure test 66!'}),env)).status,401);
// Database-backed throttling survives Worker replacement and applies to distributed IPs.
const rateEnv={...base,DB:localDatabase()};for(let i=0;i<5;i++)assert.equal((await createWorker(assets,shell).fetch(post('/access/guest',{code:'99999999'},{address:'same-client'}),rateEnv)).status,401);
assert.equal((await createWorker(assets,shell).fetch(post('/access/guest',{code:'99999999'},{address:'same-client'}),rateEnv)).status,429);
rateEnv.DB.sqlite.exec('DELETE FROM atlas_attempts');for(let i=0;i<50;i++)assert.equal((await createWorker(assets,shell).fetch(post('/access/guest',{code:'99999999'}),rateEnv)).status,401);assert.equal((await createWorker(assets,shell).fetch(post('/access/guest',{code:'99999999'}),rateEnv)).status,429);
rateEnv.DB.sqlite.exec('UPDATE atlas_attempts SET reset_at=0');assert.equal((await createWorker(assets,shell).fetch(post('/access/guest',{code:'99999999'}),rateEnv)).status,401);
assert.equal((await w.fetch(get('/data.json'),{...env,DB:{prepare(){throw Error('offline')}}})).status,401);
r=await w.fetch(post('/access/logout',{}),env);assert.equal(r.status,303);assert.ok(r.headers.get('set-cookie').includes('Max-Age=0'));
// Activity log: sign-ins, failures and data changes are recorded; only the administrator can read them; the API cannot delete them.
const log=(await env.DB.prepare('SELECT action,outcome,actor_role,ip FROM atlas_audit_log').all()).results,has=(a,o)=>log.some(e=>e.action===a&&e.outcome===o);
for(const [a,o] of [['admin.login','failure'],['admin.password_step','success'],['admin.mfa_enroll','success'],['admin.mfa','failure'],['admin.login','success'],['guest.login','success'],['guest.login','failure'],['admin.recover','success'],['api.post','success'],['api.post','denied']])assert.ok(has(a,o),a+' '+o);
assert.ok(log.every(e=>e.ip));
r=await w.fetch(post('/access/login',{email:initial.email,password:'Recovered secure test 66!'}),env);html=await r.text();pend=both(r).find(c=>c.startsWith('__Host-nm_mfa='));secret=html.match(/<code class="recovery-code" dir="ltr">([^<]+)<\/code>/)[1].replace(/\s/g,'');r=await w.fetch(post('/access/mfa',{totp:await MFA.totp(secret,MFA.currentStep())},{cookie:pend}),env);admin=both(r).find(c=>c.startsWith('__Host-nm_access='));
const page1=await(await w.fetch(get('/api/audit',admin),env)).json();assert.ok(page1.entries.length>10);assert.equal((await w.fetch(get('/api/audit',guest),env)).status,403);assert.equal((await w.fetch(get('/api/audit'),env)).status,401);
// Security headers on the protected application page.
r=await w.fetch(get('/',admin),env);assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(r.headers.get('strict-transport-security'),/max-age=31536000/);assert.equal(r.headers.get('x-frame-options'),'DENY');
assert.match((await w.fetch(get('/?mode=login'),env)).headers.get('content-security-policy'),/frame-ancestors 'none'/);
console.log('Passed protected first-admin setup, two-step admin sign-in (enrollment, replay, recovery reset), activity log, security headers, password login/recovery/rotation, eight-digit expiring guest codes, server-side authorization, guest revocation, session integrity and persistent per-IP/global rate limits.');
