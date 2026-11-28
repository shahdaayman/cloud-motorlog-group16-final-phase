const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const collection=require('../Motorlog_Floci_Postman_Final_Validated.json');
const manifest=require('../infra/api-routes.json');
const text=fs.readFileSync(path.join(root,'Motorlog_Floci_Postman_Final_Validated.json'),'utf8');
const folders=Object.fromEntries(collection.item.map(folder=>[folder.name,folder]));
const requests=collection.item.flatMap(folder=>folder.item.map(item=>({folder:folder.name,...item})));
const normalize=value=>value.replace(/\?.*$/,'').replace(/\{\{[^}]+\}\}/g,'{}').replace(/\{[^}]+\}/g,'{}');

test('validated Postman collection is standalone, secret-free, and uses the deployed Floci URL format',()=>{
  const variables=Object.fromEntries(collection.variable.map(item=>[item.key,item.value]));
  assert.equal(variables.baseUrl,'http://{{apiId}}.execute-api.localhost.localstack.cloud:4566/{{stage}}');
  for(const required of ['apiId','stage','accessToken','adminToken','otherUserToken','vehicleId','foreignVehicleId','maintenanceId','fuelId','expenseId','reminderId','userId','vin','date','dateFrom','dateTo','confirmationCode','otpCode','otpSession','otpChallenge','reminderRequestKey','tamperedJwt','expiredJwt'])assert.ok(Object.hasOwn(variables,required),required);
  const references=new Set([...text.matchAll(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g)].map(match=>match[1]).filter(name=>!name.startsWith('$')));
  assert.deepEqual([...references].filter(name=>!Object.hasOwn(variables,name)),[]);
  for(const [key,value] of Object.entries(variables))if(/token|password|code|session/i.test(key))assert.ok(!value||['invalid.jwt.token','EMAIL_OTP'].includes(value),`${key} contains a value`);
});

test('every API Gateway manifest endpoint is represented exactly once outside security duplicates',()=>{
  const expected=Object.values(manifest).filter(Array.isArray).flat().map(route=>{const [method,...rest]=route.split(' ');return `${method} ${normalize(rest.join(' '))}`;});
  const functional=requests.filter(item=>!item.folder.startsWith('7. ')).map(item=>`${item.request.method} ${normalize(item.request.url.replace('{{baseUrl}}',''))}`);
  assert.equal(new Set(functional).size,expected.length);
  assert.deepEqual(expected.filter(route=>!functional.includes(route)),[]);
});

test('folders isolate destructive and real-email operations from ordinary requests',()=>{
  const expected=['1. Health and Connectivity','2. Authentication','3. Vehicle and Maintenance','4. Fuel and Expenses','5. Reminders and Analytics','6. Administration','7. Security Tests','8. Destructive Tests — Manual Execution Only'];
  assert.deepEqual(collection.item.map(folder=>folder.name),expected);
  const manual=folders[expected.at(-1)].item;
  for(const fragment of ['/api/auth/account','/test-email','/status','/role'])assert.ok(manual.some(item=>item.request.url.includes(fragment)),fragment);
  assert.ok(manual.every(item=>/MANUAL|DANGER/.test(item.name)));
});

test('all requests use exact status assertions and reminder creation retains idempotency',()=>{
  for(const item of requests){const script=(item.event||[]).filter(event=>event.listen==='test').flatMap(event=>event.script.exec||[]).join('\n');assert.match(script,/HTTP status is|expected|CORS preflight succeeds/i,item.name);assert.doesNotMatch(script,/below\s*\(\s*500\s*\)/i,item.name);}
  const create=requests.find(item=>item.request.method==='POST'&&normalize(item.request.url).endsWith('/api/vehicles/{}/reminders')&&!item.folder.startsWith('7.'));
  assert.ok(create.request.header.some(header=>header.key==='Idempotency-Key'&&header.value==='{{reminderRequestKey}}'));
  assert.match(create.event.find(event=>event.listen==='test').script.exec.join('\n'),/\[201,\s*202\]/);
});

test('security folder covers authentication, authorization, ownership, validation, and CORS',()=>{
  const names=folders['7. Security Tests'].item.map(item=>item.name).join('\n');
  for(const expected of ['Missing authentication','Invalid fabricated JWT','Tampered JWT','expired JWT','Ordinary user blocked','User B cannot read','cannot modify User A fuel','Invalid VIN','Negative fuel','ownerId','Invalid reminder status','Unsupported admin role','Missing required','CORS preflight'])assert.match(names,new RegExp(expected,'i'),expected);
});
