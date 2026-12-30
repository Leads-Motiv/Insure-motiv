'use strict';
// Carelink creates a record with 201 and updates/reuses an existing one with 200.
// Neither status alone is proof of success. Do not coerce strings to Booleans.
function acceptedCarelinkLeadId(httpStatus,body){
 if(![200,201].includes(httpStatus)||body?.success!==true)return null;
 const id=body?.lead?.id;
 if(typeof id==='string')return id.trim()||null;
 if(typeof id==='number'&&Number.isSafeInteger(id)&&id>0)return String(id);
 return null;
}
module.exports={acceptedCarelinkLeadId};
