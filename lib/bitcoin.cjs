'use strict';

// Mainnet Bitcoin. Network access is injected by the caller.
// https://github.com/Blockstream/esplora/blob/master/API.md#addresses
// https://mempool.space/docs/api/rest#addresses
const { createHash } = require('node:crypto');
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const TXID = /^[0-9a-f]{64}$/i;
const sha256 = bytes => createHash('sha256').update(bytes).digest();

// Validate the checksum before sending anything to an explorer.
function validateBitcoin(address) {
  if (typeof address !== 'string' || address.length < 14 || address.length > 74) return false;
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(address)) {
    let n = 0n;
    for (const c of address) n = n * 58n + BigInt(BASE58.indexOf(c));
    const hex = n.toString(16);
    const zeros = address.match(/^1*/)[0].length;
    if (zeros + Math.ceil(hex.length / 2) !== 25) return false;
    const bytes = Buffer.from(hex.padStart(50, '0'), 'hex');
    return (bytes[0] === 0 || bytes[0] === 5) &&
      sha256(sha256(bytes.subarray(0, 21))).subarray(0, 4).equals(bytes.subarray(21));
  }
  // BIP 173 / BIP 350. [3,3,0,2,3] expands the fixed mainnet prefix "bc".
  if (!/^bc1[a-z0-9]+$/i.test(address) ||
      (address !== address.toLowerCase() && address !== address.toUpperCase())) return false;
  const words = Array.from(address.slice(3).toLowerCase(), c => BECH32.indexOf(c));
  if (words.includes(-1) || words[0] > 16) return false;
  const bits = (words.length - 7) * 5;
  const length = Math.floor(bits / 8);
  const pad = bits % 8;
  if (length < 2 || length > 40 || pad > 4 || (words.at(-7) & ((1 << pad) - 1))) return false;
  if (words[0] === 0 && length !== 20 && length !== 32) return false;
  const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let checksum = 1;
  for (const word of [3, 3, 0, 2, 3, ...words]) {
    const top = checksum >>> 25;
    checksum = (checksum & 0x1ffffff) * 32 ^ word;
    for (let i = 0; i < 5; i++) if (top & (1 << i)) checksum ^= generators[i];
  }
  return checksum === (words[0] === 0 ? 1 : 0x2bc830a3);
}

function providers() {
  // A self-hosted base replaces both public providers, including fallbacks.
  if (process.env.BTC_ESPLORA_URL) {
    const base = new URL(process.env.BTC_ESPLORA_URL);
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
    if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
        base.username || base.password || base.search || base.hash) {
      throw new Error('Invalid BTC_ESPLORA_URL configuration');
    }
    const api = base.href.replace(/\/+$/, '');
    return [{ id: 'esplora', name: 'Private Esplora', api, web: api }];
  }
  return [
    { id: 'blockstream', name: 'Blockstream', api: 'https://blockstream.info/api', web: 'https://blockstream.info' },
    { id: 'mempool', name: 'mempool.space', api: 'https://mempool.space/api', web: 'https://mempool.space' }
  ];
}

class InvalidData extends Error {}
function check(condition) {
  if (!condition) throw new InvalidData();
}
function integer(n) {
  check(Number.isSafeInteger(n) && n >= 0);
  return n;
}
function btc(sats) {
  const abs = String(integer(Math.abs(sats))).padStart(9, '0');
  const fraction = abs.slice(-8).replace(/0+$/, '');
  return (sats < 0 ? '-' : '') + abs.slice(0, -8) + (fraction ? '.' + fraction : '');
}

function summary(data, address) {
  check(data?.address === address);
  const c = data.chain_stats;
  const m = data.mempool_stats;
  check(c && m);
  const balance = integer(c.funded_txo_sum) - integer(c.spent_txo_sum);
  const outputs = integer(c.funded_txo_count) - integer(c.spent_txo_count);
  check(balance >= 0 && outputs >= 0);
  return {
    balance: btc(balance), totalTx: integer(c.tx_count), utxoCount: outputs,
    received: btc(c.funded_txo_sum), spent: btc(c.spent_txo_sum),
    pendingTotal: integer(m.tx_count),
    pendingDelta: btc(integer(m.funded_txo_sum) - integer(m.spent_txo_sum))
  };
}

