const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const manifest=require('../infra/api-routes.json');
const deployment=require('../dist/floci-deployment.json');
const schema='https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

const bearer=variable=>({type:'bearer',bearer:[{key:'token',value:`{{${variable}}}`,type:'string'}]});
const noauth={type:'noauth'};
const jsonHeader={key:'Content-Type',value:'application/json',type:'text'};
const jsonBody=value=>({mode:'raw',raw:JSON.stringify(value,null,2),options:{raw:{language:'json'}}});
const testEvent=lines=>({listen:'test',script:{type:'text/javascript',exec:lines}});
const preEvent=lines=>({listen:'prerequest',script:{type:'text/javascript',exec:lines}});
function tests(statuses,{checks=[],capture}={}){
  const expected=statuses.join(', '),lines=[`pm.test("HTTP status is ${expected}", () => pm.expect([${expected}]).to.include(pm.response.code));`];
  if(!statuses.every(code=>code===204)){
    lines.push('pm.test("Response Content-Type is JSON", () => pm.expect(pm.response.headers.get("Content-Type")||"").to.include("application/json"));');
    lines.push('const json=pm.response.json();');
    lines.push(...checks);
    if(capture)lines.push(`if(json.${capture.field}) pm.collectionVariables.set("${capture.variable}",json.${capture.field});`);
  }
  return [testEvent(lines)];
}
function request(name,method,url,{token='accessToken',body,headers=[],statuses=[200],checks=[],capture,description='',pre}={}){
  const auth=token===null?noauth:bearer(token),request={method,header:[...(body? [jsonHeader]:[]),...headers],url:`{{baseUrl}}${url}`,auth,description};
  if(body!==undefined)request.body=jsonBody(body);
  const item={name,request,event:tests(statuses,{checks,capture})};
  if(pre)item.event.unshift(preEvent(pre));
  return item;
}
const folder=(name,description,item)=>({name,description,item});
const warn=text=>`WARNING: ${text} Run manually against disposable local Floci data only.`;

