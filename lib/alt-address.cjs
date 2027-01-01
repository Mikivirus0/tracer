'use strict';
const {createHash}=require('node:crypto');
const b58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ripple='rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';
const bech='qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const sha=bytes=>createHash('sha256').update(bytes).digest();
function base58check(s,versions,alphabet=b58){
  if(s.length<26||s.length>36)return false;
  let n=0n, leading=0;
  for(const c of s){
    const v=alphabet.indexOf(c);
    if(v<0)return false;
    if(!n&&!v)leading++;
    n=n*58n+BigInt(v);
  }
  const hex=n.toString(16);
  const buf=Buffer.from('00'.repeat(leading)+('0'.repeat(hex.length%2))+hex,'hex');
  const data=buf.subarray(0,-4);
  return versions.some(p=>data.length===20+p.length&&data.subarray(0,p.length).equals(Buffer.from(p)))&&
    sha(sha(data)).subarray(0,4).equals(buf.subarray(-4));
}
function bytes(words){
  let n=0,bits=0;
  const out=[];
  for(const w of words){
    if(w<0)return null;
    n=(n<<5)|w;
    bits+=5;
    if(bits>=8){bits-=8;out.push((n>>bits)&255);n&=(1<<bits)-1}
  }
  return bits<5&&!n?Buffer.from(out):null;
}
function crc16(data){
  let c=0;
  for(const b of data){
    c^=b<<8;
    for(let i=0;i<8;i++)c=((c<<1)^((c&0x8000)?0x1021:0))&65535;
  }
  return c;
}
function uniform(s){return s===s.toUpperCase()||s===s.toLowerCase()}
function witness(s,prefix){
  if(!uniform(s)||!s.toLowerCase().startsWith(prefix+'1'))return false;
  const words=[...s.toLowerCase().slice(prefix.length+1)].map(c=>bech.indexOf(c));
  if(words.length<7||words.includes(-1))return false;
  const hrp=[...[...prefix].map(c=>c.charCodeAt(0)>>5),0,...[...prefix].map(c=>c.charCodeAt(0)&31)];
  let mod=1;
  const g=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3];
  for(const w of [...hrp,...words]){
    const carry=mod>>>25;
    mod=((mod&0x1ffffff)<<5)^w;
    for(let i=0;i<5;i++)if(carry&(1<<i))mod^=g[i];
  }
  if(prefix==='ltc'){
    const [v,...program]=words.slice(0,-6), length=bytes(program)?.length;
    return v===0?mod===1&&[20,32].includes(length):v<=16&&mod===0x2bc830a3&&length>=2&&length<=40;
  }
  const data=bytes(words.slice(0,-6));
  if(!data||mod!==1||(data[0]&15)!==1)return false;
  const type=data[0]>>>4;
  return type<=3?data.length===57:(type===6||type===7)&&data.length===29;
}
function cashaddr(s){
  if(!uniform(s))return null;
  const payload=s.toLowerCase().replace(/^bitcoincash:/,'');
  if(payload.length!==42)return null;
  const words=[...payload].map(c=>bech.indexOf(c));
  const data=bytes(words.slice(0,-8));
  if(words.includes(-1)||!data||![0,8].includes(data[0]))return null;
  const g=[0x98f2bc8e61n,0x79b76d99e2n,0xf33e5fb3c4n,0xae2eabe2a8n,0x1e4f43e470n];
  let c=1n;
  for(const w of [...'bitcoincash'].map(x=>x.charCodeAt(0)&31).concat(0,words)){
    const h=Number(c>>35n);
    c=((c&0x7ffffffffn)<<5n)^BigInt(w);
    for(let i=0;i<5;i++)if(h&(1<<i))c^=g[i];
  }
  return c===1n?'bitcoincash:'+payload:null;
}
function tonRaw(s){
  if(/^(?:0|-1):[0-9a-fA-F]{64}$/.test(s))return s.toUpperCase();
  if(!/^(?:[\w-]{48}|[a-zA-Z0-9+/]{48})$/.test(s))return null;
  const b=Buffer.from(s,'base64url');
  if(![17,81].includes(b[0])||![0,255].includes(b[1])||crc16(b.subarray(0,34))!==b.readUInt16BE(34))return null;
  return b.readInt8(1)+':'+b.subarray(2,34).toString('hex').toUpperCase();
}
function validate(s,chain){
  if(typeof s!=='string'||s.length>200||!s||/[^\x21-\x7e]/.test(s))return null;
  switch(chain){
    case 'xrp':return base58check(s,[[0]],ripple)?s:null;
    case 'tezos':return base58check(s,[[6,161,159],[6,161,161],[6,161,164],[6,161,166],[2,90,121]])?s:null;
    case 'litecoin':return base58check(s,[[48],[50]])?s:witness(s,'ltc')?s.toLowerCase():null;
    case 'dogecoin':return base58check(s,[[30],[22]])?s:null;
    case 'dash':return base58check(s,[[76],[16]])?s:null;
    case 'bitcoincash':return cashaddr(s);
    case 'cardano':return witness(s,'addr')?s.toLowerCase():null;
    case 'stellar':
    case 'algorand':{
      if(!/^[A-Z2-7]{56,58}$/.test(s))return null;
      const data=bytes([...s].map(c=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c)));
      if(chain==='stellar')return data?.length===35&&data[0]===48&&crc16(data.subarray(0,33))===data.readUInt16LE(33)?s:null;
      return data?.length===36&&createHash('sha512-256').update(data.subarray(0,32)).digest().subarray(-4).equals(data.subarray(-4))?s:null;
    }
    case 'hedera':return /^0\.0\.[1-9]\d{0,14}$/.test(s)?s:null;
    case 'ton':return tonRaw(s)?s.replace(/\+/g,'-').replace(/\//g,'_'):null;
    default:return null;
  }
}
module.exports={validate,tonRaw};
