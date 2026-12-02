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
let activeFrameCounter = null;
const motionLayoutProperties = new Set(['width','height','min-width','max-width','min-height','max-height','flex-basis','flex-grow','flex-shrink','padding','margin','gap','left','top','right','bottom','position']);

class Style {
  constructor() { this.values = Object.create(null); this.priorities = Object.create(null); }
  setProperty(name, value, priority = '') {
    const next = String(value);
    const changed = this.getPropertyValue(name) !== next || this.getPropertyPriority(name) !== priority;
    if (activeFrameCounter) {
      activeFrameCounter.styleCalls += 1;
      if (changed) {
        activeFrameCounter.effectiveStyleWrites += 1;
        if (motionLayoutProperties.has(name)) activeFrameCounter.layoutStyleWrites += 1;
      }
    }
    this.values[name] = next; this.priorities[name] = priority;
  }
  getPropertyValue(name) { return this.values[name] || ''; }
  getPropertyPriority(name) { return this.priorities[name] || ''; }
  removeProperty(name) {
    const changed = this.getPropertyValue(name) !== '';
    if (activeFrameCounter) {
      activeFrameCounter.styleCalls += 1;
      if (changed) {
        activeFrameCounter.effectiveStyleWrites += 1;
        if (motionLayoutProperties.has(name)) activeFrameCounter.layoutStyleWrites += 1;
      }
    }
    delete this.values[name]; delete this.priorities[name];
  }
}

