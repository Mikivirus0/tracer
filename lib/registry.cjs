'use strict';
const evm=require('./evm.cjs'),native=require('./native.cjs'),alt=require('./alt.cjs'),cosmos=require('./cosmos.cjs');
const bitcoin=require('./bitcoin.cjs'),tron=require('./tron.cjs'),solana=require('./solana.cjs');
const networks={},providers={};
function add(id,config,family,adapter){
 if(Object.hasOwn(networks,id)||!/^[a-z0-9_-]+$/.test(id))throw Error('Invalid network code '+id);
 const {name,symbol,history,tokens,explorerPrefix,provider,prefix}=config;
 networks[id]={name,symbol,family,history,tokens,explorerPrefix,provider,prefix,chainId:config.id};
 providers[id]=adapter;
}
add('bitcoin',{name:'Bitcoin',symbol:'BTC',history:'indexed',tokens:'',explorerPrefix:'https://mempool.space/address/',provider:'Blockstream, mempool.space'},'UTXO',bitcoin);
add('solana',{name:'Solana',symbol:'SOL',history:'indexed',tokens:'SPL & Token-2022',explorerPrefix:'https://explorer.solana.com/address/',provider:'Solana RPC'},'Solana',solana);
add('tron',{name:'TRON',symbol:'TRX',history:'indexed',tokens:'TRC-20',explorerPrefix:'https://tronscan.org/#/address/',provider:'TronGrid'},'TRON',tron);
for(const [id,n] of Object.entries(alt.chains))add(id,n,['litecoin','dogecoin','bitcoincash','dash'].includes(id)?'UTXO':'Other',alt);
for(const [id,n] of Object.entries(native.chains))add(id,n,n.ss58!=null?'Substrate':id==='near'?'Other':'Move',native);
for(const [id,n] of Object.entries(evm.chains))add(id,{...n,provider:n.provider==='publicnode'?'PublicNode':new URL(n.rpcUrl).hostname,tokens:'ERC-20, ERC-721 & ERC-1155'},'EVM',evm);
for(const [id,n] of Object.entries(cosmos.chains))add(id,n,'Cosmos SDK',cosmos);
const validInput=a=>typeof a==='string'&&a.length<=200&&a.trim()&&!/\s/.test(a.trim());
function validate(value,chain){
 if(!validInput(value)||typeof chain!=='string'||!Object.hasOwn(networks,chain))return null;
 const s=value.trim();
 switch(chain){
  case 'bitcoin':return bitcoin.validateBitcoin(s)?(/^BC1/.test(s)?s.toLowerCase():s):null;
  case 'solana':return solana.validateSolana(s)?s:null;
  case 'tron':return tron.validateTron(s)?s:null;
 }
 if(providers[chain]===evm)return /^0x[\da-f]{40}$/i.test(s)?s.toLowerCase():null;
 return providers[chain].validate(s,chain);
}
function candidates(s){
 if(!validInput(s))return [];
 s=s.trim();
 if(/^0x[0-9a-f]{40}$/i.test(s))return Object.keys(evm.chains);
 return Object.keys(networks).filter(k=>providers[k]!==evm&&validate(s,k));
}
function identify(value,network='auto'){
 if(typeof network!=='string'||!validInput(value))throw Error('Enter one public address. Never enter a private key or recovery phrase.');
 let chain=network;
 if(chain==='auto'){
  const choices=candidates(value);
  if(!choices.length)throw Error('Unrecognized address or invalid checksum. Check the address and network. Never enter a secret key.');
  if(choices.length>1&&choices[0]!=='ethereum'){
   const move=choices.includes('sui');
   throw Object.assign(Error(move?'A 32-byte value could also be a private key. Only proceed for a public address, then choose the network.':'This address format is shared. Choose the intended network.'),{choices});
  }
  chain=choices[0];
 }
 const address=validate(value,chain);
 if(!address)throw Error('The address does not match the selected network. Try Auto-detect.');
 const result={address,chain,symbol:networks[chain].symbol};
 if(providers[chain]===evm){
  const raw=value.trim().slice(2);
  if(/[a-f]/.test(raw)&&/[A-F]/.test(raw)&&native.checksum(address).slice(2)!==raw)throw Error('Mixed-case EVM checksum mismatch. Verify the address at its source.');
 }
 return result;
}
module.exports={networks,providers,candidates,identify,validate};
