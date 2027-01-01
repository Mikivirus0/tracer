'use strict';
// All targets are controlled by individual provider adapters. No URL from an API
// request or from a provider's "next" field is ever fetched directly.
const redirects={
 'sanctionslistservice.ofac.treas.gov':['wc2h-sls-prod-public-published.s3.us-gov-west-1.amazonaws.com'],
 'zenodo.org':['zenodo.org'],
 'api.ensideas.com':['api.ensideas.com']
};
async function request(url,{timeout=10000,maxBytes=5000000,format='json',headers={},method='GET',body}={}){
  const signal=AbortSignal.timeout(timeout);
  let target=new URL(url);
  for(let i=0;i<3;i++){
    if(target.protocol!=='https:'&&!(target.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(target.hostname)))throw Error('Protocol blocked');
    const r=await fetch(target,{signal,method,body,headers:{'User-Agent':'Tracefold/2.1 (read-only address research)',...headers},redirect:'manual'});
    if(!r.ok){
      await r.body?.cancel();
      if(method==='GET'&&r.status>=300&&r.status<400&&r.headers.has('location')){
        const dest=new URL(r.headers.get('location'),target);
        if(dest.protocol==='https:'&&redirects[target.hostname]?.includes(dest.hostname)&&!dest.port){
          target=dest;continue;
        }
      }
      throw Object.assign(Error('Upstream request failed'),{status:r.status});
    }
    let size=0;
    const chunks=[];
    for await(const chunk of r.body){
      size+=chunk.length;
      if(size>maxBytes)throw Error('Response exceeds limit');
      chunks.push(chunk);
    }
    const raw=Buffer.concat(chunks,size).toString('utf8').replace(/^\uFEFF/,'');
    return format==='text'?raw:JSON.parse(raw);
  }
  throw Error('Redirect limit');
}
module.exports={request};
