'use strict';
// 型 A: <main> の最初の段落は答えの文。今の最初の段落（「▶ …」のリンク）は字を変えずにその後ろ。
// 足した回: yorozu-plans D992・Q-1200
// title・description・h1 は変えない（このテストは見ない。字は行のまま）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const firstP = html => {
  const main = html.slice(html.indexOf('<main'));
  return { main, text: main.match(/<p\b[^>]*>([\s\S]*?)<\/p>/)[1] };
};

const PAGES = [
  ["kakeibo/guide.html",
    "月の家計簿・共通費の精算表・1 年の収支のどれかを選び、年と月、費目（読点で区切って 8 個まで）を入れて、A4 縦 1 枚に印刷します。共通費を収入の比で分けるときは、比を % にして共通費の合計に掛けます。月 30 万円と 20 万円なら 60%・40% で、共通費 12 万円は 7 万 2,000 円と 4 万 8,000 円です。",
    "▶ 家計簿テンプレートを作る"],
];

for (const [file, answer, link] of PAGES) {
  test(`型 A: ${file} の最初の段落は答えの文、リンクの段落はその後ろ`, () => {
    const { main, text } = firstP(read(file));
    assert.equal(text, answer);
    assert.ok(main.indexOf(link) > main.indexOf(answer));
    assert.equal(main.split(answer).length - 1, 1);
  });
}
