'use strict';

// All feeds are downloaded as public documents. Queries and counterparties
// never leave the process through this module. Do not automate list-search forms.
const FEEDS = [
  {
    id: 'ofac', name: 'OFAC SDN List',
    url: 'https://ofac.treasury.gov/sanctions-list-service',
    file: 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML',
    parse: readOfac, label: 'digital currency fields'
  },
  {
    id: 'uk', name: 'UK Sanctions List',
    url: 'https://www.gov.uk/government/publications/the-uk-sanctions-list',
    file: 'https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.xml',
    parse: readUk, label: 'address mentions in Other Information',
    credit: 'Contains public sector information licensed under the Open Government Licence v3.0.',
    license: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/'
  },
  {
    id: 'ic3-bybit', name: 'FBI IC3 · Bybit advisory',
    url: 'https://www.ic3.gov/psa/2025/psa250226',
    parse: readBybit, label: 'historical ETH addresses', chain: 'ethereum'
  },
  {
    id: 'ransomwhere', name: 'Ransomwhere archive',
    url: 'https://doi.org/10.5281/zenodo.13999026',
    file: 'https://zenodo.org/api/records/13999026/files/ransomwhere.json/content',
    parse: readArchive, label: 'historical BTC reports', chain: 'bitcoin',
    credit: 'Jack Cable (2024), Ransomwhere v1.1.0. Address and family fields extracted. CC BY 4.0.',
    license: 'https://creativecommons.org/licenses/by/4.0/'
  }
];
const HOUR = 3600000;
const caches = new WeakMap();
const chainSymbols = {
  bitcoin: ['BTC', 'XBT'], ethereum: ['ETH'], base: ['BASE'], arbitrum: ['ARB'],
  optimism: ['OP'], tron: ['TRX', 'TRON'], solana: ['SOL'],
  litecoin:['LTC'],xrp:['XRP'],bitcoincash:['BCH'],dash:['DASH'],dogecoin:['DOGE'],
  stellar:['XLM'],cardano:['ADA'],algorand:['ALGO'],ton:['TON'],near:['NEAR'],sui:['SUI'],aptos:['APT'],polkadot:['DOT'],kusama:['KSM'],bsc:['BSC'],polygon:['MATIC','POL'],avalanche:['AVAX']
};
const EVM = /^0x[0-9a-f]{40}$/i;
const SEGWIT = /^(?:bc1[a-z0-9]{11,87}|BC1[A-Z0-9]{11,87})$/;

// EVM checksums affect capitalization only. Keep all Base58 comparisons
// case sensitive, including legacy Bitcoin, Tron and Solana addresses.
function key(value) {
  return EVM.test(value) || /^0x[0-9a-f]{64}$/i.test(value) || SEGWIT.test(value) ? value.toLowerCase() : value;
}

class InvalidFeed extends Error {}
function check(ok) {
  if (!ok) throw new InvalidFeed('Unexpected feed structure');
}

// Scanner for the publishers' narrow XML dialects. Validate the entire document
// before accepting its index. Reject DTDs, entities beyond XML primitives,
// unknown markup and truncation. No external entity or URI resolver exists.
function scan(xml, root, item, visit) {
  check(typeof xml === 'string' && !xml.includes('\ufffd'));
  let pos = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  if (xml.startsWith('<?xml ', pos)) {
    const end = xml.indexOf('?>', pos);
    check(end > 0 && end < 256 && !xml.slice(pos + 1, end).includes('<'));
    pos = end + 2;
  }
  const stack = [];
  let seen = false, count = 0, start, header;
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) {
      check(!xml.slice(pos).trim());
      break;
    }
    if (!stack.length) check(!xml.slice(pos, lt).trim());
    const gt = xml.indexOf('>', lt + 1);
    check(gt > lt && gt - lt < 4096);
    const token = xml.slice(lt + 1, gt).trimEnd();
    if (token[0] === '/') {
      const tag = token.slice(1);
      check(stack.pop() === tag);
      if (tag === item) {
        check(stack.length === 1);
        visit(xml.slice(start, lt));
        count++;
      }
    } else if (!seen) {
      const attrs = token.slice(root.length);
      check(token.startsWith(root) && /^(?:\s+xmlns(?::[\w.-]+)?=(?:"[^"<>]*"|'[^'<>]*'))*$/.test(attrs));
      seen = true;
      stack.push(root);
    } else {
      const empty = token.endsWith('/');
      const tag = empty ? token.slice(0, -1).trimEnd() : token;
      check(stack.length > 0 && stack.length < 50 && tag !== root && /^[A-Za-z][\w.-]*$/.test(tag));
      if (tag === item) {
        check(!empty && stack.length === 1);
        if (!count) header = xml.slice(0, lt);
        start = gt + 1;
      }
      if (!empty) stack.push(tag);
    }
    pos = gt + 1;
  }
  check(count && !stack.length);
  return { header, count };
}