function transaction(tx, address, provider) {
  check(typeof tx?.txid === 'string' && TXID.test(tx.txid) &&
    typeof tx.status?.confirmed === 'boolean' &&
    Array.isArray(tx.vin) && tx.vin.length && Array.isArray(tx.vout) && tx.vout.length);
  const confirmed = tx.status.confirmed;
  const coinbase = tx.vin.length === 1 && tx.vin[0]?.is_coinbase === true;
  const inputs = coinbase ? [] : tx.vin.map(v => v?.prevout);
  const own = output => output.scriptpubkey_address === address;
  const sum = list => integer(list.reduce((s, o) => s + integer(o?.value), 0));
  const totalInputs = sum(inputs);
  const totalOutputs = sum(tx.vout);
  const fee = tx.fee == null ? null : integer(tx.fee);
  check(coinbase || (totalInputs >= totalOutputs && (fee == null || totalInputs - totalOutputs === fee)));
  const ownInputs = inputs.filter(own);
  const ownOutputs = tx.vout.filter(own);
  check(ownInputs.length || ownOutputs.length);
  const spent = sum(ownInputs);
  const received = sum(ownOutputs);
  const delta = received - spent;
  const onlyOwnInputs = ownInputs.length > 0 && ownInputs.length === inputs.length;
  const external = tx.vout.filter(o => !own(o) && o.value > 0);
  const self = onlyOwnInputs && ownOutputs.length && !external.length;
  const direction = self ? 'self' : delta > 0 ? 'in' : delta < 0 ? 'out' : 'other';

  // Never allocate a joint spend to a particular output or to a co-input.
  let peer = null;
  let peerAmount = null;
  let peerNote = 'Multiple or unknown addresses. No unique counterparty can be inferred.';
  if (coinbase) peerNote = 'Block reward transaction.';
  else if (self) peerNote = 'All value returned to this address apart from the miner fee.';
  else if (ownInputs.length && !onlyOwnInputs) peerNote = 'Mixed inputs. Payment attribution is ambiguous.';
  else {
    const side = onlyOwnInputs ? external : inputs;
    const endpoints = new Set(side.map(o => o.scriptpubkey_address));
    const [candidate] = endpoints;
    if (endpoints.size === 1 && validateBitcoin(candidate) && delta !== 0) {
      peer = candidate;
      peerAmount = btc(onlyOwnInputs ? sum(external) : received);
      peerNote = onlyOwnInputs
        ? 'Only other output address. It may be change.'
        : 'Only input address. Ownership is unknown.';
    }
  }
  const feeNote = coinbase ? 'Block reward transaction.' : onlyOwnInputs
    ? 'Miner fee included in the net debit.' : 'Whole transaction fee. No allocation to this address.';
  const vbytes = tx.weight == null ? null : Math.ceil(integer(tx.weight) / 4);
  return {
    hash: tx.txid, time: confirmed ? new Date(integer(tx.status.block_time) * 1000).toISOString() : null,
    status: confirmed ? 'confirmed' : 'pending', block: confirmed ? integer(tx.status.block_height) : null,
    direction, amount: btc(Math.abs(delta)), spent: btc(spent), received: btc(received),
    peer, peerAmount, peerNote, fee: fee == null ? null : btc(fee), feeNote,
    feeRate: fee != null && vbytes ? Number((fee / vbytes).toFixed(2)) : null,
    inputCount: tx.vin.length, outputCount: tx.vout.length,
    url: provider.web + '/tx/' + tx.txid, source: provider.id
  };
}

function errorDetail(e) {
  if (e instanceof InvalidData) return 'invalid or incomplete data';
  if (e?.status === 429) return 'rate limit reached';
  if (Number.isInteger(e?.status)) return 'HTTP ' + e.status;
  return 'request unavailable';
}

