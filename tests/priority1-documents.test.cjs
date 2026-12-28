const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
function load(path,names,globals={}) { const s=stripTypeScriptTypes(fs.readFileSync(path,'utf8').replace(/^import .*;\r?\n/gm,'')).replace(/\bexport /g,''); return vm.runInNewContext(s+';({'+names+'})',{Response,Request,URL,AbortSignal,process:{env:{PRIORITY1_API_BASE:'https://fixture',PRIORITY1_API_KEY:'fixture'}},...globals}); }
function carrier({matching=true,count=1,url='https://priority1.blob.core.windows.net/shipment-images/fixture.pdf',returnedBol='bol',format='PDF',imageType='BillOfLading'}={}) {
 const calls=[]; const api=load('src/lib/carriers/priority1.ts','getPriority1BolDocument',{
 priority1BookingReference:()=> 'QY-fixture',
 fetch:async(u,i)=> { calls.push({url:u,body:JSON.parse(i.body)}); return Response.json(u.endsWith('/status')?{shipments:Array.from({length:count},()=>({id:1,status:'Pending',shipmentIdentifiers:[{type:'CUSTOMER_REFERENCE',value:matching?'QY-fixture':'other'},{type:'BILL_OF_LADING',value:'bol'}]}))}:{imageUrl:url,shipmentImageTypeId:imageType,imageFormatTypeId:format,bolNumber:returnedBol}); }
 }); return {calls,api};
}
test('pending P1 BOL downloads use exact system reference and official images endpoint without dispatch or funds',async()=>{
 const h=carrier();assert.equal(await h.api.getPriority1BolDocument('fixture'), 'https://priority1.blob.core.windows.net/shipment-images/fixture.pdf');
 assert.equal(h.calls.length,2);assert.deepEqual(h.calls[0].body,{identifierType:'CUSTOMER_REFERENCE',identifierValue:'QY-fixture'});
 assert.equal(h.calls[1].url,'https://fixture/v2/ltl/shipments/images');assert.deepEqual(h.calls[1].body,{shipmentImageTypeId:'BillOfLading',imageFormatTypeId:'PDF',bolNumber:'bol'});
});
test('document lookup rejects other customer references, ambiguous results, mismatched BOL and untrusted links',async()=>{
 for(const options of [{matching:false},{count:2},{returnedBol:'other'},{format:'HTML'},{imageType:'InsuranceCertificate'},{url:'http://priority1.blob.core.windows.net/file.pdf'},{url:'https://evil.example/file.pdf'}]) {const h=carrier(options);assert.equal(await h.api.getPriority1BolDocument('fixture'),null);}
 const h=carrier();assert.equal(await h.api.getPriority1BolDocument('fixture','different'),null);assert.equal(h.calls.length,1);
});
test('document route enforces customer scope, supports pending BOL without marking booked, and denies missing quotes',async()=>{
 for(const missing of [false,true]) {
 let lookedUp=false;const api=load('src/app/api/quotes/[id]/document/route.ts','GET',{
 NextResponse:{json:(b,o)=>Response.json(b,o),redirect:(url)=>new Response(null,{status:307,headers:{Location:url}})},
 requireAppSession:async()=>({session:{customerId:'owner'}}),customerFilter:()=> '&customer_id=eq.owner',
 supabaseRequest:async(path)=>{assert.match(path,/customer_id=eq.owner/);return Response.json(missing?[]:[{provider:'priority1',status:'booking',bol_number:null}]);},
 getPriority1BolDocument:async()=>{lookedUp=true;return 'https://priority1.blob.core.windows.net/file.pdf';},
 supabaseRpc:()=>{throw Error('must not modify funds');}
 });const result=await api.GET(new Request('https://fixture'),{params:Promise.resolve({id:'12345678-1234-1234-1234-123456789abc'})});assert.equal(result.status,missing?404:307);assert.equal(lookedUp,!missing);
 }
});

test('P1 PNG BOL response remains downloadable despite requesting PDF',async()=>{const h=carrier({format:'PNG',url:'https://priority1.blob.core.windows.net/shipment-images/fixture.png'});assert.equal(await h.api.getPriority1BolDocument('fixture'),'https://priority1.blob.core.windows.net/shipment-images/fixture.png');});