class Element {
  constructor(doc, tag, attrs = {}, box = {}) {
    this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.children = [];
    this.parentElement = null; this.attributes = Object.create(null); this.style = new Style();
    this._text = ''; this._listeners = Object.create(null); this._captureListeners = Object.create(null); this.scrollTop = 0;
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
  focus() { this.ownerDocument.activeElement = this; this._focusCount = (this._focusCount || 0) + 1; }
  appendChild(child) { child.parentElement=this; child.ownerDocument=this.ownerDocument; this.children.push(child); return child; }
  removeChild(child) { const i=this.children.indexOf(child); if(i>=0){this.children.splice(i,1);child.parentElement=null;} return child; }
  contains(node) { let n=node; while(n){if(n===this)return true;n=n.parentElement;} return false; }
  setAttribute(n,v){this.attributes[n]=String(v);}
  getAttribute(n){return Object.prototype.hasOwnProperty.call(this.attributes,n)?this.attributes[n]:null;}
  removeAttribute(n){delete this.attributes[n];}
  matches(selector){return matches(this,selector);}
  closest(selector){let n=this;while(n){if(selector.split(',').some(s=>matches(n,s.trim())))return n;n=n.parentElement;}return null;}
  querySelectorAll(selector){if(activeFrameCounter)activeFrameCounter.selectorReads+=1;return descendants(this).filter(n=>selector.split(',').some(s=>matches(n,s.trim())));}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  getBoundingClientRect(){
    if(activeFrameCounter){activeFrameCounter.rectReads+=1;if(activeFrameCounter.watchRectNodes&&activeFrameCounter.watchRectNodes.has(this))activeFrameCounter.unrelatedRectReads+=1;}
     for(let n=this;n;n=n.parentElement)if(n.getAttribute('data-douyin-sidebar-layout-hidden')==='true')return {left:0,top:0,right:0,bottom:0,width:0,height:0,x:0,y:0};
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
  addEventListener(type,fn,options){const capture=options===true||!!(options&&options.capture);((capture?this._captureListeners:this._listeners)[type] ||= []).push(fn);}
  removeEventListener(type,fn,options){const capture=options===true||!!(options&&options.capture),store=capture?this._captureListeners:this._listeners;store[type]=(store[type]||[]).filter(f=>f!==fn);}
  dispatchEvent(event){
    event.target=this;
    const path=[];for(let n=this;n;n=n.parentElement)path.push(n);
    for(let i=path.length-1;i>0&&!event.cancelBubble;i--){const current=path[i];event.currentTarget=current;for(const fn of [...(current._captureListeners[event.type]||[])])fn.call(current,event);}
    if(!event.cancelBubble){event.currentTarget=this;for(const fn of [...(this._captureListeners[event.type]||[]),...(this._listeners[event.type]||[])])fn.call(this,event);}
    for(let i=1;event.bubbles&&i<path.length&&!event.cancelBubble;i++){const current=path[i];event.currentTarget=current;for(const fn of [...(current._listeners[event.type]||[])])fn.call(current,event);}
    return !event.defaultPrevented;
  }
}
function descendants(n){return n.children.flatMap(c=>[c,...descendants(c)]);}
function matches(node, selector){
  selector=selector.trim(); if(!selector)return false;
  const parts=selector.match(/[^\s>]+|>/g)||[];
  function test(e,s){
    if(!e||!s)return false;
    const tag=s.match(/^[a-zA-Z][\w-]*|^\*/);if(tag&&tag[0]!=='*'&&e.tagName.toLowerCase()!==tag[0].toLowerCase())return false;
    for(const m of s.matchAll(/\.([\w-]+)/g))if(!e.className.split(/\s+/).includes(m[1]))return false;
    for(const m of s.matchAll(/#([\w-]+)/g))if(e.id!==m[1])return false;
    for(const m of s.matchAll(/\[([^\]=]+)(?:\s*=\s*(?:["']([^"']*)["']|([^\]]+)))?\]/g)){const v=e.getAttribute(m[1].trim()),x=m[2]!==undefined?m[2]:m[3]&&m[3].trim();if(v===null||(x!==undefined&&v!==x))return false;}
    return !!(tag||s.includes('.')||s.includes('#')||s.includes('['));
  }
  let i=parts.length-1,current=node;if(!test(current,parts[i--]))return false;
  while(i>=0){if(parts[i]==='>'){i--;const wanted=parts[i--];current=current&&current.parentElement;if(!test(current,wanted))return false;}else{const wanted=parts[i--];let a=current&&current.parentElement;while(a&&!test(a,wanted))a=a.parentElement;if(!a)return false;current=a;}}
  return true;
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
  getComputedStyle(node,pseudo){if(activeFrameCounter)activeFrameCounter.computedReads+=1;let hidden=false;for(let n=node;n;n=n.parentElement)if(n.getAttribute('data-douyin-sidebar-layout-hidden')==='true')hidden=true;return{display:hidden?'none':node.style.getPropertyValue('display')||'block',visibility:node.style.getPropertyValue('visibility')||'visible',opacity:node.style.getPropertyValue('opacity')||'1',overflowY:node.style.getPropertyValue('overflow-y')||'visible',position:node.style.getPropertyValue('position')||'static',backgroundImage:'none',content:'normal'};},
  setTimeout(fn){const id=++timer;pending.set(id,fn);return id;},clearTimeout(id){pending.delete(id);},flushTimeouts(){const jobs=[...pending.values()];pending.clear();jobs.forEach(fn=>fn());},
  setInterval(){return ++timer;},clearInterval(){},addEventListener(){},removeEventListener(){},MutationObserver:class{constructor(callback){this.callback=callback;this.targets=[];observers.push(this);}observe(node,options){this.targets.push({node,options});}disconnect(){this.targets=[];}}
};}
function el(doc, parent, tag, attrs, box, text){const e=new Element(doc,tag,attrs,box);if(text!==undefined)e.textContent=text;if(parent)parent.appendChild(e);return e;}
function inlineStyles(node){return Object.keys(node.style.values).sort().map(name=>[name,node.style.getPropertyValue(name),node.style.getPropertyPriority(name)]);}
function listeners(node){return Object.keys(node._listeners).sort().filter(type=>node._listeners[type].length).map(type=>[type,[...node._listeners[type]]]);}
function click(node){node.dispatchEvent({type:'click',bubbles:true,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.cancelBubble=true;}});}
function nodeName(node){return node.tagName+(node.id?'#'+node.id:'')+(node.className?'.'+node.className.replace(/\s+/g,'.'):'')+(node.getAttribute('data-e2e')?'['+node.getAttribute('data-e2e')+']':'');}
function buildFixture({deferExtras=false,nativeAvatarMenu=false,deferToolbar=false}={}){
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
  const routes=[['tab-discover','精选'],['tab-recommend','推荐'],['tab-aisearch','AI抖音'],['tab-follow','关注'],['tab-friend','朋友'],['tab-user_self','我的'],['tab-live','直播'],['tab-vs','放映厅'],['tab-series tab-short_drama','短剧'],['tab-microgame tab-game','小游戏']];
  const routeRows=routes.map(([klass,label],i)=>{
    const y=74+i*42;
    const row=el(doc,routeList,'div',{class:'kCzNsmN5'},{left:16,top:y,width:128,height:40});
    const wrap=el(doc,row,'div',{}, {left:16,top:y,width:128,height:40});
    const itemAttrs={class:klass};if(klass.includes('tab-game'))itemAttrs['data-douyin-sidebar-layout-hidden']='native-state';
     const item=el(doc,wrap,'div',itemAttrs,{left:16,top:y,width:128,height:40});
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
  const hiddenAliases=[];
   const right=el(doc,shell,'div',{id:'douyin-right-container'},{left:160,top:0,width:1280,height:900});
  const header=el(doc,right,'header',{id:'douyin-header'}, {left:160,top:0,width:1280,height:56});
   right.style.setProperty('padding-top','56px');
   header.style.setProperty('height','56px');header.style.setProperty('overflow','hidden');
   const searchShell=el(doc,header,'div',{class:'GjgTnTzB'},{left:190,top:6,width:340,height:44});
   const searchRoot=el(doc,searchShell,'div',{class:'ov6B8lHR'},{left:190,top:6,width:340,height:44});
   const searchPanel=el(doc,searchRoot,'div',{class:'zPZkM57p'},{left:190,top:6,width:340,height:44});
   const searchBar=el(doc,searchPanel,'div',{class:'GySDQyGR'},{left:190,top:6,width:340,height:44});
   const searchFrame=el(doc,searchBar,'div',{class:'qTaE0VU_'},{left:196,top:10,width:190,height:36});
   const searchInput=el(doc,searchFrame,'input',{'data-e2e':'searchbar-input',placeholder:'搜索你感兴趣的内容'},{left:200,top:10,width:180,height:36});
   searchInput.style.setProperty('width','180px');searchInput.style.setProperty('font-size','14px');
   const searchDivider=el(doc,searchBar,'div',{class:'S5q6TZQt'},{left:390,top:16,width:1,height:24});
   const searchButton=el(doc,searchBar,'button',{'data-e2e':'searchbar-button'},{left:396,top:10,width:80,height:36});
   searchButton.style.setProperty('left','2px');
   const searchIcon=el(doc,searchButton,'svg',{}, {left:402,top:18,width:18,height:18});
   el(doc,searchIcon,'path',{fill:'#000'}, {left:402,top:18,width:18,height:18});
   const searchTitle=el(doc,searchButton,'span',{class:'btn-title'},{left:425,top:18,width:48,height:20},'搜索');
   let nativeSearchClicks=0;const nativeSearchClick=()=>{nativeSearchClicks++;};searchButton.addEventListener('click',nativeSearchClick);
   const suggestions=el(doc,searchRoot,'div',{class:'mahkhHpk'},{left:190,top:50,width:2306,height:420});
   suggestions.style.setProperty('display','none');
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
    if(deferExtras&&label==='壁纸')group.removeChild(root);
    actions.push({label,root,trigger,txt,icon});
  });
  const noticeAction=actions.find(action=>action.label==='通知');
   const noticePanel=el(doc,noticeAction.root,'div',{class:'h4SyTldT'},{left:1050,top:48,width:220,height:176});
   const noticeGroup=el(doc,noticePanel,'div',{class:'QwcgihzY'},{left:1050,top:48,width:220,height:176});
   const noticeInner=el(doc,noticeGroup,'div',{class:'IEv8oDS8'},{left:1050,top:48,width:220,height:176});
   const noticeList=el(doc,noticeInner,'div',{'data-e2e':'listDlgTest-container'},{left:1050,top:48,width:220,height:176});
   const noticeTypeList=el(doc,noticeList,'div',{id:'noticeTypeList'},{left:1050,top:48,width:220,height:176});
   const noticeIcon=el(doc,noticeTypeList,'svg',{}, {left:1064,top:62,width:18,height:18});
    el(doc,noticeTypeList,'div',{class:'notice-scroll-content'},{left:1064,top:82,width:190,height:380});
   noticeIcon.style.setProperty('width','18px');noticeIcon.style.setProperty('height','18px');
   noticeTypeList.style.setProperty('overflow-y','auto');
   let noticeClicks=0;noticePanel.addEventListener('click',()=>{noticeClicks++;});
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
  const hiddenCandidates=[routeRows[8].item,routeRows[9].item,...hiddenAliases,actions[0].root];
  const hiddenEntries=hiddenCandidates.map(node=>({node,attribute:node.getAttribute('data-douyin-sidebar-layout-hidden')}));
  const originalNodes=doc._nodes.map(node=>({node,styles:inlineStyles(node),listeners:listeners(node),parent:node.parentElement}));
  if(deferToolbar)menu.removeChild(group);
  function mountExtra(index){
    const action=actions[index];assert.ok(index===1&&!action.root.isConnected,'mount only the pending wallpaper action; recharge is never a layout action');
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
  return {doc,win,app,shell,nav,scroll,routeList,routeRows,hiddenAliases,logo,footer,footerItems,right,header,menu,group,actions,searchShell,searchRoot,searchPanel,searchBar,searchFrame,searchInput,searchDivider,searchButton,searchIcon,searchTitle,suggestions,get nativeSearchClicks(){return nativeSearchClicks;},nativeSearchClick,noticeAction,noticePanel,noticeGroup,noticeInner,noticeList,noticeTypeList,noticeIcon,get noticeClicks(){return noticeClicks;},portal,portalInner,popup,avatar,avatarTrigger,avatarImg,userMenu,userMenuIcon,rightmost,divider,pinShell,pinTrigger,controlShell,controls,originalNodes,hiddenEntries,mountExtra};
}

function assertHiddenEntries(f){
  for(const {node} of f.hiddenEntries){
    assert.equal(node.getAttribute('data-douyin-sidebar-layout-hidden'),'true','hide the native node in place: '+nodeName(node));
    assert.equal(node.isConnected,true,'hidden native node remains in the document');
    assert.equal(f.win.getComputedStyle(node).display,'none','CSS hidden marker makes the native node invisible');
    assert.deepEqual(node.getBoundingClientRect(),{left:0,top:0,right:0,bottom:0,width:0,height:0,x:0,y:0},'CSS hidden marker removes native geometry');
  }
  const style=f.doc.getElementById('douyin-sidebar-layout-style');
  assert.ok(style&&/\[data-douyin-sidebar-layout-hidden="true"\]\s*\{\s*display\s*:\s*none\s*!important\s*;?\s*\}/.test(style.textContent),'owned CSS hides marked native entries with !important');
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="recharge"]'),null,'recharge is not a dock action');
}
function assertSearchAndHeader(f,api){
  assert.equal(f.doc.getElementById('douyin-header'),f.header);
  assert.equal(f.header.style.getPropertyValue('height'),'0','native Douyin header is collapsed to zero height');
  assert.equal(f.header.style.getPropertyValue('overflow'),'visible','fixed native actions remain unclipped');
  assert.equal(f.right.style.getPropertyValue('padding-top'),'0','remove original 56px content offset');
  assert.equal(f.searchRoot.className,'ov6B8lHR');
  assert.equal(f.searchRoot.getAttribute('data-douyin-sidebar-layout-action'),'search');
  assert.equal(f.doc.querySelector('[data-e2e="searchbar-input"]'),f.searchInput);
  assert.equal(f.doc.querySelector('[data-e2e="searchbar-button"]'),f.searchButton);
  assert.equal(f.searchBar.children[0],f.searchFrame);assert.equal(f.searchBar.children[1],f.searchDivider);assert.equal(f.searchBar.children[2],f.searchButton);
  assert.equal(f.searchButton.children[0],f.searchIcon);assert.equal(f.searchButton.children[1],f.searchTitle);
  assert.ok(f.searchRoot.getBoundingClientRect().left>=f.avatar.getBoundingClientRect().left,'search action is placed at/after the avatar in the dock ordering');
  assert.equal(f.searchTitle.style.getPropertyValue('display'),'none','collapsed native search button keeps its SVG icon, not the text label');
  assert.equal(f.searchIcon.style.getPropertyValue('display'),'','the original native magnifier remains visible');
}
function assertNoticePanel(f){
  assert.equal(f.noticePanel.className,'h4SyTldT');
  assert.equal(f.noticePanel.id,'','notification panel has no id');
  assert.equal(f.noticePanel.getAttribute('aria-label'),null,'notification panel has no synthetic accessible-name attribute');
  assert.equal(f.noticePanel.parentElement,f.noticeAction.root,'notification menu remains embedded inside its native root');
  assert.equal(f.noticeGroup.parentElement,f.noticePanel);
  assert.equal(f.noticeInner.parentElement,f.noticeGroup);
  assert.equal(f.noticeList.parentElement,f.noticeInner);
  assert.equal(f.noticeList.getAttribute('data-e2e'),'listDlgTest-container');
  assert.equal(f.noticeTypeList.id,'noticeTypeList');
  assert.equal(f.noticeIcon.parentElement,f.noticeTypeList);
  const originalIcon=f.originalNodes.find(record=>record.node===f.noticeIcon);
  assert.deepEqual(inlineStyles(f.noticeIcon),originalIcon.styles,'native 18px notification-menu icon is not normalized');
  const panel=f.noticePanel.getBoundingClientRect(),entry=f.noticeAction.root.getBoundingClientRect();
  assert.ok(panel.left>=entry.right+8,'embedded notification panel opens to the right of its dock entry');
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
  for(const action of f.actions.filter(action=>action.label!=='充钻石'&&action.root.isConnected)){
    const label=action.root.querySelector('[data-douyin-sidebar-layout-label]');
    assert.ok(label,'migrated '+action.label+' has a label');
    assert.equal(label.style.getPropertyValue('font-size'),'16px');
    assert.equal(label.style.getPropertyValue('line-height'),'24px');
    assert.equal(action.icon.style.getPropertyValue('width'),'24px');
    assert.equal(action.icon.style.getPropertyValue('height'),'24px');
  }
  const search=f.doc.querySelector('[data-douyin-sidebar-layout-action="search"]');
  assert.equal(search,f.searchRoot,'migrate the existing .ov6B8lHR search root');
  assert.equal(search.parentElement,f.searchShell,'keep the native search root in its original parent tree');
  assert.equal(f.searchInput.parentElement,f.searchFrame,'preserve the native search input hierarchy');
  assert.equal(f.searchButton.parentElement,f.searchBar,'preserve the native search button hierarchy');
  assert.equal(f.searchButton.querySelector('svg'),f.searchIcon);
  assert.equal(f.searchButton.querySelector('.btn-title'),f.searchTitle);
  assert.equal(f.searchInput.getAttribute('placeholder'),'搜索');
  assert.equal(f.searchIcon.style.getPropertyValue('width'),'24px');
  assert.equal(f.searchIcon.style.getPropertyValue('height'),'24px');
  assert.equal(f.searchIcon.style.getPropertyValue('color'),'rgba(255,255,255,.75)','magnifier owns its contrast through native focused-state color changes');
  assert.equal(f.searchIcon.style.getPropertyValue('fill'),'currentColor');
  assert.equal(f.searchIcon.querySelector('path').style.getPropertyValue('fill'),'rgba(255,255,255,.75)','native explicit black path fill cannot override dark-rail contrast');
  assert.equal(f.searchRoot.querySelector('.mahkhHpk'),f.suggestions);
  assert.equal(f.suggestions.style.getPropertyValue('width'),'420px','native oversized suggestions are clamped to 420px');
  assert.equal(f.suggestions.style.getPropertyValue('max-width'),'420px');
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="recharge"]'),null,'recharge is hidden, not counted as an action');
  assert.equal(f.avatarTrigger.querySelector('[data-douyin-sidebar-layout-label]').style.getPropertyValue('font-size'),'16px');
  assert.equal(f.avatarImg.style.getPropertyValue('width'),'24px');
  assert.equal(f.avatarImg.style.getPropertyValue('height'),'24px');
  const dock=f.doc.getElementById('douyin-sidebar-layout-action-dock');
  assert.equal(dock.style.getPropertyValue('pointer-events'),'none','empty dock surface must not intercept native mouse input');
  assert.equal(dock.children[0].style.getPropertyValue('pointer-events'),'none');
  assert.ok(f.actions.filter(action=>action.label!=='充钻石'&&action.root.isConnected).every(action=>!dock.contains(action.root)),'native action listeners remain outside the inert dock');
  assert.ok(!dock.contains(f.searchRoot),'native search stays outside the inert dock');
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
  for(const row of f.routeList.children){
    if(row.querySelector('[data-douyin-sidebar-layout-hidden="true"]'))continue;
    assert.equal(row.style.getPropertyValue('width'),'48px','visible collapsed route rows use the same 48px width');
  }
  for(const action of [...f.actions.filter(action=>action.label!=='充钻石'&&action.root.isConnected),{root:f.avatar},{root:f.searchRoot}])assert.equal(action.root.style.getPropertyValue('width'),'48px');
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
  for(const root of [...f.actions.filter(action=>action.label!=='充钻石').map(action=>action.root),f.avatar,f.searchRoot]){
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
  for(const {node,attribute} of f.hiddenEntries){
    assert.equal(node.getAttribute('data-douyin-sidebar-layout-hidden'),attribute,'destroy restores the original hidden-marker value');
    assert.ok(node.getBoundingClientRect().width>0,'destroy restores native geometry for '+nodeName(node));
  }
  assert.equal(f.searchInput.getAttribute('placeholder'),'搜索你感兴趣的内容','destroy restores the original search placeholder');
  assert.deepEqual(listeners(f.searchButton),[['click',[f.nativeSearchClick]]],'search retains its original submit handler');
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
  assert.equal(api.version,'1.4.0');
  assert.equal(f.win.requestAnimationFrame,undefined,'this fixture deliberately exercises immediate no-rAF spring settlement');
  assertHiddenEntries(f);assertSearchAndHeader(f,api);assertNoticePanel(f);
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,10);
  assertControls(f);assertActionMetrics(f);assertNativeClicks(f);
  assert.equal(f.noticePanel.getAttribute('data-douyin-sidebar-layout-action'),null,'notification menu is not migrated away from its native subtree');
  click(f.noticeIcon);
  assert.equal(f.noticeClicks,1,'notification menu keeps its native bubbling click behavior');
  assert.equal(f.noticeIcon.parentElement,f.noticeTypeList,'notification submenu descendants retain their parent tree');
  click(f.searchButton);
  assert.equal(f.nativeSearchClicks,1,'expanded original search button continues to dispatch its native click');
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),null,'native search submission leaves the initially expanded layout state untouched');
  assertNoticePanel(f);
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
  assert.equal(f.actions[3].trigger.querySelector('i').style.getPropertyValue('display'),'flex','the native message icon keeps a visible normalized slot');
  assertCollapsedRail(f);assertActionMetrics(f);assertNativeClicks(f);assertSearchAndHeader(f,api);assertNoticePanel(f);
  const focusBefore=f.searchInput._focusCount||0,submitBefore=f.nativeSearchClicks;
  click(f.searchButton);
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'expanded','clicking the collapsed native search icon expands the rail');
  assert.equal(f.nativeSearchClicks,submitBefore,'collapsed search click must not trigger native search submit');
  f.win.flushTimeouts();
  assert.equal(f.doc.activeElement,f.searchInput,'focus the original input after the expanded layout settles');
  assert.ok((f.searchInput._focusCount||0)>focusBefore,'settled search transition performs a focus call');
  click(toggle);assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'collapsed');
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
  assert.ok(f.noticeTypeList.scrollHeight>f.noticeTypeList.clientHeight,'notice panel fixture exposes a natively scrollable inner list');
  const noticeDockScroll=dock.scrollTop;
  const noticeWheel={type:'wheel',bubbles:true,deltaY:42,preventDefault(){this.defaultPrevented=true;}};
  f.noticeIcon.dispatchEvent(noticeWheel);
  assert.equal(dock.scrollTop,noticeDockScroll,'wheel inside native notification menu does not scroll the dock');
  assert.equal(noticeWheel.defaultPrevented,undefined,'notification menu keeps its native wheel behavior');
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

