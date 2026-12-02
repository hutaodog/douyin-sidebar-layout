'use strict';
/*
 * Dependency-free renderer behavior tests. The fixture models the native 8.8.0
 * flex rail, multi-level route anchors, late-mounted action wrappers, native
 * span/div window controls, fixed logo/footer, a body portal and avatar menu.
 * It checks owned styles/lifecycle and layout geometry, not painted pixels.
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
    if (doc._nodes) doc._nodes.push(this);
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
    const widthValue=this.style.getPropertyValue('width'),heightValue=this.style.getPropertyValue('height');
    let width=parseFloat(widthValue),height=parseFloat(heightValue);
    if(widthValue.endsWith('%')&&this.parentElement)width=this.parentElement.getBoundingClientRect().width*width/100;
    if(heightValue.endsWith('%')&&this.parentElement)height=this.parentElement.getBoundingClientRect().height*height/100;
    if(!Number.isFinite(width))width=this._box.width;
    if(!Number.isFinite(height))height=this._box.height;
    const maxHeight=parseFloat(this.style.getPropertyValue('max-height'));
    if(Number.isFinite(maxHeight))height=Math.min(height,maxHeight);
    let left=parseFloat(this.style.getPropertyValue('left'));
    let top=parseFloat(this.style.getPropertyValue('top'));
    // Native descendants follow a fixed action root; percentage wrapper widths
    // resolve against that root instead of retaining their old header geometry.
    let fixedAncestor=this.parentElement;
    while(fixedAncestor&&fixedAncestor.style.getPropertyValue('position')!=='fixed')fixedAncestor=fixedAncestor.parentElement;
    const ancestorBox=fixedAncestor&&fixedAncestor.getBoundingClientRect();
    if(!Number.isFinite(left))left=this._box.left+(ancestorBox?ancestorBox.left-fixedAncestor._box.left:0);
    if(!Number.isFinite(top))top=this._box.top+(ancestorBox?ancestorBox.top-fixedAncestor._box.top:0);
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
  dispatchEvent(event){
    event.target=this;
    for(let current=this;current;current=event.bubbles&&!event.cancelBubble?current.parentElement:null){
      event.currentTarget=current;
      for(const fn of [...(current._listeners[event.type]||[])])fn.call(current,event);
    }
    return !event.defaultPrevented;
  }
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
  constructor(){this._nodes=[];this.documentElement=new Element(this,'html');this.head=new Element(this,'head');this.body=new Element(this,'body');this.documentElement.appendChild(this.head);this.documentElement.appendChild(this.body);this.readyState='complete';}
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
function inlineStyles(node){return Object.keys(node.style.values).sort().map(name=>[name,node.style.getPropertyValue(name),node.style.getPropertyPriority(name)]);}
function listeners(node){return Object.keys(node._listeners).sort().filter(type=>node._listeners[type].length).map(type=>[type,[...node._listeners[type]]]);}
function click(node){node.dispatchEvent({type:'click',bubbles:true,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.cancelBubble=true;}});}
function nodeName(node){return node.tagName+(node.id?'#'+node.id:'')+(node.className?'.'+node.className.replace(/\s+/g,'.'):'')+(node.getAttribute('data-e2e')?'['+node.getAttribute('data-e2e')+']':'');}
function buildFixture({deferExtras=false,nativeAvatarMenu=false}={}){
  const doc=new Document(),win=makeWindow(doc);
  const app=el(doc,doc.body,'main',{id:'root'},{left:0,top:0,width:1440,height:900});
  const shell=el(doc,app,'div',{class:'windows-os header-ui'},{left:0,top:0,width:1440,height:900});
  const nav=el(doc,shell,'div',{id:'douyin-navigation',class:'native-rail'},{left:0,top:0,width:160,height:900});
  // Model an existing inline flex-basis: collapse must restore this exactly.
  nav.style.setProperty('flex-basis','160px');
  const logo=el(doc,nav,'div',{class:'native-fixed-logo'},{left:0,top:0,width:160,height:56});
  logo.style.setProperty('position','fixed');logo.style.setProperty('opacity','0.85','important');
  el(doc,logo,'svg',{}, {left:16,top:16,width:96,height:24});
  const footer=el(doc,nav,'div',{id:'panel-menu'},{left:0,top:808,width:160,height:48});
  footer.style.setProperty('position','fixed');footer.style.setProperty('width','160px');footer.style.setProperty('bottom','44px');
  const footerItems=['XXWRlaaY','XXWRlaaY','FErLRYP4'].map((className,i)=>{
    const item=el(doc,footer,'div',{class:className},{left:24+i*40,top:816,width:32,height:32});
    item.style.setProperty('margin','0 4px','important');
    el(doc,item,'svg',{}, {left:28+i*40,top:820,width:24,height:24});
    return item;
  });
  const scroll=el(doc,nav,'div',{class:'native-scroll'},{left:0,top:72,width:160,height:1199});scroll.style.setProperty('overflow-y','scroll');
  const routeList=el(doc,scroll,'div',{class:'route-list'},{left:0,top:72,width:160,height:484});
  const routes=[['tab-discover','精选'],['tab-recommend','推荐'],['tab-aisearch','AI抖音'],['tab-follow','关注'],['tab-friend','朋友'],['tab-user_self','我的'],['tab-live','直播'],['tab-vs','放映厅'],['tab-series','短剧'],['tab-microgame','小游戏']];
  const routeRows=routes.map(([klass,label],i)=>{
    const y=74+i*42;
    const row=el(doc,routeList,'div',{class:'kCzNsmN5'},{left:16,top:y,width:128,height:40});
    const wrap=el(doc,row,'div',{}, {left:16,top:y,width:128,height:40});
    const item=el(doc,wrap,'div',{class:klass},{left:16,top:y,width:128,height:40});
    const anchor=el(doc,item,'a',{class:'RZuwF26I'},{left:16,top:y,width:128,height:40});
    const icon=el(doc,anchor,'svg',{}, {left:30,top:y+8,width:18,height:18});
    const txt=el(doc,anchor,'span',{}, {left:60,top:y+8,width:60,height:20},label);
    row.style.setProperty('margin-left','16px');wrap.style.setProperty('min-width','120px','important');
    item.style.setProperty('transition-property','color, background-color');
    anchor.style.setProperty('padding-left','14px','important');anchor.style.setProperty('padding-right','10px');
    icon.style.setProperty('width','18px');icon.style.setProperty('flex-shrink','1');
    txt.style.setProperty('width','60px');txt.style.setProperty('opacity','0.9','important');txt.style.setProperty('margin-left','8px');
    return {row,wrap,item,anchor,icon,txt};
  });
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
    root.style.setProperty('padding','2px 3px','important');
    root.style.setProperty('transition-property','opacity');
    trigger.style.setProperty('display','inline-flex');
    txt.style.setProperty('font-size','12px');txt.style.setProperty('line-height','20px','important');
    const icon=trigger.querySelector('svg, i');
    icon.style.setProperty('width','18px');icon.style.setProperty('height','18px','important');
    if(deferExtras&&i<2)group.removeChild(root);
    actions.push({label,root,trigger,txt,icon});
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
  const userMenu=el(doc,avatar,'div',{class:nativeAvatarMenu?'FYnN9uYV':'user-menu'},{left:1242,top:45,width:nativeAvatarMenu?280:0,height:nativeAvatarMenu?640:0});
  let userMenuIcon=null;
  if(nativeAvatarMenu){
    userMenu.style.setProperty('position','absolute');userMenu.style.setProperty('right','0px','important');
    userMenu.style.setProperty('width','280px');userMenu.style.setProperty('height','640px');userMenu.style.setProperty('max-height','none');
    userMenu.style.setProperty('transform','translateY(4px)');userMenu.style.setProperty('overflow-y','visible');
    const menuEntry=el(doc,userMenu,'div',{}, {left:1254,top:61,width:240,height:32});
    userMenuIcon=el(doc,menuEntry,'svg',{}, {left:1254,top:65,width:18,height:18});
    userMenuIcon.style.setProperty('width','18px','important');userMenuIcon.style.setProperty('height','18px');
    el(doc,menuEntry,'span',{}, {left:1282,top:65,width:80,height:20},'个人主页');
  }
  // Douyin's real controls use spans, with pin inside its own popup trigger.
  const rightmost=el(doc,menu,'div',{class:'YIfJj3iz'},{left:1264,top:7,width:152,height:40});
  const divider=el(doc,rightmost,'div',{class:'eOTr980Y'},{left:1264,top:15,width:1,height:24});
  const pinShell=el(doc,rightmost,'div',{class:'Si7W1_oI PKdUG__r'},{left:1272,top:7,width:32,height:32});
  const pinTrigger=el(doc,pinShell,'div',{tabindex:'0','aria-describedby':'pin-tip','data-popupid':'pin-tip'},{left:1272,top:7,width:32,height:32});
  const controlShell=el(doc,rightmost,'div',{class:'Si7W1_oI'},{left:1308,top:7,width:108,height:32});
  const controls=[['pin','header-on-top'],['minimize','header-minimize'],['maximize','header-maximize'],['close','header-close']].map(([key,marker],i)=>{
    const x=i?1308+(i-1)*36:1272;
    const span=el(doc,i?controlShell:pinTrigger,'span',{'data-e2e':marker},{left:x,top:7,width:32,height:32});
    const root=i?span:pinTrigger;
    const icon=el(doc,span,'svg',{}, {left:x+4,top:11,width:24,height:24});
    root.style.setProperty('display','inline-flex');root.style.setProperty('width','32px');
    root.style.setProperty('padding','1px','important');root.style.setProperty('-webkit-app-region','no-drag');
    let nativeClicks=0;
    const nativeClick=()=>{nativeClicks++;};root.addEventListener('click',nativeClick);
    return {key,marker,span,root,icon,nativeClick,get nativeClicks(){return nativeClicks;}};
  });
  avatarImg.style.setProperty('width','30px');avatarImg.style.setProperty('height','30px');
  const originalNodes=doc._nodes.map(node=>({node,styles:inlineStyles(node),listeners:listeners(node),parent:node.parentElement}));
  function mountExtra(index){
    const action=actions[index];assert.ok(index<2&&!action.root.isConnected,'mount only a pending native toolbar action');
    group.appendChild(action.root);
    let observed=false;
    for(const observer of win._observers){
      if(observer.targets.some(target=>target.node===group||(target.options.subtree&&target.node.contains(group)))){
        observed=true;
        observer.callback([{type:'childList',target:group,addedNodes:[action.root],removedNodes:[]}]);
      }
    }
    assert.ok(observed,'keep observing the native toolbar while actions are still missing');
    win.flushTimeouts();
  }
  return {doc,win,app,shell,nav,scroll,routeList,routeRows,logo,footer,footerItems,right,header,menu,group,actions,portal,portalInner,popup,avatar,avatarTrigger,avatarImg,userMenu,userMenuIcon,rightmost,divider,pinShell,pinTrigger,controlShell,controls,originalNodes,mountExtra};
}

function assertControls(f){
  for(const control of f.controls){
    assert.equal(control.span.tagName,'SPAN','native data-e2e control marker remains a span');
    assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="'+control.key+'"]'),control.root,'migrate the native '+control.key+' event boundary');
    assert.equal(control.span.parentElement,control.key==='pin'?f.pinTrigger:f.controlShell,'preserve native window-control hierarchy');
    const box=control.root.getBoundingClientRect(),rail=f.nav.getBoundingClientRect();
    assert.ok(box.left>=rail.left&&box.right<=rail.right,control.key+' control must fit entirely in the left rail');
    assert.equal(control.root.style.getPropertyValue('position'),'fixed');
    assert.equal(control.root.style.getPropertyValue('-webkit-app-region'),'no-drag');
    assert.equal(control.root.style.getPropertyValue('visibility'),'','window controls remain usable when the action list scrolls');
    assert.notEqual(control.root.style.getPropertyValue('pointer-events'),'none');
    assert.equal(control.icon.style.getPropertyValue('width'),'24px');
    assert.equal(control.icon.style.getPropertyValue('height'),'24px');
    assert.equal(control.root.querySelectorAll('[data-douyin-sidebar-layout-label]').length,1,'one owned label per native control');
  }
  assert.equal(f.pinTrigger.parentElement,f.pinShell);
  assert.equal(f.rightmost.getAttribute('data-douyin-sidebar-layout-action'),null,'do not relocate the complete native header control shell');
  assert.equal(f.divider.getAttribute('data-douyin-sidebar-layout-action'),null,'do not mistake the native divider for a control');
}
function assertActionMetrics(f){
  for(const action of f.actions.filter(action=>action.root.isConnected)){
    const label=action.root.querySelector('[data-douyin-sidebar-layout-label]');
    assert.ok(label,'migrated '+action.label+' has a label');
    assert.equal(label.style.getPropertyValue('font-size'),'16px');
    assert.equal(label.style.getPropertyValue('line-height'),'24px');
    assert.equal(action.icon.style.getPropertyValue('width'),'24px');
    assert.equal(action.icon.style.getPropertyValue('height'),'24px');
  }
  assert.equal(f.avatarTrigger.querySelector('[data-douyin-sidebar-layout-label]').style.getPropertyValue('font-size'),'16px');
  assert.equal(f.avatarImg.style.getPropertyValue('width'),'24px');
  assert.equal(f.avatarImg.style.getPropertyValue('height'),'24px');
  const dock=f.doc.getElementById('douyin-sidebar-layout-action-dock');
  assert.equal(dock.style.getPropertyValue('pointer-events'),'none','empty dock surface must not intercept native mouse input');
  assert.equal(dock.children[0].style.getPropertyValue('pointer-events'),'none');
  assert.ok(f.actions.filter(action=>action.root.isConnected).every(action=>!dock.contains(action.root)),'native action listeners remain outside the inert dock');
}
function assertCollapsedRail(f){
  assert.equal(f.footer.style.getPropertyValue('width'),'72px');
  assert.equal(f.footerItems.length,3);
  for(const item of f.footerItems){
    const box=item.getBoundingClientRect();
    assert.ok(box.left>=0&&box.right<=72,'all three native footer entries fit within the 72px rail');
    assert.equal(item.style.getPropertyValue('position'),'fixed');
  }
  assert.equal(new Set(f.footerItems.map(item=>item.getBoundingClientRect().top)).size,3,'collapsed footer entries form separate vertical rows');
  assert.equal(f.logo.style.getPropertyValue('opacity'),'0');
  assert.equal(f.logo.style.getPropertyValue('visibility'),'hidden','fixed native logo disappears in the collapsed rail');
  for(const row of f.routeList.children)assert.equal(row.style.getPropertyValue('width'),'48px','collapsed route rows use the same 48px width');
  for(const action of [...f.actions.filter(action=>action.root.isConnected),{root:f.avatar}])assert.equal(action.root.style.getPropertyValue('width'),'48px');
  assertControls(f);
}
function assertNativeClicks(f){
  for(const control of f.controls){
    const before=control.nativeClicks;click(control.icon);
    assert.equal(control.nativeClicks,before+1,'native '+control.key+' click listener fires once through the original svg/span/div hierarchy');
    assert.deepEqual(control.root._listeners.click,[control.nativeClick],'refresh must not replace or duplicate native window listeners');
  }
}
function assertExpandedRouteStyles(f){
  for(const original of f.originalNodes.filter(original=>original.node.isConnected&&f.routeList.contains(original.node))){
    assert.deepEqual(inlineStyles(original.node),original.styles,'expanded route restores original inline values/priorities on '+nodeName(original.node));
  }
}
function assertDockRowsClipped(f,dock){
  const dockBox=dock.getBoundingClientRect();
  let shown=0,partial=0;
  for(const root of [...f.actions.map(action=>action.root),f.avatar]){
    const box=root.getBoundingClientRect();
    const contained=box.top>=dockBox.top&&box.bottom<=dockBox.bottom;
    const isShown=f.win.getComputedStyle(root).visibility!=='hidden';
    if(isShown){
      shown++;
      assert.ok(contained,'every shown fixed action stays completely inside the dock after fractional-row scrolling');
      assert.notEqual(root.style.getPropertyValue('pointer-events'),'none');
    }
    if(!contained){
      assert.equal(isShown,false,'partly clipped or off-dock fixed actions are hidden');
      assert.equal(root.style.getPropertyValue('pointer-events'),'none','hidden action rows do not intercept pointer input');
      if(box.bottom>dockBox.top&&box.top<dockBox.bottom)partial++;
    }
  }
  assert.ok(shown>0,'fractional-row scrolling still displays complete action rows');
  assert.ok(partial>0,'50px scrolling actually exercises a partially clipped row');
  const message=f.actions[3].root,badge=message.querySelector('.semi-badge');
  assert.equal(badge.style.getPropertyValue('position'),'fixed');
  assert.equal(badge.getBoundingClientRect().top,message.getBoundingClientRect().top+4,'native message badge follows its row on every scroll frame');
}
function assertDestroyed(f,api,ownedLabels){
  assert.equal(api.destroyed,true);
  assert.equal(f.doc.querySelector('#douyin-sidebar-layout-toggle'),null);
  assert.equal(f.doc.getElementById('douyin-sidebar-layout-action-dock'),null);
  assert.equal(f.doc.getElementById('douyin-sidebar-layout-style'),null);
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,0);
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-label]').length,0,'destroy clears every native label marker and owned label');
  assert.ok(ownedLabels.every(label=>!label.isConnected),'destroy removes its avatar/window-control labels');
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),null);
  for(const original of f.originalNodes.filter(original=>original.node.isConnected)){
    assert.deepEqual(inlineStyles(original.node),original.styles,'restore original inline values and priorities on '+nodeName(original.node));
    assert.deepEqual(listeners(original.node),original.listeners,'restore original listeners on '+nodeName(original.node));
    if(original.parent)assert.equal(original.node.parentElement,original.parent,'preserve native parent of '+nodeName(original.node));
    assert.equal(original.node.__douyinSidebarStyle,undefined,'remove private saved styles from '+nodeName(original.node));
  }
  assertNativeClicks(f);
  assert.ok(f.win._observers.every(observer=>observer.targets.length===0),'destroy disconnects native mutation observers');
}

(function run(){
  const f=buildFixture();
  const api=install(f.win,f.doc);
  assert.equal(typeof api.refresh,'function');
  assert.equal(api.version,'1.2.0');
  assert.equal(f.win.requestAnimationFrame,undefined,'this fixture deliberately exercises immediate no-rAF spring settlement');
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,10);
  assertControls(f);assertActionMetrics(f);assertNativeClicks(f);
  const ownedLabels=[f.avatarTrigger,...f.controls.map(control=>control.root)].map(root=>root.querySelector('[data-douyin-sidebar-layout-label]'));
  assert.equal(new Set(ownedLabels).size,5);
  const firstFrame=f.doc._nodes.filter(node=>node.isConnected).map(node=>({node,styles:inlineStyles(node)}));
  for(let i=0;i<3;i++)api.refresh();
  for(const frame of firstFrame)assert.deepEqual(inlineStyles(frame.node),frame.styles,'repeated expanded refresh must not drift '+nodeName(frame.node));
  assertControls(f);assertNativeClicks(f);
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
  assert.equal(f.actions[3].root.style.getPropertyValue('width'),'48px');
  assert.equal(f.actions[3].trigger.style.getPropertyValue('display'),'flex');
  assert.equal(f.actions[3].trigger.querySelector('i').style.getPropertyValue('display'),'');
  assertCollapsedRail(f);assertActionMetrics(f);assertNativeClicks(f);
  for(let i=0;i<3;i++)api.refresh();
  assertCollapsedRail(f);assertActionMetrics(f);

  // At the minimum client viewport, the actions remain in the dock and can scroll independently.
  f.win.innerHeight=590; api.refresh();
  const dock=f.doc.getElementById('douyin-sidebar-layout-action-dock');
  assert.ok(dock.getBoundingClientRect().top+dock.getBoundingClientRect().height<=590);
  assert.ok(dock.scrollHeight>dock.clientHeight,'short viewport must provide a scrollable action list');
  dock.scrollTop=50;dock.dispatchEvent({type:'scroll'});
  assert.equal(dock.scrollTop,50,'exercise a scroll offset that is not a multiple of the 42px stride');
  assertDockRowsClipped(f,dock);
  api.refresh();assert.equal(dock.scrollTop,50);assertDockRowsClipped(f,dock);
  dock.scrollTop=dock.scrollHeight; dock.dispatchEvent({type:'scroll'});
  assert.ok(Number(dock.scrollTop)>0);
  assert.equal(f.scroll.scrollTop,0,'action dock scroll does not move route list');
  const lastAction=f.actions[4].root;
  assert.ok(lastAction.style.getPropertyValue('top'));
  const beforeWheel=dock.scrollTop;
  const wheel={type:'wheel',deltaY:42,preventDefault(){this.prevented=true;}};
  f.actions[4].root.dispatchEvent(wheel);
  assert.ok(dock.scrollTop>0,'wheel over an action scrolls the action dock');
  assert.ok(dock.scrollTop>beforeWheel,'wheel must actually advance the dock scroll position');
  assert.equal(wheel.prevented,true,'action wheel handling prevents the native page from scrolling');
  assertControls(f);assertCollapsedRail(f);assertNativeClicks(f);
  assert.equal(dock.style.getPropertyValue('pointer-events'),'none','scroll/refresh must not turn the dock into a mouse shield');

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
  assert.equal(f.logo.style.getPropertyValue('visibility'),'');
  assertControls(f);assertActionMetrics(f);
  for(let i=0;i<3;i++)api.refresh();
  assert.equal(f.nav.style.getPropertyValue('width'),'','repeated expanded refresh must keep native auto width');
  assert.equal(f.nav.style.getPropertyValue('flex-basis'),'160px');
  assertNativeClicks(f);

  // React-style replacement label is rediscovered on refresh.
  const msgState=f.actions[3].root; const oldLabel=msgState.querySelector('span');
  if(oldLabel)oldLabel.parentElement.removeChild(oldLabel);
  const fresh=el(f.doc,f.actions[3].trigger,'span',{}, {...f.actions[3].txt._box},'消息');
  api.refresh();
  assert.equal(fresh.getAttribute('data-douyin-sidebar-layout-label'),'messages');
  assert.equal(fresh.style.getPropertyValue('font-size'),'16px');
  assert.equal(fresh.style.getPropertyValue('line-height'),'24px');
  for(let i=0;i<3;i++)api.refresh();
  assert.equal(msgState.querySelectorAll('[data-douyin-sidebar-layout-label="messages"]').length,1);

  api.destroy();
  assertDestroyed(f,api,ownedLabels);
  assert.deepEqual(inlineStyles(fresh),[],'destroy restores the remounted React label to its original style');
  assert.equal(fresh.style.getPropertyValue('display'),'');
  assert.equal(f.portalInner.style.getPropertyValue('left'),'');
  api.destroy();api.refresh();f.win.flushTimeouts();
  assertDestroyed(f,api,ownedLabels);
})();

(function coldStart(){
  const f=buildFixture({deferExtras:true});
  const api=install(f.win,f.doc);
  const ownedLabels=[f.avatarTrigger,...f.controls.map(control=>control.root)].map(root=>root.querySelector('[data-douyin-sidebar-layout-label]'));
  assert.equal(f.actions[0].root.isConnected,false);assert.equal(f.actions[1].root.isConnected,false);
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,8,'cold start initially has only notification/message/upload, avatar and four controls');
  for(const action of f.actions.slice(2))assert.ok(action.root.getAttribute('data-douyin-sidebar-layout-action'));
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="recharge"]'),null);
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="wallpaper"]'),null);
  for(let i=0;i<3;i++)api.refresh();
  assertControls(f);assertActionMetrics(f);
  f.mountExtra(0);
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="recharge"]'),f.actions[0].root,'native recharge mounted after initial migration is discovered through the observer');
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,9);
  click(api.toggle);f.win.flushTimeouts();assertCollapsedRail(f);
  f.mountExtra(1);
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="wallpaper"]'),f.actions[1].root,'native wallpaper mounted during collapse is still migrated');
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,10);
  assertCollapsedRail(f);assertControls(f);assertActionMetrics(f);assertNativeClicks(f);
  for(let i=0;i<3;i++)api.refresh();
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-label]').length,10,'late mounting and refresh do not duplicate labels');
  assertCollapsedRail(f);
  click(api.toggle);
  assert.equal(f.nav.style.getPropertyValue('width'),'');
  assert.equal(f.nav.style.getPropertyValue('flex-basis'),'160px');
  assert.equal(f.right.getBoundingClientRect().left,160);
  click(api.toggle);assertCollapsedRail(f);
  api.destroy();assertDestroyed(f,api,ownedLabels);
  assert.equal(f.actions[0].root.parentElement,f.group,'destroy preserves the newly mounted native recharge component');
  assert.equal(f.actions[1].root.parentElement,f.group,'destroy preserves the newly mounted native wallpaper component');
})();

(function routeLabelRemount(){
  const f=buildFixture();
  const api=install(f.win,f.doc),route=f.routeRows[2];
  const ownedLabels=[f.avatarTrigger,...f.controls.map(control=>control.root)].map(root=>root.querySelector('[data-douyin-sidebar-layout-label]'));
  assertExpandedRouteStyles(f);
  let currentLabel=route.txt;
  for(const replaceWhileCollapsed of [false,true]){
    if(replaceWhileCollapsed)click(api.toggle);
    route.anchor.removeChild(currentLabel);
    const fresh=el(f.doc,route.anchor,'span',{}, {...route.txt._box},'AI抖音');
    fresh.style.setProperty('width','64px');fresh.style.setProperty('max-width','90px','important');
    fresh.style.setProperty('opacity','0.75','important');fresh.style.setProperty('margin-left','9px');
    const originalFresh=inlineStyles(fresh);
    api.refresh();
    if(!replaceWhileCollapsed){
      assert.deepEqual(inlineStyles(fresh),originalFresh,'refresh in expanded mode preserves a replacement route label');
      click(api.toggle);
    }
    assert.equal(f.doc.querySelector('.tab-aisearch'),route.item,'retain the native route component during label remount');
    assert.equal(route.item.querySelector('a'),route.anchor,'retain the native route anchor during label remount');
    assert.equal(route.anchor.children[1],fresh,'only the second anchor child is replaced');
    for(let i=0;i<3;i++){
      api.refresh();
      for(const property of ['width','min-width','max-width'])assert.equal(fresh.style.getPropertyValue(property),'0px','collapsed replacement label is controlled through '+property);
      assert.equal(fresh.style.getPropertyValue('opacity'),'0');
      assert.equal(fresh.style.getPropertyValue('overflow'),'hidden');
      assert.equal(route.icon.style.getPropertyValue('width'),'24px');
      assertCollapsedRail(f);
    }
    click(api.toggle);
    assertExpandedRouteStyles(f);
    assert.deepEqual(inlineStyles(fresh),originalFresh,'expansion restores the replacement route label original inline values and priorities');
    api.refresh();assertExpandedRouteStyles(f);assert.deepEqual(inlineStyles(fresh),originalFresh);
    currentLabel=fresh;
  }
  const beforeDestroy=inlineStyles(currentLabel);
  api.destroy();assertDestroyed(f,api,ownedLabels);
  assert.deepEqual(inlineStyles(currentLabel),beforeDestroy,'destroy preserves the expanded replacement route label');
})();

(function nativeAvatarPopup(){
  const f=buildFixture({nativeAvatarMenu:true});
  const nativeMenuStyles=inlineStyles(f.userMenu),nativeIconStyles=inlineStyles(f.userMenuIcon);
  const api=install(f.win,f.doc);
  const ownedLabels=[f.avatarTrigger,...f.controls.map(control=>control.root)].map(root=>root.querySelector('[data-douyin-sidebar-layout-label]'));
  function assertMenuFrame(){
    f.avatar.dispatchEvent({type:'focusin'});
    const row=f.avatar.getBoundingClientRect(),trigger=f.avatarTrigger.getBoundingClientRect(),menu=f.userMenu.getBoundingClientRect();
    assert.equal(f.userMenu.parentElement,f.avatar,'retain the native internal avatar popup subtree');
    assert.equal(f.userMenu.style.getPropertyValue('position'),'fixed');
    assert.equal(menu.left,Math.max(row.right,trigger.right)+8,'native avatar popup opens to the right of its moved row');
    assert.ok(menu.top>=8&&menu.bottom<=f.win.innerHeight-8,'native avatar popup fits vertically within the viewport');
    assert.ok(parseFloat(f.userMenu.style.getPropertyValue('max-height'))<=f.win.innerHeight-16,'native avatar popup has a viewport height limit');
    assert.equal(f.userMenu.style.getPropertyValue('overflow-y'),'auto');
    assert.equal(f.userMenu.style.getPropertyValue('visibility'),'');
    assert.deepEqual(inlineStyles(f.userMenuIcon),nativeIconStyles,'popup contents are not normalized as trigger icons');
    assert.equal(f.userMenu.getAttribute('data-douyin-sidebar-layout-action'),null);
    assert.equal(f.userMenu.querySelector('[data-douyin-sidebar-layout-label]'),null,'owned avatar label stays on the original trigger');
    const dock=f.doc.getElementById('douyin-sidebar-layout-action-dock'),beforeScroll=dock.scrollTop;
    assert.ok(dock.scrollHeight>dock.clientHeight,'avatar popup wheel case exercises an overflowing action dock');
    const wheel={type:'wheel',bubbles:true,deltaY:42,preventDefault(){this.defaultPrevented=true;}};
    f.userMenuIcon.dispatchEvent(wheel);
    assert.equal(wheel.defaultPrevented,undefined,'wheel inside native avatar menu retains native scrolling');
    assert.equal(dock.scrollTop,beforeScroll,'menu wheel does not scroll the action dock');
  }
  assertMenuFrame();
  for(let i=0;i<3;i++){api.refresh();assertMenuFrame();}
  f.win.innerHeight=590;api.refresh();assertMenuFrame();
  click(api.toggle);api.refresh();assertMenuFrame();
  api.destroy();assertDestroyed(f,api,ownedLabels);
  assert.deepEqual(inlineStyles(f.userMenu),nativeMenuStyles,'destroy restores internal popup position, transform, overflow and max-height');
  assert.deepEqual(inlineStyles(f.userMenuIcon),nativeIconStyles);
})();

console.log('sidebar smoke tests: PASS (native controls/footer/logo, late mount, metrics, lifecycle, popup/observer/wheel/action+route React remount, fractional scroll/badge, avatar menu)');
