'use strict';

// Public read-only methods only. Indexer data is scoped to one network per lookup.
const { chains } = require('./evm-chains.cjs');
const { createHash } = require('node:crypto');
const pageSize = 50;
const validAddress = value => typeof value === 'string' && /^0x[a-f\d]{40}$/i.test(value);
const addr = value => validAddress(value) ? value.toLowerCase() : null;
const label = (value, n) => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n) : '';
function validate(chain, address) {
  if (typeof chain !== 'string' || !Object.hasOwn(chains, chain) || !validAddress(address)) {
    throw Object.assign(new Error('Invalid EVM network or address.'), { status: 400 });
  }
}
function uint(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
  if (typeof value !== 'string' || !/^(?:0x[\da-f]{1,64}|\d{1,78})$/i.test(value)) return null;
  const parsed = BigInt(value);
  return parsed < (1n << 256n) ? parsed : null;
}
function small(value) {
  const n = uint(value);
  return n !== null && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
}
// Values stay integer until formatting. Preserve wei and differing token precisions.
function units(raw, decimals) {
  const digits = small(decimals);
  const n = typeof raw === 'bigint' ? raw : uint(raw);
  if (n === null || digits === null || digits > 255) return null;
  if (digits === 0) return n.toString();
  const s = n.toString().padStart(digits + 1, '0');
  return (s.slice(0, -digits) + '.' + s.slice(-digits)).replace(/0+$/, '').replace(/\.$/, '');
}
function iso(value) {
  const seconds = small(value);
  const ms = seconds !== null ? seconds * 1000 :
    typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(ms) && ms > 0 && ms < 253402300800000 ? new Date(ms).toISOString() : null;
}
function failure(error) {
  if (error?.status === 429) return 'rate limit reached';
  if (error?.status === 401 || error?.status === 403) return 'access denied';
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timed out';
  return 'unavailable or invalid response';
}
const post = body => ({ method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body), timeout: 9000, redirect: 'error' });

function selectedTokens(cfg, extraTokens) {
  const tokens = new Map();
  const seeds = [
    { contract: cfg.usdc, symbol: 'USDC', name: 'USD Coin', decimals: 6 },
    { contract: cfg.weth, symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 }
  ];
  for (const t of [...seeds, ...(Array.isArray(extraTokens) ? extraTokens : [])]) {
    const contract = addr(t?.contract);
    const decimals = small(t?.decimals);
    if (!contract || tokens.has(contract) || decimals === null || decimals > 255) continue;
    tokens.set(contract, {contract, decimals, symbol: label(t.symbol, 32) || 'ERC-20',
      name: label(t.name, 96) || 'Unknown token'});
    if (tokens.size >= 50) break;
  }
  return [...tokens.values()];
}

