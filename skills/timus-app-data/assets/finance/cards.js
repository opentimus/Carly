// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const compare = new Intl.Collator("zh", {numeric:true}).compare;
const searchText = new Map();

function filterCards() {
  const query = $("search").value.trim().toLowerCase();
  let visible = 0;
  for (const card of $("cards").children) {
    const match = !query || searchText.get(card.dataset.card).includes(query);
    card.classList.toggle("hidden", !match);
    if (match) visible++;
  }
  $("empty").classList.toggle("hidden", visible > 0);
}
