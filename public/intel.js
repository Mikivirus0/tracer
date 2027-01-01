// Local analysis of the records supplied by the caller. No network or storage.
(function () {
  'use strict';
  const hour = 3600000;
  const places = 255;
  const addr = s => typeof s !== 'string' || !s ? null : /^0x[\da-f]{40}$/i.test(s) ? s.toLowerCase() : s;
  const array = items => Array.isArray(items) ? items : [];

  // Adapters supply decimal strings. All arithmetic, including peer ordering
  // and comparisons for return examples, uses one fixed-point BigInt scale.
  function parse(raw) {
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || raw < 0 || raw > Number.MAX_SAFE_INTEGER) return null;
      raw = String(raw);
    }
    if (typeof raw !== 'string' || raw.length > 420) return null;
    const m = /^(\d{1,156})(?:\.(\d{1,255}))?(?:[eE]([+-]?\d{1,3}))?$/.exec(raw);
    if (!m) return null;
    const fractional = m[2] || '', shift = places - fractional.length + Number(m[3] || 0);
    if (shift < 0 || shift > places + 155) return null;
    return BigInt(m[1] + fractional + '0'.repeat(shift));
  }
  function decimal(value) {
    if (!value) return '0';
    const digits = (value < 0n ? -value : value).toString().padStart(places + 1, '0');
    const fraction = digits.slice(-places).replace(/0+$/, '');
    return (value < 0n ? '-' : '') + digits.slice(0, -places) + (fraction ? '.' + fraction : '');
  }
  const desc = (x, y) => x === y ? 0 : x > y ? -1 : 1;
  function get(map, key, create) {
    if (!map.has(key)) map.set(key, create());
    return map.get(key);
  }
  const span = () => ({ first: null, last: null });
  function dateRange(obj, time) {
    if (!time) return;
    if (!obj.first || time < obj.first) obj.first = time;
    if (!obj.last || time > obj.last) obj.last = time;
  }
  const stats = () => ({ ...span(), days: new Set(), ids: new Set(), rows: 0 });
  function record(obj, hash, time) {
    obj.rows++;
    obj.ids.add(hash);
    if (time) obj.days.add(time.slice(0, 10));
    dateRange(obj, time);
  }
  const totals = () => ({ received: 0n, sent: 0n, inCount: 0, outCount: 0 });
  function add(bucket, direction, quantity) {
    if (direction === 'in') { bucket.received += quantity; bucket.inCount++; }
    else { bucket.sent += quantity; bucket.outCount++; }
  }
  function flow(bucket) {
    return {
      received: decimal(bucket.received), sent: decimal(bucket.sent),
      net: decimal(bucket.received - bucket.sent), inCount: bucket.inCount, outCount: bucket.outCount
    };
  }
  const statusRank = { failed: 3, confirmed: 2, pending: 1, unknown: 0 };
  function summary(bucket, statuses) {
    const counts = { confirmed: 0, failed: 0, pending: 0, unknown: 0 };
    for (const hash of bucket.ids) counts[statuses.get(hash)]++;
    return { hashes: bucket.ids.size, rows: bucket.rows, ...counts, activeDays: bucket.days.size,
      first: bucket.first, last: bucket.last };
  }
  function assetInfo(d, t, native) {
    if (native) return { key: 'native', symbol: d.symbol || 'Native', contract: null, native: true };
    const contract = addr(t.contract || t.issuer || t.mint);
    if (!contract) return null;
    // On issuer-based ledgers one issuer may issue multiple currencies.
    const code = d.chain === 'xrp' || d.chain === 'stellar' || t.issuer ?
      String(t.currencyCode || t.currency || t.symbol || '') : '';
    if ((d.chain === 'xrp' || d.chain === 'stellar') && !code) return null;
    const id = t.tokenId == null ? '' : String(t.tokenId);
    const key = 'asset:' + JSON.stringify([contract, code, id]);
    return { key, symbol: String(t.symbol || code || 'Token'), contract, native: false,
      currencyCode: code || null, tokenId: id || null };
  }
  function bucket(info) {
    return { info, ...stats(), ...totals(), months: new Map(), peers: new Map(), moves: [],
      unresolved: 0, undated: 0, missingAmount: 0 };
  }

  // Each transfer enters and leaves each time window at most once. Retain one
  // example per kind per asset, with the transaction hashes needed for review.
  function behaviors(b) {
    const timed = b.moves.filter(r => r.peer && r.time).sort((a, z) => a.ms - z.ms);
    const output = [];
    const { key, symbol, contract } = b.info;
    for (const direction of ['in', 'out']) {
      const rows = timed.filter(r => r.direction === direction);
      const peers = new Map();
      let left = 0, best = null;
      for (let i = 0; i < rows.length; i++) {
        const current = rows[i];
        peers.set(current.peer, (peers.get(current.peer) || 0) + 1);
        while (current.ms - rows[left].ms > hour) {
          const old = rows[left++].peer, count = peers.get(old);
          if (count === 1) peers.delete(old);
          else peers.set(old, count - 1);
        }
        if (peers.size >= 5 && peers.size >= (best?.count || 0)) {
          best = { first: left, last: i, count: peers.size };
        }
      }
      if (best) {
        const first = rows[best.first], last = rows[best.last], incoming = direction === 'in';
        output.push({
          type: 'fan-' + direction, key, symbol, contract, count: best.count,
          title: incoming ? 'Several senders within one hour' : 'Several recipients within one hour',
          detail: best.count + ' distinct ' + (incoming ? 'senders' : 'recipients') +
            ' across ' + (best.last - best.first + 1) + ' ' + symbol + ' transfers in a rolling hour. Review shared services and batch payments.',
          hash: last.hash, inboundHash: incoming ? first.hash : null, firstHash: first.hash,
          address: null, start: first.time, time: last.time,
          evidence: rows.slice(best.first, best.last + 1).map(r => r.hash)
        });
      }
    }
    const latest = new Map();
    let example;
    for (const row of timed) {
      if (row.direction === 'in') {
        latest.set(row.peer, row);
        continue;
      }
      const prior = latest.get(row.peer);
      if (!prior || prior.hash === row.hash || row.ms <= prior.ms || row.ms - prior.ms > 24 * hour) continue;
      if (row.peerValue * 100n < prior.peerValue * 95n || row.peerValue * 100n > prior.peerValue * 105n) continue;
      example = {
        type: 'return', key, symbol, contract, count: 2, title: 'Similar amount sent back to a sender',
        detail: 'Received ' + decimal(prior.peerValue) + ' ' + symbol + ' and sent ' + decimal(row.peerValue) +
          ' ' + symbol + ' to the same address within 24 hours. Amounts are within 5%. This does not establish a link between funds.',
        hash: row.hash, inboundHash: prior.hash, firstHash: prior.hash, address: row.peer,
        start: prior.time, time: row.time, evidence: [prior.hash, row.hash]
      };
    }
    if (example) output.push(example);
    return output;
  }

  function analyzeLedger(D = {}) {
    const statuses = new Map(), groups = new Map(), allPeers = new Set(), global = stats();
    const tags = new Map(), seen = new Map(), rows = [];
    const subject = addr(D.address);
    let unknownAssetRows = 0;
    groups.set('native', bucket(assetInfo(D, {}, true)));

    function collect(t, native) {
      if (!t || typeof t.hash !== 'string' || !t.hash) return;
      const hash = t.hash;
      const status = Object.hasOwn(statusRank, t.status) ? t.status : 'unknown';
      if (!statuses.has(hash) || statusRank[status] > statusRank[statuses.get(hash)]) statuses.set(hash, status);
      const info = assetInfo(D, t, native);
      // Keep separate operation/event indices under one transaction hash.
      // Some token APIs have no event index. Preserve their individual rows.
      if (native || t.operationId != null || t.logIndex != null || t.eventIndex != null) {
        const key = JSON.stringify([hash, info?.key, t.operationId, t.logIndex, t.eventIndex]);
        const prior = seen.get(key);
        if (prior) {
          if (statusRank[status] > statusRank[prior.status]) Object.assign(prior, { t, status });
          return;
        }
        const row = { info, t, status, hash };
        seen.set(key, row);
        rows.push(row);
      } else {
        rows.push({ info, t, status, hash });
      }
    }
    for (const t of array(D.transactions)) {
      collect(t, true);
      if (D.chain === 'solana') {
        for (const token of array(t?.tokenChanges)) {
          const change = token?.change;
          if (typeof change !== 'string') continue;
          collect({ ...token, hash: t.hash, status: t.status, time: t.time, url: t.url, eventIndex: 'net',
            direction: change.startsWith('-') ? 'out' : 'in', amount: change.replace(/^-/, '') }, false);
        }
      }
    }
    for (const t of array(D.tokenTransfers)) collect(t, false);

    for (const { info, t, hash } of rows) {
      const ms = typeof t.time === 'string' ? Date.parse(t.time) : NaN;
      const time = Number.isFinite(ms) ? new Date(ms).toISOString() : null;
      record(global, hash, time);
      if (D.chain === 'xrp') {
        for (const kind of ['source', 'destination']) {
          const raw = t[kind + 'Tag'];
          if (!['string', 'number'].includes(typeof raw) || !/^\d{1,10}$/.test(String(raw)) || +raw > 4294967295) continue;
          const tag = String(Number(raw));
          const entry = get(tags, kind + tag, () => ({ kind, tag, ids: new Set(), ...span() }));
          entry.ids.add(hash);
          dateRange(entry, time);
        }
      }
      if (!info) { unknownAssetRows++; continue; }
      const b = get(groups, info.key, () => bucket(info));
      record(b, hash, time);
      const direction = t.direction;
      if (statuses.get(hash) !== 'confirmed' || t.status !== 'confirmed' || !['in', 'out'].includes(direction)) continue;
      const quantity = parse(t.amount);
      if (quantity === null) { b.missingAmount++; continue; }
      if (!quantity) continue;
      add(b, direction, quantity);
      if (time) add(get(b.months, time.slice(0, 7), totals), direction, quantity);
      else b.undated++;
      const candidate = addr(t.peer);
      const peerValue = t.peerAmount == null ? quantity : parse(t.peerAmount);
      const peer = candidate && candidate !== subject && peerValue ? candidate : null;
      if (peer) {
        allPeers.add(peer);
        const p = get(b.peers, peer, () => ({ ...span(), ...totals() }));
        add(p, direction, peerValue);
        dateRange(p, time);
      } else b.unresolved++;
      b.moves.push({ hash, time, ms, quantity, direction, peer, peerValue, url: t.url || null });
    }

    const patterns = [];
    const assets = [...groups.values()].sort((a, b) => Number(b.info.native) - Number(a.info.native) || b.rows - a.rows)
      .map(b => {
        patterns.push(...behaviors(b));
        const months = [...b.months].sort(([a], [z]) => a.localeCompare(z))
          .map(([month, m]) => ({ month, ...flow(m) }));
        const peers = [...b.peers].sort(([, a], [, z]) => desc(a.received + a.sent, z.received + z.sent))
          .slice(0, 20).map(([address, p]) => ({ address, ...flow(p), first: p.first, last: p.last }));
        const largest = b.moves.sort((a, z) => desc(a.quantity, z.quantity) || (z.ms || 0) - (a.ms || 0))
          .slice(0, 10).map(m => ({ hash: m.hash, time: m.time, direction: m.direction,
            amount: decimal(m.quantity), peer: m.peer, url: m.url }));
        return { ...b.info, ...summary(b, statuses), ...flow(b), peerCount: b.peers.size,
          unresolved: b.unresolved, undated: b.undated, missingAmount: b.missingAmount, months, peers, largest };
      });
    const tagList = [...tags.values()].map(({ ids, ...t }) => ({ ...t, count: ids.size }))
      .sort((a, b) => b.count - a.count || Number(a.tag) - Number(b.tag));
    return { ...summary(global, statuses), peerCount: allPeers.size, unknownAssetRows, assets, tags: tagList, patterns };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { analyzeLedger };
  else globalThis.analyzeLedger = analyzeLedger;
})();