async function quick({ address, chain, request, extraTokens }, withTokens = false) {
  validate(chain, address);
  const cfg = chains[chain];
  const source = { id: cfg.provider, name: cfg.provider === 'publicnode' ? 'PublicNode' :
      cfg.provider === 'alchemy' ? 'Alchemy · World Chain' : cfg.name + ' RPC',
    url: cfg.provider === 'publicnode' ? 'https://publicnode.com/endpoints' : cfg.rpcUrl,
    status: 'error', detail: 'Unable to read the network.' };
  const known = withTokens ? selectedTokens(cfg, extraTokens) : [];
  const result = { chain, balance: null, nonce: null, isContract: null, delegation: null,
    tokenChecks: known.length, tokens: [], sources: [source] };
  const params = [address.toLowerCase(), 'latest'];
  const jobs = [['eth_chainId', []], ['eth_getBalance', params], ['eth_getCode', params],
    ['eth_getTransactionCount', params], ['eth_blockNumber', []]];
  for (const {contract} of known) {
    // Read-only ERC-20 balanceOf(address), always through the network's configured endpoint.
    jobs.push(['eth_call', [{ to: contract, data: '0x70a08231' + params[0].slice(2).padStart(64, '0') }, 'latest']]);
  }
  try {
    const batch = jobs.map(([method, params], id) => ({ jsonrpc: '2.0', id, method, params }));
    const answers = new Map();
    const deadline = Date.now() + 9500;
    for (let start = 0; start < batch.length; start += start ? 9 : 10) {
      const group = start ? [batch[0], ...batch.slice(start, start + 9)] : batch.slice(0, 10);
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      try {
        const rows = await request(cfg.rpcUrl, { ...post(group), timeout: Math.min(9000, remaining) });
        if (!Array.isArray(rows)) throw new Error();
        // Verify network identity and match by JSON-RPC ID independently in every batch.
        const values = new Map(rows.filter(row => row && !row.error).map(row => [row.id, row.result]));
        if (small(values.get(0)) !== cfg.id) {
          if (start) break;
          source.detail = 'Network ID could not be verified.';
          return result;
        }
        for (const {id} of group) if (values.has(id)) answers.set(id, values.get(id));
      } catch (e) {
        if (!start) throw e;
        break;
      }
    }
    result.balance = units(answers.get(1), 18);
    result.nonce = small(answers.get(3));
    result.height = small(answers.get(4));
    const code = answers.get(2);
    if (typeof code === 'string' && /^0x(?:[a-f0-9]{2})*$/i.test(code)) {
      if (/^0xef0100[\da-f]{40}$/i.test(code)) result.delegation = '0x' + code.slice(8).toLowerCase();
      result.isContract = code !== '0x' && !result.delegation;
    }
    const missing = [];
    for (const [field, name] of [['balance', 'balance'], ['nonce', 'nonce'], ['isContract', 'code'], ['height', 'height']]) {
      if (result[field] === null) missing.push(name);
    }
    known.forEach((token, i) => {
      const raw = answers.get(i + 5);
      const balance = typeof raw === 'string' && /^0x[\da-f]{64}$/i.test(raw) ? units(raw, token.decimals) : null;
      if (balance === null) missing.push(token.symbol);
      else result.tokens.push({ ...token, balance, source: cfg.provider });
    });
    source.status = !missing.length ? 'ok' : missing.length === jobs.length - 1 ? 'error' : 'partial';
    source.detail = (result.height == null ? 'Network state' : 'Chain head ' + result.height) +
      (known.length ? '. Token balances returned ' + result.tokens.length + '/' + known.length : '') +
      (missing.length ? '. Missing ' + missing.slice(0, 5).join(', ') + (missing.length > 5 ? ' and others' : '') :
        '. ' + cfg.symbol + ' balance, code and nonce checked') + '.';
  } catch (e) {
    source.detail = 'RPC ' + failure(e) + '.';
  }
  return result;
}

function tokenMetadata(row) {
  const contract = addr(row.tokenAddress || row.contractAddress);
  if (!contract) return null;
  return { contract, symbol: label(row.tokenSymbol, 32) || 'ERC-20',
    name: label(row.tokenName, 96) || 'Unknown token', decimals: small(row.tokenDecimals) };
}
function holding(row, source) {
  const meta = tokenMetadata(row);
  if (!meta) return null;
  const balance = units(row.tokenQuantity ?? row.balanceRawInteger, meta.decimals);
  return balance === null ? null : { ...meta, balance, source };
}