function decode(value) {
  const symbols = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  const text = value.replace(/&([^;&\s]{1,20});/g, (_, name) => {
    if (Object.hasOwn(symbols, name)) return symbols[name];
    check(/^#(?:x[\da-fA-F]+|\d+)$/.test(name));
    const code = Number(name.slice(1).replace(/^x/, '0x'));
    check(code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff));
    return String.fromCodePoint(code);
  }).trim();
  // V8 may otherwise keep the complete XML payload alive for each short slice.
  return Buffer.from(text).toString();
}

function field(xml, tag) {
  const value = new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(xml);
  return value ? decode(value[1]) : '';
}

function listDate(value, dayFirst) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  check(match);
  const a = match[1].padStart(2, '0'), b = match[2].padStart(2, '0');
  const iso = [match[3], dayFirst ? b : a, dayFirst ? a : b].join('-');
  const time = Date.parse(iso);
  check(Number.isFinite(time) && new Date(time).toISOString().startsWith(iso) && time <= Date.now() + 86400000);
  return iso;
}

function add(index, address, record) {
  const id = key(address);
  const list = index.get(id) || [];
  if (!list.some(row => row.uid === record.uid && row.asset === record.asset)) {
    list.push({ ...record, listedAddress: address });
    index.set(id, list);
  }
}

function readOfac(xml) {
  const index = new Map();
  let addressCount = 0;
  const { header, count } = scan(xml, 'sdnList', 'sdnEntry', entry => {
    if (!entry.includes('Digital Currency Address')) return;
    // First/last names inside aliases are not the designated party's main name.
    const main = entry.split(/<\w+List>/, 1)[0];
    const uid = field(main, 'uid');
    const name = [field(main, 'firstName'), field(main, 'lastName')].filter(Boolean).join(' ');
    const programs = [...entry.matchAll(/<program>([^<]+)<\/program>/g)].map(m => decode(m[1]));
    for (const [id] of entry.matchAll(/<id>[\s\S]*?<\/id>/g)) {
      const type = field(id, 'idType');
      if (!type.startsWith('Digital Currency Address')) continue;
      const asset = /^Digital Currency Address\s*-\s*([a-z0-9._-]+)$/i.exec(type)?.[1].toUpperCase();
      const address = field(id, 'idNumber');
      check(asset && address && address.length <= 256 && !/\s/.test(address) && /^\d+$/.test(uid) && name);
      add(index, address, {
        uid, name, asset, programs,
        url: 'https://sanctionssearch.ofac.treas.gov/Details.aspx?id=' + uid
      });
      addressCount++;
    }
  });
  check(count === Number(field(header, 'Record_Count')) && addressCount > 0);
  // Fail closed if an identifier moved to a different XML structure.
  check(addressCount === (xml.match(/<idType>\s*Digital Currency Address/gi) || []).length);
  return { index, addressCount, recordCount: count, publishedAt: listDate(field(header, 'Publish_Date'), false) };
}

