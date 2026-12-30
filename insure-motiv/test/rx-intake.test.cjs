'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const {createHandler}=require('../api/_lib/rx-optin.cjs');
const {qualifyRx}=require('../api/_lib/rx-qualification.cjs');
const env={SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'storage-fixture'};
const lead=()=>({medication_count:6,insurance_carrier:'Aetna',submission_id:'rx-fixture-1234',first_name:'Test',last_name:'Fixture',email:'test@example.com',phone_primary:'2025550142',state:'CO',postal_code:'80209',consent_checkbox_checked:true,trustedform_cert_url:'https://cert.trustedform.com/'+'a'.repeat(40),landing_page_url:'https://site.invalid/',source_campaign:'ssdi',source_path:'approved',page_version:'test-v1'});
function rig(options={}){const rows=new Map(),events=[],logs=[],evidence=[],background=[];let upstream=0;const fetchImpl=async(url,o)=>{const b=JSON.parse(o.body.startsWith('{')?o.body:'{}');
 if(url.includes('/buyer_delivery_response')){evidence.push(b);return new Response(null,{status:201});}
 if(url.includes('/capture_rx_optin')){events.push('capture');if(options.storageFails)throw Error('secret text must not log');let r=rows.get(b.p_submission_id);if(!r){r={id:'00000000-0000-0000-0000-000000000001',status:qualifyRx(b.p_payload).qualified?(b.p_ready?'pending_delivery':'pending_config'):'unqualified',hash:b.p_payload_hash,payload:b.p_payload};rows.set(b.p_submission_id,r);}return Response.json({id:r.id,status:r.status,conflict:r.hash!==b.p_payload_hash});}
 if(url.includes('/prepare_rx_optin_delivery')){const r=[...rows.values()][0];const yes=['pending_config','pending_delivery'].includes(r.status);if(yes)r.status=options.suppressRepeat?'repeat_suppressed':'delivering';return Response.json({claimed:yes&&!options.suppressRepeat,status:r.status,is_repeat:!!options.repeatContact,previous_sent_at:options.repeatContact?'2026-12-01T12:00:00Z':null});}
 if(url.includes('/finish_rx_optin')){if(options.receiptFails)throw Error('receipt');Object.assign([...rows.values()][0],{status:b.p_status,receipt:b.p_upstream_id});return Response.json(true);}
 assert.equal(url,'https://carelink.trackdrive.com/api/v1/leads');events.push('carelink');upstream++;assert.equal(events[0],'capture');const params=new URLSearchParams(o.body);assert.equal(params.get('caller_id'),'+12025550142');assert.equal(params.get('traffic_source_lead_id'),'00000000-0000-0000-0000-000000000001');assert.equal(params.get('lead_token'),'token-fixture');const saved=[...rows.values()][0].payload;assert.equal(params.get('medication_count'),String(saved.medication_count));assert.equal(params.get('insurance_carrier'),saved.insurance_carrier);
 if(options.timeout)throw Error('timeout');return Response.json(options.reply||{success:true,lead:{id:'carelink-fixture'}} ,{status:options.http||201});};
 const logger=Object.fromEntries(['warn','error','info'].map(k=>[k,s=>logs.push(s)]));const handler=createHandler({property:'rx-delivery',consentText:'Fixture consent'}, {env:options.noStorage?{}:{...env,...(options.ready?{CARELINK_LEAD_TOKEN:'token-fixture',CARELINK_TRAFFIC_SOURCE_ID:'source-fixture',CARELINK_DELIVERY_ENABLED:options.deliveryDisabled?'false':'true'}:{})},fetchImpl,logger,waitUntilImpl:p=>background.push(p)});
 const run=async(payload=lead(),overrides={})=>{const req={method:'POST',headers:{host:'site.invalid',origin:'https://site.invalid','user-agent':'Fixture browser','x-vercel-forwarded-for':'192.0.2.10'},body:{normalized_lead:payload},...overrides};let result;const res={setHeader(){},end(s){result={status:this.statusCode,body:JSON.parse(s)}}};await handler(req,res);await Promise.all(background);return result;};return {run,rows,events,logs,evidence,count:()=>upstream};}
