/* Compare only the confirmed transfer evidence in two loaded investigations. */
(function () {
  'use strict';

  const utxo = new Set(['bitcoin', 'bitcoincash', 'litecoin', 'dogecoin', 'dash', 'cardano']);
  const list = rows => Array.isArray(rows) ? rows : [];
  const hashKey = s => /^(?:0x)?[a-f0-9]{64}$/i.test(s) ? s.toLowerCase() : s;
  function addressKey(s, chain) {
    if (typeof s !== 'string' || !s || s.length > 256 || /\s/.test(s)) return null;
    if (/^0x[a-f0-9]{40}$/i.test(s) || /^(?:bc1|ltc1|addr1)[a-z0-9]+$/i.test(s) && utxo.has(chain))
      return s.toLowerCase();
    if (chain === 'ton') {
      if (/^(?:0|-1):[\da-f]{64}$/i.test(s)) return s.toUpperCase();
      // The adapter validates the checksum and records peers as raw TON addresses.
      if (/^[\w-]{48}$/.test(s) && typeof atob === 'function') {
        const data = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
        if ([17, 81].includes(data.charCodeAt(0)) && [0, 255].includes(data.charCodeAt(1)))
          return (data.charCodeAt(1) ? '-1:' : '0:') + Array.from(data.slice(2, 34),
            c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase();
      }
    }
    return s;
  }

  // Avoid floating-point coercion when matching high-precision token amounts.
  function positive(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER) value = String(value);
    if (typeof value !== 'string' || value.length > 430) return null;
    const m = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(value);
    if (!m) return null;
    const digits = m[1] + (m[2] || '');
    const point = m[1].length + Number(m[3] || 0);
    if (!/[1-9]/.test(digits) || point < -255 || point > 180) return null;
    const whole = point < 1 ? '0' : digits.slice(0, point).padEnd(point, '0').replace(/^0+(?=\d)/, '');
    const fraction = ('0'.repeat(Math.max(0, -point)) + digits.slice(Math.max(0, point))).replace(/0+$/, '');
    return whole + (fraction ? '.' + fraction : '');
  }

  function event(row, wallet, owner, isToken, side) {
    if (!row || row.status !== 'confirmed' || row.validated === false || row.ambiguous || row.peerAmbiguous ||
        row.chain && row.chain !== wallet.chain || !['in', 'out'].includes(row.direction) ||
        typeof row.hash !== 'string' || !row.hash || /\s/.test(row.hash)) return null;
    const chain = wallet.chain;
    const from = addressKey(row.from, chain), to = addressKey(row.to, chain);
    const outgoing = row.direction === 'out';
    // Explicitly unresolved peers (for example multi-input spends) stay unresolved.
    const peer = row.peer === undefined && from && to ? (outgoing ? to : from) : addressKey(row.peer, chain);
    if (!peer || peer === owner || from && from !== (outgoing ? owner : peer) ||
        to && to !== (outgoing ? peer : owner)) return null;
    if (utxo.has(chain) && !(from && to) &&
        !(row.inputCount === 1 && row.outputCount === 1 && row.peerAmount != null)) return null;
    // TON account deltas include fees and storage rent, so a net delta alone
    // cannot establish the amount sent between two addresses.
    if (chain === 'ton' && row.peerAmount == null) return null;
    const net = positive(row.amount);
    const amount = row.peerAmount == null ? net : positive(row.peerAmount);
    if (!net || !amount) return null;

    const contract = isToken ? addressKey(row.contract || row.issuer || row.mint, chain) : null;
    const code = isToken && (chain === 'xrp' || chain === 'stellar' || row.issuer)
      ? row.currencyCode || row.currency || row.symbol : '';
    if (isToken && (!contract || !code && (chain === 'xrp' || chain === 'stellar'))) return null;
    const asset = isToken ? [contract, String(code || ''), String(row.tokenId ?? '')] : null;
    const index = row.logIndex ?? row.eventIndex ?? row.operationId;
    const direction = outgoing === (side === 'left') ? 'out' : 'in';
    const hash = hashKey(row.hash);
    const proof = JSON.stringify([hash, asset, outgoing ? owner : peer, outgoing ? peer : owner, amount]);
    // Without a log index an otherwise identical token movement is counted once.
    const id = index == null && isToken ? proof :
      JSON.stringify([hash, asset, index == null ? null : String(index)]);
    const time = typeof row.time === 'string' && Number.isFinite(Date.parse(row.time)) ? row.time : null;
    const symbol = String(isToken ? row.symbol || code || 'Token' : wallet.symbol || row.symbol || 'Native');
    const url = typeof row.url === 'string' && /^https:\/\/[^\s]+$/i.test(row.url) ? row.url : null;
    return { id, indexed: index != null, proof, peer, assetKey: JSON.stringify(asset),
      entry: { hash: row.hash, symbol, contract, amount, time, direction, url } };
  }

  function compareLedgers(left, right) {
    const empty = { shared: [], direct: [], leftCount: 0, rightCount: 0 };
    if (!left?.chain || left.chain !== right?.chain) return empty;
    const a = addressKey(left.address, left.chain), b = addressKey(right.address, right.chain);
    if (!a || !b || a === b) return empty;

    const links = new Map(), indexedLinks = new Set();
    function visit(wallet, owner, other, side) {
      const unique = new Map(), indexed = new Set(), peers = new Map();
      for (const token of [false, true]) {
        for (const row of list(token ? wallet.tokenTransfers : wallet.transactions)) {
          const e = event(row, wallet, owner, token, side);
          if (!e) continue;
          if (e.indexed) indexed.add(e.proof);
          if (!unique.has(e.id)) unique.set(e.id, e);
          else {
            const prior = unique.get(e.id);
            if (prior && (prior.peer !== e.peer || prior.proof !== e.proof)) unique.set(e.id, null);
          }
        }
      }
      for (const e of unique.values()) {
        if (!e || !e.indexed && indexed.has(e.proof)) continue;
        const p = peers.get(e.peer) || { count: 0, first: null, last: null };
        const time = e.entry.time;
        p.count++;
        if (time && (!p.first || Date.parse(time) < Date.parse(p.first))) p.first = time;
        if (time && (!p.last || Date.parse(time) > Date.parse(p.last))) p.last = time;
        peers.set(e.peer, p);
        if (e.peer !== other) continue;
        if (e.indexed) indexedLinks.add(e.proof);
        // Both sides see the same on-chain event. Never add two copies.
        const key = e.id;
        if (!links.has(key)) links.set(key, e);
        else {
          const prior = links.get(key);
          if (prior && prior.proof !== e.proof) links.set(key, null);
          else if (prior) {
            prior.entry.url ??= e.entry.url;
            prior.entry.time ??= e.entry.time;
          }
        }
      }
      return peers;
    }
    const l = visit(left, a, b, 'left'), r = visit(right, b, a, 'right');
    const shared = [];
    for (const [address, x] of l) {
      const y = r.get(address);
      if (!y || address === a || address === b) continue;
      const times = [x.first, x.last, y.first, y.last].filter(Boolean).sort((i,j) => Date.parse(i)-Date.parse(j));
      shared.push({ address, leftCount: x.count, rightCount: y.count, first: times[0] || null, last: times.at(-1) || null });
    }
    shared.sort((x, y) => (y.leftCount + y.rightCount) - (x.leftCount + x.rightCount) ||
      (Date.parse(y.last) || 0) - (Date.parse(x.last) || 0) || x.address.localeCompare(y.address));
    const direct = [];
    for (const e of links.values()) if (e && (e.indexed || !indexedLinks.has(e.proof))) direct.push(e.entry);
    direct.sort((x, y) => (Date.parse(y.time) || 0) - (Date.parse(x.time) || 0) || x.hash.localeCompare(y.hash));
    return { shared, direct, leftCount: l.size, rightCount: r.size };
  }

  // Earliest time-respecting routes through observed payments only. A route
  // says nothing about common ownership or whether the same funds continued.
  function tracePayments(wallets, start, end) {
    const ledgers = list(wallets).filter(w => w?.chain && w.address);
    const address = value => typeof value === 'string' ? value : value?.address;
    const networks = new Set(ledgers.map(w => w.chain));
    let chain = start?.chain || end?.chain;
    if (start?.chain && end?.chain && start.chain !== end.chain) return [];
    if (!chain && networks.size === 1) chain = ledgers[0].chain;
    if (!chain) {
      // Two copies of an EVM address can exist on entirely unrelated networks.
      const candidates = [...networks].filter(c => [start, end].every(value =>
        ledgers.some(w => w.chain === c && addressKey(w.address, c) === addressKey(address(value), c))));
      if (candidates.length !== 1) return [];
      chain = candidates[0];
    }
    const a = addressKey(address(start), chain), b = addressKey(address(end), chain);
    if (!a || !b || a === b) return [];

    const times = new Map(), unique = new Map(), indexed = new Set();
    for (const wallet of ledgers) {
      if (wallet.chain !== chain) continue;
      const owner = addressKey(wallet.address, chain);
      if (!owner) continue;
      for (const token of [false, true]) {
        for (const row of list(token ? wallet.tokenTransfers : wallet.transactions)) {
          if (!row || row.routed || row.partialPaymentEnabled || /^path_payment/i.test(row.method) ||
              row.feeInclusive && row.peerAmount == null) continue;
          const e = event(row, wallet, owner, token, 'left');
          if (!e?.entry.time) continue;
          const { hash, time, amount, url, direction } = e.entry;
          const ms = Date.parse(time), key = hashKey(hash);
          // All operations in one transaction share a time. Quarantine a hash
          // if archived copies disagree rather than creating an artificial hop.
          if (!times.has(key)) times.set(key, ms);
          else if (times.get(key) !== ms) times.set(key, null);
          if (e.indexed) indexed.add(e.proof);
          if (unique.has(e.id)) {
            const previous = unique.get(e.id);
            if (previous && previous.proof !== e.proof) unique.set(e.id, null);
            else if (previous) previous.step.url ??= url;
            continue;
          }
          const from = direction === 'out' ? owner : e.peer;
          const to = direction === 'out' ? e.peer : owner;
          unique.set(e.id, { key, ms, proof:e.proof, indexed:e.indexed, asset:e.assetKey,
            symbol:e.entry.symbol, contract:e.entry.contract, step:{ from, to, hash, time, amount, url } });
        }
      }
    }
    const edges = [];
    for (const e of unique.values()) {
      if (e && times.get(e.key) === e.ms && (e.indexed || !indexed.has(e.proof))) edges.push(e);
    }
    unique.clear();
    indexed.clear();
    times.clear();
    edges.sort((x,y) => x.ms - y.ms || x.key.localeCompare(y.key));

    // After sorting, each edge is examined once. Keep a predecessor pointer
    // per reachable address and asset instead of copying every partial path.
    const assets = new Map();
    for (const edge of edges) {
      const { from, to } = edge.step;
      if (to === a || from === b) continue;
      if (from === a && !assets.has(edge.asset))
        assets.set(edge.asset, new Map([[a, { ms:-Infinity, depth:0 }]]));
      const arrivals = assets.get(edge.asset);
      const prior = arrivals?.get(from);
      if (!prior || prior.ms >= edge.ms) continue;
      const existing = arrivals.get(to);
      if (existing && (existing.ms < edge.ms || existing.depth <= prior.depth + 1)) continue;
      arrivals.set(to, { ms:edge.ms, depth:prior.depth + 1, prior, edge });
    }
    const paths = [];
    for (const arrivals of assets.values()) {
      const last = arrivals.get(b);
      if (!last) continue;
      const steps = [];
      for (let it = last; it.edge; it = it.prior) steps.push(it.edge.step);
      paths.push({ symbol:last.edge.symbol, contract:last.edge.contract, steps:steps.reverse() });
    }
    return paths.sort((x,y) => Date.parse(x.steps.at(-1).time) - Date.parse(y.steps.at(-1).time));
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { compareLedgers, tracePayments };
  else Object.assign(globalThis, { compareLedgers, tracePayments });
})();