function readUk(xml) {
  const index = new Map();
  let addressCount = 0;
  const { header, count } = scan(xml, 'Designations', 'Designation', entry => {
    if (!entry.includes('<OtherInformation>')) return;
    const info = field(entry, 'OtherInformation');
    if (!/(?:crypto|digital\s+(?:currency\s+)?address|wallet|bitcoin|ethereum|tron\s+address)/i.test(info)) return;
    // UKSL uses free text. Only match complete address-like tokens in Other
    // Information, and always present these as mentions requiring manual review.
    const tokens = info.matchAll(/\b(?:0[xX][a-fA-F0-9]{40}|bc1[a-z0-9]{11,87}|BC1[A-Z0-9]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34}|[1-9A-HJ-NP-Za-km-z]{32,44})\b/g);
    const uid = field(entry, 'UniqueID'), type = field(entry, 'IndividualEntityShip');
    const primary = [...entry.matchAll(/<Name>[\s\S]*?<\/Name>/g)].find(([n]) => field(n, 'NameType') === 'Primary Name');
    const name = primary ? [1, 2, 3, 4, 5, 6].map(n => field(primary[0], 'Name' + n)).filter(Boolean).join(' ') : '';
    for (const match of tokens) {
      check(/^[a-z0-9]+$/i.test(uid) && /^(Individual|Entity|Ship)$/.test(type) && name);
      const prefix = info.slice(Math.max(0, match.index - 18), match.index);
      const asset = /\b(ETH|BNB|XBT|BTC|USDT|USDC|TRX|SOL|ARB|OP)\s*:?\s*$/i.exec(prefix)?.[1].toUpperCase() || '';
      add(index, Buffer.from(match[0]).toString(), {
        uid, name, asset, programs: [field(entry, 'RegimeName')],
        url: 'https://search-uk-sanctions-list.service.gov.uk/designations/' + uid + '/' + type
      });
      addressCount++;
    }
  });
  check(addressCount > 0);
  return { index, addressCount, recordCount: count, publishedAt: listDate(field(header, 'DateGenerated'), true) };
}