const health=[
  request('GET /api/health','GET','/api/health',{token:null,checks:['pm.test("Vehicles Lambda health is OK",()=>{pm.expect(json.status).to.eql("ok");pm.expect(json.service).to.eql("vehicles");pm.expect(json.runtime).to.eql("lambda");});']})
];
const authentication=[
  request('POST /api/auth/register — sends confirmation email','POST','/api/auth/register',{token:null,body:{email:'{{email}}',password:'{{password}}'},statuses:[201],checks:['pm.test("Confirmation is required",()=>pm.expect(json.nextStep).to.eql("CONFIRM_SIGNUP"));'],description:warn('Creates or resumes a Cognito registration and sends a confirmation email.')}),
  request('POST /api/auth/confirm','POST','/api/auth/confirm',{token:null,body:{email:'{{email}}',code:'{{confirmationCode}}'},checks:['pm.test("Confirmation message returned",()=>pm.expect(json.message).to.be.a("string"));']}),
  request('POST /api/auth/resend-confirmation — sends email','POST','/api/auth/resend-confirmation',{token:null,body:{email:'{{email}}'},checks:['pm.test("Generic resend response returned",()=>pm.expect(json.message).to.be.a("string"));'],description:warn('Sends a new Cognito confirmation code when the account is eligible.')}),
  request('POST /api/auth/login','POST','/api/auth/login',{token:null,body:{email:'{{email}}',password:'{{password}}'},checks:['pm.test("Login returns MFA challenge or access token",()=>pm.expect(json.mfaRequired).to.be.a("boolean"));','if(json.session)pm.collectionVariables.set("otpSession",json.session);','if(json.challenge)pm.collectionVariables.set("otpChallenge",json.challenge);','if(json.accessToken)pm.collectionVariables.set("accessToken",json.accessToken);']}),
  request('POST /api/auth/verify-otp','POST','/api/auth/verify-otp',{token:null,body:{email:'{{email}}',code:'{{otpCode}}',session:'{{otpSession}}',challenge:'{{otpChallenge}}'},checks:['pm.test("OTP was verified",()=>{pm.expect(json.mfaVerified).to.eql(true);pm.expect(json.accessToken).to.be.a("string");});','pm.collectionVariables.set("accessToken",json.accessToken);','if(json.idToken)pm.collectionVariables.set("idToken",json.idToken);']}),
  request('POST /api/auth/forgot-password — sends email','POST','/api/auth/forgot-password',{token:null,body:{email:'{{email}}'},checks:['pm.test("Reset response is generic",()=>pm.expect(json.message).to.be.a("string"));'],description:warn('Requests a Cognito password-reset email.')}),
  request('POST /api/auth/reset-password','POST','/api/auth/reset-password',{token:null,body:{email:'{{email}}',code:'{{resetCode}}',password:'{{newPassword}}'},checks:['pm.test("Password update acknowledged",()=>pm.expect(json.message).to.eql("Password updated"));'],description:warn('Changes the disposable test account password.')}),
  request('GET /api/auth/session','GET','/api/auth/session',{checks:['pm.test("Server validated the access token",()=>{pm.expect(json.authenticated).to.eql(true);pm.expect(json.email).to.be.a("string");pm.expect(json.isAdmin).to.be.a("boolean");pm.expect(json.groups).to.be.an("array");pm.expect(json.expiresAt).to.be.a("number");});']})
];
const vehicleMaintenance=[
  request('GET /api/vehicles','GET','/api/vehicles?limit=40&search=',{checks:['pm.test("Vehicle list shape",()=>pm.expect(json.items).to.be.an("array"));']}),
  request('POST /api/vehicles','POST','/api/vehicles',{body:{nickname:'Postman Corolla',make:'Toyota',model:'Corolla',year:2020,vin:'{{vin}}',mileageKm:50000},statuses:[201],checks:['pm.test("Vehicle shape",()=>{pm.expect(json.id).to.be.a("string");pm.expect(json.ownerId).to.be.a("string");pm.expect(json.mileageKm).to.be.a("number");});'],capture:{field:'id',variable:'vehicleId'}}),
  request('POST /api/vehicles/decode-vin','POST','/api/vehicles/decode-vin',{body:{vin:'{{vin}}'},checks:['pm.test("VIN response contains decoded vehicle fields",()=>{pm.expect(json.vin).to.eql(pm.collectionVariables.get("vin"));pm.expect(json.make).to.be.a("string");pm.expect(json.model).to.be.a("string");});']}),
  request('GET /api/vehicles/{id}','GET','/api/vehicles/{{vehicleId}}',{checks:['pm.test("Requested vehicle returned",()=>pm.expect(json.id).to.eql(pm.collectionVariables.get("vehicleId")));']}),
  request('PATCH /api/vehicles/{id}','PATCH','/api/vehicles/{{vehicleId}}',{body:{nickname:'Postman Corolla Updated',mileageKm:50100},checks:['pm.test("Vehicle update returned",()=>pm.expect(json.id).to.eql(pm.collectionVariables.get("vehicleId")));']}),
  request('GET /api/vehicles/{vehicleId}/maintenance','GET','/api/vehicles/{{vehicleId}}/maintenance?limit=40&from={{dateFrom}}&to={{dateTo}}',{checks:['pm.test("Maintenance page shape",()=>{pm.expect(json.items).to.be.an("array");pm.expect(json).to.have.property("nextPage");});']}),
  request('POST /api/vehicles/{vehicleId}/maintenance','POST','/api/vehicles/{{vehicleId}}/maintenance',{body:{type:'Oil Change',date:'{{date}}',mileageKm:50100,cost:850,notes:'Postman validation record'},statuses:[201],checks:['pm.test("Maintenance record shape",()=>{pm.expect(json.id).to.be.a("string");pm.expect(json.vehicleId).to.eql(pm.collectionVariables.get("vehicleId"));});'],capture:{field:'id',variable:'maintenanceId'}}),
  request('PATCH /api/maintenance/{id}','PATCH','/api/maintenance/{{maintenanceId}}',{body:{cost:900,notes:'Updated by Postman'},checks:['pm.test("Maintenance update returned",()=>pm.expect(json.id).to.eql(pm.collectionVariables.get("maintenanceId")));']})
];
const fuelExpenses=[
  request('GET /api/vehicles/{vehicleId}/fuel','GET','/api/vehicles/{{vehicleId}}/fuel?limit=40&from={{dateFrom}}&to={{dateTo}}',{checks:['pm.test("Fuel page shape",()=>{pm.expect(json.items).to.be.an("array");pm.expect(json).to.have.property("nextPage");});']}),
  request('POST /api/vehicles/{vehicleId}/fuel','POST','/api/vehicles/{{vehicleId}}/fuel',{body:{date:'{{date}}',litres:30,totalCost:1000,odometerKm:50200,fullTank:true,station:'Postman station',notes:'Postman validation record'},statuses:[201],checks:['pm.test("Fuel record shape",()=>{pm.expect(json.id).to.be.a("string");pm.expect(json.litres).to.be.a("number");});'],capture:{field:'id',variable:'fuelId'}}),
  request('PATCH /api/fuel/{id}','PATCH','/api/fuel/{{fuelId}}',{body:{notes:'Updated fuel record'},checks:['pm.test("Fuel update returned",()=>pm.expect(json.id).to.eql(pm.collectionVariables.get("fuelId")));']}),
  request('GET /api/vehicles/{vehicleId}/expenses','GET','/api/vehicles/{{vehicleId}}/expenses?limit=40&category=Parking',{checks:['pm.test("Expense page shape",()=>{pm.expect(json.items).to.be.an("array");pm.expect(json).to.have.property("nextPage");});']}),
  request('POST /api/vehicles/{vehicleId}/expenses','POST','/api/vehicles/{{vehicleId}}/expenses',{body:{date:'{{date}}',amount:120,category:'Parking',notes:'Postman validation record'},statuses:[201],checks:['pm.test("Expense record shape",()=>{pm.expect(json.id).to.be.a("string");pm.expect(json.amount).to.be.a("number");});'],capture:{field:'id',variable:'expenseId'}}),
  request('PATCH /api/expenses/{id}','PATCH','/api/expenses/{{expenseId}}',{body:{amount:130},checks:['pm.test("Expense update returned",()=>pm.expect(json.id).to.eql(pm.collectionVariables.get("expenseId")));']}),
  request('GET /api/vehicles/{vehicleId}/fuel-economy','GET','/api/vehicles/{{vehicleId}}/fuel-economy',{checks:['pm.test("Fuel economy result is structured",()=>pm.expect(json).to.be.an("object"));']}),
  request('GET /api/vehicles/{vehicleId}/costs','GET','/api/vehicles/{{vehicleId}}/costs?from={{dateFrom}}&to={{dateTo}}',{checks:['pm.test("Cost totals are numeric",()=>{pm.expect(json.grandTotal).to.be.a("number");pm.expect(json.fuelTotal).to.be.a("number");});']})
];
const remindersAnalytics=[
  request('GET /api/reminders','GET','/api/reminders?status=all&limit=40',{checks:['pm.test("Reminder list shape",()=>pm.expect(json.items).to.be.an("array"));']}),
  request('PATCH /api/reminders/{id}','PATCH','/api/reminders/{{reminderId}}',{body:{title:'Updated Postman reminder',notes:'Updated without completing'},checks:['pm.test("Reminder update returned",()=>pm.expect(json.id).to.eql(pm.collectionVariables.get("reminderId")));']}),
  request('GET /api/reminders/{id}/test-email-status','GET','/api/reminders/{{reminderId}}/test-email-status',{checks:['pm.test("Manual email status is explicitly bounded",()=>{pm.expect(json.status).to.be.a("string");pm.expect(json.relayStatus).to.eql("NOT_VERIFIABLE");});']}),
  request('GET /api/analytics/summary','GET','/api/analytics/summary',{checks:['pm.test("Summary shape",()=>{pm.expect(json.vehicles).to.be.a("number");pm.expect(json.totalCost).to.be.a("number");pm.expect(json.reminders).to.be.an("object");});']}),
  request('GET /api/analytics/monthly','GET','/api/analytics/monthly?months=6',{checks:['pm.test("Monthly analytics shape",()=>pm.expect(json.items).to.be.an("array"));']}),
  request('GET /api/analytics/maintenance','GET','/api/analytics/maintenance',{checks:['pm.test("Maintenance analytics shape",()=>{pm.expect(json.totalRecords).to.be.a("number");pm.expect(json.byType).to.be.an("object");});']})
];
const administration=[
  request('GET /api/admin/overview','GET','/api/admin/overview',{token:'adminToken',checks:['pm.test("Overview shape",()=>{pm.expect(json.stats).to.be.an("object");pm.expect(json.recentActions).to.be.an("array");});']}),
  request('GET /api/admin/users','GET','/api/admin/users?limit=40&status=all&search=',{token:'adminToken',checks:['pm.test("Admin user page shape",()=>{pm.expect(json.items).to.be.an("array");pm.expect(json).to.have.property("nextPage");});']}),
  request('GET /api/admin/users/{id}','GET','/api/admin/users/{{userId}}',{token:'adminToken',checks:['pm.test("Requested user returned",()=>pm.expect(json.id).to.eql(pm.collectionVariables.get("userId")));']}),
  request('GET /api/admin/activity','GET','/api/admin/activity?limit=40&from={{dateFrom}}&to={{dateTo}}',{token:'adminToken',checks:['pm.test("Activity shape",()=>pm.expect(json.items).to.be.an("array"));']}),
  request('GET /api/admin/audit','GET','/api/admin/audit?limit=40&from={{dateFrom}}&to={{dateTo}}',{token:'adminToken',checks:['pm.test("Audit page shape",()=>{pm.expect(json.items).to.be.an("array");pm.expect(json).to.have.property("nextPage");});']}),
  request('GET /api/admin/notifications','GET','/api/admin/notifications',{token:'adminToken',checks:['pm.test("Notification metrics shape",()=>{pm.expect(json.open).to.be.a("number");pm.expect(json.note).to.be.a("string");});']}),
  request('GET /api/admin/health','GET','/api/admin/health',{token:'adminToken',checks:['pm.test("Admin health shape",()=>{pm.expect(json.checkedAt).to.be.a("string");pm.expect(json.services).to.be.an("array");});']}),
  request('GET /api/admin/security','GET','/api/admin/security',{token:'adminToken',checks:['pm.test("Admin authorization confirmed",()=>{pm.expect(json.role).to.eql("Admin");pm.expect(json.authenticated).to.eql(true);});']})
];
const negative=(name,method,url,status,opts={})=>request(name,method,url,{...opts,statuses:[status],description:opts.description||'Controlled negative test. Populate only disposable test variables.'});
const security=[
  negative('SEC-01 Missing authentication token → 401','GET','/api/vehicles',401,{token:null}),
  negative('SEC-02 Invalid fabricated JWT → 401','GET','/api/vehicles',401,{token:'invalidJwt'}),
  negative('SEC-03 Tampered JWT signature → 401','GET','/api/vehicles',401,{token:'tamperedJwt',pre:['const token=pm.collectionVariables.get("accessToken")||"";','const parts=token.split(".");','if(parts.length===3&&parts[2]){const i=Math.floor(parts[2].length/2);parts[2]=parts[2].slice(0,i)+(parts[2][i]==="A"?"B":"A")+parts[2].slice(i+1);pm.collectionVariables.set("tamperedJwt",parts.join("."));}']}),
  negative('SEC-04 Controlled expired JWT → 401','GET','/api/vehicles',401,{token:'expiredJwt',description:'Requires a controlled expired access token in expiredJwt. Never use a production token.'}),
  negative('SEC-05 ID token is not an access token → 401','GET','/api/vehicles',401,{token:'idToken'}),
  negative('SEC-06 Ordinary user blocked from admin → 403','GET','/api/admin/overview',403),
  negative('SEC-07 User B cannot read User A vehicle → 404','GET','/api/vehicles/{{vehicleId}}',404,{token:'otherUserToken'}),
  negative('SEC-08 User A cannot read User B vehicle → 404','GET','/api/vehicles/{{foreignVehicleId}}',404),
  negative('SEC-09 User B cannot modify User A fuel → 404','PATCH','/api/fuel/{{fuelId}}',404,{token:'otherUserToken',body:{notes:'unauthorized edit'}}),
  negative('SEC-10 Invalid VIN → 400','POST','/api/vehicles/decode-vin',400,{body:{vin:'123'}}),
  negative('SEC-11 Negative fuel quantity → 400','POST','/api/vehicles/{{vehicleId}}/fuel',400,{body:{date:'{{date}}',litres:-1,totalCost:100,odometerKm:50200,fullTank:true}}),
  negative('SEC-12 Client-supplied ownerId is rejected → 400','POST','/api/vehicles',400,{body:{nickname:'Injected',make:'Toyota',model:'Corolla',year:2020,mileageKm:1000,ownerId:'other-user'}}),
  negative('SEC-13 Invalid reminder status → 400','PATCH','/api/reminders/{{reminderId}}',400,{body:{status:'Hacked'}}),
  negative('SEC-14 Unsupported admin role → 400','PATCH','/api/admin/users/{{userId}}/role',400,{token:'adminToken',body:{role:'SuperAdmin'}}),
  negative('SEC-15 Missing required vehicle fields → 400','POST','/api/vehicles',400,{body:{}}),
  negative('SEC-16 Missing Idempotency-Key → 400','POST','/api/vehicles/{{vehicleId}}/reminders',400,{body:{title:'Missing key',dueDate:'{{reminderDueDate}}'}}),
  negative('SEC-17 Missing token on session validation → 401','GET','/api/auth/session',401,{token:null}),
  negative('SEC-18 Missing token on manual email → 401','POST','/api/reminders/{{reminderId}}/test-email',401,{token:null,body:{}}),
  request('SEC-19 Exact-origin CORS preflight permits Idempotency-Key','OPTIONS','/api/vehicles/{{vehicleId}}/reminders',{token:null,headers:[{key:'Origin',value:'{{frontendOrigin}}',type:'text'},{key:'Access-Control-Request-Method',value:'POST',type:'text'},{key:'Access-Control-Request-Headers',value:'authorization,content-type,idempotency-key',type:'text'}],statuses:[204],checks:['pm.test("Exact origin returned",()=>pm.expect(pm.response.headers.get("Access-Control-Allow-Origin")).to.eql(pm.collectionVariables.get("frontendOrigin")));','pm.test("POST and required headers allowed",()=>{const methods=(pm.response.headers.get("Access-Control-Allow-Methods")||"").toUpperCase();const headers=(pm.response.headers.get("Access-Control-Allow-Headers")||"").toLowerCase();pm.expect(methods).to.include("POST");["authorization","content-type","idempotency-key"].forEach(value=>pm.expect(headers).to.include(value));});']}),
  negative('SEC-20 Invalid reminder list status → 400','GET','/api/reminders?status=invalid',400),
  negative('SEC-21 Invalid pagination token → 400','GET','/api/vehicles/{{vehicleId}}/maintenance?page=not-base64-json',400),
  negative('SEC-22 Unknown expense field → 400','POST','/api/vehicles/{{vehicleId}}/expenses',400,{body:{date:'{{date}}',amount:10,category:'Parking',ownerId:'injected'}})
];
const destructive=[
  request('MANUAL — POST /api/auth/logout','POST','/api/auth/logout',{statuses:[204],description:warn('Invalidates the current Cognito access session.')}),
  request('DANGER — DELETE /api/auth/account','DELETE','/api/auth/account',{body:{confirmation:'DELETE'},checks:['pm.test("Account deletion acknowledged",()=>pm.expect(json.message).to.be.a("string"));'],description:warn('Permanently deletes the signed-in Cognito account and all owned records. Requires recent authentication.')}),
  request('MANUAL — DELETE /api/maintenance/{id}','DELETE','/api/maintenance/{{maintenanceId}}',{statuses:[204],description:warn('Deletes the selected maintenance record.')}),
  request('MANUAL — DELETE /api/fuel/{id}','DELETE','/api/fuel/{{fuelId}}',{statuses:[204],description:warn('Deletes the selected fuel record.')}),
  request('MANUAL — DELETE /api/expenses/{id}','DELETE','/api/expenses/{{expenseId}}',{statuses:[204],description:warn('Deletes the selected expense record.')}),
  request('MANUAL — POST /api/vehicles/{vehicleId}/reminders — sends confirmation email','POST','/api/vehicles/{{vehicleId}}/reminders',{body:{title:'Postman due reminder',dueDate:'{{reminderDueDate}}',dueMileageKm:55000,notes:'Manual Postman validation'},headers:[{key:'Idempotency-Key',value:'{{reminderRequestKey}}',type:'text'}],statuses:[201,202],checks:['pm.test("Reminder response shape",()=>{pm.expect(json.id).to.be.a("string");pm.expect(json.confirmationQueued).to.be.a("boolean");pm.expect(json.confirmationEmailStatus).to.be.a("string");});'],capture:{field:'id',variable:'reminderId'},description:warn('Creates a reminder and queues a real confirmation email to the verified owner. Reusing reminderRequestKey safely retries the same creation.')}),
  request('MANUAL — POST /api/reminders/{id}/test-email — sends real email','POST','/api/reminders/{{reminderId}}/test-email',{body:{},statuses:[202],checks:['pm.test("Manual email was queued",()=>{pm.expect(json.status).to.eql("QUEUED");pm.expect(json.relayStatus).to.eql("NOT_VERIFIABLE");});'],description:warn('Queues a real email for an open reminder that is currently due; subject to a 15-minute cooldown.')}),
  request('MANUAL — DELETE /api/reminders/{id}','DELETE','/api/reminders/{{reminderId}}',{statuses:[204],description:warn('Deletes the selected reminder.')}),
  request('DANGER — PATCH /api/admin/users/{id}/status','PATCH','/api/admin/users/{{userId}}/status',{token:'adminToken',body:{status:'Disabled'},checks:['pm.test("User status changed",()=>pm.expect(json.status).to.eql("Disabled"));'],description:warn('Disables a Cognito user and changes application access.')}),
  request('DANGER — PATCH /api/admin/users/{id}/role','PATCH','/api/admin/users/{{userId}}/role',{token:'adminToken',body:{role:'User'},checks:['pm.test("User role changed",()=>pm.expect(json.role).to.eql("User"));'],description:warn('Changes Cognito Admin group membership.')}),
  request('DANGER — DELETE /api/admin/users/{id}','DELETE','/api/admin/users/{{userId}}',{token:'adminToken',body:{confirmation:'DELETE'},checks:['pm.test("User deletion acknowledged",()=>pm.expect(json.message).to.be.a("string"));'],description:warn('Permanently deletes another Cognito user and all owned records.')}),
  request('MANUAL — DELETE /api/vehicles/{id}','DELETE','/api/vehicles/{{vehicleId}}',{statuses:[204],description:warn('Deletes the vehicle only after all child maintenance, fuel, expense, and reminder records are removed.')})
];

