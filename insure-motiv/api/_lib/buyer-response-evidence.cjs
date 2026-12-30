'use strict';
const {randomUUID}=require('node:crypto');
const responsesSeen=new WeakSet();
// Raw responses are private evidence, never browser responses or runtime log text.
function newAttempt({application,provider,operation,leadRef,isTest=false}){
 return {attempt_id:randomUUID(),application,provider,operation,lead_ref:String(leadRef||''),is_test:isTest===true,request_started_at:new Date().toISOString()};
}
function safeWarn(logger,record,code){try{logger.warn(JSON.stringify({event:'buyer_response_capture_failed',attempt_id:record.attempt_id,application:record.application,provider:record.provider,code}));}catch{}}
async function persist(record,{env=process.env,fetchImpl=globalThis.fetch,logger=console}={}){
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY){safeWarn(logger,record,'storage_unconfigured');return false;}
 try{const r=await fetchImpl(env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/buyer_delivery_response?on_conflict=attempt_id',{method:'POST',headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(record),signal:AbortSignal.timeout(2500)});if(!r.ok){safeWarn(logger,record,'storage_http_'+r.status);return false;}return true;}catch{safeWarn(logger,record,'storage_unavailable');return false;}
}
async function schedule(record,options={}){
 const task=options.persistImpl ? Promise.resolve().then(()=>options.persistImpl(record)).catch(()=>safeWarn(options.logger||console,record,'storage_unavailable')) : persist(record,options);let waitUntil=options.waitUntilImpl;
 if(options.waitUntilImpl===null){await task;return;}
 if(!waitUntil){try{waitUntil=require('@vercel/functions').waitUntil;}catch{}}
 if(waitUntil){try{waitUntil(task);return;}catch{}}
 // Standalone runtimes still finish the bounded evidence write before ending.
 await task;
}
async function readBuyerResponse(response,attempt,options={}){
 responsesSeen.add(attempt);
 let text;try{text=await response.text();}catch(error){await schedule({...attempt,response_received_at:new Date().toISOString(),http_status:response.status,response_body:null,response_content_type:response.headers?.get?.('content-type')||null,response_body_error:'response_body_read_failed',transport_error:null},options);throw error;}
 await schedule({...attempt,response_received_at:new Date().toISOString(),http_status:response.status,response_body:text,response_content_type:response.headers?.get?.('content-type')||null,response_body_error:null,transport_error:null},options);
 return text;
}
async function recordBuyerTransportError(attempt,error,options={}){
 if(responsesSeen.has(attempt))return;
 await schedule({...attempt,response_received_at:new Date().toISOString(),http_status:null,response_body:null,response_content_type:null,response_body_error:null,transport_error:['AbortError','TimeoutError'].includes(error?.name)?'timeout_or_abort':'network_or_transport_failure'},options);
}
module.exports={newAttempt,readBuyerResponse,recordBuyerTransportError,persist};