(function compressedHeaderLateToolbar(){
  const f=buildFixture({deferToolbar:true});
  const api=install(f.win,f.doc);
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="search"]'),f.searchRoot,'search mounts and compresses the native header before the toolbar exists');
  assert.equal(f.header.style.getPropertyValue('height'),'0');
  for(const action of f.actions)assert.equal(action.root.getAttribute('data-douyin-sidebar-layout-action'),null,'toolbar actions are not discoverable before their group mounts');
  assert.equal(f.avatar.getAttribute('data-douyin-sidebar-layout-action'),null);
  f.group._box.top=-22;
  f.avatarImg._box.top=-16;
  assert.equal(f.group.getBoundingClientRect().top,-22,'late toolbar group uses the compressed-header negative top');
  assert.equal(f.avatarImg.getBoundingClientRect().top,-16,'late avatar image uses the compressed-header negative top');
  f.menu.appendChild(f.group);
  api.refresh();
  for(const [key,index] of [['wallpaper',1],['notifications',2],['messages',3],['upload',4]]){
    assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="'+key+'"]'),f.actions[index].root,'late compressed toolbar detects '+key);
  }
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="avatar"]'),f.avatar,'late compressed toolbar detects avatar despite its negative image top');
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,10,'late compressed toolbar produces all four actions, avatar, search, and four controls');
  assertControls(f);assertActionMetrics(f);assertHiddenEntries(f);
  const ownedLabels=[f.avatarTrigger,...f.controls.map(control=>control.root)].map(root=>root.querySelector('[data-douyin-sidebar-layout-label]'));
  api.destroy();assertDestroyed(f,api,ownedLabels);
})();

