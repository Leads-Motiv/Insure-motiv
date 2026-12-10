'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const {CARRIER_NAMES}=require('../api/_lib/rx-qualification.cjs');const root=path.join(__dirname,'..');
const pages=fs.existsSync(path.join(root,'rx-approved.html'))?['rx-approved.html','rx-declined.html']:fs.existsSync(path.join(root,'rx/approved/index.html'))?['rx/approved/index.html','rx/declined/index.html']:['index.html'];
const expected=CARRIER_NAMES.filter(n=>n!=='Other').sort((a,b)=>a.localeCompare(b,'en'));expected.push('Other');
for(const file of pages)test(file+': qualification questions match the server policy and preserve capture',()=>{
 const html=fs.readFileSync(path.join(root,file),'utf8');
 assert.match(html,/How many different prescription medications do you take\?/);
 assert.match(html,/<input type="number" id="rx-medication-count" name="medication_count" min="0" step="1"/);
 const select=html.match(/<select[^>]*id="rx-insurance-carrier"[^>]*>([\s\S]*?)<\/select>/)[1];
 const values=[...select.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]);assert.deepEqual(values,expected);assert.equal(values.length,19);assert.doesNotMatch(select,/optgroup|data-qualified|data-excluded/i);
 assert.match(html,/new FormData\(\$\("rx-form"\)\)/);assert.match(html,/RX-V0\.2\.0/);
 assert.doesNotMatch(html,/at least eight different prescription medications/i);assert.match(html,/at least six different prescription medications/i);
 assert.match(html,/Your request has been saved for review\. This does not confirm enrollment/);
 assert.doesNotMatch(html,/A specialist reviews your details and calls you to check a few things/);
});