function transaction(row, ctx, transfer) {
  const { chain, address, provider } = ctx;
  const cfg = chains[chain];
  const hash = transfer ? row.txHash || row.transactionHash : row.id || row.hash;
  const block = small(row.blockNumber ?? row.blockHeight);
  const from = addr(row.from || row.fromAddress);
  const to = addr(row.to || row.toAddress || (!transfer && row.contractAddress));
  if (typeof hash !== 'string' || !/^0x[a-f0-9]{64}$/i.test(hash) || !from ||
      (from !== address && to !== address) || (transfer && !to) || block === null) return null;
  const direction = from === to ? 'self' : from === address ? 'out' : 'in';
  const common = { hash: hash.toLowerCase(), block, time: iso(row.timestamp), from, to, direction, source: provider,
    peer: direction === 'self' ? null : from === address ? to : from,
    url: cfg.txPrefix + hash };
  if (transfer) {
    const meta = tokenMetadata(row);
    if (!meta) return null;
    const raw = uint(row.amount ?? row.valueRawInteger);
    let amount = units(raw, meta.decimals);
    // Some older Ankr events only carry a normalized decimal value.
    if (amount === null && provider === 'ankr' && typeof row.value === 'string' &&
        /^\d{1,78}(?:\.\d{1,255})?$/.test(row.value)) amount = row.value;
    if (amount === null && raw === null) return null;
    // Keep an otherwise valid event even when the provider lacks token precision.
    return { ...common, ...meta, amount, rawAmount: raw?.toString() ?? null,
      status: 'confirmed', fee: null, logIndex: small(row.logIndex) };
  }
  const success = typeof row.status === 'boolean' ? Number(row.status) : small(row.status);
  const amount = units(row.value, 18);
  if (amount === null || (success !== 0 && success !== 1)) return null;
  const gas = uint(row.gasUsed);
  const price = uint(row.effectiveGasPrice ?? row.gasPrice);
  // Layer-2 data charges and blob fees can add to execution gas. Never report these as exact totals.
  const executionFee = gas === null || price === null ? null : units(gas * price, 18);
  return { ...common, amount: success ? amount : '0', attemptedAmount: amount,
    status: success ? 'confirmed' : 'failed', method: label(row.method || row.methodId, 96) || null,
    fee: chain === 'ethereum' && small(row.type) !== 3 ? executionFee : null, executionFee };
}

const streams = ['transactions', 'tokenTransfers', 'tokens'];
const streamNames = { transactions: 'transactions', tokenTransfers: 'ERC-20 transfers', tokens: 'holdings', balance: 'balance' };
const validToken = token => typeof token === 'string' && /^[a-zA-Z0-9+_\-/=.~:]{1,940}$/.test(token);
// Remember short cycles separately for each stream. Fingerprints only compare page tokens.
const fingerprint = token => createHash('sha256').update(token).digest('base64url').slice(0, 10);
function decodeCursor(cursor, ctx) {
  if (cursor == null || cursor === '') return null;
  if (typeof cursor === 'string' && /^[\w-]{1,4096}$/.test(cursor)) {
    try {
      const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      if (Array.isArray(decoded) && [6, 8].includes(decoded.length) && decoded[0] === ctx.chain &&
          decoded[1] === ctx.address && decoded[2] === ctx.provider) {
        const tokens = decoded.slice(3, 6);
        const [remaining = 0, recent = [[], [], []]] = decoded.slice(6);
        if (tokens.some(validToken) && tokens.every(v => v === null || validToken(v)) &&
            Number.isSafeInteger(remaining) && remaining >= 0 && Array.isArray(recent) && recent.length === 3 &&
            recent.every(list => Array.isArray(list) && list.length <= 2 &&
              list.every(id => typeof id === 'string' && /^[\w-]{10}$/.test(id)))) {
          return { tokens, remaining, recent };
        }
      }
    } catch { /* Never accept URLs or arbitrary parameters from a cursor. */ }
  }
  throw Object.assign(new Error('Invalid or mismatched EVM page cursor.'), { status: 400 });
}

// The Routescan keyless tier allows two requests per second. Share pacing across lookups.
let routeNext = 0;
async function routePage(ctx, stream, next) {
  const now = Date.now();
  const wait = Math.max(0, routeNext - now);
  if (wait > 6500) throw Object.assign(new Error(), { status: 429 });
  routeNext = now + wait + 530;
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  const base = 'https://api.routescan.io/v2/network/mainnet/evm/' + chains[ctx.chain].id + '/';
  if (stream === 'balance') {
    const body = await ctx.request(base + 'etherscan/api?module=account&action=balance&address=' + ctx.address + '&tag=latest',
      { timeout: 8500 });
    const balance = body?.status === '1' ? units(body.result, 18) : null;
    if (balance === null) throw new Error();
    return { balance };
  }
  const path = { transactions: 'transactions', tokenTransfers: 'erc20-transfers', tokens: 'erc20-holdings' }[stream];
  const params = new URLSearchParams({ limit: String(pageSize) });
  if (stream === 'transactions') {
    params.set('categories', 'evm_tx');
    params.set('sort', 'desc');
    params.set('count', 'true');
  }
  if (next) params.set('next', next);
  const data = await ctx.request(base + 'address/' + ctx.address + '/' + path + '?' + params, { timeout: 8500 });
  if (!Array.isArray(data?.items)) throw new Error();
  const countType = ['approx', 'lowerBound', 'exact'].includes(data.countType) ? data.countType : null;
  return { rows: data.items, count: countType ? small(data.count) : null, countType,
    next: data.link?.nextToken ?? null, truncated: !!data.link?.next && !data.link.nextToken };
}