(function coldStart(){
  const f=buildFixture({deferExtras:true});
  const api=install(f.win,f.doc);
  const ownedLabels=[f.avatarTrigger,...f.controls.map(control=>control.root)].map(root=>root.querySelector('[data-douyin-sidebar-layout-label]'));
  assert.equal(f.actions[0].root.isConnected,true,'cold start retains the native recharge component');
  assert.equal(f.actions[0].root.getAttribute('data-douyin-sidebar-layout-hidden'),'true');
  assert.equal(f.actions[0].root.getAttribute('data-douyin-sidebar-layout-action'),null);
  assert.equal(f.actions[1].root.isConnected,false,'wallpaper is the only deferred toolbar action');
  assert.equal(f.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length,9,'cold start has four regular actions, search, avatar and four controls except deferred wallpaper');
  for(const action of f.actions.slice(1))if(action.label!=='壁纸')assert.ok(action.root.getAttribute('data-douyin-sidebar-layout-action'));
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="recharge"]'),null);
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="wallpaper"]'),null);
  for(let i=0;i<3;i++)api.refresh();
  assertControls(f);assertActionMetrics(f);
  assertHiddenEntries(f);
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
      assert.equal(fresh.style.getPropertyValue('width'),'0px','collapsed replacement label animates only its width');
       assert.equal(fresh.style.getPropertyValue('min-width'),'0','collapsed replacement label keeps a cached minimum width');
       assert.equal(fresh.style.getPropertyValue('max-width'),'none','collapsed replacement label keeps a cached maximum width');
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
    assert.ok(dock.scrollHeight>dock.clientHeight,'avatar popup wheel case exercises an overflowing action dock ('+dock.scrollHeight+' > '+dock.clientHeight+', spacer '+dock.children[0].style.getPropertyValue('height')+')');
    const wheel={type:'wheel',bubbles:true,deltaY:42,preventDefault(){this.defaultPrevented=true;}};
    f.userMenuIcon.dispatchEvent(wheel);
    assert.equal(wheel.defaultPrevented,undefined,'wheel inside native avatar menu retains native scrolling');
    assert.equal(dock.scrollTop,beforeScroll,'menu wheel does not scroll the action dock');
  }
  f.win.innerHeight=590;api.refresh();
  assertMenuFrame();
  for(let i=0;i<3;i++){api.refresh();assertMenuFrame();}
  api.refresh();assertMenuFrame();
  click(api.toggle);api.refresh();assertMenuFrame();
  api.destroy();assertDestroyed(f,api,ownedLabels);
  assert.deepEqual(inlineStyles(f.userMenu),nativeMenuStyles,'destroy restores internal popup position, transform, overflow and max-height');
  assert.deepEqual(inlineStyles(f.userMenuIcon),nativeIconStyles);
})();

