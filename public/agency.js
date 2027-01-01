'use strict';

// Local screening only. Never look up, upload or navigate to a list entry.
const agencyTools = (() => {
  let selected = '';
  const entries = () => Array.isArray(saved.agency) ? saved.agency : [];
  const validChain = chain => typeof chain === 'string' && Object.hasOwn(NETWORKS, chain);
  function normalize(value, chain) {
    if (!validChain(chain) || typeof value !== 'string' || !/^[A-Za-z0-9.:@_+\/-]{5,200}$/.test(value)) return null;
    const config = NETWORKS[chain];
    if (config.family === 'EVM') return /^0x[0-9a-f]{40}$/i.test(value) ? value.toLowerCase() : null;
    if (chain === 'aptos' || chain === 'sui') return /^0x[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : null;
    if (/^(?:0x)?[\da-f]{64}$/i.test(value) || /^(?:5[HKJ][1-9A-HJ-NP-Za-km-z]{49}|[KL][1-9A-HJ-NP-Za-km-z]{51})$/.test(value)) return null;
    if (chain === 'near') return value.length <= 64 && /^[a-z0-9]+(?:[-_.][a-z0-9]+)*\.near$/.test(value) ? value : null;
    if (chain === 'hedera') return /^0\.0\.[1-9]\d{0,14}$/.test(value) ? value : null;
    if (chain === 'ton' && /^(?:0|-1):[a-f\d]{64}$/i.test(value)) return value.toUpperCase();
    if (chain === 'ton') return /^[\w+/-]{48}$/.test(value) ? value.replace(/\+/g,'-').replace(/\//g,'_') : null;
    const prefix = config.family === 'Cosmos SDK' ? config.prefix + '1' :
      ({bitcoin:'bc1',litecoin:'ltc1',cardano:'addr1'})[chain];
    if (prefix && value.toLowerCase().startsWith(prefix)) {
      if (value !== value.toUpperCase() && value !== value.toLowerCase()) return null;
      return value.length >= 14 && /^[023456789acdefghjklmnpqrstuvwxyz]+$/i.test(value.slice(prefix.length)) ? value.toLowerCase() : null;
    }
    if (config.family === 'Cosmos SDK' || chain === 'cardano') return null;
    if (chain === 'bitcoincash') {
      if (value !== value.toUpperCase() && value !== value.toLowerCase()) return null;
      const payload = value.toLowerCase().replace(/^bitcoincash:/, '');
      return /^[qp][a-z0-9]{41}$/.test(payload) ? 'bitcoincash:' + payload : null;
    }
    const formats = {
      bitcoin:/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/, tron:/^T[1-9A-HJ-NP-Za-km-z]{33}$/,
      xrp:/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/, stellar:/^G[A-Z2-7]{55}$/, algorand:/^[A-Z2-7]{58}$/,
      solana:/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, litecoin:/^[LM][1-9A-HJ-NP-Za-km-z]{25,34}$/,
      dogecoin:/^[D9A][1-9A-HJ-NP-Za-km-z]{25,34}$/, dash:/^[X7][1-9A-HJ-NP-Za-km-z]{25,34}$/,
      tezos:/^(tz[1-4]|KT1)[1-9A-HJ-NP-Za-km-z]{33}$/, polkadot:/^1[1-9A-HJ-NP-Za-km-z]{44,48}$/,
      kusama:/^[1-9A-HJ-NP-Za-km-z]{45,49}$/
    };
    return formats[chain]?.test(value) ? value : null;
  }
  const clean = label => typeof label === 'string' ? label.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim() : '';
  function parse(text, chain) {
    if (!validChain(chain)) throw Error('Choose a network.');
    const found = new Map();
    for (const [i, raw] of text.split(/\r?\n/).entries()) {
      if (!raw.trim()) continue;
      const fields = /^(\S+?)(?:\s*[,|\t]\s*|\s+)(.*)$/.exec(raw.trim());
      const address = normalize(fields ? fields[1] : raw.trim(), chain);
      const label = clean(fields?.[2]);
      if (!address) throw Error('Check the public address and network on line ' + (i + 1) + '.');
      if (label.length > 120) throw Error('Shorten the label on line ' + (i + 1) + ' to 120 characters.');
      if (found.has(address)) throw Error('Duplicate address on line ' + (i + 1) + '.');
      found.set(address, { chain, address, label });
    }
    return [...found.values()];
  }
  function hits(d) {
    if (!d || d.demo || !validChain(d.chain)) return [];
    const subject = normalize(d.address, d.chain);
    if (!subject) return [];
    const list = new Map();
    for (const row of entries()) {
      if (row?.chain !== d.chain) continue;
      const key = normalize(row.address, d.chain);
      if (key) list.set(key, clean(row.label).slice(0,120));
    }
    if (!list.size) return [];
    const result = [];
    function match(value, relationship, tx) {
      const key = normalize(value, d.chain);
      if (!key || !list.has(key)) return;
      const label = list.get(key);
      list.delete(key);
      result.push({
        sourceId:'agency', scope:'chain', relationship, address:value,
        title: (relationship === 'direct' ? 'Address' : 'Counterparty') + ' on agency list',
        detail: (label ? label + ' · ' : '') + 'Exact local match on ' + NETWORKS[d.chain].name +
          '. Verify the list entry and transaction context before drawing conclusions.',
        ...(tx?.hash ? { hash:tx.hash } : {})
      });
    }
    match(d.address, 'direct');
    for (const rows of [d.transactions, d.tokenTransfers]) {
      if (!Array.isArray(rows)) continue;
      for (const tx of rows) {
        if (!list.size) return result;
        if (tx?.status !== 'confirmed' || !['in','out'].includes(tx.direction) || !tx.peer) continue;
        const amount = tx.peerAmount ?? tx.amount;
        if (!['number','string'].includes(typeof amount) || !/^\d+(?:\.\d+)?$/.test(String(amount)) || !/[1-9]/.test(amount)) continue;
        match(tx.peer, 'peer', tx);
      }
    }
    return result;
  }
  function view() {
    const networks = Object.entries(NETWORKS).sort((a,b) => a[1].name.localeCompare(b[1].name));
    if (!validChain(selected)) selected = typeof D !== 'undefined' && validChain(D?.chain) ? D.chain : 'ethereum';
    const counts = new Map(), lines = [];
    for (const row of entries()) {
      if (!validChain(row?.chain) || typeof row.address !== 'string') continue;
      counts.set(row.chain, (counts.get(row.chain) || 0) + 1);
      if (row.chain === selected) lines.push(row.address + (row.label ? ' | ' + clean(row.label) : ''));
    }
    return heading('Agency list', 'Screen wallets and confirmed counterparties against your own network-specific records.') +
      `<section class="card prose"><h2>Local records <em>${entries().length}</em></h2>
      <p>Choose one network and enter one public address per line. Add an optional label after a vertical bar. Saving replaces only this network’s list. Remove a line to delete an entry.</p>
      <form id="agencyEditor" class="stack" autocomplete="off">
        <label>Network<select name="network" id="agencyNetwork">${networks.map(([key,c]) =>
          `<option value="${esc(key)}" ${key === selected ? 'selected' : ''}>${esc(c.name)} · ${esc(c.symbol)} (${counts.get(key) || 0})</option>`).join('')}</select></label>
        <label>Public addresses and labels<textarea id="agencyLines" name="lines" rows="8" spellcheck="false" autocapitalize="none" placeholder="Public address | Case reference">${esc(lines.join('\n'))}</textarea></label>
        <p class="hint">Only basic address formats are checked here. Verify checksums and network assignments independently. Never paste private keys or recovery phrases.</p>
        <div class="row"><button class="btn primary" type="submit">Save network list</button><button class="btn" type="reset">Discard edits</button></div>
      </form></section>
      <section class="card prose"><h2>How local screening works</h2>
      <p>Addresses match on the selected network only. Peer checks use confirmed positive transfers with an identified counterparty. A match is a lead for review.</p>
      <p>Entries stay in this browser profile without encryption. Matching sends no requests. Labels can appear in exported findings. Limit labels to case references and use a trusted device.</p></section>`;
  }
  function replace(text, chain) {
    const next = parse(text, chain);
    const previous = entries();
    const other = previous.filter(row => row?.chain !== chain);
    const keys = new Set(next.map(row => row.address));
    const removed = previous.filter(row => row?.chain === chain && !keys.has(row.address)).length;
    if (removed && !confirm('Remove ' + removed + ' saved address entries from ' + NETWORKS[chain].name + '?')) return false;
    saved.agency = other.concat(next);
    let success = false;
    try { success = persist() === true; }
    catch { /* Roll back on blocked or full storage. */ }
    if (!success) {
      saved.agency = previous;
      throw Error('Could not save the list. Previous entries are unchanged. Check browser storage.');
    }
    return true;
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('change', e => {
      if (e.target.id !== 'agencyNetwork' || !validChain(e.target.value)) return;
      const lines = document.getElementById('agencyLines');
      if (lines.value !== lines.defaultValue && !confirm('Discard unsaved edits and switch networks?')) {
        e.target.value = selected;
        return;
      }
      selected = e.target.value;
      render();
    });
    document.addEventListener('submit', e => {
      if (e.target.id !== 'agencyEditor') return;
      e.preventDefault();
      try {
        if (!replace(e.target.elements.lines.value, selected)) return;
        render();
        toast('Agency list saved for ' + NETWORKS[selected].name + '.');
      } catch (err) { toast(err.message); }
    });
  }
  return { hits, view, parse, replace };
})();
function agencyView() { return agencyTools.view(); }
function agencyHits(d) { return agencyTools.hits(d); }
if (typeof module !== 'undefined' && module.exports) module.exports = agencyTools;