test('missing Carelink config still stores consent/cert and returns pending without sending',async()=>{const r=rig();const out=await r.run();assert.equal(out.status,202);assert.equal(out.body.state,'pending_config');const saved=[...r.rows.values()][0].payload;assert.equal(saved.certificate_status,'captured_unverified');assert.equal(saved.ip,'192.0.2.10');assert.equal(saved.user_agent,'Fixture browser');assert.equal(saved.consent_text,'Fixture consent');assert.equal(r.count(),0);assert(!r.logs.join('').includes('test@example.com'));});
test('no storage credentials or failing storage never reports a saved lead or contacts Carelink',async()=>{for(const options of [{noStorage:true,ready:true},{storageFails:true,ready:true}]){const r=rig(options);const out=await r.run();assert.equal(out.status,503);assert.equal(out.body.success,false);assert.equal(r.count(),0);assert(!r.logs.join('').includes('secret text'));}});
test('same request is idempotent; concurrent deliveries send once',async()=>{const r=rig({ready:true});const a=await Promise.all([r.run(),r.run()]);assert(a.every(x=>x.body.success));assert.equal(r.rows.size,1);assert.equal(r.count(),1);assert.equal([...r.rows.values()][0].status,'delivered');});
test('changed payload under same submission id conflicts without delivery',async()=>{const r=rig();await r.run();const p=lead();p.email='other@example.com';assert.equal((await r.run(p)).status,409);assert.equal(r.rows.size,1);});
test('pending config can be claimed later; unsafe retries never resend unknown delivery',async()=>{const r=rig({ready:true,timeout:true});assert.equal((await r.run()).body.state,'delivery_unknown');await r.run();assert.equal(r.count(),1);assert.equal([...r.rows.values()][0].status,'delivery_unknown');});
test('reject and ambiguous response remain visible rather than treating HTTP 200 as delivered',async()=>{for(const [reply,state]of [[{success:false},'rejected'],[{},'delivery_unknown'],[{success:true},'delivery_unknown']]){const r=rig({ready:true,reply});assert.equal((await r.run()).body.state,state);assert.equal([...r.rows.values()][0].status,state);}});
test('failed receipt update leaves the persisted delivery claim for manual review',async()=>{const r=rig({ready:true,receiptFails:true});await r.run();assert.equal([...r.rows.values()][0].status,'delivering');await r.run();assert.equal(r.count(),1);assert(r.logs.some(x=>x.includes('rx_delivery_receipt_not_saved')));});
test('invalid consent, cert, phone and cross-origin requests do not store or send',async()=>{for(const patch of [{consent_checkbox_checked:false},{trustedform_cert_url:'https://attacker.invalid/x'},{phone_primary:'123'},{rx_verify_token:'bot'},{source_path:'fake'}]){const r=rig();assert.equal((await r.run({...lead(),...patch})).status,422);assert.equal(r.rows.size,0);}const r=rig();assert.equal((await r.run(lead(),{headers:{host:'site.invalid',origin:'https://other.invalid'}})).status,403);});
test('oversized and malformed input is rejected',async()=>{const r=rig();assert.equal((await r.run(lead(),{body:'{'})).status,400);assert.equal((await r.run(lead(),{body:'x'.repeat(17000)})).status,413);});

test('Carelink accepts 200 and 201 only with explicit success and lead ID',async()=>{for(const http of [200,201]){const r=rig({ready:true,http});assert.equal((await r.run()).body.state,'delivered');assert.equal([...r.rows.values()][0].receipt,'carelink-fixture');}const r=rig({ready:true,http:202});assert.equal((await r.run()).body.state,'delivery_unknown');});

test('configured but unconfirmed Carelink delivery remains saved pending and never sends',async()=>{const r=rig({ready:true,deliveryDisabled:true});const out=await r.run();assert.equal(out.body.state,'pending_config');assert.equal(r.count(),0);assert.equal(r.rows.size,1);});

const {EXCLUDED_CARRIERS,OTHER_CARRIERS}=require('../api/_lib/rx-qualification.cjs');