(function animatedFrameWriteBudgetAndTargetedPopupObserver(){
  const f=buildFixture({nativeAvatarMenu:true});
  let now=0,nextId=0,maxPending=0;
  const pending=new Map();
  f.win.performance={now:()=>now};
  f.win.requestAnimationFrame=callback=>{const id=nextId++;pending.set(id,callback);maxPending=Math.max(maxPending,pending.size);return id;};
  f.win.cancelAnimationFrame=id=>pending.delete(id);
  const api=install(f.win,f.doc);
  const observer=f.win._observers[0];
  assert.ok(observer,'animation fixture must install the native mutation observer');

  const popupMeasure={styleCalls:0,effectiveStyleWrites:0,layoutStyleWrites:0,rectReads:0,computedReads:0,selectorReads:0,unrelatedRectReads:0,watchRectNodes:new Set([f.noticePanel])};
  activeFrameCounter=popupMeasure;
  try { observer.callback([{type:'attributes',attributeName:'class',target:f.popup,addedNodes:[]}]); }
  finally { activeFrameCounter=null; }
  assert.equal(popupMeasure.unrelatedRectReads,0,'an upload popup class change must not measure the unrelated notification panel');
  const structuralMeasure={styleCalls:0,effectiveStyleWrites:0,layoutStyleWrites:0,rectReads:0,computedReads:0,selectorReads:0};
  activeFrameCounter=structuralMeasure;
  try { observer.callback([{type:'attributes',attributeName:'class',target:f.nav,addedNodes:[]}]); }
  finally { activeFrameCounter=null; }
  assert.equal(structuralMeasure.rectReads,0,'a structural mutation only queues refresh; it does not synchronously rescan portals');
  assert.equal(structuralMeasure.selectorReads,0);
  f.win.flushTimeouts();

  function newFrameCounter(){return{styleCalls:0,effectiveStyleWrites:0,layoutStyleWrites:0,rectReads:0,computedReads:0,selectorReads:0};}
  function advanceFrame(){
    assert.ok(pending.size>0,'a spring frame must be pending');
    now+=1000/60;
    const jobs=Array.from(pending.values());pending.clear();
    const sample=newFrameCounter();
    activeFrameCounter=sample;
    try { jobs.forEach(callback=>callback(now)); }
    finally { activeFrameCounter=null; }
    assert.ok(pending.size<=1,'sidebar animation must keep one pending rAF');
    return sample;
  }
  function runUntilIdle(){
    const frames=[];
    while(pending.size){assert.ok(frames.length<180,'sidebar spring settles within 180 frames');frames.push(advanceFrame());}
    return frames;
  }
  click(api.toggle);
  const collapseFrames=runUntilIdle();
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'collapsed');
  assert.equal(f.nav.style.getPropertyValue('width'),'72px');
  assert.ok(collapseFrames.length>=30&&collapseFrames.length<=40,'measured integration run should exercise the full spring');
  collapseFrames.forEach((frame,index)=>{
    assert.equal(frame.rectReads,0,'no geometry reads in animation frame '+index);
    assert.equal(frame.computedReads,0,'no computed style reads in animation frame '+index);
    assert.equal(frame.selectorReads,0,'no selector scans in animation frame '+index);
  });
  const steadyCollapse=collapseFrames.slice(1);
  assert.ok(Math.max(...steadyCollapse.map(frame=>frame.effectiveStyleWrites))<=150,'steady collapse frame writes stay at or below 150');
  assert.ok(Math.max(...steadyCollapse.map(frame=>frame.layoutStyleWrites))<=125,'steady collapse layout-property writes stay at or below 125');

  const beforeReverse=f.nav.getBoundingClientRect().width;
  click(api.toggle);
  assert.equal(pending.size,1,'reversing mid-motion reuses the existing rAF chain');
  const reverseFrame=advanceFrame();
  const afterReverse=f.nav.getBoundingClientRect().width;
  assert.ok(Math.abs(afterReverse-beforeReverse)<24,'reversal remains position-continuous without endpoint snapping');
  assert.equal(reverseFrame.rectReads,0);
  assert.equal(reverseFrame.computedReads,0);
  assert.equal(reverseFrame.selectorReads,0);
  const expandFrames=[reverseFrame].concat(runUntilIdle());
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'expanded');
  const steadyExpand=expandFrames.slice(1,-1);
  assert.ok(steadyExpand.length>0);
  assert.ok(Math.max(...steadyExpand.map(frame=>frame.effectiveStyleWrites))<=150,'steady expand frame writes stay at or below 150');
  assert.ok(Math.max(...steadyExpand.map(frame=>frame.layoutStyleWrites))<=125,'steady expand layout-property writes stay at or below 125');
  assert.equal(maxPending,1);

  click(api.toggle);
  advanceFrame();
  const ownedLabels=[f.avatarTrigger,...f.controls.map(control=>control.root)].map(root=>root.querySelector('[data-douyin-sidebar-layout-label]'));
  api.destroy();
  assert.equal(pending.size,0,'destroy cancels a mid-animation rAF');
  assertDestroyed(f,api,ownedLabels);
  console.log('rAF sidebar writes: collapse '+collapseFrames.length+' frames, p95 '+collapseFrames.slice(1).map(frame=>frame.effectiveStyleWrites).sort((a,b)=>a-b)[Math.ceil((collapseFrames.length-1)*0.95)-1]+' writes/frame, max steady '+Math.max(...steadyCollapse.map(frame=>frame.effectiveStyleWrites))+' writes/'+Math.max(...steadyCollapse.map(frame=>frame.layoutStyleWrites))+' layout writes; reverse/expand and targeted popup sync verified');
})();

