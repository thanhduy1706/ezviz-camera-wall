/* Heroicons outline icons:
MIT License

Copyright (c) Tailwind Labs, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// Native HA live camera card with a compact, YAML-configurable caption.
class EzvizMinimalCamera extends HTMLElement {
  constructor() { super(); this.attachShadow({mode: 'open'}); }
  setConfig(config) {
    if (!config.entity) throw new Error('Camera entity is required');
    this._config = config;
    this._build();
  }
  set hass(value) { this._hass = value; if (this._card) this._card.hass = value; }
  getCardSize() { return 3; }
  connectedCallback() {
    if (this._config && !this._card) this._build();
  }
  disconnectedCallback() {
    // Invalidate any helper/updateComplete continuation before it can install
    // controls or timers on a detached tile. Reconnection builds a fresh player.
    this._buildGeneration = (this._buildGeneration || 0) + 1;
    this._card = null;
  }
  refresh() {
    // Recreate only this player so a stalled HLS session can recover without
    // forcing all cameras to reconnect at the same instant.
    this._card = null;
    this._nativeConfig = null;
    this.shadowRoot.replaceChildren();
    this._build();
  }
  setViewportSize(width, height) {
    this._viewportRatio = `${width}:${height}`;
    this.style.cssText = 'display:block;height:100%;min-height:0;min-width:0;overflow:hidden';
    if (this._card && this._nativeConfig) this._card.setConfig({...this._nativeConfig, aspect_ratio:this._viewportRatio});
  }
  async _build() {
    const config = this._config;
    const generation = this._buildGeneration = (this._buildGeneration || 0) + 1;
    try {
      const helpers = await (EzvizMinimalCamera._helpers ||= window.loadCardHelpers().catch(error => { EzvizMinimalCamera._helpers = null; throw error; }));
      if (config !== this._config || generation !== this._buildGeneration) return false;
      const {ui = {}, type, ...native} = config;
      const nativeConfig = {...native, type: 'picture-entity', show_name: true, show_state: false};
      if (!customElements.get('hui-picture-entity-card')) helpers.createCardElement(nativeConfig); // Lazy import only when needed.
      await customElements.whenDefined('hui-picture-entity-card');
      if (config !== this._config || generation !== this._buildGeneration) return false;
      const card = document.createElement('hui-picture-entity-card');
      this._nativeConfig = nativeConfig;
      card.setConfig({...nativeConfig, ...(this._viewportRatio ? {aspect_ratio:this._viewportRatio} : {})});
      card.style.cssText = 'display:block;height:100%;min-height:0';
      this._card = card;
      if (this._hass) card.hass = this._hass;
      this.shadowRoot.replaceChildren(card);
      await card.updateComplete;
      if (generation !== this._buildGeneration || this._card !== card) return false;
      const number = (key, fallback, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(ui[key])) ? Number(ui[key]) : fallback));
      const css = document.createElement('style');
      css.textContent = `
        :host { display:block; --ha-card-border-width:0px; --ha-card-box-shadow:none; }
        ha-card { border:0!important; border-radius:${number('corner_radius', 10, 0, 32)}px!important; box-shadow:none!important; }
        .footer.single {
          left:auto!important; right:${number('caption_inset', 6, 0, 32)}px!important;
          bottom:${number('caption_inset', 6, 0, 32)}px!important;
          max-width:calc(100% - 32px); box-sizing:border-box;
          padding:${number('caption_padding_y', 3, 0, 16)}px ${number('caption_padding_x', 8, 0, 24)}px!important;
          font-size:${number('caption_font_size', 12, 10, 24)}px!important;
          font-weight:500; line-height:1.4!important; text-align:right!important;
          color:#fff!important; background:rgba(12,17,23,${number('caption_opacity', 0.55, 0, 1)})!important;
          border-radius:5px; text-shadow:0 1px 2px rgba(0,0,0,.5);
          pointer-events:none;
        }
        .image-container:focus-visible { outline:2px solid var(--primary-color); outline-offset:-2px; }
      `;
      card.shadowRoot.append(css);
      return true;
    } catch (error) {
      if (generation !== this._buildGeneration) return false;
      this.shadowRoot.textContent = 'Camera UI could not load. Reload this page.';
      console.error('EZVIZ camera UI:', error);
    }
  }
}


class EzvizViewportGrid extends HTMLElement {
  static layout(width, height, count, gap) {
    // Small house views: full-width rows rather than narrow portrait cells.
    if (count <= 3) return {columns:1, rows:count};
    let best = {columns:1, rows:count}, score = -1;
    for (let columns=1; columns<=count; columns++) {
      const rows=Math.ceil(count/columns);
      const w=(width-gap*(columns-1))/columns, h=(height-gap*(rows-1))/rows;
      const area=Math.max(0,Math.min(w,h*16/9))*Math.max(0,Math.min(h,w*9/16));
      if (area>score) { score=area; best={columns,rows}; }
    }
    return best;
  }
  constructor() {
    super(); this.attachShadow({mode:'open'});
    this._resize=()=>this._fit();
  }
  setConfig(config) {
    if (!config.cards?.length) throw new Error('Camera cards required');
    this._clearStaggeredReload();
    this._config=config;
    const style=document.createElement('style');
    style.textContent=':host{display:block;box-sizing:border-box;min-width:0;overflow:hidden} .grid{display:grid;width:100%;height:100%;min-height:0;overflow:hidden}';
    this._grid=document.createElement('div'); this._grid.className='grid';
    this._cards=config.cards.map(c=>{
      const card=document.createElement('ezviz-minimal-camera'); card.setConfig(c);
      if(this._hass) card.hass=this._hass;
      this._grid.append(card); return card;
    });
    this.shadowRoot.replaceChildren(style,this._grid);
    this._scheduleReload();
    requestAnimationFrame(this._resize);
  }
  set hass(value) {this._hass=value; for(const card of this._cards||[]) card.hass=value;}
  getCardSize() {return 1;}
  _clearStaggeredReload() {
    for (const timer of this._staggerTimers || []) clearTimeout(timer);
    this._staggerTimers = new Set();
  }
  _scheduleReload() {
    clearTimeout(this._reloadTimer);
    const seconds=Number(this._config?.ui?.auto_reload_seconds ?? 600);
    if (!this.isConnected || !Number.isFinite(seconds) || seconds<=0) return;
    this._reloadTimer=setTimeout(()=>{
      if(this.isConnected) {
        // Refresh sequentially: avoids a 12-stream reconnect burst while
        // retaining the ten-minute recovery cycle.
        const stagger=Math.max(150,Math.min(3000,Number(this._config?.ui?.reload_stagger_ms)||700));
        this._staggerTimers ||= new Set();
        this._cards.forEach((card,index)=>{
          const timer=setTimeout(()=>{
            this._staggerTimers.delete(timer);
            // Do not tear down the selected audio session on a maintenance tick.
            // Check at execution time: selection may change during the stagger.
            if(this.isConnected && this._cards[index]===card && !card.keepAudioPlaying) card.refresh();
          },index*stagger);
          this._staggerTimers.add(timer);
        });
      }
      this._scheduleReload();
    },Math.max(60,seconds)*1000);
  }
  connectedCallback() {
    this._scheduleReload();
    window.addEventListener('resize',this._resize);
    window.visualViewport?.addEventListener('resize',this._resize);
    this._observer=new ResizeObserver(this._resize); this._observer.observe(this);
    // Header/tab layout can settle after the cards mount.
    this._timer=setTimeout(this._resize,500);
    requestAnimationFrame(this._resize);
  }
  disconnectedCallback() {
    window.removeEventListener('resize',this._resize);
    window.visualViewport?.removeEventListener('resize',this._resize);
    this._observer?.disconnect(); clearTimeout(this._timer); clearTimeout(this._reloadTimer);
    this._clearStaggeredReload();
  }
  _fit() {
    if(!this.isConnected||!this._grid) return;
    const rect=this.getBoundingClientRect(); if(!rect.width) return;
    const ui=this._config.ui||{};
    const gap=Math.max(0,Math.min(24,Number(ui.grid_gap) || 6));
    const bottom=Math.max(0,Math.min(64,Number(ui.viewport_bottom_space) || 8));
    const vh=window.visualViewport?.height||window.innerHeight;
    const height=Math.max(1,Math.floor(vh-Math.max(0,rect.top)-bottom));
    this.style.height=height+'px';
    let {columns,rows}=EzvizViewportGrid.layout(rect.width,height,this._cards.length,gap);
    const fixed=Number(ui.grid_columns);
    if(Number.isInteger(fixed)&&fixed>0&&fixed<=this._cards.length) {columns=fixed; rows=Math.ceil(this._cards.length/columns);}
    this._grid.style.cssText=`gap:${gap}px;grid-template-columns:repeat(${columns},minmax(0,1fr));grid-template-rows:repeat(${rows},minmax(0,1fr))`;
    const width=(rect.width-gap*(columns-1))/columns;
    const cellHeight=(height-gap*(rows-1))/rows;
    const key=[width,cellHeight].join(':');
    if(key!==this._sizeKey) { this._sizeKey=key; for(const card of this._cards) card.setViewportSize(width,cellHeight); }
  }
}
// Native HA camera interactions. Heroicons Outline v2.2.0, MIT, Tailwind Labs.
// SVG source: https://github.com/tailwindlabs/heroicons/tree/v2.2.0/optimized/24/outline
const ICONS = {"speaker-wave": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z\"/>\n</svg>\n", "speaker-x-mark": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M17.25 9.75 19.5 12m0 0 2.25 2.25M19.5 12l2.25-2.25M19.5 12l-2.25 2.25m-10.5-6 4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z\"/>\n</svg>\n", "arrows-pointing-out": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15\"/>\n</svg>\n", "arrows-up-down": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M3 7.5 7.5 3m0 0L12 7.5M7.5 3v13.5m13.5 0L16.5 21m0 0L12 16.5m4.5 4.5V7.5\"/>\n</svg>\n", "arrow-up": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M4.5 10.5 12 3m0 0 7.5 7.5M12 3v18\"/>\n</svg>\n", "arrow-down": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M19.5 13.5 12 21m0 0-7.5-7.5M12 21V3\"/>\n</svg>\n", "arrow-left": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18\"/>\n</svg>\n", "arrow-right": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3\"/>\n</svg>\n", "arrow-top-right-on-square": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25\"/>\n</svg>\n"};
const optionIcon=path=>`<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
Object.assign(ICONS,{
  camera:optionIcon('<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>'),
  'pip-enter':optionIcon('<rect x="2.75" y="4.75" width="18.5" height="14.5" rx="2"/><rect x="12.75" y="11.75" width="5.75" height="4.75" rx=".9"/><path d="m6.5 8 3.5 3.5m0-3v3h-3"/>'),
  'pip-exit':optionIcon('<rect x="2.75" y="4.75" width="18.5" height="14.5" rx="2"/><rect x="12.75" y="11.75" width="5.75" height="4.75" rx=".9"/><path d="M10 11.5 6.5 8m0 3V8h3"/>'),
  'eye-off':optionIcon('<path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.6 5.9A11 11 0 0 1 12 5.6c5 0 8.5 4.4 9.4 6.4-.35.78-1.1 2-2.2 3.16m-3 2.45A9.2 9.2 0 0 1 12 18.6c-5 0-8.5-4.4-9.4-6.6.47-1.02 1.57-2.66 3.2-4.01"/>')
});
const BaseCamera=EzvizMinimalCamera;
let selected=null, focusedCamera=null, focusOrigin=null, nextId=0;
const STREAM_MESSAGES={connecting:'Connecting…',buffering:'Buffering…',slow:'Taking longer than usual',error:'Video unavailable'};
const STREAM_EVENTS=['loadstart','emptied','playing','waiting','stalled','timeupdate','error'];
function media(root,result=[]) {
  for(const el of root.querySelectorAll('*')) {if(el.matches('video,audio'))result.push(el);if(el.shadowRoot)media(el.shadowRoot,result);}
  return result;
}
class InteractiveCamera extends BaseCamera {
  _motion(el, frames, duration) {
    if(!this.isConnected||!el?.animate||this._reducedMotion?.matches)return null;
    const animation=el.animate(frames,{duration,easing:'cubic-bezier(.22,1,.36,1)'});
    (this._motions ||= new Set()).add(animation);
    const release=()=>this._motions.delete(animation);
    animation.addEventListener('finish',release,{once:true});
    animation.addEventListener('cancel',release,{once:true});
    return animation;
  }
  _settlePad() {
    this._padAnimation?.cancel();this._padAnimation=null;
    if(!this._pad)return;
    this._pad.hidden=!this._padVisible;
    if(this._pad.hidden&&this._pad.matches(':popover-open'))this._pad.hidePopover();
  }
  _showPad(visible) {
    if(this._padVisible===visible){if(!visible&&(selected!==this||!this.isConnected))this._settlePad();return;}
    this._padVisible=visible;
    this._padAnimation?.cancel();this._padAnimation=null;
    this._pad.inert=!visible;
    this._pad.setAttribute('aria-hidden',String(!visible));
    if(visible) {
      this._pad.hidden=false;this._layoutControls();
      this._padAnimation=this._motion(this._pad,[{opacity:0,scale:'.92'},{opacity:1,scale:'1'}],180);
    } else if(selected===this&&this.isConnected&&!this._pad.hidden) {
      if(this._pad.contains(this.shadowRoot.activeElement))this._toggle.focus();
      const animation=this._motion(this._pad,[{opacity:1,scale:'1'},{opacity:0,scale:'.96'}],120);
      this._padAnimation=animation;
      if(animation)animation.addEventListener('finish',()=>{if(this._padAnimation===animation&&!this._padVisible)this._settlePad();},{once:true});
      else this._settlePad();
    } else this._settlePad();
  }
  _setZoom(value) {
    this._zoom=Math.max(1,Math.min(4,Math.round(value*100)/100));
    if(this._zoom===1)this._panX=this._panY=0;
    this._applyZoom();this._renderControls();
  }
  _touchStart(e) {
    const touches=this._touches ||= new Map();
    if(touches.size>=2)return;
    if(!touches.size)this._dragged=false;
    touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    this.setPointerCapture(e.pointerId);
    if(touches.size===2){
      const [a,b]=touches.values(),r=this.getBoundingClientRect();
      this._pinch={distance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),scale:this._zoom||1,
        x:(a.x+b.x-r.left-r.right)/2,y:(a.y+b.y-r.top-r.bottom)/2,
        panX:this._panX||0,panY:this._panY||0,centerX:(r.left+r.right)/2,centerY:(r.top+r.bottom)/2};
      this._dragged=true;this._zoomOpen=false;this._padOpen=false;
    }else this._drag={id:e.pointerId,x:e.clientX,y:e.clientY,panX:this._panX||0,panY:this._panY||0};
  }
  _touchMove(e) {
    const touches=this._touches;
    if(!touches?.has(e.pointerId))return;
    touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const pinch=this._pinch;
    if(!pinch)return;
    const [a,b]=touches.values();
    const zoom=Math.max(1,Math.min(4,pinch.scale*Math.hypot(b.x-a.x,b.y-a.y)/pinch.distance));
    const ratio=zoom/pinch.scale;
    this._panX=(a.x+b.x)/2-pinch.centerX-(pinch.x-pinch.panX)*ratio;
    this._panY=(a.y+b.y)/2-pinch.centerY-(pinch.y-pinch.panY)*ratio;
    this._setZoom(zoom);
  }
  _touchEnd(e) {
    if(!this._touches?.delete(e.pointerId))return;
    if(this._pinch){
      this._pinch=null;
      const [remaining]=this._touches;
      this._drag=remaining?{id:remaining[0],...remaining[1],panX:this._panX||0,panY:this._panY||0}:null;
    }
  }
  _layoutZoom(rect) {
    const compact=rect.width<188||(rect.height<112&&rect.width<224);
    if(!compact||selected!==this)this._zoomOpen=false;
    const open=compact&&!!this._zoomOpen;
    const dock=this._zoomControls;
    this._zoomToggle.hidden=!compact||selected!==this;
    this._zoomToggle.setAttribute('aria-expanded',String(open));
    dock.hidden=selected!==this||(compact&&!open);
    dock.toggleAttribute('data-floating',open);
    if(!open){if(dock.matches(':popover-open'))dock.hidePopover();dock.removeAttribute('popover');dock.style.removeProperty('left');dock.style.removeProperty('top');return;}
    if(dock.showPopover&&!dock.hasAttribute('popover'))dock.setAttribute('popover','manual');
    const anchor=this._zoomToggle.getBoundingClientRect(),vv=window.visualViewport;
    const left=(vv?.offsetLeft||0)+4,top=(vv?.offsetTop||0)+4;
    const right=left+(vv?.width||innerWidth)-8,bottom=top+(vv?.height||innerHeight)-8;
    dock.style.left=`${Math.max(left,Math.min(anchor.left,right-132))}px`;
    dock.style.top=`${Math.max(top,Math.min(anchor.bottom+4<=bottom-44?anchor.bottom+4:anchor.top-48,bottom-44))}px`;
    if(dock.showPopover&&!dock.matches(':popover-open'))dock.showPopover();
  }
  _applyZoom() {
    const scale=this._zoom||1;
    const rect=(focusedCamera===this&&this._card?this._card:this).getBoundingClientRect();
    const limitX=rect.width*(scale-1)/2,limitY=rect.height*(scale-1)/2;
    this._panX=Math.max(-limitX,Math.min(limitX,this._panX||0));
    this._panY=Math.max(-limitY,Math.min(limitY,this._panY||0));
    for(const video of media(this.shadowRoot).filter(el=>el.tagName==='VIDEO')) {
      const transform=scale===1?'':`translate(${this._panX}px, ${this._panY}px) scale(${scale})`;
      if(video.style.transform!==transform){video.style.transformOrigin='center';video.style.transform=transform;}
      video.style.touchAction=scale>1&&selected===this?'none':'';
      video.style.cursor=scale>1?'grab':'';
    }
  }
  _isInPiP(video=this._streamVideo) {
    return !!video&&(video.getRootNode().pictureInPictureElement===video||document.pictureInPictureElement===video||video.webkitPresentationMode==='picture-in-picture');
  }
  _pipMode(video) {
    if(!video||video.disablePictureInPicture)return '';
    if(document.pictureInPictureEnabled&&typeof video.requestPictureInPicture==='function')return 'standard';
    if(video.webkitSupportsPresentationMode?.('picture-in-picture')&&typeof video.webkitSetPresentationMode==='function')return 'webkit';
    return '';
  }
  async _togglePiP() {
    const video=this._streamVideo,mode=this._pipMode(video),active=this._isInPiP(video);
    if(this._pipBusy||!mode||(!active&&video.readyState<1))return;
    this._pipBusy=true;this._optionsOpen=false;this._renderControls();this._more.focus({preventScroll:true});
    try {
      if(mode==='webkit')video.webkitSetPresentationMode(active?'inline':'picture-in-picture');
      else if(active)await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      if(this.isConnected&&video===this._streamVideo)this._setStatus('Picture-in-picture could not open or close.',4000);
    } finally {this._pipBusy=false;this._renderControls();}
  }
  get keepAudioPlaying() { return (focusedCamera===this||this._isInPiP()||(selected===this&&!this._userMuted)); }
  _syncAudio() {
    const active=selected===this&&!this._userMuted;
    const entries=media(this._card?.shadowRoot||this.shadowRoot);
    for(const el of entries){if(el.muted!==!active)el.muted=!active;if(el.volume!==1)el.volume=1;}
    return entries;
  }
  _stopStreamFeedback() {
    this._streamListener?.abort();this._streamListener=null;
    this._streamVideo=undefined;this._streamFeedback=null;
  }
  _updateStreamFeedback(video,event) {
    const feedback=this._streamFeedback;
    if(!feedback?.isConnected)return;
    const now=performance.now();
    if(video!==this._streamVideo||this._streamSince===undefined){
      this._streamListener?.abort();
      this._streamVideo=video;this._streamSince=now;
      this._streamStarted=false;this._streamWaiting=false;this._streamTime=0;
      if(video){
        this._streamListener=new AbortController();
        for(const type of STREAM_EVENTS)video.addEventListener(type,e=>this._updateStreamFeedback(video,e.type),{signal:this._streamListener.signal});
      }
    }
    if(event==='loadstart'||event==='emptied'){
      this._streamStarted=false;this._streamWaiting=false;this._streamSince=now;this._streamTime=0;
    }else if(event==='playing'||(!video?.paused&&video?.readyState>=2&&video.currentTime>0&&video.currentTime!==this._streamTime&&event!=='waiting')){
      this._streamStarted=true;this._streamWaiting=false;
    }else if((event==='waiting'||(event==='stalled'&&video.readyState<3))&&!this._streamWaiting){
      this._streamWaiting=true;this._streamSince=now;
    }
    if(video)this._streamTime=video.currentTime;
    const elapsed=now-this._streamSince;
    const pending=!this._streamStarted||this._streamWaiting;
    const state=video?.error&&video.error.code!==1?'error':!pending?'playing':elapsed>=8500?'slow':elapsed>=300?(this._streamStarted?'buffering':'connecting'):'quiet';
    if(feedback.dataset.state===state)return;
    feedback.dataset.state=state;
    this.setAttribute('aria-busy',String(['connecting','buffering','slow'].includes(state)));
    this._streamMessage.textContent=STREAM_MESSAGES[state]||'';
    this._streamRetry.hidden=state!=='slow'&&state!=='error';
    feedback.hidden=!(state in STREAM_MESSAGES);
  }
  _deselect() {
    if(selected===this)selected=null;
    this._optionsOpen=false;this.removeAttribute('data-clean-view');
    this._userMuted=true;this._padOpen=false;this._touches?.clear();this._pinch=null;this._drag=null;
    this.removeAttribute('data-selected');this.setAttribute('aria-description','Camera not selected');
    if((this._zoom||1)>1)this._applyZoom();
    this._syncAudio();this._renderControls();
  }
  _select() {
    if(selected&&selected!==this)selected._deselect();
    selected=this;this._userMuted=false;
    this.setAttribute('data-selected','');this.setAttribute('aria-description','Camera selected. On a touch screen, pinch to zoom or drag to pan while zoomed.');
    this._syncAudio();this._renderControls();
  }
  _toggleSelection(){if(selected===this)this._deselect();else this._select();}
  _focusPeers() {return [...this.getRootNode().querySelectorAll('ezviz-wall-tile')].filter(tile=>tile._focusBar?.isConnected);}
  _syncFocusRatio() {
    const image=this._card?.shadowRoot?.querySelector('hui-image');
    if(!image)return;
    const ratio=focusedCamera===this?'16:9':this._viewportRatio||'16:9';
    if(image.aspectRatio!==ratio)image.aspectRatio=ratio;
  }
  async _takeSnapshot() {
    const v=media(this._card?.shadowRoot||this.shadowRoot).find(el=>el.tagName==='VIDEO');
    if(!v||v.readyState<2||!v.videoWidth||!v.videoHeight){this._setStatus('Waiting for a video frame',2400);return;}
    try {
      const canvas=document.createElement('canvas');canvas.width=v.videoWidth;canvas.height=v.videoHeight;
      canvas.getContext('2d').drawImage(v,0,0);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error();
      const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;
      a.download=`${this._config.entity}-${new Date().toISOString().replace(/:/g,'-')}.png`;
      document.body.append(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    } catch {this._setStatus('Could not capture this frame',3000);}
  }
  _openExpanded() {
    if(focusedCamera===this)return;
    if(selected!==this)this._select();
    if(!this.showPopover||!this._focusBar?.isConnected){this.dispatchEvent(new CustomEvent('hass-more-info',{detail:{entityId:this._config.entity},bubbles:true,composed:true}));return;}
    this._setCleanView(false);
    this.setAttribute('popover','manual');this.setAttribute('data-focus-view','');
    try {this.showPopover();} catch {
      this.removeAttribute('popover');this.removeAttribute('data-focus-view');
      this.dispatchEvent(new CustomEvent('hass-more-info',{detail:{entityId:this._config.entity},bubbles:true,composed:true}));return;
    }
    focusOrigin ||= this;
    focusedCamera=this;
    this._lockedPeers=this._focusPeers().filter(tile=>tile!==this&&!tile.inert);
    for(const tile of this._lockedPeers)tile.inert=true;
    this._gridLabel=this.getAttribute('aria-label');
    this.setAttribute('role','dialog');this.setAttribute('aria-modal','true');
    this.setAttribute('aria-label',`Camera viewer: ${this._focusName.textContent}`);
    this._focusBar.hidden=false;
    const hasPeers=this._focusPeers().length>1;
    this._focusPrev.hidden=this._focusNext.hidden=!hasPeers;
    this._syncFocusRatio();this._applyZoom();this._renderControls();this._focusClose.focus({preventScroll:true});
  }
  _closeExpanded(restore=true) {
    if(focusedCamera!==this)return;
    focusedCamera=null;
    for(const tile of this._lockedPeers||[])tile.inert=false;
    this._lockedPeers=[];
    if(this.matches(':popover-open'))this.hidePopover();
    this.removeAttribute('popover');this.removeAttribute('data-focus-view');this.removeAttribute('aria-modal');
    this.setAttribute('role','group');this.setAttribute('aria-label',this._gridLabel);
    this._focusBar.hidden=true;
    this._syncFocusRatio();this._setCleanView(false);this._applyZoom();
    if(restore){const origin=focusOrigin;focusOrigin=null;if(origin?.isConnected)origin._expand.focus({preventScroll:true});}
  }
  _stepExpanded(direction) {
    const peers=this._focusPeers();
    if(peers.length<2)return;
    const next=peers[(peers.indexOf(this)+direction+peers.length)%peers.length];
    this._closeExpanded(false);next._openExpanded();
    if(!focusedCamera)focusOrigin=null;
  }
  _renderControls() {
    if(!this._controls)return;
    const active=selected===this;
    const announce=active?'polite':'off';
    if(this._streamMessage?.getAttribute('aria-live')!==announce)this._streamMessage?.setAttribute('aria-live',announce);
    const zoom=this._zoom||1;
    // At 1×, reserve pinch on the selected camera image but allow vertical scrolling.
    const touchAction=active?(zoom>1?'none':'pan-y'):'';
    if(this._card&&this._card.style.touchAction!==touchAction)this._card.style.touchAction=touchAction;
    if(this._touchSurface.style.touchAction!==touchAction)this._touchSurface.style.touchAction=touchAction;
    this._zoomIn.disabled=zoom>=4;this._zoomOut.disabled=zoom<=1;
    const level=`${Math.round(zoom*10)/10}×`;
    if(this._zoomReset.textContent!==level){
      this._zoomReset.textContent=level;
      this._zoomReset.setAttribute('aria-label',`Reset digital zoom to 1× (currently ${level})`);
      this._zoomToggle.textContent=level;
    }
    const audible=active&&!this._userMuted;
    const icon=audible?'speaker-wave':'speaker-x-mark';
    if(this._speaker.dataset.icon!==icon){this._speaker.innerHTML=ICONS[icon];this._speaker.dataset.icon=icon;this._motion(this._speaker.firstElementChild,[{opacity:.35,scale:'.88'},{opacity:1,scale:'1'}],140);}
    const speakerLabel=audible?'Mute camera':'Unmute camera';
    this._speaker.title=speakerLabel;this._speaker.setAttribute('aria-label',speakerLabel);
    this._speaker.setAttribute('aria-pressed',String(active&&!this._userMuted));
    this._toggle.hidden=!active||!Object.keys(this._config.ptz_buttons||{}).some(k=>['up','down','left','right'].includes(k));
    this._toggle.setAttribute('aria-expanded',String(active&&!!this._padOpen));
    this._showPad(active&&!!this._padOpen);
    if(this._lastActive!==active){
      this._lastActive=active;
      if(active)for(const el of [this._speaker,this._toggle,this.shadowRoot.querySelector('.caption')])if(!el.hidden)this._motion(el,[{opacity:0,translate:'0 3px'},{opacity:1,translate:'0 0'}],160);
    }
    if(this._lastStatus!==this._status.textContent){this._lastStatus=this._status.textContent;if(this._lastStatus)this._motion(this._status,[{opacity:0,translate:'0 -2px'},{opacity:1,translate:'0 0'}],140);}
    this._pad.setAttribute('aria-busy',String(!!this._ptzBusy));
    this._layoutControls();
    for(const [direction,button] of Object.entries(this._directions)) {
      const entity=this._config.ptz_buttons?.[direction];
      button.disabled=!!this._ptzBusy||!entity||!this._hass?.states[entity]||this._hass.states[entity].state==='unavailable';
    }
  }
  _layoutControls() {
    if(!this._pad)return;
    if(focusedCamera===this)this._syncFocusRatio();
    const rect=(focusedCamera===this&&this._card?this._card:this).getBoundingClientRect();
    const touch=matchMedia('(pointer:coarse)').matches;
    // Circular clipped targets remain disjoint at diagonal centre distances.
    const target=touch?32:28;
    const size=touch?80:72;
    this._pad.style.setProperty('--ptz-target',`${target}px`);
    this._pad.style.width=this._pad.style.height=`${size}px`;
    this.toggleAttribute('data-short',rect.height<112);
    this._layoutZoom(rect);
    this._layoutOptions();
    if(!this._pad.showPopover||!this._pad.isConnected)return;
    const open=this._pad.matches(':popover-open');
    if(this._pad.hidden){if(open)this._pad.hidePopover();return;}
    const anchor=this._toggle.getBoundingClientRect();
    const viewport=window.visualViewport;
    const minX=(viewport?.offsetLeft||0)+4,minY=(viewport?.offsetTop||0)+4;
    const maxX=minX+(viewport?.width||innerWidth)-size-8;
    const maxY=minY+(viewport?.height||innerHeight)-size-8;
    // Keep the popover clear of caption, speaker and disclosure hit areas,
    // including neighbouring cells when a short cell requires the top layer.
    const obstacles=[];
    const cards=this.getRootNode().querySelectorAll('ezviz-wall-tile');
    for(const card of cards)for(const el of card.shadowRoot?.querySelectorAll('.name,.expand,.speaker,.ptz-toggle,.zoom-toggle,.zoom-controls,.more-options')||[]) {
      if(el.hidden||!el.getClientRects().length||(el.classList.contains('speaker')&&card!==this))continue;
      obstacles.push(el.getBoundingClientRect());
    }
    const placementKey=JSON.stringify([target,minX,minY,maxX,maxY,anchor.left,anchor.top,obstacles.map(r=>[r.left,r.top,r.right,r.bottom])]);
    if(open&&this._placementKey===placementKey)return;
    this._placementKey=placementKey;
    const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
    const preferred={x:clamp(anchor.left+anchor.width/2-size/2,minX,maxX),y:clamp(anchor.top-size-4,minY,maxY)};
    const xs=[preferred.x,minX,maxX],ys=[preferred.y,minY,maxY];
    for(const r of obstacles){xs.push(clamp(r.left-size-4,minX,maxX),clamp(r.right+4,minX,maxX));ys.push(clamp(r.top-size-4,minY,maxY),clamp(r.bottom+4,minY,maxY));}
    let best=null,score=Infinity;
    for(const x of xs)for(const y of ys){
      if(obstacles.some(r=>x<r.right+2&&x+size>r.left-2&&y<r.bottom+2&&y+size>r.top-2))continue;
      const distance=(x-preferred.x)**2+(y-preferred.y)**2;
      if(distance<score){best={x,y};score=distance;}
    }
    // The circular panel's empty corners are click-through. Before moving
    // away, try positions where all four real targets clear every tile.
    if(!best) {
      const middle=(size-target)/2;
      const offsets=[[middle,0],[middle,size-target],[0,middle],[size-target,middle]];
      const targetXs=new Set(xs),targetYs=new Set(ys);
      for(const r of obstacles)for(const [dx,dy] of offsets){
        targetXs.add(clamp(r.left-target-dx-2,minX,maxX));targetXs.add(clamp(r.right-dx+2,minX,maxX));
        targetYs.add(clamp(r.top-target-dy-2,minY,maxY));targetYs.add(clamp(r.bottom-dy+2,minY,maxY));
      }
      for(const x of targetXs)for(const y of targetYs){
        if(offsets.some(([dx,dy])=>obstacles.some(r=>x+dx<r.right+1&&x+dx+target>r.left-1&&y+dy<r.bottom+1&&y+dy+target>r.top-1)))continue;
        const distance=(x-preferred.x)**2+(y-preferred.y)**2;
        if(distance<score){best={x,y};score=distance;}
      }
    }
    this._pad.dataset.placement=best?'clear':'local';
    // Dense all-camera grids may have no free 72/80px square anywhere.
    // In that case keep this tile's caption/disclosure usable and let the
    // top layer extend over neighbouring imagery rather than grow the grid.
    if(!best) {
      const local=Array.from(this.shadowRoot.querySelectorAll('.name,.expand,.speaker,.ptz-toggle')).filter(el=>!el.hidden&&el.getClientRects().length).map(el=>el.getBoundingClientRect());
      for(const x of xs)for(const y of ys){
        if(local.some(r=>x<r.right+2&&x+size>r.left-2&&y<r.bottom+2&&y+size>r.top-2))continue;
        const distance=(x-preferred.x)**2+(y-preferred.y)**2;
        if(distance<score){best={x,y};score=distance;}
      }
    }
    const position=best||preferred;
    this._pad.style.left=`${position.x}px`;this._pad.style.top=`${position.y}px`;
    if(!open)this._pad.showPopover();
  }
  _setStatus(message, dismissAfter=0) {
    clearTimeout(this._statusTimer);this._statusTimer=null;
    const status=this._status;
    status.textContent=message;
    if(dismissAfter)this._statusTimer=setTimeout(()=>{
      this._statusTimer=null;
      if(this._status===status&&status.textContent===message){status.textContent='';this._renderControls();}
    },dismissAfter);
  }
  async _move(direction) {
    const entity=this._config.ptz_buttons?.[direction];
    if(selected!==this||this._ptzBusy||!entity||this._directions[direction].disabled)return;
    this._ptzBusy=true;this._setStatus('Sending command…');this._renderControls();
    try {
      // Never retry via fallback after a failed service: it could duplicate movement.
      const modern=!!this._hass.services?.ezviz_live?.ptz;
      await this._hass.callService(modern?'ezviz_live':'button',modern?'ptz':'press',modern?{entity_id:entity,speed:5,duration:0.3}:{entity_id:entity});
      if(this.isConnected)this._setStatus('Command sent',3000);
    } catch(error) {if(this.isConnected)this._setStatus(`PTZ error: ${error?.message||'Unable to control camera. Try again.'}`);}
    finally {this._ptzBusy=false;this._renderControls();}
  }
  _layoutOptions() {
    const more=this._more,options=this._options;
    if(!more||!options)return;
    const active=selected===this&&!this.hasAttribute('data-clean-view');
    const open=active&&this._optionsOpen;
    more.hidden=!active;
    more.setAttribute('aria-expanded',String(!!open));
    if(!open){if(options.matches(':popover-open'))options.hidePopover();options.hidden=true;return;}
    const video=this._streamVideo,pip=this._pipButton,playing=this._isInPiP(video);
    pip.hidden=!this._pipMode(video)&&!playing;
    pip.disabled=this._pipBusy||(!playing&&(!video||video.readyState<1));
    const label=playing?'Exit picture in picture':'Picture in picture';
    if(pip.getAttribute('aria-label')!==label){
      pip.setAttribute('aria-label',label);
      const icon=playing?'pip-exit':'pip-enter';
      pip.firstElementChild.outerHTML=ICONS[icon];pip.dataset.icon=icon;
    }
    pip.title=pip.disabled?'Wait for the video to load':label;
    options.hidden=false;
    if(options.isConnected&&options.showPopover&&!options.matches(':popover-open'))options.showPopover();
    const anchor=more.getBoundingClientRect(),vv=window.visualViewport;
    const x=(vv?.offsetLeft||0)+4,y=(vv?.offsetTop||0)+4;
    const width=options.offsetWidth,height=options.offsetHeight;
    const right=x+(vv?.width||innerWidth)-8,bottom=y+(vv?.height||innerHeight)-8;
    options.style.left=`${Math.max(x,Math.min(anchor.left,right-width))}px`;
    options.style.top=`${Math.max(y,Math.min(anchor.top-height-4,bottom-height))}px`;
  }
  _setCleanView(hidden) {
    this._optionsOpen=this._zoomOpen=this._padOpen=false;
    this.toggleAttribute('data-clean-view',hidden);
    this._renderControls();
  }
  async _build() {
    this._stopStreamFeedback();this._streamSince=undefined;
    clearInterval(this._audioTimer);
    clearTimeout(this._statusTimer);this._statusTimer=null;
    this._padVisible=false;this._settlePad();
    for(const animation of this._motions||[])animation.cancel();
    if (!await super._build()) return;
    if(!this._card)return;
    if(this._nativeConfig) {
      delete this._nativeConfig.ptz_buttons;
      Object.assign(this._nativeConfig,{show_name:false,tap_action:{action:'none'},hold_action:{action:'none'},double_tap_action:{action:'none'}});
      this._card.setConfig({...this._nativeConfig,aspect_ratio:this._viewportRatio||'16:9'});
    }
    // The minimal wrapper supplies .footer.single; hide only this local replaced caption.
    this._card.style.overflow='hidden';
    this._card.classList.add('camera-frame');
    const nativeStyle=document.createElement('style');nativeStyle.textContent='.footer.single{display:none!important}.image-container{overflow:hidden!important}ha-card{border-radius:var(--ezviz-frame-radius)!important}';this._card.shadowRoot.append(nativeStyle);
    const style=document.createElement('style');style.textContent=`
:host{position:relative;isolation:isolate;cursor:pointer;--ezviz-frame-radius:14px;--camera-surface:rgba(20,20,20,.88);--camera-text:#fff;--camera-edge:#ffffff40;--camera-ease:cubic-bezier(.22,1,.36,1)}
:host{--glass-sheen:linear-gradient(155deg,#ffffff1f,#ffffff05 45%,#0002);--glass-edge:#ffffff4d;--glass-shadow:inset 0 1px 0 #ffffff28,inset 0 -1px 0 #ffffff12,0 4px 12px #0005}
.camera-frame{border-radius:var(--ezviz-frame-radius)}
:host([data-focus-view]:popover-open){--focus-width:min(94vw,1200px,calc((85dvh - 52px)*16/9));position:fixed!important;inset:0;margin:auto;box-sizing:border-box;display:flex!important;flex-direction:column;width:var(--focus-width)!important;height:calc(var(--focus-width)*9/16 + 52px)!important;max-width:none;max-height:none;background:#202020;color:var(--camera-text);border:0;padding:0;border-radius:var(--ezviz-frame-radius);box-shadow:0 18px 70px #0009}
:host([data-focus-view])::backdrop{background:#000b;pointer-events:auto;touch-action:none}
:host([data-focus-view]) .camera-frame{width:100%;height:calc(100% - 52px)!important;flex:none;border-radius:var(--ezviz-frame-radius) var(--ezviz-frame-radius) 0 0}
:host([data-focus-view]) .controls,:host([data-focus-view]) .camera-touch-surface{bottom:52px}
:host([data-focus-view]) .caption{display:none}
.focus-bar{height:52px;flex:none;position:relative;z-index:31;box-sizing:border-box;display:flex;align-items:center;gap:2px;padding:0 4px;background:var(--glass-sheen),#252525;font:600 13px/1.2 system-ui,sans-serif}
.focus-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}
:host([data-clean-view]) .focus-bar>:not(.focus-close){visibility:hidden}
:host([data-clean-view]) .focus-close{margin-left:auto}
:host::after{content:'';position:absolute;inset:0;border:3px solid transparent;border-radius:var(--ezviz-frame-radius);box-sizing:border-box;pointer-events:none;z-index:30;opacity:.8}
:host([data-selected]){--camera-selection-color:var(--camera-group-color,#cbd5e1)}
:host([data-selected])::after{border-color:var(--camera-selection-color)}
:host(:focus-visible){outline:3px solid white;outline-offset:-6px;border-radius:var(--ezviz-frame-radius)}
.controls{position:absolute;inset:0;pointer-events:none;z-index:31;color:var(--camera-text)}
.camera-touch-surface{display:none;position:absolute;inset:0;z-index:1}
@media(pointer:coarse){.camera-touch-surface{display:block}}
button{position:relative;isolation:isolate;display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;padding:0;border:0;background:transparent;color:var(--camera-selection-color,var(--camera-text));cursor:pointer;pointer-events:auto;touch-action:manipulation}
button::before{content:'';position:absolute;width:30px;height:30px;box-sizing:border-box;border:1px solid var(--glass-edge);border-radius:50%;background:var(--glass-sheen),var(--camera-surface);box-shadow:var(--glass-shadow);z-index:-1}
button svg{width:18px;height:18px}button:enabled:active::before{background-color:#484848}button:disabled{opacity:.45;cursor:not-allowed}
@media(hover:hover) and (pointer:fine){button:enabled:hover::before{background-color:#373737;border-color:#fff9}button:enabled:hover:active::before{background-color:#484848}}
button:focus-visible{outline:2px solid white;outline-offset:-3px;border-radius:50%}
[hidden]{display:none!important}.speaker{position:absolute;top:4px;right:4px}
.grid-snapshot{display:none}
@media (hover:hover) and (pointer:fine) and (min-width:768px){:host(:not([inert]):not([data-focus-view]):not([data-clean-view])) .grid-snapshot{display:grid;position:absolute;right:48px;top:4px}}
.caption{position:absolute;right:4px;bottom:4px;display:flex;align-items:center;gap:0;max-width:calc(50% - 30px);height:44px;pointer-events:none}
:host(:not([data-selected])) .caption{max-width:calc(100% - 8px)}
.name{font:600 11px/1.45 var(--paper-font-body1_-_font-family,Arial,sans-serif);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--camera-surface);border:1px solid var(--camera-edge);border-radius:6px;padding:3px 7px}.expand{flex:none}

.ptz-toggle{position:absolute;bottom:4px;left:calc(50% - 22px)}
.ptz-toggle svg{transform:rotate(45deg)}
.zoom-controls{position:absolute;top:4px;left:4px;display:flex;pointer-events:auto}
.zoom-controls[data-floating]{position:fixed;inset:auto;margin:0;padding:0;border:0;border-radius:24px;color:var(--camera-text);overflow:visible;box-shadow:var(--glass-shadow),0 0 0 1px var(--glass-edge)}
.zoom-controls::backdrop{background:transparent;pointer-events:none}
.zoom-controls button{font:600 16px/1 Arial,sans-serif}.zoom-controls .zoom-reset,.zoom-toggle{font:600 12px/1 Arial,sans-serif;font-variant-numeric:tabular-nums}
.zoom-toggle{position:absolute;top:4px;left:4px}
.more-options{position:absolute;bottom:4px;left:4px}
.camera-options{position:fixed;inset:auto;margin:0;display:flex;align-items:center;gap:2px;box-sizing:border-box;width:max-content;padding:2px;border:1px solid var(--glass-edge);border-radius:25px;color:var(--camera-text);pointer-events:auto;box-shadow:var(--glass-shadow),0 6px 16px #0005}
.camera-options,.zoom-controls[data-floating]{background:var(--glass-sheen),rgba(26,26,26,.94)}
@supports ((backdrop-filter:blur(16px)) or (-webkit-backdrop-filter:blur(16px))){
  .camera-options,.zoom-controls[data-floating]{background:var(--glass-sheen),rgba(20,20,20,.74);-webkit-backdrop-filter:blur(16px) saturate(1.18);backdrop-filter:blur(16px) saturate(1.18)}
}
@media (prefers-reduced-transparency:reduce),(prefers-contrast:more){
  .camera-options,.zoom-controls[data-floating]{background:#202020;-webkit-backdrop-filter:none;backdrop-filter:none}
  button::before{background:#202020}
}
.camera-options::backdrop{pointer-events:none;background:transparent}
.camera-options button{flex:none;border-radius:50%}
.camera-options button svg{width:17px;height:17px}
.camera-options button::before{display:none}.camera-options button:enabled:active{background:#ffffff26}
@media(hover:hover) and (pointer:fine){.camera-options button:enabled:hover{background:#ffffff1e}}
.camera-options button:focus-visible{outline:1.5px solid currentColor;outline-offset:-5px}
:host([data-clean-view]) .controls>:not(.stream-feedback){display:none!important}
:host([data-short]) .zoom-controls:not([data-floating]),:host([data-short]) .zoom-toggle{left:48px}
:host([data-short]) .speaker{right:auto;left:4px}
:host([data-short]) .caption{max-width:calc(50% - 30px)}
@media(pointer:coarse){
  :host(:not([data-selected])) .name{display:none}
  :host([data-selected]) .caption{left:4px;max-width:none;justify-content:flex-end}
  :host([data-selected]) .name{position:absolute;right:0;bottom:44px;box-sizing:border-box;max-width:100%;white-space:normal;overflow-wrap:anywhere;text-overflow:clip}
  .speaker,.zoom-toggle,.zoom-controls{z-index:1}
}
.ptz-pad{position:absolute;bottom:52px;left:50%;transform:translateX(-50%);box-sizing:border-box;width:72px;height:72px;border:0;box-shadow:inset 0 0 0 1px #ffffff75;border-radius:50%;background:rgba(12,17,23,.42);pointer-events:none;--ptz-target:28px}
.ptz-pad:popover-open{position:fixed;inset:auto;margin:0;transform:none;color:var(--camera-text);overflow:visible;padding:0;isolation:isolate}.ptz-pad::backdrop{background:transparent;pointer-events:none}
.ptz-pad button{position:absolute;width:var(--ptz-target);height:var(--ptz-target)}.ptz-pad button{clip-path:circle(50%);border-radius:50%}.ptz-pad button::before{width:20px;height:20px}.ptz-pad button svg{width:14px;height:14px}.up{top:0;left:calc((100% - var(--ptz-target))/2)}.down{bottom:0;left:calc((100% - var(--ptz-target))/2)}.left{left:0;top:calc((100% - var(--ptz-target))/2)}.right{right:0;top:calc((100% - var(--ptz-target))/2)}
.ptz-pad[inert] button{pointer-events:none}
.status{position:absolute;left:8px;top:8px;box-sizing:border-box;max-width:calc(100% - 72px);white-space:normal;overflow-wrap:anywhere;color:var(--camera-text);background:rgba(12,17,23,.96);border-radius:6px;padding:4px 8px;font:12px/1.5 Arial,sans-serif;pointer-events:none}.status:empty{display:none}
.stream-feedback{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden;border-radius:var(--ezviz-frame-radius);pointer-events:none}
.stream-pill{box-sizing:border-box;max-width:calc(100% - 8px);display:flex;align-items:center;justify-content:center;gap:6px;padding:4px 8px;border:1px solid var(--camera-edge);border-radius:12px;background:var(--camera-surface);box-shadow:0 3px 14px #0007;font:600 11px/1.35 system-ui,sans-serif}
 .stream-edge{position:absolute;inset:0;width:100%;height:100%;fill:none;pointer-events:none}
.stream-edge rect{x:1.5px;y:1.5px;width:calc(100% - 3px);height:calc(100% - 3px);rx:13px;stroke:rgba(255,255,255,.88);stroke-width:2;stroke-linecap:round;stroke-dasharray:12 88}
.stream-feedback:not([data-state="error"]) .stream-message,.stream-feedback[data-state="error"] .stream-edge,.stream-feedback:is([data-state="connecting"],[data-state="buffering"]) .stream-pill{display:none}
.stream-pill{position:absolute;bottom:5px;left:5px}
.stream-retry{width:auto;min-width:44px;padding:0 4px;flex:none;color:#bbd8ff;font:700 11px/1 system-ui,sans-serif}.stream-retry::before{display:none}.stream-retry:enabled:hover{text-decoration:underline}.stream-retry:focus-visible{border-radius:8px}
@media(prefers-reduced-motion:no-preference){
:host::after{transition:opacity 200ms var(--camera-ease)}:host(:not([data-selected]))::after{opacity:0}
button::before{transition:transform 130ms var(--camera-ease),opacity 130ms ease,background-color 150ms ease}button:enabled:active::before{transform:scale(.9);opacity:.85}
.stream-feedback:not([hidden]) .stream-pill,.zoom-controls[data-floating],.camera-options:not([hidden]){animation:camera-control-in 180ms var(--camera-ease) both}
.stream-feedback:not([hidden]) .stream-edge rect{animation:camera-edge-travel 2.4s linear infinite}
@keyframes camera-control-in{from{opacity:0;translate:0 4px}to{opacity:1;translate:0 0}}
@keyframes camera-edge-travel{to{stroke-dashoffset:-100}}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;
    const accent=this._config.accent;
    this._group=/^#[0-9a-f]{6}$/i.test(accent)?{color:accent,label:'Custom accent'}:null;
    // The base grid resets host inline styles during resize, so keep the color
    // in a shadow stylesheet rather than a host custom-property assignment.
    if(this._group)style.textContent+=`:host{--camera-group-color:${this._group.color}}`;
    const controls=document.createElement('div');controls.className='controls';controls.setAttribute('role','group');controls.setAttribute('aria-label','Camera controls');
    this._controls=controls;
    const button=(parent,cls,label,icon,action)=>{const b=document.createElement('button');b.type='button';b.className=cls;b.title=label;b.setAttribute('aria-label',label);b.innerHTML=ICONS[icon]||'';b.dataset.icon=icon;b.addEventListener('click',action);parent.append(b);return b;};
    const feedback=document.createElement('div');feedback.className='stream-feedback';feedback.hidden=true;
    const pill=document.createElement('div');pill.className='stream-pill';
    feedback.innerHTML='<svg class="stream-edge" aria-hidden="true" focusable="false"><rect pathLength="100"/></svg>';
    const message=document.createElement('span');message.className='stream-message';message.setAttribute('aria-live','off');
    pill.append(message);feedback.append(pill);controls.append(feedback);
    this._streamFeedback=feedback;this._streamMessage=message;
    this._streamRetry=button(pill,'stream-retry',`Retry video: ${this._config.name||this._config.entity}`,'',()=>{this.focus({preventScroll:true});this.refresh();});this._streamRetry.textContent='Retry';this._streamRetry.hidden=true;
    this._speaker=button(controls,'speaker','Unmute camera','speaker-x-mark',()=>{if(selected!==this)this._select();else{this._userMuted=!this._userMuted;this._syncAudio();this._renderControls();}});
    this._zoomToggle=button(controls,'zoom-toggle','Digital zoom','',()=>{this._zoomOpen=!this._zoomOpen;if(this._zoomOpen)this._padOpen=this._optionsOpen=false;this._renderControls();if(this._zoomOpen)(this._zoomIn.disabled?this._zoomReset:this._zoomIn).focus();});
    this._zoomControls=document.createElement('div');this._zoomControls.id=`camera-zoom-${++nextId}`;this._zoomControls.className='zoom-controls';this._zoomControls.setAttribute('role','group');this._zoomControls.setAttribute('aria-label','Digital zoom');controls.append(this._zoomControls);this._zoomToggle.setAttribute('aria-controls',this._zoomControls.id);
    this._zoomOut=button(this._zoomControls,'zoom-out','Zoom out','',()=>this._setZoom((this._zoom||1)-.5));this._zoomOut.textContent='−';
    this._zoomReset=button(this._zoomControls,'zoom-reset','Reset digital zoom to 1×','',()=>this._setZoom(1));
    this._zoomIn=button(this._zoomControls,'zoom-in','Zoom in','',()=>this._setZoom((this._zoom||1)+.5));this._zoomIn.textContent='+';
    const caption=document.createElement('div');caption.className='caption';
    const name=document.createElement('span');name.className='name';name.textContent=this._config.name||this._hass?.states[this._config.entity]?.attributes?.friendly_name||this._config.entity;name.title=`${name.textContent}${this._group?' · '+this._group.label:''}`;caption.setAttribute('aria-label',name.title);caption.append(name);controls.append(caption);
    button(controls,'grid-snapshot',`Take snapshot: ${name.textContent}`,'camera',()=>this._takeSnapshot());
    this._expand=button(caption,'expand',`Open camera viewer: ${name.title}`,'arrow-top-right-on-square',()=>this._openExpanded());
    this._toggle=button(controls,'ptz-toggle','Pan and tilt controls','arrows-pointing-out',()=>{this._padOpen=!this._padOpen;if(this._padOpen)this._zoomOpen=this._optionsOpen=false;this._renderControls();});
    this._more=button(controls,'more-options','More camera options','',e=>{this._optionsOpen=!this._optionsOpen;if(this._optionsOpen)this._zoomOpen=this._padOpen=false;this._renderControls();if(this._optionsOpen&&e.detail===0)(this._pipButton.hidden||this._pipButton.disabled?this._cleanButton:this._pipButton).focus({preventScroll:true});});
    this._more.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>';
    const options=document.createElement('div');options.className='camera-options';options.id=`camera-options-${++nextId}`;options.setAttribute('role','group');options.setAttribute('aria-label','Camera options');options.hidden=true;
    if(options.showPopover)options.setAttribute('popover','manual');
    this._options=options;this._more.setAttribute('aria-controls',options.id);controls.append(options);
    this._pipButton=button(options,'pip-action','Picture in picture','pip-enter',()=>this._togglePiP());
    this._cleanButton=button(options,'clean-action','Hide controls','eye-off',()=>{this.focus({preventScroll:true});this._setCleanView(true);});
    const pad=document.createElement('div');pad.className='ptz-pad';if(HTMLElement.prototype.showPopover)pad.setAttribute('popover','manual');pad.id=`camera-ptz-${++nextId}`;pad.setAttribute('role','group');pad.setAttribute('aria-label','Camera directions');this._pad=pad;controls.append(pad);
    this._toggle.setAttribute('aria-controls',pad.id);
    this._directions={};
    for(const [direction,label] of Object.entries({up:'Tilt up',down:'Tilt down',left:'Pan left',right:'Pan right'}))this._directions[direction]=button(pad,direction,label,`arrow-${direction}`,()=>this._move(direction));
    this._status=document.createElement('span');this._status.className='status';this._status.setAttribute('role','status');this._status.setAttribute('aria-live','polite');this._status.setAttribute('aria-atomic','true');controls.append(this._status);
    for(const event of ['click','dblclick','keydown'])controls.addEventListener(event,e=>{if(e.key!=='Escape')e.stopPropagation();});
    // On touch screens, keep the native player from consuming tile taps.
    const touchSurface=document.createElement('div');touchSurface.className='camera-touch-surface';touchSurface.setAttribute('aria-hidden','true');
    this._touchSurface=touchSurface;
    const focusBar=document.createElement('div');focusBar.className='focus-bar';focusBar.hidden=focusedCamera!==this;
    this._focusBar=focusBar;
    this._focusPrev=button(focusBar,'focus-prev','Previous camera','arrow-left',()=>this._stepExpanded(-1));
    this._focusName=document.createElement('span');this._focusName.className='focus-name';this._focusName.textContent=name.textContent;focusBar.append(this._focusName);
    this._focusNext=button(focusBar,'focus-next','Next camera','arrow-right',()=>this._stepExpanded(1));
    button(focusBar,'snapshot','Take snapshot','camera',()=>this._takeSnapshot());
    this._focusClose=button(focusBar,'focus-close','Close camera viewer','',()=>this._closeExpanded());this._focusClose.textContent='×';
    this.shadowRoot.append(style,touchSurface,controls,focusBar);
    if(focusedCamera===this){this._syncFocusRatio();this._focusPrev.hidden=this._focusNext.hidden=this._focusPeers().length<2;this._focusClose.focus({preventScroll:true});}
    if(!this._interactionInstalled) {
      this._interactionInstalled=true;this.tabIndex=0;this.setAttribute('role','group');this.setAttribute('aria-description','Camera not selected');
      this._onViewportResize=()=>this._renderControls();
      this.setAttribute('aria-label',`${this._config.name||this._config.entity}${this._group?' · '+this._group.label:''}: Enter or Space to select; double-click to open; plus, minus and zero to zoom; arrow keys to pan`);
      this.addEventListener('pointerdown',e=>{
        const path=e.composedPath();if(path.includes(this._controls)||path.includes(this._focusBar)||e.button!==0)return;
        if(e.pointerType==='touch'){if(selected===this)this._touchStart(e);else this._dragged=false;return;}
        if(!e.isPrimary)return;
        this._dragged=false;
        if((this._zoom||1)<=1)return;
        this._drag={id:e.pointerId,x:e.clientX,y:e.clientY,panX:this._panX||0,panY:this._panY||0};this._dragged=false;
        this.setPointerCapture(e.pointerId);
      },true);
      this.addEventListener('pointermove',e=>{
        if(e.pointerType==='touch'){this._touchMove(e);if(this._pinch||(this._zoom||1)<=1)return;}
        const drag=this._drag;if(!drag||drag.id!==e.pointerId)return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(Math.hypot(dx,dy)>4)this._dragged=true;
        if(this._dragged){e.preventDefault();this._panX=drag.panX+dx;this._panY=drag.panY+dy;this._applyZoom();}
      });
      const endDrag=e=>{if(e.pointerType==='touch')this._touchEnd(e);if(this._drag?.id===e.pointerId)this._drag=null;};
      this.addEventListener('pointerup',endDrag);this.addEventListener('pointercancel',endDrag);this.addEventListener('lostpointercapture',endDrag);
      this.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'&&this.hasAttribute('data-clean-view'))this._setCleanView(false);});
      this.addEventListener('click',e=>{const path=e.composedPath();if(path.includes(this._controls)||path.includes(this._focusBar))return;e.stopPropagation();if(this._dragged){this._dragged=false;return;}if(this.hasAttribute('data-clean-view')){this._setCleanView(false);return;}if(focusedCamera!==this&&e.detail!==2)this._toggleSelection();},true);
      this.addEventListener('dblclick',e=>{const path=e.composedPath();if(path.includes(this._controls)||path.includes(this._focusBar))return;e.preventDefault();e.stopPropagation();this._openExpanded();},true);
      this.addEventListener('keydown',e=>{
        const path=e.composedPath(),inControls=path.includes(this._controls)||path.includes(this._focusBar);
        if(focusedCamera===this&&e.key==='Tab'){
          const buttons=[...this.shadowRoot.querySelectorAll('button:not(:disabled)')].filter(b=>b.getClientRects().length&&getComputedStyle(b).visibility==='visible'&&!b.closest('[inert]'));
          if(buttons.length){const i=buttons.indexOf(this.shadowRoot.activeElement);buttons[i<0?(e.shiftKey?buttons.length-1:0):(i+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus({preventScroll:true});}
          e.preventDefault();return;
        }
        if(!inControls&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.stopPropagation();if(!e.repeat){if(this.hasAttribute('data-clean-view'))this._setCleanView(false);else if(focusedCamera!==this)this._toggleSelection();}return;}
        if(selected!==this||e.ctrlKey||e.metaKey||e.altKey||(inControls&&!path.includes(this._zoomControls)))return;
        const zoom=this._zoom||1,pan={ArrowLeft:[40,0],ArrowRight:[-40,0],ArrowUp:[0,40],ArrowDown:[0,-40]}[e.key];
        if(e.key==='+'||e.key==='=')this._setZoom(zoom+.5);
        else if(e.key==='-')this._setZoom(zoom-.5);
        else if(e.key==='0')this._setZoom(1);
        else if(pan&&zoom>1){this._panX=(this._panX||0)+pan[0];this._panY=(this._panY||0)+pan[1];this._applyZoom();}
        else return;
        e.preventDefault();e.stopPropagation();
      },true);
      this._onEscape=e=>{if(e.key!=='Escape'||e.defaultPrevented||selected!==this)return;if(this.hasAttribute('data-clean-view')){this._setCleanView(false);this._more.focus();}else if(this._optionsOpen){this._optionsOpen=false;this._renderControls();this._more.focus();}else if(this._zoomOpen){this._zoomOpen=false;this._renderControls();this._zoomToggle.focus();}else if(this._padOpen){this._padOpen=false;this._renderControls();this._toggle.focus();}else if(focusedCamera===this)this._closeExpanded();else this._deselect();};
      this._onOptionsOutside=e=>{if(!this._optionsOpen||selected!==this)return;const path=e.composedPath();if(!path.includes(this._options)&&!path.includes(this._more)){this._optionsOpen=false;this._layoutOptions();}};
    }
    this._controlObserver?.disconnect();this._controlObserver=new ResizeObserver(()=>this._layoutControls());this._controlObserver.observe(this);
    window.removeEventListener('resize',this._onViewportResize);window.addEventListener('resize',this._onViewportResize);
    document.removeEventListener('keydown',this._onEscape);document.addEventListener('keydown',this._onEscape);
    document.addEventListener('pointerdown',this._onOptionsOutside,true);
    clearInterval(this._audioTimer);this._audioTimer=setInterval(()=>{this._updateStreamFeedback(this._syncAudio().find(el=>el.tagName==='VIDEO'));this._applyZoom();this._renderControls();},500);
    this._reducedMotion ||= matchMedia('(prefers-reduced-motion:reduce)');
    this._onMotionChange ||= ()=>{if(this._reducedMotion.matches){for(const animation of this._motions||[])animation.cancel();this._settlePad();}};
    this._reducedMotion.removeEventListener('change',this._onMotionChange);this._reducedMotion.addEventListener('change',this._onMotionChange);
    this._padVisible=undefined;
    this._updateStreamFeedback(this._syncAudio().find(el=>el.tagName==='VIDEO'));this._renderControls();
  }
  disconnectedCallback(){if(focusedCamera===this){this._closeExpanded(false);focusOrigin=null;}this._stopStreamFeedback();clearTimeout(this._statusTimer);this._statusTimer=null;for(const animation of this._motions||[])animation.cancel();this._motions?.clear();this._reducedMotion?.removeEventListener('change',this._onMotionChange);this._controlObserver?.disconnect();clearInterval(this._audioTimer);window.removeEventListener('resize',this._onViewportResize);document.removeEventListener('keydown',this._onEscape);document.removeEventListener('pointerdown',this._onOptionsOutside,true);this._deselect();super.disconnectedCallback?.();}
}
class CameraWallGrid extends EzvizViewportGrid {
 setConfig(config){
  if(!config.cards?.length)throw Error('Camera cards required');
  this._clearStaggeredReload();
  this._config=config;
  const style=document.createElement('style');style.textContent=':host{display:block;box-sizing:border-box;min-width:0;overflow:hidden}.grid{display:grid;width:100%;height:100%;min-height:0;overflow:hidden}';
  this._grid=document.createElement('div');this._grid.className='grid';
  this._cards=config.cards.map(c=>{const card=document.createElement('ezviz-wall-tile');card.setConfig(c);if(this._hass)card.hass=this._hass;this._grid.append(card);return card;});
  this.shadowRoot.replaceChildren(style,this._grid);this._scheduleReload();requestAnimationFrame(this._resize);
 }
}
customElements.define('ezviz-wall-tile', InteractiveCamera);
customElements.define('ezviz-camera-wall', CameraWallGrid);
window.customCards ||= [];
window.customCards.push({type:'ezviz-camera-wall',name:'EZVIZ Camera Wall',description:'A responsive wall for existing camera entities.'});
