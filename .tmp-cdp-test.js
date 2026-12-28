const fs = require('fs');
const html = fs.readFileSync('/Users/joann/Desktop/hello/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function makeEl(tag, id) {
  const listeners = {};
  const el = {
    tag, id, attrs: {}, classes: new Set(), tabIndex: -1, hidden: false,
    listeners,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    click() { (listeners.click || []).forEach((f) => f({ key: undefined, preventDefault() {} })); this.focus(); },
    dispatch(type, init) { (listeners[type] || []).forEach((f) => f(init)); },
    focus() { activeElement = el; },
    classList: { add: (c) => el.classes.add(c), remove: (c) => el.classes.delete(c) },
  };
  el.tabIndex = -1;
  return el;
}

const tabs = ['tab-1', 'tab-2', 'tab-3', 'tab-4', 'tab-5'].map((id) => makeEl('button', id));
const panels = ['panel-1', 'panel-2', 'panel-3', 'panel-4', 'panel-5'].map((id) => makeEl('section', id));
tabs.forEach((t, i) => {
  t.attrs.role = 'tab';
  t.attrs['aria-controls'] = 'panel-' + (i + 1);
  t.attrs.id = 'tab-' + (i + 1);
  t.attrs['aria-selected'] = i === 0 ? 'true' : 'false';
  t.tabIndex = i === 0 ? 0 : -1;
});
panels.forEach((p, i) => {
  p.attrs.role = 'tabpanel';
  p.attrs.id = 'panel-' + (i + 1);
  p.attrs['aria-labelledby'] = 'tab-' + (i + 1);
  p.hidden = i !== 0;
});

let activeElement = null;
const document = {
  querySelectorAll: (sel) => (sel === '[role="tab"]' ? tabs : []),
  getElementById: (id) => tabs.find((t) => t.id === id) || panels.find((p) => p.id === id) || null,
};

const snapshot = () => ({
  selected: tabs.filter((t) => t.attrs['aria-selected'] === 'true').map((t) => t.id),
  tabIndexes: tabs.map((t) => t.tabIndex),
  visiblePanels: panels.filter((p) => !p.hidden).map((p) => p.id),
  activeElement: activeElement ? activeElement.id : null,
});

// Run the real inline script
new Function('document', script)(document);

const press = (tabId, key) => {
  const t = document.getElementById(tabId);
  t.focus();
  t.dispatch('keydown', { key, preventDefault() {}, bubbles: true });
};
const click = (tabId) => document.getElementById(tabId).click();

const log = (label) => console.log(label.padEnd(30), JSON.stringify(snapshot()));

log('1) 초기 로드');
log('2) tab-3 클릭');
click('tab-3');
log('3) tab-3에서 ArrowRight');
press('tab-3', 'ArrowRight');
log('4) tab-4에서 ArrowLeft');
press('tab-4', 'ArrowLeft');
log('5) tab-3에서 Home');
press('tab-3', 'Home');
log('6) tab-1에서 End');
press('tab-1', 'End');
log('7) tab-5에서 ArrowRight(순환)');
press('tab-5', 'ArrowRight');
log('8) tab-1에서 ArrowLeft(순환)');
press('tab-1', 'ArrowLeft');
log('9) tab-5에서 ArrowUp');
press('tab-5', 'ArrowUp');
log('10) tab-2에서 ArrowDown');
press('tab-2', 'ArrowDown');
log('11) tab-2에서 클릭(tab-5)');
click('tab-5');
log('12) tab-5에서 클릭(tab-2)');
click('tab-2');
log('13) tab-2에서 클릭(tab-1)');
click('tab-1');

console.log('\n탭/패널 개수:', tabs.length, '/', panels.length);
console.log('aria-controls 불일치:', tabs.filter((t) => !panels.some((p) => p.id === t.getAttribute('aria-controls'))).map((t) => t.id));
console.log('aria-labelledby 없는 패널:', panels.filter((p) => !p.attrs['aria-labelledby']).map((p) => p.id));
console.log('tablist 방향:', (html.match(/aria-orientation="(\w+)"/) || [])[1]);
console.log('스크립트가 클릭 시 포커스 이동 여부 확인용: select(index,false)');