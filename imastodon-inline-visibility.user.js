// ==UserScript==
// @name         imastodon 公開範囲・引用ワンクリック切り替え
// @namespace    https://github.com/elys0912
// @version      4.0.0
// @author       elys0912
// @license      MIT AND Apache-2.0
// @homepageURL  https://github.com/elys0912/imastodon-inline-visibility
// @supportURL   https://github.com/elys0912/imastodon-inline-visibility/issues
// @downloadURL  https://github.com/elys0912/imastodon-inline-visibility/releases/latest/download/imastodon-inline-visibility.user.js
// @updateURL    https://github.com/elys0912/imastodon-inline-visibility/releases/latest/download/imastodon-inline-visibility.user.js
// @description  投稿欄の公開範囲メニューと引用の設定メニューを、ワンクリックで切り替えられるアイコンボタン列に置き換えます（Mastodon 5+）
// @match        https://imastodon.net/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // icon: ICON_PATHS のキー / label: 選択中だけ表示する短い名前 / title: ツールチップ
  // title の文言は本家（Mastodon 5 系）の ja.json に合わせる。label は短さを優先した独自の名前
  const VISIBILITY = [
    { value: 'public', icon: 'public', label: '公開', title: '公開：Mastodon の内外を問わず誰でも' },
    { value: 'unlisted', icon: 'quiet', label: '検索非表示', title: '検索非表示（ひかえめ）：公開（検索には表示しない）。おすすめのフィードにも適用されます' },
    { value: 'private', icon: 'lock', label: 'フォロワー', title: 'フォロワー（＋メンション先）' },
    { value: 'direct', icon: 'at', label: 'DM', title: 'DM（非公開メッセージ）：返信先を含むメンション先が閲覧できます。暗号化されません。' },
  ];
  const QUOTE = [
    { value: 'public', icon: 'quote', label: '誰でも', title: '引用できるユーザー：誰でも' },
    { value: 'followers', icon: 'group', label: 'フォロワー', title: '引用できるユーザー：フォロワー' },
    { value: 'nobody', icon: 'quoteOff', label: '自分のみ', title: '引用できるユーザー：自分のみ' },
  ];

  // 本家（imas/mastodon）の投稿欄の CSS Modules の class 名。名前はハッシュではなく、置き場のディレクトリ名・ファイル名と
  // 元の class 名から作られる（vite.config.mts の generateScopedName）。features/compose/styles.module.scss の
  // root・toolbar・flexGrowWrap と、components/button/styles.module.scss の iconOnly に当たる。
  // 本家がファイルを動かすと名前が変わり、投稿欄が見つからなくなる（ボタン列を出さず本家のままになる）
  const COMPOSE_FORM_SELECTOR = 'form[role="dialog"]._feat_compose__root';
  const TOOLBAR_CLASS = '_feat_compose__toolbar';
  // ツールバーの左側のまとまり。先頭が公開範囲メニュー、その次がお気に入りタグ
  const TOOLBAR_LEFT_CLASS = '_feat_compose__flexGrowWrap';
  // ツールバーの中でアイコンだけのボタンは設定（歯車）ボタンだけ。中身は引用できるユーザーの選択だけ
  const ICON_ONLY_BUTTON_CLASS = '_comp_button__iconOnly';

  // Node.ELEMENT_NODE の値。node のテストには Node が無いため値で持つ。
  // テストが使う hasAddedElement から参照するので、下の分岐より前で宣言する
  const ELEMENT_NODE = 1;

  // 本家（imas/mastodon）の Redux の値。本家が名前を変えると切り替え・判定が効かなくなる。
  // キーは reducers/compose.js の compose の state、action type は actions/compose_typed.ts の
  // changeComposeVisibility・setComposeQuotePolicy による。
  // 引用元の ID のキーは、テストが使う needsRead から参照するので、下の分岐より前で宣言する
  const QUOTED_STATUS_ID_KEY = 'quoted_status_id';
  const VISIBILITY_CHANGE_ACTION = 'compose/visibility_change';
  const SET_QUOTE_POLICY_ACTION = 'compose/setQuotePolicy';

  // 選択肢を移るキーと、移る向き（1 は次、-1 は前）。radiogroup の決まり（WAI-ARIA）どおり、↑↓ も ←→ と同じに扱う。
  // テストが使う arrowStep から参照するので、下の分岐より前で宣言する
  const ARROW_STEPS = new Map([
    ['ArrowRight', 1],
    ['ArrowDown', 1],
    ['ArrowLeft', -1],
    ['ArrowUp', -1],
  ]);

  // node のテスト（test/）から読み込まれたときは、DOM に触れない判定の関数だけを渡す
  if (typeof document === 'undefined') {
    module.exports = { VISIBILITY, QUOTE, groupStates, hasKnownValues, findVisibilityMenu, needsRead, hasAddedElement, arrowStep };
    return;
  }

  // ---- Redux store を React の内部から拾う ----
  let store = null;
  let unsubscribe = null;
  // 状態を読めなくなったら true（以後は何もせず、本家のメニューに任せる）
  let stopped = false;

  // 要素 el から React の fiber を親へたどり、props に Redux store を持つものを探す。見つからなければ null
  function locateStore(el) {
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    let fiber = key ? el[key] : null;
    while (fiber) {
      const candidate = fiber.memoizedProps && fiber.memoizedProps.store;
      if (candidate && typeof candidate.dispatch === 'function' && typeof candidate.getState === 'function') {
        return candidate;
      }
      fiber = fiber.return;
    }
    return null;
  }

  // store を返す。初めて見つけたときに記録して購読を始める。見つからないとき・停止後は null
  function connectStore(el) {
    if (stopped) return null;
    if (store) return store;
    const found = locateStore(el);
    if (!found) return null;

    store = found;
    unsubscribe = store.subscribe(syncAll);
    return store;
  }

  // ---- スタイル ----
  // 差し込むボタン列の外枠のクラス。下の CSS の .tm-vis-wrap と合わせる
  const WRAP_CLASS = 'tm-vis-wrap';

  // ボタン列はツールバーの先頭に置き、1 段目をまるごと使う（本家のお気に入りタグと言語は 2 段目に回る）。
  // 本家の公開範囲メニューと設定ボタンは、ボタン列があるツールバーの中だけ CSS で隠す。
  // 設定ボタンは公開範囲が DM の間だけ消えて、戻ると作り直されるため、要素ごとの style ではなく CSS で隠す。
  // ボタン列を外せば（stop）、本家のメニューは CSS が外れて元に戻る
  // 色は本家の tonal ボタン（components/button/styles.module.scss）と同じ変数を使い、テーマに追従する。
  // 選択中は、本家のメニューを開いたボタンと同じ反転色にする
  const style = document.createElement('style');
  style.textContent = `
    .${TOOLBAR_CLASS} > .${WRAP_CLASS} { display: flex; flex: 1 0 100%; flex-wrap: wrap; gap: 8px; }
    .${TOOLBAR_CLASS}:has(> .${WRAP_CLASS}) > .${TOOLBAR_LEFT_CLASS} > div:first-child,
    .${TOOLBAR_CLASS}:has(> .${WRAP_CLASS}) > button.${ICON_ONLY_BUTTON_CLASS} { display: none !important; }

    .tm-seg {
      display: inline-flex; align-items: center; gap: 2px;
      height: 32px; box-sizing: border-box; padding: 2px; border-radius: 999px;
      background: color-mix(in srgb, var(--color-text-primary, currentColor) 4%, transparent);
      color: var(--color-text-primary, inherit);
    }
    .tm-seg.tm-disabled { opacity: .5; }
    .tm-seg > button {
      display: inline-flex; align-items: center; gap: 4px;
      height: 28px; margin: 0; padding: 0 6px; border: 0; border-radius: 999px;
      background: transparent; color: inherit;
      font: inherit; font-size: 14px; font-weight: 600; line-height: normal; white-space: nowrap;
      cursor: pointer;
    }
    .tm-seg > button .icon { width: 20px; height: 20px; flex: 0 0 auto; }
    .tm-seg > button .tm-label { display: none; }
    .tm-seg > button:hover:not(:disabled) { background: color-mix(in srgb, currentColor 10%, transparent); }
    .tm-seg > button[aria-checked="true"] {
      padding: 0 10px 0 6px;
      background: var(--color-bg-inverted, currentColor);
      color: var(--color-text-inverted, Canvas);
    }
    .tm-seg > button[aria-checked="true"] .tm-label { display: inline; }
    .tm-seg > button:disabled { cursor: not-allowed; }
    .tm-seg > button:disabled:not([aria-checked="true"]) { opacity: .35; }
    .tm-seg > button:focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }
  `;
  addStyle(style);

  // Mastodon は CSP でインラインの <style> を禁止しているため、そのままでは CSS が一切効かない。
  // ページが使っている nonce を借りる方法と、CSP の対象外の Constructable Stylesheet の二段構えで適用する。
  function addStyle(styleEl) {
    const nonceEl = document.querySelector('style[nonce], script[nonce], link[nonce]');
    const nonce = nonceEl && (nonceEl.nonce || nonceEl.getAttribute('nonce'));
    if (nonce) styleEl.nonce = nonce;
    document.head.appendChild(styleEl);
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(styleEl.textContent);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } catch (e) {
      console.warn('[tm-vis] スタイルの適用に失敗しました', e);
    }
  }

  // ---- 状態の読み出し ----
  // 読むのは compose と、引用中の引用元（statuses）だけ。ほかの値を読むように足したら、needsRead も合わせて直す
  function readState(state) {
    const compose = state.compose;
    const quotedId = compose.get(QUOTED_STATUS_ID_KEY);
    // 本家は値が未設定（null）の間、既定値を表示する（features/compose/components/selectors.ts）
    return {
      privacy: compose.get('privacy') ?? compose.get('default_privacy'),
      quotePolicy: compose.get('quote_policy') ?? compose.get('default_quote_policy'),
      isEditing: compose.get('id') != null,
      quotedId,
      quotedVis: quotedId ? state.statuses.getIn([quotedId, 'visibility']) : null,
    };
  }

  // ---- 本家と同じ制限 ----
  // 投稿欄の状態（readState の戻り値）から、ボタン列ごとに、選択中の値（current）・選べない値（isDisabled）・列ごと選べないか（groupDisabled）を返す
  function groupStates(composeState) {
    const quoteLocked = composeState.privacy === 'private' || composeState.privacy === 'direct';
    return {
      vis: {
        current: composeState.privacy,
        isDisabled: (v) => {
          // 非公開投稿の自己引用では、公開・ひかえめにできない
          const isWideningPrivateSelfQuote = composeState.quotedVis === 'private' && (v === 'public' || v === 'unlisted');
          // 引用中の DM 化は、Mastodon 本体の変換処理を再現しないため不可
          const isDirectWhileQuoting = !!composeState.quotedId && v === 'direct';
          return isWideningPrivateSelfQuote || isDirectWhileQuoting;
        },
        groupDisabled: composeState.isEditing,
      },
      quote: {
        current: quoteLocked ? 'nobody' : composeState.quotePolicy,
        isDisabled: () => false,
        groupDisabled: quoteLocked,
      },
    };
  }

  // どちらの列も、選択中の値がボタンのどれかに当たるなら true
  function hasKnownValues(states) {
    const isKnownVisibility = VISIBILITY.some((item) => item.value === states.vis.current);
    const isKnownQuote = QUOTE.some((item) => item.value === states.quote.current);
    return isKnownVisibility && isKnownQuote;
  }

  // ---- ボタン列の作成 ----
  function makeGroup(kind, ariaLabel, items, onPick) {
    const group = document.createElement('span');
    group.className = 'tm-seg';
    group.dataset.tmKind = kind;
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', ariaLabel);
    for (const item of items) {
      group.appendChild(makeButton(item, onPick));
    }
    group.addEventListener('keydown', (e) => handleArrowKey(group, e));

    return group;
  }

  function makeButton(item, onPick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.value = item.value;
    button.title = item.title;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-label', item.title);
    button.innerHTML = `${svgIcon(item.icon)}<span class="tm-label"></span>`;
    button.querySelector('.tm-label').textContent = item.label;
    button.addEventListener('click', () => {
      if (!store || button.disabled || button.getAttribute('aria-checked') === 'true') return;
      onPick(item.value);
    });

    return button;
  }

  // キーで移る向き（ARROW_STEPS）。選択肢を移るキーでなければ 0
  function arrowStep(key) {
    return ARROW_STEPS.get(key) || 0;
  }

  // ←→↑↓キーで隣の選択肢へ移り、そのまま選ぶ。端の先は反対の端に回る
  function handleArrowKey(group, e) {
    const step = arrowStep(e.key);
    if (step === 0) return;
    const buttons = [...group.querySelectorAll('button:not(:disabled)')];
    const focusedIndex = buttons.indexOf(document.activeElement);
    if (focusedIndex < 0) return;

    e.preventDefault();
    const next = buttons[(focusedIndex + step + buttons.length) % buttons.length];
    next.focus();
    next.click();
  }

  // ツールバーから、本家の公開範囲メニュー（features/compose/components/visibility.tsx の ComposeVisibility）を探す。
  // 固有の class が無いので、ツールバーの左側のまとまりの先頭の div として特定する（隠す CSS も同じ位置を指す）。
  // 形が違えば null
  function findVisibilityMenu(toolbar) {
    const left = [...toolbar.children].find((el) => el.classList.contains(TOOLBAR_LEFT_CLASS));
    const menu = left?.firstElementChild;
    return menu?.tagName === 'DIV' ? menu : null;
  }

  function inject(form) {
    const toolbar = form.querySelector(`:scope > .${TOOLBAR_CLASS}`);
    if (!toolbar || toolbar.querySelector(`:scope > .${WRAP_CLASS}`)) return;
    // 本家のメニューが見つからない（Mastodon の画面の作りが変わった等）ときは、手を出さず本家のままにする
    if (!findVisibilityMenu(toolbar)) {
      warnNoButtonOnce();
      return;
    }
    // 停止した後は stop が知らせ済みなので、store が見つからないときだけ知らせる
    if (!connectStore(form)) {
      if (!stopped) warnNoStoreOnce();
      return;
    }

    const wrap = buildWrap();
    // 状態を反映できてからボタン列を置き、本家のメニューを隠す。反映できなければ本家のメニューのままにする
    try {
      sync(wrap, readState(store.getState()));
    } catch (e) {
      stop(e);
      return;
    }

    // 置いた時点で、CSS が本家の公開範囲メニューと設定ボタンを隠す
    toolbar.prepend(wrap);
  }

  // 本家のメニューが見つからなかったことを、コンソールに知らせたか（知らせるのは 1 回だけ）
  let warnedNoButton = false;

  function warnNoButtonOnce() {
    if (warnedNoButton) return;
    warnedNoButton = true;
    console.warn('[tm-vis] 本家の公開範囲メニューが見つからないため、ボタン列を出しません');
  }

  // 本家の Redux store が見つからなかったことを、コンソールに知らせたか（知らせるのは 1 回だけ）。
  // 本家が React の内部の名前（__reactFiber$）を変えたときなどに起きる
  let warnedNoStore = false;

  function warnNoStoreOnce() {
    if (warnedNoStore) return;
    warnedNoStore = true;
    console.warn('[tm-vis] 本家の投稿欄の状態（Redux store）が見つからないため、ボタン列を出しません');
  }

  function buildWrap() {
    const wrap = document.createElement('div');
    wrap.className = WRAP_CLASS;
    wrap.append(
      makeGroup('vis', '公開範囲', VISIBILITY, (v) =>
        store.dispatch({ type: VISIBILITY_CHANGE_ACTION, payload: v, meta: { arg: v } })),
      makeGroup('quote', '引用できるユーザー', QUOTE, (v) =>
        store.dispatch({ type: SET_QUOTE_POLICY_ACTION, payload: v })),
    );

    return wrap;
  }

  // ---- ストアの状態を反映 ----
  // disabledTitle は列ごと選べないときのツールチップ
  function applyGroupState(group, { current, isDisabled, groupDisabled }, disabledTitle) {
    group.classList.toggle('tm-disabled', groupDisabled);
    group.title = groupDisabled ? disabledTitle : '';
    for (const b of group.querySelectorAll('button')) {
      const v = b.dataset.value;
      const checked = v === current;
      b.setAttribute('aria-checked', String(checked));
      b.tabIndex = checked ? 0 : -1;
      b.disabled = groupDisabled || isDisabled(v);
    }
  }

  // 選択中の値がボタンのどれにも当たらない（Mastodon が公開範囲の値を足した等）ときは例外を投げる。
  // 呼び出し側が stop し、今の公開範囲が画面から分からなくならないよう本家のメニューに戻す
  function sync(wrap, composeState) {
    const states = groupStates(composeState);
    if (!hasKnownValues(states)) {
      throw new Error(`公開範囲・引用の値が想定外です（${composeState.privacy} / ${composeState.quotePolicy}）`);
    }

    const visGroup = wrap.querySelector('[data-tm-kind="vis"]');
    const qGroup = wrap.querySelector('[data-tm-kind="quote"]');
    applyGroupState(visGroup, states.vis, '公開範囲は投稿後に編集できません');
    applyGroupState(qGroup, states.quote, 'この公開範囲では他の人は引用できません');
  }

  // store の通知のうち、値の読み直しが要るものか。prev は前に読んだときの { compose, statuses }。
  // 投稿欄の状態（compose）が変わったとき。引用中は、引用元の公開範囲が変わりうるので投稿の一覧（statuses）が変わったときも。
  // Immutable の Map は中身が変わると別のオブジェクトになるので、同じオブジェクトかどうかだけで比べる
  function needsRead(prev, state) {
    if (!prev || state.compose !== prev.compose) return true;
    return prev.compose.get(QUOTED_STATUS_ID_KEY) != null && state.statuses !== prev.statuses;
  }

  // store はタイムライン更新などあらゆる action で通知してくるので、needsRead が真のときだけ値を読み、
  // 読んだ値（公開範囲・引用など）が前と違うときだけ DOM を触る。
  // 購読者の例外は dispatch の呼び出し元（本家の投稿・タイムライン更新など）へ投げられるので、ここで止める
  let lastSeen = null;
  let lastKey = null;
  function syncAll() {
    try {
      const state = store.getState();
      if (!needsRead(lastSeen, state)) return;
      lastSeen = { compose: state.compose, statuses: state.statuses };
      const composeState = readState(state);
      // readState が返す値をすべて並べる。readState に項目を足しても、比べ忘れが起きない
      const key = Object.values(composeState).join('|');
      if (key === lastKey) return;
      lastKey = key;
      document.querySelectorAll(`.${WRAP_CLASS}`).forEach((wrap) => sync(wrap, composeState));
    } catch (e) {
      stop(e);
    }
  }

  // Mastodon の更新で状態の形が変わった等で読めなくなったら、追加した UI を外して本家のメニューに戻し、監視と購読をやめる。
  // stop は購読者の catch から呼ばれるので、ここから例外を出すと dispatch の呼び出し元へ漏れる。
  // 手順ごとに例外を捕まえ、1 つが失敗しても残りを続ける。本家の操作に直結するボタン列の撤去（本家のメニューが戻る）を先に行う
  function stop(error) {
    if (stopped) return;
    stopped = true;
    tryStep('警告の出力', () => console.warn('[tm-vis] 投稿欄の状態を読めないため停止し、本家のメニューに戻します', error));
    tryStep('ボタン列の取得', () => {
      for (const wrap of document.querySelectorAll(`.${WRAP_CLASS}`)) {
        tryStep('ボタン列の撤去', () => wrap.remove());
      }
    });
    tryStep('監視の停止', () => observer.disconnect());
    tryStep('購読の解除', () => {
      const unsubscribeStore = unsubscribe;
      unsubscribe = null;
      if (typeof unsubscribeStore === 'function') unsubscribeStore();
    });
  }

  // stop の 1 手順を実行する。例外は外へ出さない（警告の出力が失敗しても握りつぶす）
  function tryStep(name, step) {
    try {
      step();
    } catch (e) {
      try {
        console.warn(`[tm-vis] 停止処理（${name}）に失敗しました`, e);
      } catch {
        // 警告も出せないときは何もしない
      }
    }
  }

  // ---- Material Symbols（Mastodon 本体の UI と同じアイコン） ----
  // Copyright Google LLC. Licensed under the Apache License, Version 2.0: https://www.apache.org/licenses/LICENSE-2.0
  // 全文と利用箇所はリポジトリの LICENSES/Apache-2.0.txt と THIRD_PARTY_NOTICES.md（https://github.com/elys0912/imastodon-inline-visibility）
  // #region ICON_PATHS
  const ICON_PATHS = {
    public: 'M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm-40-82v-78q-33 0-56.5-23.5T360-320v-40L168-552q-3 18-5.5 36t-2.5 36q0 121 79.5 212T440-162Zm276-102q41-45 62.5-100.5T800-480q0-98-54.5-179T600-776v16q0 33-23.5 56.5T520-680h-80v80q0 17-11.5 28.5T400-560h-80v80h240q17 0 28.5 11.5T600-440v120h40q26 0 47 15.5t29 40.5Z',
    quiet: 'M484-80q-84 0-157.5-32t-128-86.5Q144-253 112-326.5T80-484q0-146 93-257.5T410-880q-18 99 11 193.5T521-521q71 71 165.5 100T880-410q-26 144-138 237T484-80Zm0-80q88 0 163-44t118-121q-86-8-163-43.5T464-465q-61-61-97-138t-43-163q-77 43-120.5 118.5T160-484q0 135 94.5 229.5T484-160Zm-20-305Z',
    lock: 'M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80ZM240-160v-400 400Z',
    at: 'M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480v58q0 59-40.5 100.5T740-280q-35 0-66-15t-52-43q-29 29-65.5 43.5T480-280q-83 0-141.5-58.5T280-480q0-83 58.5-141.5T480-680q83 0 141.5 58.5T680-480v58q0 26 17 44t43 18q26 0 43-18t17-44v-58q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93h200v80H480Zm0-280q50 0 85-35t35-85q0-50-35-85t-85-35q-50 0-85 35t-35 85q0 50 35 85t85 35Z',
    group: 'M40-160v-112q0-34 17.5-62.5T104-378q62-31 126-46.5T360-440q66 0 130 15.5T616-378q29 15 46.5 43.5T680-272v112H40Zm720 0v-120q0-44-24.5-84.5T666-434q51 6 96 20.5t84 35.5q36 20 55 44.5t19 53.5v120H760ZM360-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47Zm400-160q0 66-47 113t-113 47q-11 0-28-2.5t-28-5.5q27-32 41.5-71t14.5-81q0-42-14.5-81T544-792q14-5 28-6.5t28-1.5q66 0 113 47t47 113ZM120-240h480v-32q0-11-5.5-20T580-306q-54-27-109-40.5T360-360q-56 0-111 13.5T140-306q-9 5-14.5 14t-5.5 20v32Zm240-320q33 0 56.5-23.5T440-640q0-33-23.5-56.5T360-720q-33 0-56.5 23.5T280-640q0 33 23.5 56.5T360-560Zm0 320Zm0-400Z',
    quote: 'm228-240 92-160q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 23-5.5 42.5T458-480L320-240h-92Zm360 0 92-160q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 23-5.5 42.5T818-480L680-240h-92ZM320-500q25 0 42.5-17.5T380-560q0-25-17.5-42.5T320-620q-25 0-42.5 17.5T260-560q0 25 17.5 42.5T320-500Zm360 0q25 0 42.5-17.5T740-560q0-25-17.5-42.5T680-620q-25 0-42.5 17.5T620-560q0 25 17.5 42.5T680-500Zm0-60Zm-360 0Z',
    quoteOff: 'M791-56 425-422 320-240h-92l92-160q-66 0-113-47t-47-113q0-27 8.5-51t23.5-44L56-791l56-57 736 736-57 56Zm-55-281L520-553v-7q0-66 47-113t113-47q66 0 113 47t47 113q0 23-5.5 42.5T818-480l-82 143ZM320-500q6 0 12-1t11-3l-79-79q-2 5-3 11t-1 12q0 25 17.5 42.5T320-500Zm360 0q25 0 42.5-17.5T740-560q0-25-17.5-42.5T680-620q-25 0-42.5 17.5T620-560q0 25 17.5 42.5T680-500Zm-374-41Zm374-19Z',
  };
  // #endregion
  function svgIcon(name) {
    return `<svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="${ICON_PATHS[name]}"/></svg>`;
  }

  // ---- 投稿欄の出現を監視（デッキのカラム切り替え・返信モーダル等） ----
  function scan() {
    document.querySelectorAll(COMPOSE_FORM_SELECTOR).forEach(inject);
  }

  // MutationObserver の記録のうち、要素が追加されたものがあるか。投稿欄が新しく出た可能性があるのはこのときだけ
  // （削除だけ・文字だけの変化では走査しない）
  function hasAddedElement(records) {
    return records.some((r) => Array.prototype.some.call(r.addedNodes, (n) => n.nodeType === ELEMENT_NODE));
  }

  // 変更が連続しても 1 フレームに 1 回だけ走査する
  let scanQueued = false;
  const observer = new MutationObserver((records) => {
    if (scanQueued || !hasAddedElement(records)) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      if (!stopped) scan();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan();
})();