/*
 * Merge this block immediately before tests/sidebar.smoke.js's final console.log.
 * Also update the existing expected api.version from 1.3.0 to 1.4.0.
 * It relies on the file's existing Element/el/buildFixture/install helpers.
 * The fixture has no CSS layout engine, so this block verifies owned CSS contracts,
 * native parent/event preservation, viewport sizing inputs, guard state, and cleanup.
 * Keep the separate real-Douyin geometry check in the root's runtime checklist.
 */

// Add the native nodeType discriminator missing from the minimal DOM fixture.
Element.prototype.nodeType=1;

// Add only the Document event methods needed by the fullscreen guard.
Document.prototype.addEventListener = function (type, fn) {
  (this._listeners ||= Object.create(null))[type] ||= [];
  this._listeners[type].push(fn);
};
Document.prototype.removeEventListener = function (type, fn) {
  const list = this._listeners && this._listeners[type] || [];
  this._listeners[type] = list.filter((candidate) => candidate !== fn);
};
Document.prototype.dispatchEvent = function (event) {
  for (const fn of [...(this._listeners && this._listeners[event.type] || [])]) fn.call(this, event);
  return true;
};

(function layoutV14SearchPanelsAndNativeRows(){
  const f=buildFixture();
  const nativeInputStyles=inlineStyles(f.searchInput),nativeButtonStyles=inlineStyles(f.searchButton);
  const api=install(f.win,f.doc);
  const originalPanelStyles=new Map();
  const historyPanel=el(f.doc,f.searchBar,'div',{class:'sYw1LTOe TZk3NEdv'},{left:14,top:718,width:130,height:575});
  historyPanel.style.setProperty('display','none');
  const historyInner=el(f.doc,historyPanel,'div',{class:'MhqtMkwi'},{left:14,top:723,width:134,height:570});
  const historyScroll=el(f.doc,historyInner,'div',{class:'jCxWc0bl'},{left:15,top:734,width:130,height:558});
  historyScroll.style.setProperty('overflow-y','auto');
  const history=el(f.doc,historyScroll,'div',{'data-e2e':'search-history-container'},{left:11,top:763,width:122,height:70});
  const historyItem=el(f.doc,history,'button',{}, {left:20,top:770,width:100,height:28},'最近搜索');
  const guess=el(f.doc,historyScroll,'div',{'data-e2e':'search-guess-container'},{left:19,top:882,width:114,height:128});
  const hot=el(f.doc,historyScroll,'div',{'data-e2e':'search-hot-container'},{left:19,top:1060,width:114,height:222});
  let historyClicks=0;historyItem.addEventListener('click',()=>{historyClicks++;});
  [historyPanel,historyInner,historyScroll].forEach((node)=>originalPanelStyles.set(node,inlineStyles(node)));
  const originalParents=[historyPanel.parentElement,historyInner.parentElement,historyScroll.parentElement,history.parentElement,guess.parentElement,hot.parentElement];

  api.refresh();
  assert.equal(historyPanel.parentElement,f.searchBar,'native panel remains a direct child of its original search bar');
  assert.equal(historyInner.parentElement,historyPanel);
  assert.equal(historyScroll.parentElement,historyInner);
  assert.equal(historyPanel.style.getPropertyValue('width'),'420px','the actual history/guess/hot shell receives the bounded native panel width');
  assert.equal(historyPanel.style.getPropertyValue('max-width'),'420px');
  assert.equal(historyPanel.style.getPropertyValue('position'),'fixed');
  assert.equal(historyPanel.style.getPropertyValue('left'),'168px','expanded panel starts 8px beyond the current 160px rail');
  assert.equal(historyInner.style.getPropertyValue('width'),'100%');
  assert.equal(historyScroll.style.getPropertyValue('width'),'100%');
  assert.equal(historyScroll.style.getPropertyValue('overflow-y'),'auto','the original native scroll path remains scrollable');
  assert.ok(parseFloat(historyScroll.style.getPropertyValue('max-height'))<=f.win.innerHeight-16);
  assert.equal(history.getAttribute('data-e2e'),'search-history-container');
  assert.equal(guess.getAttribute('data-e2e'),'search-guess-container');
  assert.equal(hot.getAttribute('data-e2e'),'search-hot-container');
  assert.deepEqual(inlineStyles(history),[],'native history content styling is untouched');
  assert.deepEqual(inlineStyles(guess),[],'native guess content styling is untouched');
  assert.deepEqual(inlineStyles(hot),[],'native hot content styling is untouched');
  assert.equal(f.suggestions.style.getPropertyValue('width'),'420px','the older .mahkhHpk adaptation is retained');
  assert.ok(parseFloat(f.suggestions.style.getPropertyValue('left'))>=168,'the older suggestions panel uses the same rail-right anchor');

  historyPanel.style.removeProperty('display');
  // Native UI opened the panel after installation; teardown preserves that live state.
  originalPanelStyles.set(historyPanel,originalPanelStyles.get(historyPanel).filter(([name])=>name!=='display'));
  api.refresh();
  assert.equal(historyPanel.style.getPropertyValue('width'),'420px','opening an existing native panel re-applies its outer size');
  assert.equal(historyPanel.getBoundingClientRect().left,168);
  const dock=f.doc.getElementById('douyin-sidebar-layout-action-dock');
  const lastRoute=f.routeRows[7].item.getBoundingClientRect();
  assert.equal(dock.style.getPropertyValue('top'),(lastRoute.bottom+2)+'px','dock begins two pixels after the final native route row');

  for(const label of ['壁纸','通知','消息','投稿']){
    const action=f.actions.find((item)=>item.label===label);
    const labelNode=action.root.querySelector('[data-douyin-sidebar-layout-label]');
    assert.ok(labelNode,label+' keeps a text label');
    const slot=labelNode.parentElement;
    assert.equal(slot.style.getPropertyValue('gap'),'12px',label+' uses the route row text gap');
    assert.equal(slot.style.getPropertyValue('padding'),'0 16px',label+' uses the route row inset');
    assert.equal(labelNode.style.getPropertyValue('font-size'),'16px');
    const icon=slot.querySelector('svg, i, img');
    assert.ok(icon,label+' keeps its original icon node');
    assert.equal(icon.style.getPropertyValue('width'),'24px');
    assert.equal(icon.style.getPropertyValue('height'),'24px');
    assert.equal(icon.style.getPropertyValue('padding'),'0');
    assert.equal(icon.style.getPropertyValue('border'),'0');
    assert.equal(action.root.parentElement,f.group,'the native toolbar component is not moved into the dock');
  }
  const searchButton=f.searchButton,searchInput=f.searchInput;
  assert.equal(searchButton.parentElement,f.searchBar,'search DOM order and parents remain native');
  assert.equal(searchButton.style.getPropertyValue('order'),'-1','search icon is visually leading without moving the native button');
  assert.equal(searchButton.style.getPropertyValue('width'),'24px');
  assert.equal(searchButton.style.getPropertyValue('border'),'0');
  assert.equal(searchButton.style.getPropertyValue('background'),'transparent');
  assert.equal(searchButton.style.getPropertyValue('left'),'0','native relative search-button offset is neutralized');
  assert.equal(searchInput.style.getPropertyValue('font-size'),'16px');
  assert.equal(f.searchFrame.style.getPropertyValue('order'),'0');
  const authoredPanelListener=listeners(historyItem);

  click(api.toggle);
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'collapsed');
  assert.equal(api.toggle.style.getPropertyValue('width'),'32px','toggle retains its 32px hit target');
  assert.equal(api.toggle.style.getPropertyValue('height'),'32px');
  assert.equal(api.toggle.style.getPropertyValue('border'),'0');
  assert.equal(api.toggle.style.getPropertyValue('background'),'transparent');
  assert.equal(api.toggle.style.getPropertyValue('-webkit-app-region'),'no-drag');
  const ownedStyle=f.doc.getElementById('douyin-sidebar-layout-style');
  assert.ok(ownedStyle.textContent.includes('::before'),'the chevron is drawn in CSS');
  assert.ok(ownedStyle.textContent.includes(':focus-visible'),'toggle has a visible keyboard focus style');
  assert.ok(ownedStyle.textContent.includes(':has(#dy-modal-video-container-waterFall'),'CSS guard targets the confirmed Douyin video detail id');
  assert.ok(!ownedStyle.textContent.includes(':has([role="dialog"]'),'generic dialogs do not suppress the toggle');
  assert.equal(searchButton.style.getPropertyValue('width'),'24px');
  assert.equal(searchButton.parentElement,f.searchBar);
  assert.equal(historyPanel.style.getPropertyValue('left'),'80px','collapsed panel stays 8px beyond the 72px rail');
  const beforeNativeClick=historyClicks;
  click(historyItem);
  assert.equal(historyClicks,beforeNativeClick+1,'native history selection still receives clicks');
  assert.equal(f.doc.body.getAttribute('data-douyin-sidebar-layout'),'collapsed','clicking inside the history popup does not collapse-toggle the search row');
  const wheel={type:'wheel',bubbles:true,deltaY:42,preventDefault(){this.defaultPrevented=true;}};
  historyScroll.dispatchEvent(wheel);
  assert.equal(wheel.defaultPrevented,undefined,'native history scrolling is not intercepted by the dock wheel handler');

  // A Douyin video-author avatar inside the detail is not the account avatar.
  const detail=el(f.doc,f.app,'div',{id:'dy-modal-video-container-waterFall','data-e2e':'modal-video-container',class:'modal-video-container'},{left:0,top:0,width:1440,height:900});
  detail.style.setProperty('position','fixed');detail.style.setProperty('z-index','504');
  const slideList=el(f.doc,detail,'div',{id:'slidelist',class:'isCssFullScreen'},{left:0,top:0,width:1440,height:900});
  const videoAuthor=el(f.doc,slideList,'a',{'data-e2e':'video-avatar'},{left:1300,top:400,width:64,height:64});
  el(f.doc,videoAuthor,'img',{'data-e2e':'live-avatar'},{left:1310,top:410,width:40,height:40});
  const observers=f.win._observers;
  const discovery=observers.find((observer)=>observer.targets.some((target)=>target.node===f.doc.body&&target.options.subtree));
  assert.ok(discovery,'the narrow child-list detail discovery observer is installed');
  discovery.callback([{type:'childList',target:f.app,addedNodes:[detail],removedNodes:[]}]);
  assert.equal(api.toggle.style.getPropertyValue('visibility'),'hidden','the confirmed native detail immediately hides the toggle');
  assert.equal(api.toggle.getAttribute('aria-hidden'),'true');
  assert.equal(api.toggle.disabled,true);
  assert.equal(f.doc.querySelector('[data-douyin-sidebar-layout-action="avatar"]'),f.avatar,'detail author imagery does not replace the toolbar account avatar');
  assert.equal(videoAuthor.getAttribute('data-douyin-sidebar-layout-action'),null);

  // An unrelated account menu with role=dialog remains independent of the detail guard.
  detail.parentElement.removeChild(detail);
  discovery.callback([{type:'childList',target:f.app,addedNodes:[],removedNodes:[detail]}]);
  assert.equal(api.toggle.style.getPropertyValue('visibility'),'');
  const accountMenu=el(f.doc,f.doc.body,'div',{class:'account-menu',role:'dialog'},{left:900,top:20,width:300,height:500});
  discovery.callback([{type:'childList',target:f.doc.body,addedNodes:[accountMenu],removedNodes:[]}]);
  assert.equal(api.toggle.style.getPropertyValue('visibility'),'','a generic account menu does not hide the toggle');

  const fullscreenMarker={};f.doc.fullscreenElement=fullscreenMarker;
  f.doc.dispatchEvent({type:'fullscreenchange'});
  assert.equal(api.toggle.style.getPropertyValue('visibility'),'hidden','native fullscreen also hides the toggle');
  f.doc.fullscreenElement=null;f.doc.dispatchEvent({type:'fullscreenchange'});
  assert.equal(api.toggle.style.getPropertyValue('visibility'),'');

  const parents=[historyPanel.parentElement,historyInner.parentElement,historyScroll.parentElement,history.parentElement,guess.parentElement,hot.parentElement];
  assert.deepEqual(parents,originalParents,'all native history/guess/hot DOM ancestry stays unchanged');
  assert.deepEqual(listeners(historyItem),authoredPanelListener,'native history click listener is not replaced');
  api.destroy();
  assert.deepEqual(inlineStyles(historyPanel),originalPanelStyles.get(historyPanel),'destroy restores history shell styles and priorities');
  assert.deepEqual(inlineStyles(historyInner),originalPanelStyles.get(historyInner),'destroy restores panel inner styles and priorities');
  assert.deepEqual(inlineStyles(historyScroll),originalPanelStyles.get(historyScroll),'destroy restores native scroll styles and priorities');
  assert.deepEqual(inlineStyles(searchInput),nativeInputStyles,'destroy restores input styles and priorities');
  assert.deepEqual(inlineStyles(searchButton),nativeButtonStyles,'destroy restores search button styles and priorities');
  assert.equal(historyPanel.parentElement,f.searchBar);
  assert.equal(historyItem.parentElement,history);
  assert.equal(listeners(historyItem).length,authoredPanelListener.length);
  assert.ok(f.win._observers.every((observer)=>observer.targets.length===0),'destroy disconnects both the original and presentation observers');
})();

(function narrowSearchPanelTracksRailWidth(){
  const f=buildFixture();f.win.innerWidth=400;
  const api=install(f.win,f.doc);
  const panel=el(f.doc,f.searchBar,'div',{class:'sYw1LTOe TZk3NEdv'},{left:14,top:718,width:130,height:575});
  api.refresh();
  for(const state of ['expanded','collapsed','expanded']){
    if(f.doc.body.getAttribute('data-douyin-sidebar-layout')!==state)click(api.toggle);
    const rail=f.nav.getBoundingClientRect(),box=panel.getBoundingClientRect();
    assert.equal(box.left,rail.right+8,'narrow popup remains beside current rail');
    assert.ok(box.right<=f.win.innerWidth-8,'narrow popup width stays inside viewport during endpoint changes');
    assert.equal(box.width,Math.min(420,f.win.innerWidth-rail.right-16));
  }
  api.destroy();
})();

console.log('sidebar smoke tests: PASS (native controls/footer/logo, late mount/compressed header, metrics, lifecycle, popup/observer/wheel/action+route React remount, fractional scroll/badge, avatar menu, animated rAF write budget)');