async function ankrPage(ctx, stream, next) {
  const methods = { transactions: 'ankr_getTransactionsByAddress',
    tokenTransfers: 'ankr_getTokenTransfers', tokens: 'ankr_getAccountBalance' };
  const fields = { transactions: 'transactions', tokenTransfers: 'transfers', tokens: 'assets' };
  const params = { blockchain: [ctx.ankrChain], pageSize };
  if (stream === 'tokens') params.walletAddress = ctx.address;
  else {
    params.address = stream === 'transactions' ? ctx.address : [ctx.address];
    params.descOrder = true;
    if (stream === 'transactions') params.includeLogs = false;
  }
  if (next) params.pageToken = next;
  const response = await ctx.request('https://rpc.ankr.com/multichain/' + encodeURIComponent(ctx.key),
    post({ jsonrpc: '2.0', id: 1, method: methods[stream], params }));
  if (response?.error?.code === -32090) throw Object.assign(new Error(), { status: 429 });
  const result = response?.result;
  if (response?.error || !Array.isArray(result?.[fields[stream]])) throw new Error();
  const rows = result[fields[stream]];
  return { rows: stream === 'tokens' ? rows.filter(r => r?.tokenType !== 'NATIVE') : rows,
    next: result.nextPageToken ?? null };
}

async function history(ctx, pages) {
  const route = ctx.provider === 'routescan';
  const source = route
    ? { id: 'routescan', name: 'Routescan', url: 'https://routescan.io/address/' + ctx.address,
        attribution: 'Powered by Routescan.io APIs' }
    : { id: 'ankr', name: 'Ankr', url: 'https://www.ankr.com/docs/advanced-api/overview/' };
  const output = { totalTx: null, totalTxType: null, transactions: [], tokenTransfers: [], tokens: [],
    historySource: null, historyGaps: [], nextCursor: null, sources: [source] };
  if (!route && !ctx.ankrChain) {
    output.sources = [];
    output.historyGaps.push(chains[ctx.chain].history === 'indexed' ? 'Routescan is disabled.' :
      'Indexed history is unavailable for this network.');
    return output;
  }
  if (!route && !ctx.key) {
    source.status = 'unconfigured';
    source.detail = 'Indexed history requires an optional free ANKR_API_KEY. Direct network checks cover account state and selected tokens.';
    output.historyGaps.push('Ankr indexed history is not configured.');
    return output;
  }
  const selected = streams.filter((_, i) => !pages || pages.tokens[i]);
  if (!pages && route) selected.push('balance');
  const read = route ? routePage : ankrPage;
  const results = await Promise.allSettled(selected.map(stream => read(ctx, stream, pages?.tokens[streams.indexOf(stream)])));
  const next = [null, null, null];
  const recent = [[], [], []];
  let remaining = 0;
  const warnings = [], loaded = [];
  results.forEach((part, i) => {
    const stream = selected[i];
    const index = streams.indexOf(stream);
    const warn = message => {
      warnings.push(message);
      if (stream === 'transactions' || stream === 'tokenTransfers') {
        output.historyGaps.push(source.name + ' · ' + message);
      }
    };
    if (part.status === 'rejected') {
      // Do not reissue a failed cursor indefinitely while independent streams advance.
      warn(streamNames[stream] + ' ' + failure(part.reason));
      return;
    }
    const data = part.value;
    if (stream === 'balance') {
      output.indexedBalance = data.balance;
      loaded.push('balance');
      return;
    }
    if (stream === 'transactions') {
      output.historySource = ctx.provider;
      output.totalTx = data.count ?? null;
      output.totalTxType = data.countType ?? null;
    }
    // An indexer can exceed its requested page size. Its continuation skips the whole response.
    for (const row of data.rows) {
      if (!row || (route ? small(row.chainId) !== chains[ctx.chain].id : row.blockchain !== ctx.ankrChain)) continue;
      const item = stream === 'tokens' ? holding(row, ctx.provider) : transaction(row, ctx, stream === 'tokenTransfers');
      if (item && !(stream === 'tokens' && item.balance === '0')) output[stream].push(item);
    }
    const excluded = data.rows.length - output[stream].length;
    if (excluded) warn(excluded + ' unverified or empty ' + streamNames[stream] + ' omitted');
    if (stream === 'tokenTransfers' && output[stream].some(t => t.amount === null)) {
      warn('ERC-20 transfer amounts missing token precision');
    }
    loaded.push(output[stream].length + ' ' + streamNames[stream]);
    const current = pages?.tokens[index];
    const prior = pages?.recent[index] || [];
    if (validToken(data.next)) {
      if (data.next === current || prior.includes(fingerprint(data.next))) {
        warn('repeated page cursor for ' + streamNames[stream]);
      } else {
        next[index] = data.next;
        if (current) recent[index] = [fingerprint(current), ...prior].slice(0, 2);
      }
    } else if (data.truncated || (data.next != null && data.next !== '')) {
      warn('invalid or missing page cursor for ' + streamNames[stream]);
    }
    // Only a first-page exact count or lower bound can demonstrate a short result.
    if (stream === 'transactions') {
      const expected = pages ? pages.remaining : ['exact', 'lowerBound'].includes(data.countType) ? data.count : 0;
      const outstanding = Math.max(0, (expected || 0) - data.rows.length);
      if (next[index]) remaining = outstanding;
      else if (outstanding) warn('transactions ended before the reported count');
    }
  });
  if (next.some(Boolean)) {
    output.nextCursor = Buffer.from(JSON.stringify([ctx.chain, ctx.address, ctx.provider, ...next, remaining, recent])).toString('base64url');
  }
  source.status = !loaded.length ? 'error' : warnings.length ? 'partial' : 'ok';
  source.detail = [...loaded, ...warnings].join(' · ') + '.';
  if (output.totalTxType === 'approx') source.detail += ' Total transaction count is approximate.';
  if (output.totalTxType === 'lowerBound') source.detail += ' Total transaction count is a lower bound.';
  return output;
}

