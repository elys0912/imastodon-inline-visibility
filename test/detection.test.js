'use strict';

// 投稿欄の見つけ方を確かめる。ユーザースクリプトを node で読み込み、DOM に触れない判定の関数だけを使う
const test = require('node:test');
const assert = require('node:assert');

const { findVisibilityMenu, hasAddedElement } = require('../imastodon-inline-visibility.user.js');

// findVisibilityMenu が使う分だけを持つ要素の代わり
function fakeElement(tagName, className = '', children = []) {
  return {
    tagName,
    children,
    firstElementChild: children[0] ?? null,
    classList: { contains: (name) => className.split(' ').includes(name) },
  };
}

// 実機（imastodon-20261212）のツールバーの形。左側のまとまりの中が公開範囲メニューの div とお気に入りタグのボタン、
// その後ろに言語のボタンと設定ボタンが並ぶ
function fakeToolbar(leftChildren) {
  const left = fakeElement('DIV', '_feat_compose__flexGrowWrap', leftChildren);
  const language = fakeElement('BUTTON', '_comp_button__base _comp_button__tonal');
  const settings = fakeElement('BUTTON', '_comp_button__iconOnly _comp_button__base');

  return fakeElement('DIV', '_feat_compose__toolbar', [left, language, settings]);
}

test('本家の公開範囲メニューを、ツールバーの左側のまとまりの先頭の div として見つける', () => {
  const menu = fakeElement('DIV');
  const favouriteTags = fakeElement('BUTTON', '_comp_button__base');

  assert.strictEqual(findVisibilityMenu(fakeToolbar([menu, favouriteTags])), menu);
});

test('ツールバーの形が違えば見つけず、手を出さない', () => {
  const favouriteTags = fakeElement('BUTTON', '_comp_button__base');
  const toolbarWithoutLeft = fakeElement('DIV', '_feat_compose__toolbar', [favouriteTags]);

  assert.strictEqual(findVisibilityMenu(toolbarWithoutLeft), null, '左側のまとまりが無い');
  assert.strictEqual(findVisibilityMenu(fakeToolbar([])), null, '左側のまとまりが空');
  // 先頭がボタンなら、公開範囲メニューではない別の部品を隠すおそれがある
  assert.strictEqual(findVisibilityMenu(fakeToolbar([favouriteTags])), null, '先頭が div でない');
});

test('要素が追加された変化のときだけ、投稿欄を探し直す', () => {
  const element = { nodeType: 1 };
  const text = { nodeType: 3 };

  assert.strictEqual(hasAddedElement([]), false);
  assert.strictEqual(hasAddedElement([{ addedNodes: [] }]), false, '削除だけ');
  assert.strictEqual(hasAddedElement([{ addedNodes: [text] }]), false, '文字だけ');
  assert.strictEqual(hasAddedElement([{ addedNodes: [text] }, { addedNodes: [element] }]), true, '要素の追加を含む');
});
