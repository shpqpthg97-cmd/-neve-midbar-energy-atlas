import {externalSourcesApi} from './external-sources.mjs';
import {databaseReady} from './database.mjs';
import {createSyncService,syncApi,syncMcp} from './sync.mjs';
import {projectApi} from './projects.mjs';
import {eduPowerApi} from './edu-power.mjs';
import {portfolioApi} from './portfolio.mjs';
import * as MFA from './mfa.mjs';
// Role-based access: administrator account; read-only professional guests using four-digit codes.
const encoder=new TextEncoder(),cookieName='__Host-nm_access',mfaCookie='__Host-nm_mfa',mfaSeconds=300,sessionSeconds=28800,idleSeconds=600,guestMaxDays=366;
const securityHeaders={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Robots-Tag':'noindex, nofollow','Vary':'Cookie','Strict-Transport-Security':'max-age=31536000; includeSubDomains','X-Frame-Options':'DENY'};
// Policy for the signed-in application pages. External code is limited to the two map/projection libraries.
const appCsp="default-src 'self'; script-src 'self' https://unpkg.com https://cdnjs.cloudflare.com 'unsafe-hashes' 'sha256-95nblrfVsK8W4muMQZ2m4mrNYEqpgFiSJOd2xYMkbfU='; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: blob: https://unpkg.com https://*.tile.openstreetmap.org https://tile.openstreetmap.org; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const guestCode=s=>/^\d{8}$/.test(String(s??''));
const clientIp=request=>(request.headers.get('CF-Connecting-IP')||'').slice(0,64);
// Append-only activity log: who, when, from where, what, and the outcome.
async function audit(env,request,actor,action,outcome,target='',detail=''){try{await env.DB.prepare('INSERT INTO atlas_audit_log (id,at,actor_role,actor_id,actor_name,ip,action,target,outcome,detail) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(random(16),Math.floor(Date.now()/1000),actor?.role||'anonymous',String(actor?.id||''),String(actor?.name||'').slice(0,254),clientIp(request),action,String(target).slice(0,200),String(outcome),String(detail).slice(0,500)).run()}catch(error){console.error('Audit log write failed:',error?.message)}}
const actorOf=auth=>auth?(auth.role==='admin'?{role:'admin',id:'owner',name:auth.record.email}:{role:'guest',id:auth.record.id,name:auth.record.name}):null;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function digest(s){return hex(await crypto.subtle.digest('SHA-256',encoder.encode(s)))}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0}
async function signature(payload,secret){const k=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',k,encoder.encode(payload)))}
async function passwordHash(password,salt,env){const peppered=await signature('password:'+password,env.ATLAS_SESSION_KEY);const key=await crypto.subtle.importKey('raw',encoder.encode(peppered),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:encoder.encode(salt),iterations:100000,hash:'SHA-256'},key,256))}
const codeHash=(code,env)=>signature('guest:'+code,env.ATLAS_SESSION_KEY);
const recoveryHash=(code,env)=>signature('recovery:'+code.replace(/[\s-]/g,'').toLowerCase(),env.ATLAS_SESSION_KEY);
const validEmail=s=>s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const validPassword=s=>typeof s==='string'&&s.length>=12&&s.length<=128;
function response(body,status=200,headers={}){return new Response(body,{status,headers:{...securityHeaders,...headers}})}
const json=(v,status=200)=>response(JSON.stringify(v),status,{'Content-Type':'application/json; charset=utf-8'});
const owner=env=>env.DB.prepare('SELECT * FROM atlas_admin WHERE id = ?').bind('owner').first();
async function limitedBody(request){const reader=request.body?.getReader();if(!reader)return '';const chunks=[];let length=0;while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>8192){await reader.cancel();throw Error('body_limit')}chunks.push(value)}const all=new Uint8Array(length);let pos=0;for(const c of chunks){all.set(c,pos);pos+=c.length}return new TextDecoder().decode(all)}
async function reserve(env,key,limit,seconds,now){return env.DB.prepare('INSERT INTO atlas_attempts (key, attempts, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = CASE WHEN reset_at <= ? THEN 1 ELSE MIN(attempts + 1, ?) END, reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END RETURNING attempts, reset_at').bind(key,now+seconds,now,limit+1,now,now+seconds).first()}
const ipKey=async(request,env,kind)=>kind+':ip:'+await signature(request.headers.get('CF-Connecting-IP')||'unknown',env.ATLAS_SESSION_KEY);
// A completed sign-in (password and authenticator code, or a valid guest code) clears that address's counter,
// so normal repeated sign-ins are never locked out; only failures accumulate.
async function clearThrottle(request,env,kind){try{await env.DB.prepare('DELETE FROM atlas_attempts WHERE key=?').bind(await ipKey(request,env,kind)).run()}catch{}}
async function throttle(request,env,kind){const now=Math.floor(Date.now()/1000),isGuest=kind==='guest',globalLimit=isGuest?50:100;const global=await reserve(env,kind+':global',globalLimit,isGuest?86400:3600,now);if(global.attempts>globalLimit)return Math.max(1,global.reset_at-now);const row=await reserve(env,await ipKey(request,env,kind),isGuest?5:8,900,now);if(row.attempts>(isGuest?5:8))return Math.max(1,row.reset_at-now);await env.DB.prepare('DELETE FROM atlas_attempts WHERE reset_at < ?').bind(now-86400).run();return 0}
async function issueSession(record,role,env,documentUsed=0){
 const now=Math.floor(Date.now()/1000),exp=role==='guest'&&record.expires_at?Math.min(now+sessionSeconds,record.expires_at):now+sessionSeconds,id=random(16);
 await env.DB.prepare('DELETE FROM atlas_sessions WHERE expires_at <= ? OR last_seen <= ?').bind(now,now-idleSeconds).run();
 await env.DB.prepare('INSERT INTO atlas_sessions (id,last_seen,expires_at,document_used) VALUES (?,?,?,?)').bind(id,now,exp,documentUsed).run();
 const payload=['v3',role,record.id,record.version,exp,id].join('.'),token=payload+'.'+await signature(payload,env.ATLAS_SESSION_KEY);
 return cookieName+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict';
}
const clearCookie=()=>cookieName+'=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
const clearMfa=()=>mfaCookie+'=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
// Short-lived proof that the password step passed; only the authenticator code can turn it into a session.
async function issuePending(admin,env){const exp=Math.floor(Date.now()/1000)+mfaSeconds,payload=['m1',admin.version,exp,random(16)].join('.');return mfaCookie+'='+payload+'.'+await signature('mfa:'+payload,env.ATLAS_SESSION_KEY)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+mfaSeconds}
async function pending(request,env,admin){const token=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(mfaCookie+'='))?.slice(mfaCookie.length+1)||'';const p=token.split('.');if(!admin||p.length!==5||p[0]!=='m1'||!/^[a-f0-9]{64}$/.test(p[4]))return false;const now=Math.floor(Date.now()/1000);return +p[1]===admin.version&&+p[2]>now&&+p[2]<=now+mfaSeconds&&equal(p[4],await signature('mfa:'+p.slice(0,4).join('.'),env.ATLAS_SESSION_KEY))}
function withCookies(res,cookies){const h=new Headers(res.headers);h.delete('Set-Cookie');for(const c of cookies)h.append('Set-Cookie',c);return new Response(res.body,{status:res.status,headers:h})}
async function revoke(auth,env){if(auth)await env.DB.prepare('DELETE FROM atlas_sessions WHERE id=?').bind(auth.sessionId).run()}
async function session(request,env){
 const token=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);if(!token||token.length>300)return null;
 const p=token.split('.');if(p.length!==7||p[0]!=='v3'||!['admin','guest'].includes(p[1])||!/^\w{1,40}$/.test(p[2])||!/^\d+$/.test(p[3])||!/^\d{10}$/.test(p[4])||!/^[a-f0-9]{32}$/.test(p[5])||!/^[a-f0-9]{64}$/.test(p[6]))return null;
 const now=Math.floor(Date.now()/1000);if(+p[4]<=now||+p[4]>now+sessionSeconds||!equal(p[6],await signature(p.slice(0,6).join('.'),env.ATLAS_SESSION_KEY)))return null;
 const live=await env.DB.prepare('SELECT * FROM atlas_sessions WHERE id=?').bind(p[5]).first();
 if(!live||live.expires_at!==+p[4]||live.last_seen+idleSeconds<=now)return null;
 const row=p[1]==='admin'?await owner(env):await env.DB.prepare('SELECT * FROM atlas_guests WHERE id = ?').bind(p[2]).first();
 if(!row||row.id!==p[2]||row.version!==+p[3]||p[1]==='guest'&&(!row.active||row.expires_at&&row.expires_at<=now))return null;
 return {role:p[1],record:row,sessionId:p[5],lastSeen:live.last_seen,expiresAt:Math.min(live.last_seen+idleSeconds,live.expires_at)};
}
function field(name,label,type='text',extra=''){return '<label for="'+name+'">'+label+'</label><input id="'+name+'" name="'+name+'" type="'+type+'" '+extra+' required>'}
function form(mode,exists){
 if(mode==='setup')return '<span class="mode-label">הקמה חד־פעמית</span><h2>החשבון שלך. ההרשאות שלך.</h2><p>החשבון שיוגדר כאן יהיה מנהל המערכת. ההקמה מוגנת בקוד הארוך שנמסר לבעל האתר.</p><form action="/access/setup" method="post">'+field('setup','קוד ההקמה שנמסר לבעל האתר','password','autocomplete="off" maxlength="32"')+field('email','מייל המנהל','email','autocomplete="username" maxlength="254"')+field('password','סיסמה — לפחות 12 תווים','password','autocomplete="new-password" minlength="12" maxlength="128"')+field('confirm','אימות הסיסמה','password','autocomplete="new-password" minlength="12" maxlength="128"')+'<button type="submit">יצירת חשבון מנהל ←</button></form><a class="secondary" href="/?mode=login">חזרה לחשבון האישי</a>';
 if(mode==='recover')return '<span class="mode-label">שחזור גישה</span><h2>חזרה לחשבון המנהל</h2><p>השתמש בקוד השחזור ששמרת בהקמת החשבון. לא נשלחת הודעת איפוס למייל.</p><form action="/access/recover" method="post">'+field('email','מייל המנהל','email','autocomplete="username"')+field('recovery','קוד שחזור','password','autocomplete="off"')+field('password','סיסמה חדשה — לפחות 12 תווים','password','autocomplete="new-password" minlength="12" maxlength="128"')+field('confirm','אימות הסיסמה','password','autocomplete="new-password" minlength="12" maxlength="128"')+'<button type="submit">שחזור החשבון ←</button></form><a class="secondary" href="/?mode=login">חזרה לחשבון האישי</a>';
 if(mode==='guest')return '<span class="mode-label">כניסת אורח</span><h2>ברוכים הבאים</h2><p>הזינו את הקוד בן 8 הספרות שנמסר לכם ממנהל המערכת. הכניסה מאפשרת צפייה בנתונים ושליחת הערות מקצועיות למנהל.</p><form action="/access/guest" method="post">'+field('code','קוד אורח — 8 ספרות','password','inputmode="numeric" pattern="[0-9]{8}" minlength="8" maxlength="8" autocomplete="off" placeholder="••••••••" class="pin"')+'<button type="submit">כניסת אורח ←</button></form><a class="secondary" href="/?mode=login">התחברות לחשבון האישי</a>';
 return '<span class="mode-label">כניסת מנהל</span><h2>ברוכים הבאים</h2><p>התחברו לחשבון האישי לניהול הנתונים וההרשאות.</p><form action="/access/login" method="post">'+field('email','מייל','email','autocomplete="username" maxlength="254"')+field('password','סיסמה','password','autocomplete="current-password" maxlength="128"')+'<button type="submit">כניסה לחשבון ←</button></form><a class="secondary" href="/">חזרה לכניסת אורח</a>'+(exists?'<a class="small-link" href="/?mode=recover">שכחתי סיסמה — שחזור באמצעות קוד</a>':'<a class="small-link" href="/?mode=setup">כניסה ראשונה? הגדרת מנהל המערכת</a>');
}
export async function sitesOwner(request, env) {
 const id = request.headers.get('oai-authenticated-user-id');
 const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
 return Boolean(id && email && email === (await owner(env))?.email);
}
export function createWorker(assets,loginHtml,catalog=[],gridBase={records:[]},presentationCsp="'none'", options={}){
 const syncService=createSyncService(catalog,gridBase,{fetcher:options.fetcher});
 const page=(content,error='',status=200,headers={})=>response(loginHtml.replace('<!--CONTENT-->',content).replace('<!--ERROR-->',error?'<p class="error" role="alert">'+escape(error)+'</p>':''),status,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src "+presentationCsp+"; style-src 'unsafe-inline'; font-src data:; img-src data:; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'",...headers});
 const login=(mode,exists,error='',status=200,headers={})=>page(form(mode,exists),error,status,headers);
 const recoveryPage=(code,headers,next='/')=>page('<span class="mode-label">החשבון מוכן</span><h2>שמור את קוד השחזור</h2><p>הקוד מוצג עכשיו בלבד. שמור אותו במקום בטוח ונפרד מהסיסמה. הוא מאפשר לאפס סיסמה ללא שליחת מייל.</p><code class="recovery-code" dir="ltr">'+escape(code.match(/.{1,6}/g).join('-'))+'</code><a class="primary-link" href="'+next+'">שמרתי — '+(next==='/'?'כניסה למערכת':'המשך לכניסה עם הסיסמה החדשה')+' ←</a>','',200,headers);
 const codeField=()=>field('totp','קוד בן 6 ספרות מהאפליקציה','text','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="one-time-code" autofocus');
 // Second sign-in step. Not enrolled yet: show a QR code once, confirm with a first code.
 async function mfaPage(admin,env,error='',status=200,fresh=false){
  if(admin.totp_secret)return page('<span class="mode-label">אימות דו־שלבי</span><h2>הזינו את הקוד מהטלפון</h2><p>פתחו את אפליקציית האימות (Google Authenticator או Microsoft Authenticator) והזינו את 6 הספרות שמופיעות ליד "'+escape(MFA.ISSUER)+'".</p><form action="/access/mfa" method="post">'+codeField()+'<button type="submit">אישור וכניסה ←</button></form><a class="small-link" href="/?mode=recover">איבדתי את הטלפון — שחזור באמצעות קוד השחזור</a>',error,status);
  let secret=fresh?'':await MFA.open(admin.totp_pending,env);
  if(!secret){secret=MFA.newSecret();await env.DB.prepare('UPDATE atlas_admin SET totp_pending=? WHERE id=?').bind(await MFA.seal(secret,env),'owner').run()}
  return page('<span class="mode-label">הגדרה חד־פעמית</span><h2>הפעלת אימות דו־שלבי</h2><p>מעכשיו הכניסה למנהל דורשת גם קוד מהטלפון. ההגדרה נעשית פעם אחת:</p><ol><li>התקינו בטלפון את <b>Google Authenticator</b> או <b>Microsoft Authenticator</b>.</li><li>באפליקציה לחצו על <b>+</b> ובחרו <b>סריקת קוד QR</b>, וסרקו את הקוד:</li></ol><img src="'+MFA.qrDataUri(MFA.otpauthUri(secret,admin.email))+'" alt="קוד QR להוספת החשבון לאפליקציית האימות" width="200" height="200" style="display:block;margin:12px auto;background:#fff;padding:6px;border-radius:8px"><p>לא מצליחים לסרוק? בחרו באפליקציה <b>הזנת מפתח הגדרה</b> והקלידו:</p><code class="recovery-code" dir="ltr">'+escape(secret.match(/.{1,4}/g).join(' '))+'</code><ol start="3"><li>הזינו כאן את 6 הספרות שהאפליקציה מציגה עכשיו.</li></ol><form action="/access/mfa" method="post">'+codeField()+'<button type="submit">אישור והפעלה ←</button></form>',error,status);
 }
 // Every write to the data API is recorded with who made it and the result.
 const writeLogged=(request,path)=>path.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(request.method)&&path!=='/api/auth/activity';
 return {async fetch(request,env){
  const ctx={};const res=await handle(request,env,ctx);
  try{const path=new URL(request.url).pathname;if(writeLogged(request,path)&&env.DB)await audit(env,request,actorOf(ctx.auth),'api.'+request.method.toLowerCase(),res.status<400?'success':res.status===401||res.status===403?'denied':'failure',path,'status '+res.status)}catch{}
  return res;
 }};
 async function handle(request,env,ctx){try{
  const url=new URL(request.url),path=url.pathname;
  if(options.standalone && (env.ATLAS_ENVIRONMENT!=='production' || url.origin!==env.ATLAS_ORIGIN ||
    typeof env.ATLAS_SESSION_KEY!=='string' || env.ATLAS_SESSION_KEY.length<32 || !/^[a-f0-9]{64}$/.test(env.ATLAS_ACCESS_HASH||''))){
   return json({error:'service_unavailable'},503);
  }
  if(path==='/health/ready'){
   if(!['GET','HEAD'].includes(request.method))return response(null,405,{Allow:'GET, HEAD'});
   let ready=false;
   try {
    ready=Boolean(env.ATLAS_SESSION_KEY && env.ATLAS_ACCESS_HASH && await databaseReady(env.DB, options.schema) &&
     (guestCode(env.ATLAS_INITIAL_GUEST_CODE) || await owner(env)));
   } catch { /* Connection failures expose only service availability. */ }
   return response(request.method==='HEAD'?null:JSON.stringify({ready}),ready?200:503,{'Content-Type':'application/json'});
  }
  if(!env.DB||!env.ATLAS_SESSION_KEY||!env.ATLAS_ACCESS_HASH)return page('<h2>הכניסה אינה זמינה כעת</h2><p>יש לפנות למנהל המערכת.</p>','',503);
  if(path==='/mcp'){
   // Only the Sites-specific bundle runs behind its verified identity gateway.
   // A standalone Worker authenticates tool calls with the existing owner session.
   const authorize=async()=>{
    if(options.sitesIdentity && url.hostname.endsWith('.chatgpt.site'))return sitesOwner(request,env);
    const gatewayKey=env.ATLAS_MCP_GATEWAY_KEY;
    if(options.standalone && typeof gatewayKey==='string' && gatewayKey.length>=32 &&
      equal(request.headers.get('authorization'),'Bearer '+gatewayKey))return sitesOwner(request,env);
    if(request.headers.get('origin')!==(env.ATLAS_ORIGIN||url.origin))return false;
    return (await session(request,env))?.role==='admin';
   };
   return await syncMcp(request,env,syncService,json,authorize);
  }
  const unsafe=!['GET','HEAD'].includes(request.method);if(unsafe&&request.headers.get('origin')!==(env.ATLAS_ORIGIN||url.origin))return json({error:'הבקשה אינה מאותו אתר.'},403);
  if(path==='/access/logout'){if(request.method!=='POST')return response(null,303,{Location:'/'});const leaving=await session(request,env);if(leaving)await audit(env,request,actorOf(leaving),'logout','success');await revoke(leaving,env);return response(null,303,{Location:'/', 'Set-Cookie':clearCookie()})}
  if(['/access/login','/access/guest','/access/setup','/access/recover','/access/mfa'].includes(path)){
   if(request.method!=='POST')return response(null,303,{Location:'/'});
   if(!(request.headers.get('content-type')||'').startsWith('application/x-www-form-urlencoded'))return json({error:'Unsupported form'},415);
   const mode=path.split('/').pop(),existing=await owner(env),retry=await throttle(request,env,mode==='guest'?'guest':'admin');
   if(retry){await audit(env,request,null,mode+'.throttled','blocked');return login(mode==='mfa'?'login':mode,!!existing,'בוצעו ניסיונות רבים. ניתן לנסות שוב בעוד '+Math.ceil(retry/60)+' דקות.',429,{'Retry-After':String(retry)})}
   let body;try{body=new URLSearchParams(await limitedBody(request))}catch{return json({error:'Request too large'},413)}
   const email=(body.get('email')||'').trim().toLowerCase(),password=body.get('password')||'';
   if(mode==='setup'){
    if(existing)return login('login',true,'חשבון המנהל כבר הוגדר. יש להתחבר אליו.',409);
    const setup=(body.get('setup')||'').replace(/[\s-]/g,'').toUpperCase();if(!/^[A-Z2-9]{16}$/.test(setup)||!equal(await digest(setup),env.ATLAS_ACCESS_HASH))return login('setup',false,'קוד ההקמה אינו תקין.',401);
    if(!validEmail(email)||!validPassword(password)||password!==body.get('confirm'))return login('setup',false,'יש להזין מייל תקין ושתי סיסמאות זהות באורך 12–128 תווים.',400);
    if(!guestCode(env.ATLAS_INITIAL_GUEST_CODE))return json({error:'שירות ההקמה אינו זמין כרגע.'},503);
    const salt=random(16),recovery=random(18),hash=await passwordHash(password,salt,env),now=Math.floor(Date.now()/1000);
    try{await env.DB.batch([env.DB.prepare('INSERT INTO atlas_admin (id,email,password_hash,salt,recovery_hash,created_at) VALUES (?,?,?,?,?,?)').bind('owner',email,hash,salt,await recoveryHash(recovery,env),now),env.DB.prepare('INSERT INTO atlas_guests (id,name,profession,code_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)').bind('general','אורח מקצועי','גישה כללית לצפייה',await codeHash(env.ATLAS_INITIAL_GUEST_CODE,env),now+30*86400,now)])}catch(error){if(!await owner(env))throw error;return login('login',true,'לא ניתן להשלים את ההקמה. ייתכן שהחשבון כבר הוגדר.',409)}
    await audit(env,request,{role:'admin',id:'owner',name:email},'setup','success');
    return recoveryPage(recovery,{'Set-Cookie':await issueSession(await owner(env),'admin',env)});
   }
   if(mode==='guest'){
    const code=body.get('code')||'';if(!guestCode(code)){await audit(env,request,null,'guest.login','failure','','bad_format');return login('guest',!!existing,'יש להזין קוד תקין בן 8 ספרות.',401)}
    const guest=await env.DB.prepare('SELECT * FROM atlas_guests WHERE code_hash = ?').bind(await codeHash(code,env)).first();if(!guest||!guest.active||!guest.expires_at||guest.expires_at<=Math.floor(Date.now()/1000)){await audit(env,request,guest?{role:'guest',id:guest.id,name:guest.name}:null,'guest.login','failure','',guest?'inactive_or_expired':'unknown_code');return login('guest',!!existing,'הקוד שגוי, בוטל או פג תוקפו.',401)}
    await audit(env,request,{role:'guest',id:guest.id,name:guest.name},'guest.login','success');await clearThrottle(request,env,'guest');
    return response(null,303,{Location:'/', 'Set-Cookie':await issueSession(guest,'guest',env)});
   }
   if(mode==='recover'){
    if(!existing||existing.email!==email||!equal(await recoveryHash(body.get('recovery')||'',env),existing.recovery_hash)){await audit(env,request,{role:'anonymous',id:'',name:email},'admin.recover','failure');return login('recover',!!existing,'פרטי השחזור אינם תקינים.',401)}
    if(!validPassword(password)||password!==body.get('confirm'))return login('recover',true,'יש להזין שתי סיסמאות זהות באורך 12–128 תווים.',400);
    const salt=random(16),recovery=random(18);const changed=await env.DB.prepare("UPDATE atlas_admin SET password_hash=?,salt=?,recovery_hash=?,totp_secret='',totp_pending='',totp_last=0,version=version+1 WHERE id=? AND recovery_hash=?").bind(await passwordHash(password,salt,env),salt,await recoveryHash(recovery,env),'owner',existing.recovery_hash).run();if(changed.meta.changes!==1)return login('recover',true,'קוד השחזור כבר הוחלף. יש להשתמש בקוד האחרון ששמרת.',401);await audit(env,request,{role:'admin',id:'owner',name:email},'admin.recover','success','','password_reset_and_authenticator_cleared');
    return recoveryPage(recovery,{'Set-Cookie':clearCookie()},'/?mode=login');
   }
   if(mode==='mfa'){
    if(!await pending(request,env,existing)){await audit(env,request,null,'admin.mfa','failure','','no_valid_password_step');return login('login',!!existing,'שלב האימות פג תוקף. יש להזין שוב מייל וסיסמה.',401,{'Set-Cookie':clearMfa()})}
    const code=String(body.get('totp')||'').replace(/\s/g,''),actor={role:'admin',id:'owner',name:existing.email};
    if(existing.totp_secret){
     const step=await MFA.verify(await MFA.open(existing.totp_secret,env),code,existing.totp_last);
     const used=step&&await env.DB.prepare('UPDATE atlas_admin SET totp_last=? WHERE id=? AND totp_last<?').bind(step,'owner',step).run();
     if(!step||used.meta.changes!==1){await audit(env,request,actor,'admin.mfa','failure');return mfaPage(existing,env,'הקוד שגוי או שכבר נוצל. יש להזין את הקוד הנוכחי מהאפליקציה.',401)}
    }else{
     const step=await MFA.verify(await MFA.open(existing.totp_pending,env),code,0);
     if(!step){await audit(env,request,actor,'admin.mfa_enroll','failure');return mfaPage(existing,env,'הקוד אינו תואם. ודאו שסרקתם את הקוד שבדף והזינו את 6 הספרות העדכניות.',401)}
     const enrolled=await env.DB.prepare("UPDATE atlas_admin SET totp_secret=totp_pending,totp_pending='',totp_last=?,version=version+1 WHERE id=? AND totp_secret='' AND totp_pending<>''").bind(step,'owner').run();
     if(enrolled.meta.changes!==1)return login('login',true,'לא ניתן להשלים את ההגדרה. יש להתחבר שוב.',409,{'Set-Cookie':clearMfa()});
     await audit(env,request,actor,'admin.mfa_enroll','success');
    }
    await audit(env,request,actor,'admin.login','success');await clearThrottle(request,env,'admin');
    return withCookies(response(null,303,{Location:'/'}),[await issueSession(await owner(env),'admin',env),clearMfa()]);
   }
   const computed=await passwordHash(password,existing?.salt||'no-account-padding',env);
   if(!existing||existing.email!==email||!equal(computed,existing.password_hash)){await audit(env,request,{role:'anonymous',id:'',name:email},'admin.login','failure','','wrong_email_or_password');return login('login',!!existing,'המייל או הסיסמה שגויים.',401)}
   await audit(env,request,{role:'admin',id:'owner',name:email},'admin.password_step','success','',existing.totp_secret?'':'enrollment_required');
   return withCookies(await mfaPage(existing,env,'',200,true),[await issuePending(existing,env)]);
  }
  const auth=await session(request,env);ctx.auth=auth;
  if(path==='/api/audit'){
   if(!auth)return json({error:'authentication_required'},401);if(auth.role!=='admin')return json({error:'גישה למנהל המערכת בלבד.'},403);
   if(request.method!=='GET')return json({error:'Method not allowed'},405);
   const cursor=url.searchParams.get('before')||'';if(cursor&&!/^\d{1,12}_[a-f0-9]{32}$/.test(cursor))return json({error:'סמן עמוד לא תקין.'},400);
   const [ts,id]=cursor.split('_'),q='SELECT id,at,actor_role,actor_id,actor_name,ip,action,target,outcome,detail FROM atlas_audit_log'+(cursor?' WHERE at<? OR (at=? AND id<?)':'')+' ORDER BY at DESC,id DESC LIMIT 101';
   const r=await (cursor?env.DB.prepare(q).bind(+ts,+ts,id):env.DB.prepare(q)).all(),rows=r.results.slice(0,100),last=rows.at(-1);
   return json({entries:rows,next:r.results.length>100?last.at+'_'+last.id:null});
  }
  if(path==='/api/external-sources'||path.startsWith('/api/external-sources/'))return await externalSourcesApi(request,env,auth,{json,limitedBody,fetcher:options.fetcher});
  if(path.startsWith('/api/sync/'))return await syncApi(request,env,auth,syncService,json);
  if(auth&&path==='/energy/grid-checks.json'&&request.method==='GET')return json(await syncService.grid(env));
  if(path==='/api/edu-power'||path.startsWith('/api/edu-power/'))return await eduPowerApi(request,env,auth,{json,random});
  if(path.startsWith('/api/portfolio/'))return await portfolioApi(request,env,auth,{json,random});
  if(path.startsWith('/api/projects')||path.startsWith('/api/feedback'))return await projectApi(request,env,auth,catalog,{json,limitedBody,random,reserve});
  if(path==='/api/auth/activity'){
   if(request.method!=='POST')return json({error:'Method not allowed'},405);
   if(!auth)return json({error:'authentication_required'},401);
   const now=Math.floor(Date.now()/1000);
   const refreshed=await env.DB.prepare('UPDATE atlas_sessions SET last_seen=? WHERE id=? AND last_seen>? AND expires_at>? RETURNING expires_at').bind(now,auth.sessionId,now-idleSeconds,now).first();
   return refreshed?json({ok:true,idleSeconds,expiresAt:Math.min(now+idleSeconds,refreshed.expires_at)}):json({error:'authentication_required'},401);
  }
  if(path==='/api/auth/me')return auth?json({...(auth.role==='admin'?{role:'admin',email:auth.record.email}:{role:'guest',name:auth.record.name,profession:auth.record.profession}),idleSeconds,expiresAt:auth.expiresAt}):json({error:'authentication_required'},401);
  if(path.startsWith('/api/account')){
   if(!auth)return json({error:'יש להתחבר.'},401);if(auth.role!=='admin')return json({error:'גישה למנהל המערכת בלבד.'},403);
   if(path==='/api/account'&&request.method==='GET'){const guests=await env.DB.prepare('SELECT id,name,profession,active,expires_at,created_at FROM atlas_guests ORDER BY created_at DESC').all();return json({email:auth.record.email,guests:guests.results,role:'admin',mfa:!!auth.record.totp_secret,guestMaxDays})}
   if(request.method!=='POST')return json({error:'Method not allowed'},405);
   let input;try{input=JSON.parse(await limitedBody(request))}catch{return json({error:'בקשה לא תקינה.'},400)}
   if(path==='/api/account/guests'){
    const name=String(input.name||'').trim(),profession=String(input.profession||'').trim(),expires=Number(input.expires_at||0),code=String(input.code||''),nowS=Math.floor(Date.now()/1000);if(!name||name.length>80||profession.length>80||!guestCode(code)||!Number.isInteger(expires)||expires<=nowS||expires>nowS+guestMaxDays*86400)return json({error:'יש להזין שם, קוד בן 8 ספרות ותאריך תפוגה בתוך שנה מהיום.'},400);
    try{await env.DB.prepare('INSERT INTO atlas_guests (id,name,profession,code_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)').bind(random(12),name,profession,await codeHash(code,env),expires,Math.floor(Date.now()/1000)).run()}catch(error){if(!/UNIQUE constraint failed: atlas_guests\.code_hash/i.test(String(error.cause?.message||error.message)))throw error;return json({error:'הקוד כבר בשימוש. יש לבחור קוד אחר.'},409)}return json({ok:true});
   }
   if(path==='/api/account/guest-access'){
    if(input.active===true){const g=await env.DB.prepare('SELECT expires_at FROM atlas_guests WHERE id=?').bind(String(input.id)).first();if(g&&(!g.expires_at||g.expires_at<=Math.floor(Date.now()/1000)))return json({error:'לגישה הזו אין תאריך תפוגה בתוקף. יש ליצור גישת אורח חדשה עם תאריך תפוגה.'},400)}
    if(typeof input.id!=='string'||typeof input.active!=='boolean')return json({error:'בקשה לא תקינה.'},400);await env.DB.prepare('UPDATE atlas_guests SET active=?,version=version+1 WHERE id=?').bind(input.active?1:0,input.id).run();return json({ok:true});
   }
   if(path==='/api/account/guest-code'){
    if(typeof input.id!=='string'||!guestCode(input.code))return json({error:'יש להזין קוד בן 8 ספרות.'},400);try{await env.DB.prepare('UPDATE atlas_guests SET code_hash=?,version=version+1 WHERE id=?').bind(await codeHash(input.code,env),input.id).run()}catch(error){if(!/UNIQUE constraint failed: atlas_guests\.code_hash/i.test(String(error.cause?.message||error.message)))throw error;return json({error:'הקוד כבר בשימוש.'},409)}return json({ok:true});
   }
   if(path==='/api/account/password'){
    const retry=await throttle(request,env,'password');if(retry)return json({error:'יש להמתין לפני ניסיון נוסף.'},429);
    if(!validPassword(input.password)||input.password!==input.confirm)return json({error:'יש להזין שתי סיסמאות זהות באורך 12–128 תווים.'},400);
    if(!equal(await passwordHash(String(input.current||''),auth.record.salt,env),auth.record.password_hash))return json({error:'הסיסמה הנוכחית שגויה.'},401);
    const salt=random(16);await env.DB.prepare('UPDATE atlas_admin SET password_hash=?,salt=?,version=version+1 WHERE id=?').bind(await passwordHash(input.password,salt,env),salt,'owner').run();return response(JSON.stringify({ok:true}),200,{'Content-Type':'application/json','Set-Cookie':await issueSession(await owner(env),'admin',env,1)});
   }
   return json({error:'Not found'},404);
  }
  if(path==='/'||path==='/index.html'){
   const requestedMode=url.searchParams.get('mode');
   if(!auth||['login','guest','setup','recover'].includes(requestedMode)){
    const exists=!!await owner(env);let mode=requestedMode||'guest';
    if(!['login','guest','setup','recover'].includes(mode))mode='guest';
    if(mode==='setup'&&exists)mode='login';
    if(auth)await revoke(auth,env);
    const messages={idle:'המערכת ננעלה לאחר 10 דקות ללא פעילות. יש להיכנס מחדש.',return:'המערכת ננעלה לאחר יציאה או רענון. יש להיכנס מחדש.',expired:'תוקף הכניסה הסתיים. יש להיכנס מחדש.'};
    return login(mode,exists,messages[url.searchParams.get('locked')]||'',200,{'Set-Cookie':clearCookie()});
   }
  }
  if(!auth)return json({error:'authentication_required'},401);
  if((path==='/'||path==='/index.html')&&request.method==='GET'){
   const claim=await env.DB.prepare('UPDATE atlas_sessions SET document_used=1 WHERE id=? AND document_used=0').bind(auth.sessionId).run();
   if(claim.meta.changes!==1){await revoke(auth,env);return login('guest',!!await owner(env),'המערכת ננעלה לאחר רענון או חזרה לאתר. יש להיכנס מחדש.',200,{'Set-Cookie':clearCookie()})}
  }
  if(!['GET','HEAD'].includes(request.method))return response('Method not allowed',405,{Allow:'GET, HEAD'});
  const asset=assets[path==='/'?'/index.html':path];if(!asset)return response('Not found',404);
  // Stored gzip keeps the Worker bundle small. Return decoded bytes to the
  // hosting proxy, which owns transport compression; otherwise it gzips twice.
  const body=request.method==='HEAD'?null:new Blob([Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'));
  return response(body,200,{'Content-Type':asset.type,...(asset.type.startsWith('text/html')?{'Content-Security-Policy':appCsp}:{})});
 }catch(error){console.error('Request error:',error?.message);return json({error:'שירות הכניסה אינו זמין כרגע. יש לנסות שוב מאוחר יותר.'},503)}}
}