async function lookup({ address, chain, cursor = null, request, extraTokens }) {
  validate(chain, address);
  const cfg = chains[chain];
  const route = cfg.history === 'indexed' && !/^(false|off|0)$/i.test(process.env.ROUTESCAN_ENABLED || '');
  const ctx = { address: address.toLowerCase(), chain, request, extraTokens, provider: route ? 'routescan' : 'ankr',
    ankrChain: cfg.ankrChain, key: process.env.ANKR_API_KEY?.trim() };
  const pages = decodeCursor(cursor, ctx);
  const [state, index] = await Promise.all([
    pages ? null : quick(ctx, true), history(ctx, pages)
  ]);
  if (!state) return { chain, balance: null, ...index };
  if (!index.sources.length) {
    const note = index.historyGaps[0];
    state.sources[0].detail += ' ' + note;
    index.notes = [note + ' Account state and selected token balances only.'];
  }
  // Prefer direct RPC for the current balance. Sources may be indexed at different block heights.
  let corroboration = 'unavailable';
  if (state.balance !== null && index.indexedBalance != null) {
    if (state.balance !== index.indexedBalance) {
      corroboration = 'mismatch';
      index.sources[0].status = 'partial';
      index.sources[0].detail += ' ' + cfg.symbol + ' balance differs from the RPC. Verify block heights before relying on it.';
    } else {
      corroboration = 'match';
      index.sources[0].detail += ' ' + cfg.symbol + ' balance matches the RPC.';
    }
  }
  const tokens = new Map(index.tokens.map(t => [t.contract, t]));
  for (const token of state.tokens) {
    if (token.balance === '0') tokens.delete(token.contract);
    else tokens.set(token.contract, token);
  }
  const balanceSource = state.balance !== null ? cfg.provider : index.indexedBalance != null ? ctx.provider : null;
  return { ...state, ...index, balanceSource, corroboration, balance: state.balance ?? index.indexedBalance ?? null,
    tokens: [...tokens.values()], sources: [...state.sources, ...index.sources] };
}

module.exports = { lookup, quick, chains };
