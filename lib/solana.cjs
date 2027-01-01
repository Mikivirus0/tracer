'use strict';

// Finalized, read-only Solana mainnet JSON-RPC. See https://solana.com/docs/rpc
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const SYSTEM = '11111111111111111111111111111111';
const BUDGET = 'ComputeBudget111111111111111111111111111111';
const PROGRAMS = [
  ['SPL', 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'],
  ['Token-2022', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']
];
const PAGE_SIZE = 10;
const EXPLORER = 'https://explorer.solana.com';
// Only map exact mints. Token metadata supplied by a third party can be misleading.
// https://developers.circle.com/stablecoins/usdc-contract-addresses
// https://tether.to/en/supported-protocols/
const SYMBOLS = new Map([
  ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'USDC'],
  ['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USDT'],
  ['So11111111111111111111111111111111111111112', 'WSOL']
]);

function validBase58(value, length) {
  if (typeof value !== 'string' || value.length < length || value.length > Math.ceil(length * 1.366)) return false;
  let n = 0n;
  for (const c of value) {
    const digit = ALPHABET.indexOf(c);
    if (digit === -1) return false;
    n = n * 58n + BigInt(digit);
  }
  const leadingZeroes = value.match(/^1*/)[0].length;
  return leadingZeroes + (n ? Math.ceil(n.toString(16).length / 2) : 0) === length;
}

// Program-derived addresses are valid lookup subjects as well as public keys.
const validateSolana = address => validBase58(address, 32);
const validInteger = n => Number.isSafeInteger(n) && n >= 0;
const symbol = mint => SYMBOLS.get(mint) || mint.slice(0, 4) + '…' + mint.slice(-4);
function decimal(value, places = 9) {
  if (value == null) return null;
  const digits = String(value < 0 ? -value : value).padStart(places + 1, '0');
  const whole = digits.slice(0, digits.length - places);
  const fraction = digits.slice(digits.length - places).replace(/0+$/, '');
  return (value < 0 ? '-' : '') + whole + (fraction ? '.' + fraction : '');
}

class InvalidResponse extends Error {}
function check(condition) {
  if (!condition) throw new InvalidResponse();
}

function readToken(map, mint, token, sign) {
  check(validateSolana(mint) && typeof token?.amount === 'string' && /^\d{1,20}$/.test(token.amount));
  check(validInteger(token.decimals) && token.decimals <= 255);
  const aggregate = map.get(mint) ?? { amount: 0n, decimals: token.decimals };
  check(aggregate.decimals === token.decimals);
  aggregate.amount += BigInt(token.amount) * sign;
  map.set(mint, aggregate);
}
function tokenData(map, key) {
  return [...map.entries()].filter(([, v]) => v.amount !== 0n).map(([mint, v]) => ({
    contract: mint, symbol: symbol(mint), decimals: v.decimals,
    [key]: decimal(v.amount, v.decimals), url: EXPLORER + '/address/' + mint
  })).sort((a, b) => Number(SYMBOLS.has(b.contract)) - Number(SYMBOLS.has(a.contract)) ||
    a.contract.localeCompare(b.contract));
}
function holdings(value, owner, program) {
  check(Array.isArray(value));
  const tokens = new Map();
  const seen = new Set();
  for (const item of value) {
    const info = item?.account?.data?.parsed?.info;
    check(item?.account?.owner === program && info?.owner === owner &&
      validateSolana(item.pubkey) && !seen.has(item.pubkey));
    seen.add(item.pubkey);
    readToken(tokens, info.mint, info.tokenAmount, 1n);
  }
  return tokenData(tokens, 'balance');
}
function tokenChanges(meta, owner) {
  if (!Array.isArray(meta.preTokenBalances) || !Array.isArray(meta.postTokenBalances)) return null;
  const net = new Map();
  for (const [entries, sign] of [[meta.preTokenBalances, -1n], [meta.postTokenBalances, 1n]]) {
    for (const entry of entries) {
      if (!entry?.owner) return null;
      if (entry.owner === owner) readToken(net, entry.mint, entry.uiTokenAmount, sign);
    }
  }
  return tokenData(net, 'change');
}

function historyRow(sig) {
  return {
    hash: sig.signature, status: sig.err == null ? 'confirmed' : 'failed',
    time: sig.blockTime == null ? null : new Date(sig.blockTime * 1000).toISOString(),
    block: null, slot: sig.slot, source: 'solana-rpc', url: EXPLORER + '/tx/' + sig.signature,
    amount: null, peer: null, fee: null, direction: 'other', tokenChanges: null,
    peerNote: 'Transaction details unavailable.'
  };
}

function details(sig, data, address) {
  const row = historyRow(sig);
  const message = data?.transaction?.message;
  const meta = data?.meta;
  check(data?.transaction?.signatures?.[0] === sig.signature && data.slot === sig.slot &&
    Array.isArray(message?.accountKeys) && meta && 'err' in meta && (sig.err == null) === (meta.err == null));
  const index = message.accountKeys.findIndex(k => k?.pubkey === address);
  check(index >= 0);
  const before = meta.preBalances?.[index];
  const after = meta.postBalances?.[index];
  check(validInteger(before) && validInteger(after) && validInteger(meta.fee));
  const delta = after - before;
  const accountFee = index === 0 ? meta.fee : 0;
  row.version = ['legacy', 0, 1].includes(data.version) ? data.version : null;
  row.fee = decimal(meta.fee);
  row.feeNote = index === 0 ? 'Account paid this fee.' : 'Another account paid this fee.';
  row.netChange = decimal(delta);
  row.tokenChanges = tokenChanges(meta, address);
  row.amount = decimal(Math.abs(delta));
  if (row.status === 'failed') {
    row.peerNote = 'Execution failed. A network fee may still apply.';
    return row;
  }
  // The first account pays fees. A fee-only debit is not a SOL payment.
  const feeOnly = accountFee && delta === -accountFee;
  if (!feeOnly) row.direction = delta > 0 ? 'in' : delta < 0 ? 'out' : 'other';
  row.peerNote = feeOnly ? 'Fee-only SOL change.' : 'No single direct SOL payment established.';
  const actions = message.instructions?.filter(i => i.programId !== BUDGET);
  const transfer = actions?.[0];
  if (actions?.length !== 1 || transfer?.programId !== SYSTEM || transfer.parsed?.type !== 'transfer' ||
      meta.innerInstructions?.length) return row;
  const info = transfer.parsed.info;
  if (!validInteger(info?.lamports) || !info.lamports || info.source === info.destination) return row;
  const outgoing = info.source === address;
  if (!outgoing && info.destination !== address) return row;
  const peer = outgoing ? info.destination : info.source;
  const expected = (outgoing ? -info.lamports : info.lamports) - accountFee;
  if (delta !== expected || !validateSolana(peer) || !message.accountKeys.some(k => k?.pubkey === peer)) return row;
  row.peer = peer;
  row.peerAmount = decimal(info.lamports);
  row.peerNote = 'Single System Program transfer. The account change also reflects any fee it paid.';
  return row;
}

async function lookup({ address, cursor = null, request }) {
  if (!validateSolana(address)) throw new Error('Invalid Solana account address');
  if (cursor !== null && !validBase58(cursor, 64)) throw new Error('Invalid Solana cursor');
  const endpoint = process.env.SOLANA_RPC_URL || 'https://api.mainnet.solana.com';
  const url = new URL(endpoint);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.hash) throw new Error('Invalid SOLANA_RPC_URL configuration');
  const commitment = 'finalized';
  const deadline = Date.now() + 14000;
  let stop = false;
  const warnings = new Set();
  let successes = 0;
  function record(error, label) {
    const code = error?.status;
    if (code === 429 || code === 403) stop = true;
    const reason = code === 429 ? 'rate limit reached' : code === 403 ? 'access denied' :
      error instanceof InvalidResponse ? 'incomplete or invalid data' :
      Number.isInteger(code) ? 'error ' + code : 'unavailable';
    warnings.add(label + ' ' + reason);
  }
  async function rpc(method, params) {
    const remaining = deadline - Date.now();
    if (remaining <= 0 || stop) throw new Error();
    const result = await request(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method, id: 1, params }),
      timeout: Math.min(6500, remaining)
    });
    if (result?.error) throw Object.assign(new Error(), { status: result.error.code });
    check(result?.id === 1 && result.jsonrpc === '2.0' && 'result' in result);
    return result.result;
  }
  async function read(label, fn) {
    try {
      const data = await fn();
      successes++;
      return data;
    } catch (e) {
      record(e, label);
      return null;
    }
  }
  const signatures = read('History', async () => {
    const config = { commitment, limit: PAGE_SIZE + 1 };
    if (cursor) config.before = cursor;
    const rows = await rpc('getSignaturesForAddress', [address, config]);
    check(Array.isArray(rows) && rows.length <= config.limit);
    const seen = new Set([cursor]);
    for (const row of rows) {
      check(validBase58(row?.signature, 64) && !seen.has(row.signature) && validInteger(row.slot) &&
        'err' in row && (row.blockTime == null || (validInteger(row.blockTime) && row.blockTime < 8640000000000)));
      seen.add(row.signature);
    }
    return rows;
  });
  const balanceRead = cursor ? null : read('Balance', async () => {
    const data = await rpc('getBalance', [address, { commitment }]);
    check(validInteger(data?.value));
    return decimal(data.value);
  });
  const tokenReads = cursor ? [] : PROGRAMS.map(([name, programId]) => read(name, async () => {
    const data = await rpc('getTokenAccountsByOwner', [address, { programId },
      { commitment, encoding: 'jsonParsed' }]);
    return holdings(data?.value, address, programId);
  }));
  const [history, balance, ...tokenGroups] = await Promise.all([signatures, balanceRead, ...tokenReads]);
  const visible = history?.slice(0, PAGE_SIZE) ?? [];
  const transactions = visible.map(historyRow);
  // Preserve row order and retain the signature when an archival read is missing.
  let position = 0;
  let loaded = 0;
  async function worker() {
    while (position < visible.length && !stop && Date.now() < deadline) {
      const index = position++;
      const sig = visible[index];
      try {
        const result = await rpc('getTransaction', [sig.signature,
          { commitment, encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]);
        transactions[index] = details(sig, result, address);
        loaded++;
      } catch (e) {
        record(e, 'Transaction details');
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  if (loaded < visible.length && !stop && Date.now() >= deadline) warnings.add('Detail time limit reached');
  const tokens = tokenGroups.filter(Boolean).flat();
  const detail = [];
  if (balance !== null) detail.push(balance + ' SOL');
  if (history) detail.push(loaded + '/' + visible.length + ' transactions decoded');
  if (tokenGroups.some(Boolean)) detail.push(tokens.length + ' nonzero token mints');
  return {
    balance, totalTx: null, transactions, tokens,
    nextCursor: history?.length > PAGE_SIZE ? visible.at(-1).signature : null,
    sources: [{ id: 'solana-rpc', name: 'Solana RPC', url: EXPLORER + '/address/' + address,
      status: !successes ? 'error' : warnings.size ? 'partial' : 'ok',
      detail: [...detail, ...warnings].join('. ') }],
    notes: [
      'Finalized transactions that reference this account. Separate token accounts can have additional activity.',
      'Amounts show net SOL changes including fees and account rent. The slot identifies the ledger position.',
      'Token balances use raw units adjusted for mint decimals. A balance does not establish value or transferability.'
    ]
  };
}

module.exports = { lookup, validateSolana };
