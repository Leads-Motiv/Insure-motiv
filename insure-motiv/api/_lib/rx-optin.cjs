const {acceptedCarelinkLeadId}=require('./carelink-acceptance.cjs');
const {newAttempt,readBuyerResponse,recordBuyerTransportError}=require('./buyer-response-evidence.cjs');
'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {normalizeMedicationCount,normalizeCarrier,qualifyRx}=require('./rx-qualification.cjs');
function clean(v,n=200){return typeof v==='string'?v.trim().slice(0,n):'';}
function normalize(raw,req,property,consentText){
 const b=raw?.normalized_lead||raw||{};const digits=clean(b.phone_primary,30).replace(/\D/g,'');const phone=digits.length===11&&digits[0]==='1'?digits.slice(1):digits;
 const email=clean(b.email,254).toLowerCase();const state=clean(b.state,2).toUpperCase();const zip=clean(b.postal_code,10);
 const cert=clean(b.trustedform_cert_url||b.cert,500);const submission=clean(b.submission_id,100);
 const errors=[];
 if(!/^[A-Za-z0-9_-]{8,100}$/.test(submission))errors.push('submission_id');
 if(!clean(b.first_name,80)||!clean(b.last_name,80))errors.push('name');
 if(!/^[2-9]\d{2}[2-9]\d{6}$/.test(phone))errors.push('phone');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))errors.push('email');
 if(!'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ').includes(state))errors.push('state');
 if(!/^\d{5}$/.test(zip))errors.push('postal_code');
 if(b.consent_checkbox_checked!==true)errors.push('consent');
 if(!/^https:\/\/cert\.trustedform\.com\/[a-f0-9]{40}(?:\?.*)?$/i.test(cert))errors.push('trustedform_cert_url');
 if(clean(b.rx_verify_token,100))errors.push('honeypot');
 let landing;try{landing=new URL(b.landing_page_url);if(!['https:','http:'].includes(landing.protocol))throw Error();}catch{errors.push('landing_page_url');}
 if(errors.length){const e=new Error('Please review the highlighted fields.');e.status=422;e.fields=errors;throw e;}
 const headers=req.headers||{};const host=clean(headers['x-forwarded-host']||headers.host,200).split(',')[0];
 if(landing.host!==host){const e=new Error('Invalid landing page.');e.status=422;throw e;}
 const campaign=property==='rx-delivery'?clean(b.source_campaign,20):(property==='insure-motiv'?'fe':'ssdi');
 const path=clean(b.source_path,20);if(campaign&&!['fe','ssdi'].includes(campaign)||path&&!['approved','declined'].includes(path)){const e=new Error('Invalid attribution.');e.status=422;throw e;}
 const payload={first_name:clean(b.first_name,80),last_name:clean(b.last_name,80),email,phone_primary:phone,state,postal_code:zip,landing_page_url:landing.href,source_campaign:campaign,source_path:path,
  source_tag:clean(b.utm_id||b.utm_campaign||b.utm_source,180),utm_source:clean(b.utm_source,180),utm_medium:clean(b.utm_medium,180),utm_campaign:clean(b.utm_campaign,180),utm_content:clean(b.utm_content,180),utm_term:clean(b.utm_term,180),gclid:clean(b.gclid,180),
  trustedform_cert_url:cert,certificate_status:'captured_unverified',consent_checkbox_checked:true,consent_text:consentText,consent_version:clean(b.page_version,60),ip:clean(headers['x-vercel-forwarded-for']||headers['x-forwarded-for']||req.socket?.remoteAddress,100).split(',')[0].trim(),user_agent:clean(headers['user-agent'],1000),
  medication_count:normalizeMedicationCount(b.medication_count),insurance_carrier:normalizeCarrier(b.insurance_carrier)};
 payload.qualification=qualifyRx(payload);
 return {property,submission_id:submission,payload,payload_hash:createHash('sha256').update(JSON.stringify(payload)).digest('hex')};
}
function createHandler({property,consentText},{env=process.env,fetchImpl=fetch,logger=console,waitUntilImpl}={}){
 return async(req,res)=>{
  const send=(status,body)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(body));};
  if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405,{success:false,code:'method_not_allowed'});}
  const h=req.headers||{};const host=String(h['x-forwarded-host']||h.host||'').split(',')[0];
  if(h.origin){try{if(new URL(h.origin).host!==host)throw Error();}catch{return send(403,{success:false,code:'origin_not_allowed'});}}
  let row;
  const rpc=async(name,body)=>{const r=await fetchImpl(env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('storage');return r.json();};
  try{
   if(Number(h['content-length']||0)>16384)return send(413,{success:false,code:'payload_too_large'});
   let b=req.body;if(typeof b==='string'){if(Buffer.byteLength(b)>16384)return send(413,{success:false,code:'payload_too_large'});try{b=JSON.parse(b)}catch{return send(400,{success:false,code:'invalid_json'});}}
   if(!b||typeof b!=='object'||Array.isArray(b))return send(400,{success:false,code:'invalid_json'});
   if(Buffer.byteLength(JSON.stringify(b))>16384)return send(413,{success:false,code:'payload_too_large'});
   const lead=normalize(b,req,property,consentText);
   if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return send(503,{success:false,code:'intake_storage_unconfigured',message:'We could not save your request. Please try again later.'});
   const ready=env.CARELINK_DELIVERY_ENABLED==='true'&&!!(env.CARELINK_LEAD_TOKEN&&env.CARELINK_TRAFFIC_SOURCE_ID);
   row=await rpc('capture_rx_optin',{p_property:lead.property,p_submission_id:lead.submission_id,p_payload_hash:lead.payload_hash,p_payload:lead.payload,p_ready:ready});
   if(row.conflict)return send(409,{success:false,code:'submission_conflict',message:'Please refresh before submitting a different request.'});
   // Persist first. The database applies the same policy and independently guards claims.
   if(row.status==='unqualified'||!lead.payload.qualification.qualified){logger.info(JSON.stringify({event:'rx_saved_unqualified',id:row.id,property}));return send(202,{success:true,lead_id:row.id,state:'unqualified'});}
   if(!ready){logger.warn(JSON.stringify({event:'rx_saved_pending_config',id:row.id,property}));return send(202,{success:true,lead_id:row.id,state:row.status});}
   const lease=randomUUID();const prepared=await rpc('prepare_rx_optin_delivery',{p_id:row.id,p_lease:lease});
   if(!prepared.claimed)return send(202,{success:true,lead_id:row.id,state:prepared.status||row.status});
   logger.info(JSON.stringify({event:'rx_contact_send_prepared',id:row.id,property,is_repeat:prepared.is_repeat===true,previous_sent_at:prepared.previous_sent_at||null}));
   const f=lead.payload;const data={lead_token:env.CARELINK_LEAD_TOKEN,traffic_source_id:env.CARELINK_TRAFFIC_SOURCE_ID,caller_id:'+1'+f.phone_primary,first_name:f.first_name,last_name:f.last_name,email:f.email,state:f.state,zip:f.postal_code,
    traffic_source_lead_id:row.id,source_url:f.landing_page_url,useragent:f.user_agent,ip_address:f.ip,tcpa_opt_in:'true',gclid:f.gclid,trusted_form_cert_url:f.trustedform_cert_url,tcpa_optin_consent_language:f.consent_text,s1:f.source_campaign,s2:f.source_path,s3:f.source_tag,
    medication_count:f.medication_count,insurance_carrier:f.insurance_carrier};
   const evidence=newAttempt({application:property,provider:'carelink',operation:'post',leadRef:row.id});
   const evidenceOptions={env,fetchImpl,logger,waitUntilImpl};
   let outcome={status:'delivery_unknown',code:'network_or_timeout',upstream_id:null};
   try{const r=await fetchImpl('https://carelink.trackdrive.com/api/v1/leads',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams(data).toString(),redirect:'error',signal:AbortSignal.timeout(8000)});const responseText=await readBuyerResponse(r,evidence,evidenceOptions);let result;try{result=JSON.parse(responseText)}catch{}
    const acceptedId=acceptedCarelinkLeadId(r.status,result);
    if(acceptedId)outcome={status:'delivered',code:null,upstream_id:acceptedId};
    else if(result?.success===false&&r.status<500)outcome={status:'rejected',code:'carelink_rejected',upstream_id:null};
    else outcome.code='carelink_http_'+r.status;
   }catch(error){await recordBuyerTransportError(evidence,error,evidenceOptions);}
   try{await rpc('finish_rx_optin',{p_id:row.id,p_lease:lease,p_status:outcome.status,p_code:outcome.code,p_upstream_id:outcome.upstream_id});}catch{logger.error(JSON.stringify({event:'rx_delivery_receipt_not_saved',id:row.id,property}));outcome.status='delivery_unknown';outcome.code='receipt_not_saved';}
   logger.info(JSON.stringify({event:'rx_delivery_result',id:row.id,property,status:outcome.status,code:outcome.code}));
   return send(outcome.status==='delivered'?200:202,{success:true,lead_id:row.id,state:outcome.status});
  }catch(e){if(e.status)return send(e.status,{success:false,code:'validation_failed',fields:e.fields||[],message:e.message});logger.error(JSON.stringify({event:'rx_intake_storage_failed',property,id:row?.id||null}));return send(503,{success:false,code:'intake_storage_unavailable',message:'We could not confirm your request was saved. Please try again.'});}
 };
}
module.exports={createHandler,normalize};