async function lookup({ address, cursor = null, request }) {
  if (!validateBitcoin(address)) throw new Error('Invalid Bitcoin mainnet address');
  if (cursor !== null && (typeof cursor !== 'string' || !TXID.test(cursor))) throw new Error('Invalid Bitcoin cursor');
  if (address.startsWith('BC1')) address = address.toLowerCase();
  const path = '/address/' + address;
  const feeds = providers().map(p => ({ ...p, errors: [], detail: [] }));
  const notes = [
    'BTC amounts show the net change at this address. Confirmed totals exclude pending activity.',
    'Funding and spending totals include change. A peer address may belong to the same wallet.'
  ];
  async function readStats(feed) {
    try {
      const data = await request(feed.api + path, { timeout: 9000 });
      const info = feed.stats = summary(data, address);
      feed.detail.push(info.balance + ' BTC, ' + info.totalTx + ' confirmed, ' + info.pendingTotal + ' pending');
    } catch (e) {
      feed.errors.push('Summary ' + errorDetail(e));
      feed.throttled = e?.status === 429;
    }
  }
  async function readPage(feed) {
    try {
      const url = feed.api + path + '/txs' + (cursor ? '/chain/' + cursor : '');
      const data = await request(url, { timeout: 10000 });
      check(Array.isArray(data) && data.length <= (cursor ? 25 : 75));
      const rows = data.map(tx => transaction(tx, address, feed));
      const ids = new Set(rows.map(row => row.hash));
      check(ids.size === rows.length && !ids.has(cursor));
      const confirmed = rows.filter(row => row.status === 'confirmed');
      check(confirmed.length <= 25 && rows.length - confirmed.length <= (cursor ? 0 : 50));
      feed.page = { rows, confirmed };
      feed.detail.push(rows.length + ' history records');
    } catch (e) {
      feed.errors.push('History ' + errorDetail(e));
    }
  }

  // Secondary summaries provide a cross-check on confirmed totals only.
  // Older pages need only a single history call while the primary is healthy.
  const [primary, backup] = feeds;
  await Promise.all([readPage(primary), ...(cursor ? [] : feeds.map(readStats))]);
  if (!primary.page && backup && !backup.throttled) await readPage(backup);
  const history = feeds.find(f => f.page);
  const statsFeed = feeds.find(f => f.stats);
  const stats = statsFeed?.stats;
  let corroboration = 'unavailable';
  if (primary.stats && backup?.stats) {
    const keys = ['balance', 'totalTx', 'received', 'spent', 'utxoCount'];
    const agree = keys.every(k => primary.stats[k] === backup.stats[k]);
    corroboration = agree ? 'match' : 'mismatch';
    if (agree) backup.detail.push('Confirmed totals agree');
    else {
      notes.push('Confirmed explorer totals differ. Check chain tips before relying on the displayed primary totals.');
      for (const feed of feeds) feed.errors.push('Confirmed totals differ');
    }
  }
  const { rows = [], confirmed = [] } = history?.page ?? {};
  if (stats && history && (Math.min(stats.totalTx, 25) !== confirmed.length ||
      Math.min(stats.pendingTotal, 50) !== rows.length - confirmed.length)) {
    history.errors.push('Summary and history counts differ');
    notes.push('Counts changed between requests or some history is missing. Refresh to verify.');
  }
  if (stats?.pendingTotal > 50) notes.push('Only the latest 50 pending transactions are available.');
  const more = confirmed.length === 25 && (cursor || !stats || stats.totalTx > 25 || corroboration === 'mismatch');
  const sources = feeds.filter(f => f.detail.length || f.errors.length).map(f => ({
    id: f.id, name: f.name, url: f.web + path,
    status: !f.detail.length ? 'error' : f.errors.length ? 'partial' : 'ok',
    detail: [...f.detail, ...f.errors].join('. ')
  }));
  return {
    balance: null, totalTx: null, pendingTotal: null, pendingDelta: null,
    received: null, spent: null, utxoCount: null, ...stats,
    transactions: rows, nextCursor: more ? confirmed.at(-1).hash : null, sources,
    balanceSource: statsFeed?.id ?? null, historySource: history?.id ?? null, corroboration, notes
  };
}

module.exports = { lookup, validateBitcoin };
