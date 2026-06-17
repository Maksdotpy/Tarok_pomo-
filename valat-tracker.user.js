// ==UserScript==
// @name         Valat.si - Sledilnik kart
// @namespace    https://valat.si
// @version      5.0
// @description  Sledenje kartam - odpre stevec kart v novem tabu
// @match        https://valat.si/*
// @match        https://www.valat.si/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------
  // Tampermonkey del - valat.si
  // ---------------------------------------------------------------

  const STACK_TO_PID = {
    stack0: 'self',
    stack1: 'player1',
    stack2: 'player2',
    stack3: 'player3',
  };

  let trackerTab = null;
  let bc = null;

  function getCardName(img) {
    const alt = img.getAttribute('alt');
    if (alt && alt.trim()) return alt.trim();
    const src = img.getAttribute('src') || '';
    try {
      const decoded = decodeURIComponent(src);
      const filename = decoded.split('/').pop().replace(/\.[^.]+$/, '');
      if (filename && filename.trim()) return filename.trim();
    } catch (e) {
      const filename = src.split('/').pop().split('?')[0].replace(/\.[^.]+$/, '');
      if (filename && filename.trim()) return filename.trim();
    }
    return null;
  }

  const TRACKER_URL = 'http://127.0.0.1:5500/tarok.html';

  function openTrackerTab() {
    // Odpri lokalno stran (Live Server mora biti zagnan)
    trackerTab = window.open(TRACKER_URL, 'valat-tracker');
    bc = new BroadcastChannel('valat-tracker');
    console.log('[VT] Tracker tab odprt:', TRACKER_URL);
  }

  function send(msg) {
    if (!bc) return;
    bc.postMessage(msg);
  }

  // ---------------------------------------------------------------
  // Tracker logika
  // ---------------------------------------------------------------

  const played = { player1: [], player2: [], player3: [], self: [] };
  const playedSet = { player1: new Set(), player2: new Set(), player3: new Set(), self: new Set() };
  const stackCurrent = { stack0: null, stack1: null, stack2: null, stack3: null };
  const roundMeta = { handWasEmpty: false };

  let talonCards = [];
  let talonLogged = false;

  function resetRound(reason = 'Nova runda') {
    ['player1','player2','player3','self'].forEach(pid => {
      played[pid].length = 0;
      playedSet[pid].clear();
    });
    Object.keys(stackCurrent).forEach(k => stackCurrent[k] = null);
    talonCards = [];
    talonLogged = false;
    roundMeta.handWasEmpty = false;

    console.clear();
    console.log('[VT] ' + reason);

    send({ type: 'reset' });
    renderPanel();
  }

  function logNewCard(pid, card) {
    if (playedSet[pid].has(card)) return;
    console.log('[VT] ' + pid + ' ' + card);
    playedSet[pid].add(card);
    played[pid].push(card);
    send({ type: 'card', card, pid });
    renderPanel();
  }

  // ---------------------------------------------------------------
  // Mini panel na valat.si (majhen, da ne moti)
  // ---------------------------------------------------------------
  function createPanel() {
    if (document.getElementById('vt-panel')) return;
    const style = document.createElement('style');
    style.textContent = `
      #vt-panel{position:fixed;top:80px;right:10px;width:200px;background:#1a1a1a;border:1px solid #333;border-radius:8px;z-index:999999;font-family:Arial,sans-serif;font-size:11px;color:white;box-shadow:0 4px 15px rgba(0,0,0,.4)}
      #vt-header{background:#2c3e50;padding:6px 8px;font-weight:bold;border-radius:8px 8px 0 0;display:flex;justify-content:space-between;align-items:center}
      #vt-open-btn{font-size:10px;cursor:pointer;background:#3498db;border:none;color:white;border-radius:3px;padding:2px 6px}
      #vt-body{padding:6px 8px;line-height:1.7}
    `;
    document.head.appendChild(style);
    const panel = document.createElement('div');
    panel.id = 'vt-panel';
    panel.innerHTML = `
      <div id="vt-header">
        Valat tracker
        <button id="vt-open-btn" onclick="document.getElementById('vt-open-btn').textContent='...'">Odpri</button>
      </div>
      <div id="vt-body"></div>
    `;
    document.body.appendChild(panel);

    document.getElementById('vt-open-btn').addEventListener('click', () => {
      if (!trackerTab || trackerTab.closed) {
        openTrackerTab();
        document.getElementById('vt-open-btn').textContent = 'Odprt';
      } else {
        trackerTab.focus();
      }
    });
  }

  function renderPanel() {
    const body = document.getElementById('vt-body');
    if (!body) return;
    const talonStr = talonCards.length > 0 ? talonCards.join(', ') : '-';
    body.innerHTML = `
      <b>Talon:</b> ${talonStr}<br>
      <b>Manca:</b> ${played.player1.join(', ') || '-'}<br>
      <b>Niko:</b> ${played.player2.join(', ') || '-'}<br>
      <b>Petra:</b> ${played.player3.join(', ') || '-'}<br>
      <b>Jaz:</b> ${played.self.join(', ') || '-'}
    `;
  }

  // ---------------------------------------------------------------
  // Opazovanje igre
  // ---------------------------------------------------------------
  function getCards(container, filterOwn = false) {
    if (!container) return new Set();
    const cards = new Set();
    container.querySelectorAll('img').forEach(img => {
      if (filterOwn && img.classList.contains('own')) return;
      const name = getCardName(img);
      if (name) cards.add(name);
    });
    return cards;
  }

  function checkStacks() {
    Object.keys(STACK_TO_PID).forEach(stackId => {
      const stack = document.getElementById(stackId);
      if (!stack) return;
      const img = stack.querySelector('img');
      const card = img ? getCardName(img) : null;
      if (card !== stackCurrent[stackId]) {
        stackCurrent[stackId] = card;
        if (card) logNewCard(STACK_TO_PID[stackId], card);
      }
    });
  }

  function logHand() {
    const handEl = document.querySelector('#hand');
    if (!handEl) return;
    const cards = [];
    handEl.querySelectorAll('img').forEach(img => {
      if (img.classList.contains('own')) return;
      const card = getCardName(img);
      if (card) cards.push(card);
    });
    if (cards.length > 0) console.log('[VT] Roka: ' + cards.join(', '));
  }

  function checkTalon() {
    if (talonLogged) return;
    const talon = document.querySelector('#talon');
    if (!talon || !talon.classList.contains('show')) return;
    const allImgs = Array.from(talon.querySelectorAll('img'));
    if (allImgs.length < 6) return;
    const disabledImgs = allImgs.filter(img => img.classList.contains('disabled'));
    if (disabledImgs.length === 0) return;

    const discarded = disabledImgs.map(img => getCardName(img)).filter(Boolean);
    if (discarded.length > 0) {
      talonLogged = true;
      talonCards = discarded;
      console.log('[VT] Talon: ' + discarded.join(', '));
      logHand();
      send({ type: 'talon', cards: discarded });
      renderPanel();
    }
  }

  function maybeResetRound() {
    const handEl = document.querySelector('#hand');
    if (!handEl) return;
    const handCount = getCards(handEl, true).size;
    const hasPlayedCards = Object.values(played).some(arr => arr.length > 0);
    if (handCount === 0) { roundMeta.handWasEmpty = true; return; }
    if (roundMeta.handWasEmpty && handCount >= 6 && hasPlayedCards) resetRound();
  }

  function observeHand() {
    const el = document.querySelector('#hand');
    if (!el) return;
    new MutationObserver(() => maybeResetRound())
      .observe(el, { childList: true, subtree: true });
  }

  function observeDesk() {
    const desk = document.querySelector('#desk');
    if (!desk) { console.warn('[VT] Ni #desk'); return; }
    new MutationObserver(() => { maybeResetRound(); checkStacks(); })
      .observe(desk, { childList: true, subtree: true });
  }

  function observeTalon() {
    const windows = document.querySelector('#windows');
    if (!windows) { console.warn('[VT] Ni #windows'); return; }
    new MutationObserver(() => checkTalon())
      .observe(windows, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  function init() {
    createPanel();
    resetRound('Valat tracker pripravljen');
    observeHand();
    observeDesk();
    observeTalon();

    // Odpri tracker tab avtomatsko
    openTrackerTab();
    document.getElementById('vt-open-btn').textContent = 'Odprt';

    renderPanel();
  }

  const boot = setInterval(() => {
    if (document.body) { clearInterval(boot); setTimeout(init, 1500); }
  }, 300);

})();