const variables={
  apiId:deployment.apiId||'',stage:deployment.stage||'dev',baseUrl:'http://{{apiId}}.execute-api.localhost.localstack.cloud:4566/{{stage}}',frontendOrigin:'http://ea1pobq5gck8c5.cloudfront.localhost.localstack.cloud:4566',
  accessToken:'',adminToken:'',otherUserToken:'',idToken:'',invalidJwt:'invalid.jwt.token',tamperedJwt:'',expiredJwt:'',email:'',password:'',newPassword:'',confirmationCode:'',otpCode:'',otpSession:'',otpChallenge:'EMAIL_OTP',resetCode:'',
  vehicleId:'',foreignVehicleId:'',maintenanceId:'',fuelId:'',expenseId:'',reminderId:'',userId:'',vin:'1HGCM82633A004352',date:'',dateFrom:'',dateTo:'',reminderDueDate:'',reminderRequestKey:''
};
const collection={
  info:{_postman_id:'c18c72c2-8b67-4ed7-b2f9-motorlogvalidated',name:'Motorlog — Floci API Gateway — Final Validated',description:'Source-validated standalone Motorlog collection. All variables are embedded. Populate only disposable local Floci credentials and tokens. Do not use Run Collection on the manual destructive folder.',schema},
  event:[preEvent([
    'const pad=n=>String(n).padStart(2,"0");',
    'const format=d=>`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`;',
    'const today=new Date(),future=new Date(today);future.setUTCDate(future.getUTCDate()+30);',
    'const past=new Date(today);past.setUTCFullYear(past.getUTCFullYear()-1);',
    'if(!pm.collectionVariables.get("date"))pm.collectionVariables.set("date",format(today));',
    'if(!pm.collectionVariables.get("dateFrom"))pm.collectionVariables.set("dateFrom",format(past));',
    'if(!pm.collectionVariables.get("dateTo"))pm.collectionVariables.set("dateTo",format(today));',
    'if(!pm.collectionVariables.get("reminderDueDate"))pm.collectionVariables.set("reminderDueDate",format(future));',
    'if(!pm.collectionVariables.get("reminderRequestKey"))pm.collectionVariables.set("reminderRequestKey",`postman-${pm.variables.replaceIn("{{$guid}}")}`);'
  ])],
  variable:Object.entries(variables).map(([key,value])=>({key,value,type:'string'})),
  item:[
    folder('1. Health and Connectivity','Safe read-only connectivity checks.',health),
    folder('2. Authentication','Cognito signup, OTP, session, and recovery. Several requests send email; read each warning before execution.',authentication),
    folder('3. Vehicle and Maintenance','Authenticated vehicle and maintenance operations. Deletions are in folder 8.',vehicleMaintenance),
    folder('4. Fuel and Expenses','Authenticated fuel, expense, economy, and cost operations. Deletions are in folder 8.',fuelExpenses),
    folder('5. Reminders and Analytics','Read/update reminders and read analytics. Reminder creation and real email operations are in folder 8.',remindersAnalytics),
    folder('6. Administration','Read-only Admin-group endpoints. Mutations are in folder 8.',administration),
    folder('7. Security Tests','Controlled negative and CORS tests. User A/User B tests require separate disposable identities and records.',security),
    folder('8. Destructive Tests — Manual Execution Only','NEVER bulk-run this folder. It contains logout, deletes, permission changes, and requests that send real email.',destructive)
  ]
};

const implemented=Object.values(manifest).filter(Array.isArray).flat();
function normalized(method,url){return `${method} ${url.replace(/\?.*$/,'').replace(/\{\{[^}]+\}\}/g,'{}').replace(/\{[^}]+\}/g,'{}')}`;}
const represented=[];for(const group of collection.item)for(const item of group.item){const raw=item.request.url.replace('{{baseUrl}}','');represented.push(normalized(item.request.method,raw));}
const missing=implemented.filter(route=>!represented.includes(normalized(...route.split(/\s+/,2))));
if(missing.length)throw new Error(`Generator omitted implemented routes: ${missing.join(', ')}`);
fs.writeFileSync(path.join(root,'Motorlog_Floci_Postman_Final_Validated.json'),JSON.stringify(collection,null,2)+'\n');
console.log(JSON.stringify({implemented:implemented.length,requests:collection.item.reduce((sum,f)=>sum+f.item.length,0),missing},null,2));