// Historical advisory I-022625-PSA, not a continuing attribution feed.
// Index only the explicitly labelled Ethereum list. Changes to the document's
// structure or cardinality require review before this source can report results.
function readBybit(html) {
  check(typeof html === 'string' && html.length < 500000 && /<\/html>\s*$/i.test(html));
  const page = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  check(/<p>\s*Alert Number:\s*I-022625-PSA\s*<\/p>/i.test(page) &&
    /<time\s+datetime=["']2025-02-26T/i.test(page) &&
    /<h1>[^<]*\bBybit Hack\s*<\/h1>/i.test(page));
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(page)?.[1];
  check(main && (main.match(/<ul\s+class=["']addresses["']\s*>/gi) || []).length === 1);
  const body = /<p>\s*The following Ethereum addresses\b[^<]*<\/p>\s*<ul\s+class=["']addresses["']\s*>([\s\S]*?)<\/ul>/i.exec(main)?.[1];
  check(body);
  const index = new Map();
  let count = 0;
  const remainder = body.replace(/<li>\s*(0x[0-9a-f]{40})\s*<\/li>/gi, (_, address) => {
    add(index, address, { uid: 'I-022625-PSA', asset: 'ETH', historical: true });
    count++;
    return '';
  });
  check(!remainder.trim() && count === 51 && index.size === count);
  return { index, recordCount: count, addressCount: count, publishedAt: '2025-02-26' };
}

function readArchive(rows) {
  // Pinned v1.1.0 dataset, not Ransomwhere's continuously changing API.
  check(Array.isArray(rows) && rows.length === 11178);
  const index = new Map();
  for (const row of rows) {
    check(row?.blockchain === 'bitcoin' && typeof row.address === 'string' &&
      (SEGWIT.test(row.address) || /^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(row.address)));
    const family = typeof row.family === 'string' ? row.family.trim().slice(0, 100) : '';
    add(index, row.address, { asset: 'BTC', family });
  }
  check(index.size === rows.length);
  return { index, recordCount: rows.length, addressCount: rows.length, publishedAt: '2024-10-27' };
}

// Share in-flight requests. A failed refresh never silently becomes a clear
// result. Retain a maximum 24-hour-old cached sanctions snapshot, marked stale.
async function load(request, feed) {
  if (!caches.has(request)) caches.set(request, new Map());
  const cache = caches.get(request);
  if (!cache.has(feed.id)) cache.set(feed.id, {});
  const state = cache.get(feed.id);
  if (state.pending) return state.pending;
  const now = Date.now();
  if (state.value && now < state.until) return state.value;
  state.pending = Promise.resolve().then(async () => {
    try {
      const archive = feed.id === 'ransomwhere';
      const advisory = feed.id === 'ic3-bybit';
      const data = await request(feed.file || feed.url, {
        timeout: advisory ? 10000 : 25000, maxBytes: advisory ? 500000 : archive ? 8000000 : 64000000,
        format: archive ? 'json' : 'text',
        headers: { Accept: advisory ? 'text/html' : archive ? 'application/json, application/octet-stream' : 'application/xml, text/xml, */*' }
      });
      const parsed = feed.parse(data);
      check(!state.lastGood || parsed.publishedAt >= state.lastGood.publishedAt);
      const checkedAt = new Date().toISOString();
      state.lastGood = { ...parsed, checkedAt };
      state.value = state.lastGood;
      state.until = archive ? Infinity : Date.now() + 6 * HOUR;
    } catch (err) {
      const detail = err instanceof InvalidFeed ? 'Feed validation failed.' :
        Number.isInteger(err?.status) ? 'Download failed (HTTP ' + err.status + ').' : 'Download failed or timed out.';
      const stale = state.lastGood && Date.now() - Date.parse(state.lastGood.checkedAt) < 24 * HOUR;
      state.value = stale ? { ...state.lastGood, warning: detail } : { error: detail };
      state.until = Date.now() + 30000;
    } finally {
      state.pending = null;
    }
    return state.value;
  });
  return state.pending;
}

function feeds(chain) {
  return FEEDS.filter(feed => !feed.chain || feed.chain === chain);
}

async function warm(request, chain) {
  await Promise.allSettled(feeds(chain).map(feed => load(request, feed)));
}

function finding(feed, item, chain, address, relationship, snapshot) {
  const scope = chainSymbols[chain]?.includes(item.asset) ? 'chain' : 'address-only';
  const archive = feed.id === 'ransomwhere';
  const lead = relationship === 'peer' ? 'Peer' : 'Address';
  const context = item.asset ? ' (' + item.asset + ')' : '';
  const advisory = feed.id === 'ic3-bybit';
  const title = advisory ? lead + ' in 2025 FBI Bybit advisory (ETH)' :
    archive ? lead + ' in historical ransomware reports' :
    lead + (feed.id === 'uk' ? ' mentioned in UK list' : ' in OFAC identifier field') + context;
  let detail;
  if (advisory) {
    detail = 'The FBI listed this Ethereum address in its February 26, 2025 notice about the Bybit theft (I-022625-PSA). ' +
      'This historical mention does not establish current control or wrongdoing by a counterparty.';
  } else if (archive) {
    detail = 'Ransomwhere v1.1.0, October 2024.' + (item.family ? ' Reported family label — ' + item.family + '.' : '') +
      ' Crowdsourced report. Verify independently.';
  } else {
    detail = item.name + ' · ' + item.uid + ' · ' + item.programs.join(', ') + '.';
    if (scope !== 'chain') detail += ' Address text matches. The record does not confirm this network.';
    if (feed.id === 'uk') detail += ' Review the Other Information field for context.';
  }
  if (snapshot.warning) detail += ' Cached data. Refresh failed.';
  return {
    ...item, sourceId: feed.id, address, title, detail, url: item.url || feed.url,
    scope, relationship, publishedAt: snapshot.publishedAt, checkedAt: snapshot.checkedAt
  };
}

async function screen({ address, chain, peers = [], request }) {
  const targets = new Map([[key(address), address]]);
  for (const peer of peers) {
    if (typeof peer === 'string' && peer && !targets.has(key(peer))) targets.set(key(peer), peer);
  }
  const selected = feeds(chain);
  const snapshots = await Promise.all(selected.map(feed => load(request, feed)));
  const findings = [];
  const sources = selected.map((feed, i) => {
    const { id, name, url, credit, license } = feed;
    const snapshot = snapshots[i];
    const source = { id, name, url, credit, license };
    if (snapshot.error) return { ...source, status: 'error', detail: snapshot.error + ' Screening unavailable.' };
    const { index, publishedAt, checkedAt, recordCount, addressCount, warning } = snapshot;
    const peerCount = targets.size - 1;
    const first = findings.length;
    for (const [id, target] of targets) {
      for (const item of index.get(id) || []) {
        findings.push(finding(feed, item, chain, target, target === address ? 'direct' : 'peer', snapshot));
      }
    }
    const hitCount = findings.length - first;
    const detail = (warning ? 'Stale cache. ' + warning + ' ' : '') +
      publishedAt + ' · ' + addressCount.toLocaleString('en-US') + ' ' + feed.label +
      ' · subject + ' + peerCount + (peerCount === 1 ? ' peer' : ' peers') + ' · ' +
      hitCount + (hitCount === 1 ? ' match' : ' matches');
    return {
      ...source, status: warning ? 'partial' : 'ok', detail,
      publishedAt, checkedAt, recordCount, addressCount, peerCount, hitCount
    };
  });
  return { sources, findings };
}

module.exports = { screen, warm };
