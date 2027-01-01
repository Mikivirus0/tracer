'use strict';
const {chains,context,validate}=require('./alt-common.cjs');
const {cypher,cash,cardano}=require('./alt-utxo.cjs');
const {xrp,stellar,tezos}=require('./alt-payments.cjs');
const {algorand,hedera,ton}=require('./alt-other.cjs');
const handlers={litecoin:cypher,dogecoin:cypher,dash:cypher,bitcoincash:cash,
  cardano,xrp,stellar,tezos,algorand,hedera,ton};
async function lookup(input){
  const {chain}=input;
  const address=validate(input.address,chain);
  if(!address||!Object.hasOwn(handlers,chain))throw new Error('Invalid mainnet address');
  const ctx=context({...input,address});
  await handlers[chain](ctx);
  return ctx.finish();
}
module.exports={chains,validate,lookup};
