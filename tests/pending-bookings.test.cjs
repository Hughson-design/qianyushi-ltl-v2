const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
function load(path,names,globals={}) { const s=stripTypeScriptTypes(fs.readFileSync(path,'utf8').replace(/^import .*;\r?\n/gm,'')).replace(/\bexport /g,'');return vm.runInNewContext(s+';({'+names+'})',{Request,Response,Date,...globals}); }
const quote={id:'fixture',customer_id:'owner',status:'booking',provider:'priority1',provider_ref:{bookingVersion:2,shipmentProof:'proof',offerExpiresAt:1}};
function harness({state='Pending',matching=true,pickup=false,proof=true,count=1}={}) {
 const calls=[];const api=load('src/lib/pending-bookings.ts','syncPendingBooking',{
 verifyShipmentProof:()=>proof,priority1BookingReference:()=> 'QY-fixture',
 inspectPriority1Shipment:async()=>({httpStatus:200,shipments:Array.from({length:count},()=>({id:123,status:state,shipmentIdentifiers:[{type:'CUSTOMER_REFERENCE',value:matching?'QY-fixture':'other'},{type:'BILL_OF_LADING',value:'bol'},...(pickup?[{type:'PICKUP',value:'pickup'}]:[])]}))}),
 supabaseRequest:async(path,init)=>{calls.push({path,body:JSON.parse(init.body)});return new Response(null,{status:204});},
 supabaseRpc:async(name,body)=>{calls.push({name,body});return Response.json(null);},
 dispatchTqlShipment:async(q,only)=>{assert.equal(only,true);calls.push({provider:'tql',only});return {shipmentId:'existing',bolNumber:'existing',bolUrl:null,pickupId:null,documentRef:'email'};},
 dispatchWwexShipment:async(q,only)=>{assert.equal(only,true);calls.push({provider:'wwex',only});return {shipmentId:'existing',bolNumber:'existing',bolUrl:null,pickupId:'pickup',documentRef:null};}
 });return {...api,calls};
}
test('pending P1 saves BOL evidence without finalizing or changing funds',async()=>{const h=harness();assert.equal(await h.syncPendingBooking(quote),'pending');assert.equal(h.calls.length,1);assert.match(h.calls[0].path,/customer_id=eq.owner&status=eq.booking/);assert.equal(h.calls[0].body.bol_number,'bol');assert.equal(h.calls[0].body.status,undefined);});
test('confirmed P1 states reconcile without requiring an optional pickup ID',async()=>{for(const state of ['Dispatched','In Transit','Delivered']){const h=harness({state});assert.equal(await h.syncPendingBooking(quote),'confirmed');assert.equal(h.calls[0].name,'complete_quote_bol');assert.equal(h.calls[0].body.p_provider_pickup_id,null);}});
test('canceled, exception, ambiguous and foreign-reference results do not finalize',async()=>{for(const options of [{count:2},{matching:false}]){const h=harness(options);assert.notEqual(await h.syncPendingBooking(quote),'confirmed');assert.equal(h.calls.length,0);}});
test('invalid ownership proof, legacy and non-pending quotes are not synchronized',async()=>{for(const q of [{...quote,status:'draft'},{...quote,provider_ref:{}},quote]){const h=harness({proof:false});assert.equal(await h.syncPendingBooking(q),'unverified');assert.equal(h.calls.length,0);}});
test('TQL and WWEX automatic recovery always use reconcile-only mode',async()=>{for(const provider of ['tql','wwex']){const h=harness();assert.equal(await h.syncPendingBooking({...quote,provider}),'confirmed');assert.deepEqual(h.calls.map(c=>c.name||c.provider),[provider,'complete_quote_bol']);}});
test('sync route denies anonymous access, scopes customers, and isolates failed records',async()=>{
 const run=async(denied)=>{const patches=[];let reads=0;const api=load('src/app/api/quotes/sync/route.ts','POST',{
 NextResponse:{json:(b,o)=>Response.json(b,o)},requireAppSession:async()=>denied?{response:Response.json({error:'Sign in'},{status:401})}:{session:{userId:'user',customerId:'owner'}},customerFilter:()=> '&customer_id=eq.owner',
 supabaseRequest:async(path,init)=>{assert.match(path,/customer_id=eq.owner/);if(init){patches.push(path);return new Response(null,{status:204});}reads++;return Response.json([{id:'one'},{id:'two'}]);},
 syncPendingBooking:async(q)=>{if(q.id==='one')throw Error('unavailable');return 'confirmed';}
 });const r=await api.POST();assert.equal(r.status,denied?401:200);if(denied){assert.equal(reads,0);}else{assert.equal((await r.json()).confirmed,1);assert.equal(patches.length,2);assert.equal((await (await api.POST()).json()).throttled,true);assert.equal(reads,1);}};
 await run(true);await run(false);
});

test('carrier cancellations and exceptions preserve BOL and request review without refund or confirmation',async()=>{for(const state of ['Canceled','Exception']){const h=harness({state,pickup:true});assert.equal(await h.syncPendingBooking(quote),'pending');assert.equal(h.calls.length,1);assert.equal(h.calls[0].name,undefined);assert.equal(h.calls[0].body.provider_ref.carrierStatus,state);assert.equal(h.calls[0].body.provider_ref.shipmentProof,'proof');assert.equal(h.calls[0].body.bol_number,'bol');assert.equal(h.calls[0].body.status,undefined);}});
