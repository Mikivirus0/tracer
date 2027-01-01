'use strict';

// Address and asset metadata, endpoint selection and the scope of event search
// are documented in COSMOS.md. All network paths below are fixed GET routes.
const registry = require('./cosmos-registry.cjs');
const provider = 'Cosmos Directory';
const coolDown = new WeakMap();
const base = c => 'https://rest.cosmos.directory/' + c.path;
const accountBase = c => base(c) + '/cosmos/bank/v1beta1/balances/';
const txBase = c => base(c) + '/cosmos/tx/v1beta1/txs';
const chains = Object.fromEntries(Object.entries(registry).map(([id, c]) => [id, {
  name: c.name, symbol: c.symbol, explorerPrefix: c.account || accountBase(c),
  history: c.indexed ? 'indexed' : 'none', tokens: 'Bank & IBC', provider, prefix: c.prefix
}]));
const alphabet = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const feedback = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

// Cosmos SDK uses Bech32 with no witness-version byte. Check canonical trailing
// padding for 32-byte accounts and do not re-encode under another chain's HRP.
function validate(address, chain) {
  if (typeof chain !== 'string' || !Object.hasOwn(registry, chain) ||
      typeof address !== 'string' || address.length > 90 || /[^\x21-\x7e]/.test(address)) return null;
  const lower = address.toLowerCase();
  if (address !== lower && address !== address.toUpperCase()) return null;
  const prefix = registry[chain].prefix;
  const sep = lower.lastIndexOf('1');
  if (sep < 1 || lower.slice(0, sep) !== prefix) return null;
  const words = [...lower.slice(sep + 1)].map(ch => alphabet.indexOf(ch));
  if (![38, 58].includes(words.length) || words.includes(-1)) return null;
  if (words.length === 58 && (words[51] & 15) !== 0) return null;
  const chars = [...prefix].map(ch => ch.charCodeAt(0));
  let sum = 1;
  for (const value of [...chars.map(n => n >> 5), 0, ...chars.map(n => n & 31), ...words]) {
    const high = sum >>> 25;
    sum = ((sum & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if (high & (1 << i)) sum ^= feedback[i];
  }
  return sum === 1 ? lower : null;
}

function ensure(condition) {
  if (!condition) throw Error('Invalid Cosmos SDK result');
}
function units(digits, decimals) {
  ensure(typeof digits === 'string' && /^\d{1,110}$/.test(digits));
  const value = BigInt(digits).toString().padStart(decimals + 1, '0');
  if (!decimals) return value;
  return (value.slice(0, -decimals) + '.' + value.slice(-decimals)).replace(/0+$/, '').replace(/\.$/, '');
}
function coin(value) {
  ensure(typeof value?.denom === 'string' && /^[a-zA-Z0-9/.:_-]{1,256}$/.test(value.denom));
  ensure(typeof value.amount === 'string' && /^\d{1,100}$/.test(value.amount));
  return value;
}
function asset(c, denom) {
  const entry = Object.hasOwn(c.assets, denom) ? c.assets[denom] : null;
  if (!entry) return { symbol: 'RAW', name: 'Unverified denomination · smallest units', decimals: 0, contract: denom };
  return { symbol: entry[0], name: entry[2], decimals: entry[1], contract: denom };
}
async function balances(c, address, request) {
  const coins = new Map();
  let next = '', limited = false, reason;
  for (let page = 0; page < 3; page++) {
    const suffix = '?pagination.limit=100' + (next ? '&pagination.key=' + encodeURIComponent(next) : '');
    try {
      const data = await request(accountBase(c) + address + suffix);
      ensure(Array.isArray(data?.balances) && data.balances.length <= 500);
      ensure(data.pagination && Object.hasOwn(data.pagination, 'next_key'));
      const batch = new Map();
      for (const entry of data.balances) {
        const { denom, amount } = coin(entry);
        ensure(!coins.has(denom) && !batch.has(denom));
        batch.set(denom, amount);
      }
      next = data.pagination.next_key;
      ensure(next == null || typeof next === 'string' && /^[\w+/=-]{0,1500}$/.test(next));
      for (const [denom, amount] of batch) coins.set(denom, amount);
      if (!next) break;
      if (page === 2) limited = true;
    } catch (error) {
      if (!page) throw error;
      limited = true;
      reason = 'Additional balance pages were unavailable.';
      break;
    }
  }
  const balance = coins.has(c.denom) ? units(coins.get(c.denom), c.decimals) : limited ? null : '0';
  coins.delete(c.denom);
  const tokens = Array.from(coins, ([denom, amount]) => {
    const info = asset(c, denom);
    return { ...info, balance: units(amount, info.decimals), rawBalance: amount };
  });
  return { balance, tokens, limited, reason };
}

const pageSize = 20;
const streams = ['message.sender', 'transfer.recipient'];
function decodePage(cursor, address, chain) {
  if (cursor == null || cursor === '') return [1, 1];
  if (typeof cursor === 'string' && /^[\w-]{1,320}$/.test(cursor)) {
    try {
      const page = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      if (Array.isArray(page) && page.length === 4 && page[0] === chain && page[1] === address &&
          page.slice(2).every(n => Number.isInteger(n) && n >= 0 && n <= 1000000) && (page[2] || page[3])) {
        return page.slice(2);
      }
    } catch { /* Bound every query to the chosen chain and validated address. */ }
  }
  throw Object.assign(Error('Invalid Cosmos history page.'), { status: 400 });
}

function cleanMethod(messages) {
  const names = new Set(messages.map(m => m?.['@type']?.split?.('.').at(-1))
    .filter(n => typeof n === 'string' && /^[\w]{1,72}$/.test(n)));
  return [...names].slice(0, 3).join(', ') || 'Indexed event';
}
function hasEvent(tx, address) {
  const encoded = Buffer.from(address).toString('base64');
  return Array.isArray(tx.events) && tx.events.some(event =>
    ['message', 'transfer'].includes(event?.type) && Array.isArray(event.attributes) &&
    event.attributes.some(pair => pair?.value === address || pair?.value === encoded));
}

// Use decoded MsgSend payloads for amounts. Transfer events can also describe
// ante fees, module accounting and staking movements. They are search keys only.
function parseTransaction(tx, fallback, c, address, chain) {
  ensure(/^[a-f0-9]{64}$/i.test(tx?.txhash) && /^\d{1,16}$/.test(tx.height));
  const body = tx.tx || fallback;
  const messages = body?.body?.messages;
  ensure(Array.isArray(messages) && messages.length <= 1000);
  const hash = tx.txhash.toUpperCase();
  const time = Date.parse(tx.timestamp);
  const status = String(tx.code) === '0' ? 'confirmed' : /^\d+$/.test(tx.code) ? 'failed' : 'unknown';
  const common = {
    hash, block: String(tx.height), time: Number.isFinite(time) ? new Date(time).toISOString() : null,
    status, method: cleanMethod(messages), source: 'cosmos-directory',
    url: (c.transaction || txBase(c) + '/') + hash
  };
  const tokenTransfers = [];
  const native = [];
  let related = false;
  for (const [i, msg] of messages.entries()) {
    if (!msg || typeof msg !== 'object') continue;
    if (['sender', 'from_address', 'to_address', 'voter', 'proposer', 'delegator_address', 'depositor',
      'grantee', 'grantor', 'signer', 'authority'].some(k => msg[k] === address)) related = true;
    const send = msg['@type'] === '/cosmos.bank.v1beta1.MsgSend';
    const ibc = msg['@type'] === '/ibc.applications.transfer.v1.MsgTransfer';
    if (!send && !ibc) continue;
    if (ibc && msg.sender !== address) continue;
    const from = validate(ibc ? msg.sender : msg.from_address, chain);
    const to = ibc ? null : validate(msg.to_address, chain);
    if (!from || (!ibc && !to) || (from !== address && to !== address)) continue;
    related = true;
    if (status !== 'confirmed') continue;
    const direction = from === to ? 'self' : from === address ? 'out' : 'in';
    const peer = ibc || direction === 'self' ? null : direction === 'in' ? from : to;
    const transfer = { direction, from, to, peer };
    const values = ibc ? [msg.token] : msg.amount;
    ensure(Array.isArray(values) && values.length <= 200);
    for (const [j, value] of values.entries()) {
      const { amount, denom } = coin(value);
      if (denom === c.denom) native.push({ ...transfer, amount: BigInt(amount) });
      else {
        const meta = asset(c, denom);
        tokenTransfers.push({ ...common, ...transfer, ...meta, amount: units(amount, meta.decimals),
          rawAmount: amount, method: ibc ? 'MsgTransfer' : 'MsgSend', fee: null, logIndex: i * 1000 + j });
      }
    }
  }
  ensure(related || hasEvent(tx, address));
  const feeCoin = body?.auth_info?.fee?.amount?.find?.(a => a?.denom === c.denom);
  const fee = feeCoin && typeof feeCoin.amount === 'string' && /^\d{1,100}$/.test(feeCoin.amount) ?
    units(feeCoin.amount, c.decimals) : null;
  const summary = { ...common, amount: null, from: null, to: null, peer: null, direction: 'other', fee };
  if (native.length && native.every(v => v.from === native[0].from && v.to === native[0].to)) {
    const total = native.reduce((sum, row) => sum + row.amount, 0n);
    Object.assign(summary, native[0], { amount: units(total.toString(), c.decimals) });
  } else if (native.length) summary.method += ' · mixed transfers';
  return { summary, tokenTransfers };
}

async function history(c, address, chain, request, event, page) {
  if (!page) return { rows: [], next: 0, rejected: 0 };
  const clause = event + "='" + address + "'";
  // Both pre-v0.47 events and current query syntax, with identical filters.
  const query = new URLSearchParams({
    query: clause, events: clause, order_by: 'ORDER_BY_DESC', page, limit: pageSize,
    'pagination.limit': pageSize, 'pagination.offset': (page - 1) * pageSize
  });
  if (c.mode === 'modern') {
    query.delete('events');
    query.delete('pagination.limit');
    query.delete('pagination.offset');
  }
  const response = await request(txBase(c) + '?' + query, { maxBytes: 10000000 });
  const list = response?.tx_responses;
  ensure(Array.isArray(list) && list.length <= pageSize);
  const rows = [];
  for (const [i, tx] of list.entries()) {
    try {
      rows.push(parseTransaction(tx, response.txs?.[i], c, address, chain));
    } catch { /* Omit malformed and unrelated provider rows, flag partial coverage. */ }
  }
  const total = response.total ?? response.pagination?.total;
  const next = list.length === pageSize && (!Number(total) || Number(total) > page * pageSize) ? page + 1 : 0;
  return { rows, next, rejected: list.length - rows.length };
}

async function lookup({ address, chain, cursor, request }) {
  address = validate(address, chain);
  if (!address) throw Object.assign(Error('Invalid Cosmos network or address.'), { status: 400 });
  const c = registry[chain];
  const pages = decodePage(cursor, address, chain);
  const source = {
    id: 'cosmos-directory', name: provider, url: 'https://cosmos.directory/' + c.path + '/nodes',
    attribution: 'Cosmos Chain Registry contributors · CC BY 4.0 · via Cosmos Directory'
  };
  const result = {
    sources: [source], transactions: [], tokenTransfers: [], tokens: [], balance: null, totalTx: null, nextCursor: null,
    notes: [
      'Bank balances cover the selected chain. Staked funds, contract-only tokens and other chains are outside this view.',
      'Bank denominations appear in the contract field. RAW means smallest units with no verified display precision.'
    ]
  };
  const client = request;
  const limited = () => Date.now() < (coolDown.get(client) || 0);
  const rateNotice = 'Cosmos Directory rate limit reached. Wait at least one minute before retrying.';
  if (limited()) {
    source.status = 'error';
    source.detail = rateNotice;
    return result;
  }
  request = async (url, options) => {
    if (limited()) throw Error(rateNotice);
    try { return await client(url, options); }
    catch (err) {
      if (err?.status === 429) coolDown.set(client, Date.now() + 60000);
      throw err;
    }
  };
  try {
    const metadata = await request(base(c) + '/cosmos/base/tendermint/v1beta1/node_info', { timeout: 6000 });
    ensure(metadata?.default_node_info?.network === c.chainId);
  } catch {
    source.status = 'error';
    source.detail = limited() ? rateNotice : 'Could not verify ' + c.chainId + '. No address query sent.';
    return result;
  }
  const warnings = [];
  const requests = [cursor ? null : balances(c, address, request)];
  if (c.indexed) {
    requests.push(...streams.map((event, i) => history(c, address, chain, request, event, pages[i])));
    result.notes.push('History merges sender and transfer-recipient indexes. Pruning and event selection can omit records. Amounts cover successful bank sends and outgoing IBC requests. IBC settlement requires separate verification. Mixed transfers omit amounts.');
  } else warnings.push('Indexed history unavailable');
  const [bank, ...events] = await Promise.allSettled(requests);
  let available = false;
  if (bank.status === 'rejected') warnings.push('Bank balances unavailable');
  if (bank.status === 'fulfilled' && bank.value) {
    const data = bank.value;
    result.balance = data.balance;
    result.tokens = data.tokens;
    available = true;
    if (data.limited) warnings.push(data.reason || 'Balance page limit reached');
  }
  const unique = new Map();
  const next = [0, 0];
  for (const [i, event] of events.entries()) {
    if (event.status === 'rejected') {
      warnings.push(streams[i] + ' index unavailable');
      continue;
    }
    const { rows, rejected } = event.value;
    if (rejected) warnings.push(rejected + ' unverified rows omitted');
    if (pages[i] && (!rejected || rows.length)) available = true;
    for (const row of rows) unique.set(row.summary.hash, row);
    next[i] = event.value.next;
  }
  for (const row of [...unique.values()].sort((a, b) => Number(b.summary.block) - Number(a.summary.block))) {
    result.transactions.push(row.summary);
    result.tokenTransfers.push(...row.tokenTransfers);
  }
  if (next.some(Boolean)) result.nextCursor = Buffer.from(JSON.stringify([chain, address, ...next])).toString('base64url');
  if (limited()) warnings.push(rateNotice);
  source.status = !available ? 'error' : warnings.length ? 'partial' : 'ok';
  source.detail = [c.chainId, bank.status === 'fulfilled' && bank.value && 'Bank · ' + result.tokens.length + ' other assets',
    c.indexed && unique.size + ' indexed transactions loaded', ...warnings].filter(Boolean).join(' · ');
  return result;
}
module.exports = { chains, validate, lookup };