test('every excluded carrier is captured as unqualified, even with six medications',async()=>{
 for(const carrier of EXCLUDED_CARRIERS){const r=rig({ready:true});const out=await r.run({...lead(),insurance_carrier:carrier});
  assert.equal(out.status,202);assert.equal(out.body.success,true);assert.equal(out.body.state,'unqualified');assert.equal(r.count(),0);assert.equal(r.rows.size,1);
  const row=[...r.rows.values()][0];assert.equal(row.status,'unqualified');assert.equal(row.payload.insurance_carrier,carrier);assert(row.payload.qualification.reasons.includes('insurance_carrier_excluded'));
  assert(!r.logs.join('').includes(carrier));
 }
});
test('six medications qualifies for each offered non-excluded carrier, including Other',async()=>{
 for(const carrier of OTHER_CARRIERS){const r=rig({ready:true});const out=await r.run({...lead(),insurance_carrier:carrier});assert.equal(out.body.state,'delivered');assert.equal(r.count(),1);assert.equal([...r.rows.values()][0].payload.qualification.qualified,true);}
});
test('zero or five medications stores an unqualified record, not a validation error',async()=>{
 for(const count of [0,5]){const r=rig({ready:true});const out=await r.run({...lead(),medication_count:count});assert.equal(out.body.state,'unqualified');assert.equal(r.rows.size,1);assert.equal(r.count(),0);assert.equal([...r.rows.values()][0].payload.medication_count,count);}
});
test('missing or malformed qualification answers still save the valid contact and consent',async()=>{
 for(const patch of [{medication_count:undefined},{medication_count:null},{medication_count:''},{medication_count:'bad'},{medication_count:5.9},{medication_count:-1},{medication_count:true},{medication_count:[]},{insurance_carrier:''},{insurance_carrier:'unlisted carrier'}]){
  const r=rig({ready:true});const out=await r.run({...lead(),...patch});assert.equal(out.body.state,'unqualified');assert.equal(r.rows.size,1);assert.equal(r.count(),0);const row=[...r.rows.values()][0];assert.equal(row.payload.consent_text,'Fixture consent');assert.equal(row.payload.certificate_status,'captured_unverified');
 }
});
test('server normalizes numeric strings/carrier casing and ignores posted qualification flags',async()=>{
 const r=rig({ready:true});const out=await r.run({...lead(),medication_count:' 6 ',insurance_carrier:' aEtNa ',qualification:{qualified:false}});assert.equal(out.body.state,'delivered');const saved=[...r.rows.values()][0].payload;assert.equal(saved.medication_count,6);assert.equal(saved.insurance_carrier,'Aetna');assert.equal(saved.qualification.qualified,true);
 const u=rig({ready:true});assert.equal((await u.run({...lead(),medication_count:5,qualification:{qualified:true}})).body.state,'unqualified');assert.equal(u.count(),0);
});
test('unqualified records cannot be resent by duplicate submissions and answers remain in hash',async()=>{
 const r=rig({ready:true});const payload={...lead(),medication_count:5};await r.run(payload);await r.run(payload);assert.equal(r.count(),0);assert.equal(r.rows.size,1);assert.equal((await r.run({...payload,medication_count:6})).status,409);
 const s=rig();await s.run(lead());assert.equal((await s.run({...lead(),insurance_carrier:'Cigna'})).status,409);
});
test('unqualified status takes precedence over missing Carelink configuration',async()=>{
 const r=rig();assert.equal((await r.run({...lead(),insurance_carrier:'Humana'})).body.state,'unqualified');assert.equal([...r.rows.values()][0].status,'unqualified');assert.equal(r.count(),0);
});

 test('every Carelink HTTP shape retains the exact raw body without changing acceptance',async()=>{for(const http of [200,201,400,503]){const reply=http===400?{success:false,error:'fixture rejection'}:{success:true,lead:{id:'fixture-lead'}};const r=rig({ready:true,http,reply});const result=await r.run();assert.equal(r.evidence.length,1);assert.equal(r.evidence[0].http_status,http);assert.equal(r.evidence[0].response_body,JSON.stringify(reply));assert.equal(r.evidence[0].lead_ref,'00000000-0000-0000-0000-000000000001');assert.equal(result.body.state,[200,201].includes(http)?'delivered':http===400?'rejected':'delivery_unknown');assert.equal(r.count(),1);}});

test('200 success remains delivered on retry without a second buyer POST',async()=>{const r=rig({ready:true,http:200});assert.equal((await r.run()).body.state,'delivered');assert.equal((await r.run()).body.state,'delivered');assert.equal(r.count(),1);});

test('repeat contact is sent normally while suppression is off',async()=>{const r=rig({ready:true,repeatContact:true});const out=await r.run();assert.equal(out.body.state,'delivered');assert.equal(r.count(),1);assert(r.logs.some(x=>x.includes('rx_contact_send_prepared')&&x.includes('\"is_repeat\":true')));});
test('configured repeat suppression saves without contacting buyer',async()=>{const r=rig({ready:true,suppressRepeat:true,repeatContact:true});const out=await r.run();assert.equal(out.body.success,true);assert.equal(out.body.state,'repeat_suppressed');assert.equal(r.count(),0);});
