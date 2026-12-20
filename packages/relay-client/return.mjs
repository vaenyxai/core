import {problem,exactOrigin} from './protocol.mjs';
import {privateAddress} from './personal.mjs';
export async function validateReturn(request,{relayOrigin,origin,returnPath,limit=2048}){
 const url=new globalThis.URL(request.url);exactOrigin(relayOrigin);exactOrigin(origin);
 if(request.method!=='POST'||url.origin!==origin||url.pathname!==returnPath||url.search
  ||request.headers.get('origin')!==relayOrigin||request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded')throw problem('invalid_return');
 const reader=request.body?.getReader();if(!reader)throw problem('invalid_return');
 let size=0;const chunks=[];
 try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>limit){await reader.cancel();throw problem('invalid_return');}chunks.push(r.value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
 const form=new globalThis.URLSearchParams(new globalThis.TextDecoder().decode(bytes)),valid=/^[A-Za-z0-9_-]{43,128}$/;
 if([...form.keys()].length!==2||form.getAll('code').length!==1||form.getAll('state').length!==1||!valid.test(form.get('code')||'')||!valid.test(form.get('state')||''))throw problem('invalid_return');
 return {code:form.get('code'),state:form.get('state')};
}

// A tiny return page for a multi-household app. Before exchanging anything,
// the browser must also match the exact stored PC, session, scope and state.
export async function personalReturnPage(request,{origin,returnPath,modulePath}){
 const headers={"cache-control":"no-store","referrer-policy":"no-referrer",
   "content-type":"text/html; charset=utf-8","x-content-type-options":"nosniff",
   "content-security-policy":"default-src 'none'; script-src 'self'; connect-src 'self' https://*.ts.net https://*.ts.net:8443 https://*.ts.net:10000; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
 try {
  const relay=privateAddress(request.headers.get('origin'));
  if(!/^\/[a-zA-Z0-9][a-zA-Z0-9_./-]*\.m?js$/.test(modulePath) || modulePath.includes(".."))throw problem("invalid_return");
  const {code,state}=await validateReturn(request,{relayOrigin:relay,origin,returnPath});
  return new globalThis.Response('<!doctype html><meta charset="utf-8"><title>Vaenyx</title><main id="vaenyx-return" data-code="'+code+'" data-state="'+state+'" data-origin="'+relay+'">Vaenyx…</main><script type="module" src="'+modulePath+'"></script>',{headers});
 }catch{return new globalThis.Response("Invalid Vaenyx return",{status:400,headers});}
}
