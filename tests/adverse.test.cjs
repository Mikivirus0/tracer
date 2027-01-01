const {identify,server}=require('../server.cjs');
const assert=require('node:assert/strict');
const test=require('node:test');
const http=require('node:http');
// Synthetic repeated-byte payloads with mainnet encodings and checksums.
const eth='0xdadadadadadadadadadadadadadadadadadadada';
const btc='147Us9aEq2PvBC5wobBJw1yEpQEbPKzssA';
const trx='TDGJd6dT5zFA7KPWo55H9sfGiZpUNRdas1';
test('invalid address or network never reaches adapter',()=>{
  for (const address of ['',null,42,{},'nonsense', '0x'+'f'.repeat(64),'seed '.repeat(12),btc.slice(0,-1)+(btc.endsWith('b')?'c':'b'),trx.slice(0,-1)+(trx.endsWith('N')?'M':'N')]) {
    assert.throws(()=>identify(address));
  }
  assert.throws(()=>identify(eth,'bitcoin'));
  assert.throws(()=>identify(trx,'ethereum'));
  assert.throws(()=>identify(btc,'solana'));
  assert.throws(()=>identify(eth,'ropsten'));
  assert.throws(()=>identify(eth,['ethereum']));
  assert.equal(identify(eth.toUpperCase(),'base').address,eth);
});
test('local-only HTTP API rejects malformed, oversized or cross-origin calls',async t=>{
  const app=server();
  await new Promise((res,rej)=>app.on('error',rej).listen(0,'127.0.0.1',res));
  t.after(()=>app.close());
  function read({path='/api/investigate',method='POST',body='{}',headers={}}={}){
    return new Promise((res,rej)=>{
      const req=http.request({host:'127.0.0.1',port:app.address().port,method,path,headers:{
        'Content-Type':'application/json','X-Tracefold':'1',...headers
      }},response=>{
        let data='';
        response.on('data',chunk=>data+=chunk);
        response.on('end',()=>res({status:response.statusCode,data,headers:response.headers}));
      });
      req.on('error',rej);
      req.end(method==='POST'?body:'');
    });
  }
  for(const [status,options] of [
    [400,{}],[400,{body:'broken'}],[400,{body:'null'}],
    [400,{body:JSON.stringify({address:eth,chain:'bitcoin'})}],
    [400,{body:JSON.stringify({address:eth,cursor:[]})}],
    [400,{body:JSON.stringify({address:eth,cursor:'x'.repeat(4097)})}],
    [413,{body:JSON.stringify({address:' '.repeat(6000)})}],
    [415,{headers:{'X-Tracefold':'0'}}],
    [415,{headers:{'Content-Type':'text/plain'}}],
    [403,{headers:{Origin:'https://example.org'}}],
    [403,{headers:{Host:'example.org'}}],
    [404,{method:'GET',path:'/server.cjs'}],
    [200,{method:'GET',path:'/api/config'}]
  ]) {
    const result=await read(options);
    assert.equal(result.status,status);
    assert.equal(result.headers['cache-control'],'no-store');
    assert.equal(result.headers['referrer-policy'],'no-referrer');
    assert.doesNotMatch(result.data,/node_modules|Error:|C:\\/i);
  }
});
