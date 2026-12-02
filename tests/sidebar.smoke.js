'use strict';
/*
 * Dependency-free renderer behavior tests. The fixture models the native 8.8.0
 * flex rail, multi-level route anchors, action wrappers, a body portal and avatar
 * menu. It checks owned styles/lifecycle and layout geometry, not painted pixels.
 * Run: node tests/sidebar.smoke.js
 */
const assert = require('node:assert/strict');
const install = require('../src/sidebar.js');

class Style {
  constructor() { this.values = Object.create(null); this.priorities = Object.create(null); }
  setProperty(name, value, priority = '') { this.values[name] = String(value); this.priorities[name] = priority; }
  getPropertyValue(name) { return this.values[name] || ''; }
  getPropertyPriority(name) { return this.priorities[name] || ''; }
  removeProperty(name) { delete this.values[name]; delete this.priorities[name]; }
}

class Element {
  constructor(doc, tag, attrs = {}, box = {}) {
    this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.children = [];
    this.parentElement = null; this.attributes = Object.create(null); this.style = new Style();
    this._text = ''; this._listeners = Object.create(null); this.scrollTop = 0;
    this._box = Object.assign({ left: 0, top: 0, width: 80, height: 32 }, box);
    Object.keys(attrs).forEach((key) => this.setAttribute(key, attrs[key]));
  }
  get isConnected() { let n=this; while(n){if(n===this.ownerDocument.documentElement)return true;n=n.parentElement;} return false; }
  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); for(const c of this.children)c.parentElement=null; this.children = []; }
  get innerText() { return this.textContent; }
  get clientHeight() { return parseFloat(this.style.getPropertyValue('height')) || this._box.height; }
  get scrollHeight() { return Math.max(this.clientHeight, ...this.children.map(c => parseFloat(c.style.getPropertyValue('height')) || c._box.height)); }
  appendChild(child) { child.parentElement=this; child.ownerDocument=this.ownerDocument; this.children.push(child); return child; }
  removeChild(child) { const i=this.children.indexOf(child); if(i>=0){this.children.splice(i,1);child.parentElement=null;} return child; }
  contains(node) { let n=node; while(n){if(n===this)return true;n=n.parentElement;} return false; }
  setAttribute(n,v){this.attributes[n]=String(v);}
  getAttribute(n){return Object.prototype.hasOwnProperty.call(this.attributes,n)?this.attributes[n]:null;}
  removeAttribute(n){delete this.attributes[n];}
  matches(selector){return matches(this,selector);}
  closest(selector){let n=this;while(n){if(selector.split(',').some(s=>matches(n,s.trim())))return n;n=n.parentElement;}return null;}
  querySelectorAll(selector){return descendants(this).filter(n=>selector.split(',').some(s=>matches(n,s.trim())));}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  getBoundingClientRect(){
    let width=parseFloat(this.style.getPropertyValue('width'))||this._box.width;
    let height=parseFloat(this.style.getPropertyValue('height'))||this._box.height;
    let left=parseFloat(this.style.getPropertyValue('left'));
    let top=parseFloat(this.style.getPropertyValue('top'));
    if(!Number.isFinite(left))left=this._box.left;
    if(!Number.isFinite(top))top=this._box.top;
    // Native outer rail/right rail are adjacent flex siblings; resizing the rail
    // must move the content column instead of retaining a fake fixed rectangle.
    if(this.id==='douyin-right-container'&&this.parentElement){
      const rail=this.parentElement.children.find(c=>c.id==='douyin-navigation');
      if(rail){left=rail.getBoundingClientRect().width;width=Math.max(0,this.parentElement._box.width-left);}
    }
    if(this._portalOffset){let portal=this.parentElement;while(portal&&!portal.className.split(/\s+/).includes('semi-portal-inner'))portal=portal.parentElement;if(portal){const r=portal.getBoundingClientRect();left=r.left+this._portalOffset.left;top=r.top+this._portalOffset.top;}}
    const right=left+width,bottom=top+height;
    return {left,top,right,bottom,width,height,x:left,y:top};
  }
  addEventListener(type,fn){(this._listeners[type] ||= []).push(fn);}
  removeEventListener(type,fn){this._listeners[type]=(this._listeners[type]||[]).filter(f=>f!==fn);}
  dispatchEvent(event){event.target=this;for(const fn of this._listeners[event.type]||[])fn.call(this,event);}
}
function descendants(n){return n.children.flatMap(c=>[c,...descendants(c)]);}
function matches(node, selector){
  selector=selector.trim(); if(!selector)return false;
  const tag=selector.match(/^[a-zA-Z][\w-]*/); if(tag&&node.tagName.toLowerCase()!==tag[0].toLowerCase())return false;
  for(const m of selector.matchAll(/\.([\w-]+)/g))if(!node.className.split(/\s+/).includes(m[1]))return false;
  for(const m of selector.matchAll(/#([\w-]+)/g))if(node.id!==m[1])return false;
  for(const m of selector.matchAll(/\[([^\]=]+)(?:=["']?([^\]"']+)["']?)?\]/g))if(node.getAttribute(m[1])===null||(m[2]!==undefined&&node.getAttribute(m[1])!==m[2]))return false;
  return !!(tag||selector.includes('.')||selector.includes('#')||selector.includes('['));
}
class Document {
  constructor(){this.documentElement=new Element(this,'html');this.head=new Element(this,'head');this.body=new Element(this,'body');this.documentElement.appendChild(this.head);this.documentElement.appendChild(this.body);this.readyState='complete';}
  createElement(t){return new Element(this,t);}
  querySelectorAll(s){return this.documentElement.querySelectorAll(s);}
  querySelector(s){return this.documentElement.querySelector(s);}
  getElementById(id){return this.querySelector('#'+id);}
  addEventListener(){}
}
function makeWindow(doc){let timer=0;const pending=new Map(),observers=[];return{
  document:doc,location:{hostname:'www.douyin.com'},innerWidth:1440,innerHeight:900,_observers:observers,
  getComputedStyle(node,pseudo){return{display:node.style.getPropertyValue('display')||'block',visibility:node.style.getPropertyValue('visibility')||'visible',opacity:node.style.getPropertyValue('opacity')||'1',overflowY:node.style.getPropertyValue('overflow-y')||'visible',position:node.style.getPropertyValue('position')||'static',backgroundImage:'none',content:'normal'};},
  setTimeout(fn){const id=++timer;pending.set(id,fn);return id;},clearTimeout(id){pending.delete(id);},flushTimeouts(){const jobs=[...pending.values()];pending.clear();jobs.forEach(fn=>fn());},
  setInterval(){return ++timer;},clearInterval(){},addEventListener(){},removeEventListener(){},MutationObserver:class{constructor(callback){this.callback=callback;this.targets=[];observers.push(this);}observe(node,options){this.targets.push({node,options});}disconnect(){this.targets=[];}}
};}
function el(doc, parent, tag, attrs, box, text){const e=new Element(doc,tag,attrs,box);if(text!==undefined)e.textContent=text;if(parent)parent.appendChild(e);return e;}
function buildFixture(){
  const doc=new Document(),win=makeWindow(doc);
  const app=el(doc,doc.body,'main',{id:'root'},{left:0,top:0,width:1440,height:900});
  const shell=el(doc,app,'div',{class:'windows-os header-ui'},{left:0,top:0,width:1440,height:900});
  const nav=el(doc,shell,'div',{id:'douyin-navigation',class:'native-rail'},{left:0,top:0,width:160,height:900});
  // Model an existing inline flex-basis: collapse must restore this exactly.
  nav.style.setProperty('flex-basis','160px');
  const scroll=el(doc,nav,'div',{class:'native-scroll'},{left:0,top:72,width:160,height:1199});scroll.style.setProperty('overflow-y','scroll');
  const routeList=el(doc,scroll,'div',{class:'route-list'},{left:0,top:72,width:160,height:484});
  const routes=[['tab-discover','精选'],['tab-recommend','推荐'],['tab-aisearch','AI抖音'],['tab-follow','关注'],['tab-friend','朋友'],['tab-user_self','我的'],['tab-live','直播'],['tab-vs','放映厅'],['tab-series','短剧'],['tab-microgame','小游戏']];
  routes.forEach(([klass,label],i)=>{const y=74+i*42;const row=el(doc,routeList,'div',{class:'kCzNsmN5'},{left:16,top:y,width:128,height:40});const wrap=el(doc,row,'div',{}, {left:16,top:y,width:128,height:40});const item=el(doc,wrap,'div',{class:klass},{left:16,top:y,width:128,height:40});const a=el(doc,item,'a',{class:'RZuwF26I'},{left:16,top:y,width:128,height:40});el(doc,a,'svg',{}, {left:30,top:y+8,width:18,height:18});const txt=el(doc,a,'span',{}, {left:60,top:y+8,width:60,height:20},label);});
  const right=el(doc,shell,'div',{id:'douyin-right-container'},{left:160,top:0,width:1280,height:900});
  const header=el(doc,right,'header',{}, {left:160,top:0,width:1280,height:56});
  const menu=el(doc,header,'div',{id:'douyin-header-menuCt'},{left:1020,top:6,width:400,height:44});
  const group=el(doc,menu,'div',{class:'GLoxxgrP'},{left:1020,top:6,width:400,height:44});
  const actions=[];
  const labels=['充钻石','壁纸','通知','消息','投稿'];
  labels.forEach((label,i)=>{
    const x=1022+i*42;
    let root;
    if(label==='通知')root=el(doc,group,'ul',{class:'arXOQVuK'},{left:x,top:7,width:34,height:44});
    else if(label==='消息')root=el(doc,group,'ul',{class:'arXOQVuK'},{left:x,top:7,width:34,height:44});
    else root=el(doc,group,'div',{class:label==='充钻石'?'T30Yo4W1':label==='投稿'?'arXOQVuK':''},{left:x,top:7,width:40,height:44});
    const trigger=el(doc,root,'div',{ 'data-e2e':label==='消息'?'im-entry':'something-button', ...(label==='投稿'?{'aria-describedby':'upload-menu','data-popupid':'upload-menu'}:{})},{left:x,top:7,width:36,height:44});
    if(label==='消息')el(doc,trigger,'i',{class:'icon-message'},{left:x,top:8,width:18,height:18});else el(doc,trigger,'svg',{}, {left:x,top:8,width:18,height:18});
    const txt=el(doc,trigger,'span',{}, {left:x,top:28,width:32,height:20},label);
    if(label==='消息')el(doc,trigger,'span',{class:'semi-badge'},{left:x+30,top:7,width:14,height:18},'5');
    if(label==='投稿'){const sibling=el(doc,root,'div',{class:'semi-dropdown-showing','aria-describedby':'upload-menu','data-popupid':'upload-menu'},{left:x,top:48,width:0,height:0});}
    actions.push({label,root,trigger,txt});
  });
  // An unrelated floating portal carries duplicate toolbar words and cannot become a trigger root.
  const portal=el(doc,doc.body,'div',{class:'semi-portal'},{left:0,top:0,width:0,height:0});
  const portalInner=el(doc,portal,'div',{class:'semi-portal-inner'},{left:1100,top:50,width:0,height:0});
  const popup=el(doc,portalInner,'div',{id:'upload-menu',class:'semi-dropdown-wrapper semi-dropdown-wrapper-show',role:'tooltip'},{left:1100,top:50,width:180,height:130});
  popup._portalOffset={left:-108,top:50};
  const popupMenu=el(doc,popup,'div',{role:'menu'},{left:1100,top:50,width:180,height:130},'发布作品通知');
  popupMenu._portalOffset={left:-108,top:50};
  // Avatar is a direct toolbar component; profile menu remains its sibling subtree.
  const avatar=el(doc,group,'div',{}, {left:1240,top:8,width:44,height:38});
  const avatarTrigger=el(doc,avatar,'a',{}, {left:1242,top:10,width:34,height:34});
  const avatarImg=el(doc,avatarTrigger,'img',{'data-e2e':'live-avatar'}, {left:1244,top:12,width:30,height:30});
  const userMenu=el(doc,avatar,'div',{class:'user-menu'},{left:1242,top:45,width:0,height:0});
  const rightmost=el(doc,menu,'div',{class:'YIfJj3iz'},{left:1370,top:7,width:45,height:40});
  el(doc,rightmost,'button',{'data-e2e':'header-close'},{left:1390,top:7,width:20,height:32});
  return {doc,win,app,shell,nav,scroll,routeList,right,header,menu,group,actions,portal,portalInner,popup,avatar,avatarTrigger,avatarImg,userMenu};
}

(function run(){
  const f=buildFixture();
  const api=install(f.win,f.doc);
  assert.equal(typeof api.refresh,'function');
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,6);
  assert.equal(api.getNavigation(),f.nav,'collapse root should be the outer native rail');
  assert.ok(f.doc.getElementById('douyin-sidebar-layout-action-dock'));
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="messages"]'),f.actions[3].root,'move message wrapper, not inner icon');
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="upload"]'),f.actions[4].root,'move upload component with popup trigger sibling');
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="avatar"]'),f.avatar,'move avatar component including menu');
  assert.equal(f.right.getBoundingClientRect().left,160);
  assert.equal(f.shell.style.getPropertyValue('--navigation-width'),'');

  const toggle=api.toggle; assert.ok(toggle&&toggle.isConnected);
  toggle.dispatchEvent({type:'click',preventDefault(){},stopPropagation(){}});
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'collapsed');
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(f.nav.style.getPropertyValue('width'),'72px');
  assert.equal(f.nav.style.getPropertyValue('flex-basis'),'72px');
  assert.equal(f.shell.style.getPropertyValue('--navigation-width'),'72px');
  assert.equal(f.right.getBoundingClientRect().left,72,'content flex rail should shrink with navigation');
  assert.equal(f.actions[3].root.style.getPropertyValue('width'),'40px');
  assert.equal(f.actions[3].trigger.style.getPropertyValue('display'),'flex');
  assert.equal(f.actions[3].trigger.querySelector('i').style.getPropertyValue('display'),'');

  // At the minimum client viewport, the actions remain in the dock and can scroll independently.
  f.win.innerHeight=590; api.refresh();
  const dock=f.doc.getElementById('douyin-sidebar-layout-action-dock');
  assert.ok(dock.getBoundingClientRect().top+dock.getBoundingClientRect().height<=590);
  assert.ok(dock.scrollHeight>dock.clientHeight,'short viewport must provide a scrollable action list');
  dock.scrollTop=dock.scrollHeight; dock.dispatchEvent({type:'scroll'});
  assert.ok(Number(dock.scrollTop)>0);
  assert.equal(f.scroll.scrollTop,0,'action dock scroll does not move route list');
  const lastAction=f.actions[4].root;
  assert.ok(lastAction.style.getPropertyValue('top'));
  f.actions[4].root.dispatchEvent({type:'wheel',deltaY:42,preventDefault(){this.prevented=true;}});
  assert.ok(dock.scrollTop>0,'wheel over an action scrolls the action dock');

  // A unique describedby portal follows the moved upload row, without touching unrelated portal markup.
  const upload=f.actions[4].root;
  const inner=f.portalInner;
  const oldTransform=inner.style.getPropertyValue('transform');
  assert.equal(f.popup.style.getPropertyValue('left'),'');
  api.refresh();
  assert.notEqual(inner.style.getPropertyValue('left'),'');
  assert.equal(f.doc.querySelector('.YIfJj3iz').getAttribute('data-douyin-sidebar-layout-action'),null);
  assert.equal(f.popup.getBoundingClientRect().left,Math.max(f.actions[4].root.getBoundingClientRect().right,f.actions[4].trigger.getBoundingClientRect().right)+8,'position painted menu, compensating native child translation');
  assert.equal(f.popup._portalOffset.left,-108,'preserve child translation/animation');
  // References can live on the action root, and an already-mounted hidden
  // portal can become visible through a class change without child insertion.
  f.actions[4].root.setAttribute('aria-controls','upload-menu');
  f.actions[4].root.querySelectorAll('[aria-describedby],[data-popupid]').forEach(n=>{n.removeAttribute('aria-describedby');n.removeAttribute('data-popupid');});
  f.popup.style.setProperty('display','none'); api.refresh();
  const observation=f.win._observers[0].targets.find(t=>t.node===inner);
  assert.ok(observation&&observation.options.attributes&&observation.options.attributeFilter.includes('class'),'watch known portal visibility classes');
  f.popup.style.removeProperty('display');f.popup.className+=' opened';
  f.win._observers[0].callback([{type:'attributes',attributeName:'class',target:f.popup}]);
  f.win.flushTimeouts();
  assert.equal(f.popup.getBoundingClientRect().left,Math.max(f.actions[4].root.getBoundingClientRect().right,f.actions[4].trigger.getBoundingClientRect().right)+8);
  const settledLeft=inner.style.getPropertyValue('left');api.refresh();
  assert.equal(inner.style.getPropertyValue('left'),settledLeft,'repeated refresh must not accumulate offsets');

  toggle.dispatchEvent({type:'click',preventDefault(){},stopPropagation(){}});
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'expanded');
  assert.equal(f.nav.style.getPropertyValue('width'),'');
  assert.equal(f.nav.style.getPropertyValue('flex-basis'),'160px','expand restores the original inline flex basis');
  assert.equal(f.shell.style.getPropertyValue('--navigation-width'),'');
  assert.equal(f.right.getBoundingClientRect().left,160);

  // React-style replacement label is rediscovered on refresh.
  const msgState=f.actions[3].root; const oldLabel=msgState.querySelector('span');
  if(oldLabel)oldLabel.parentElement.removeChild(oldLabel);
  const fresh=el(f.doc,f.actions[3].trigger,'span',{}, {left:0,top:0,width:32,height:20},'消息');
  api.refresh();
  assert.equal(fresh.getAttribute('data-douyin-sidebar-layout-label'),'messages');

  api.destroy();
  assert.equal(f.doc.querySelector('#douyin-sidebar-layout-toggle'),null);
  assert.equal(f.doc.getElementById('douyin-sidebar-layout-action-dock'),null);
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,0);
  assert.equal(fresh.style.getPropertyValue('display'),'');
  assert.equal(f.portalInner.style.getPropertyValue('left'),'');
  console.log('sidebar smoke tests: PASS');
})();
