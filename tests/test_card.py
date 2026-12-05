"""Real Chromium DOM checks with stub HA cards; no media/HA playback claim."""
import os
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

SOURCE = Path(__file__).resolve().parents[1] / 'ezviz-camera-wall.js'
STUB = """
window.nativeClicks=0; window.more=[];
window.addEventListener('hass-more-info',e=>more.push(e.detail.entityId));
class NativeCard extends HTMLElement {
 constructor(){super();this.attachShadow({mode:'open'});this.shadowRoot.innerHTML='<ha-card><div class="image-container"><x-player></x-player></div></ha-card>';this.shadowRoot.querySelector('.image-container').addEventListener('click',()=>nativeClicks++);}
 setConfig(c){this.config=c;} get updateComplete(){return Promise.resolve();}
}
class Player extends HTMLElement {
 constructor(){super();this.attachShadow({mode:'open'});this.shadowRoot.innerHTML='<video muted></video>';}
}
customElements.define('x-player',Player);
customElements.define('hui-picture-entity-card',NativeCard);
window.loadCardHelpers=async()=>({createCardElement:()=>new NativeCard()});
window.videos=()=>tiles.map(t=>t.shadowRoot.querySelector('hui-picture-entity-card').shadowRoot.querySelector('x-player').shadowRoot.querySelector('video'));
window.mount=()=>{window.tiles=['camera.example_a','camera.example_b'].map(entity=>{let t=document.createElement('ezviz-wall-tile');t.setConfig({entity,accent:'#a7ccf0',camera_view:'live'});t.style.width='320px';t.style.height='180px';document.body.append(t);return t;});};
"""

class CameraTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.pw=sync_playwright().start()
  cls.browser=cls.pw.chromium.launch(headless=True,args=['--no-sandbox'],**({'executable_path':os.environ['CHROMIUM']} if os.getenv('CHROMIUM') else {}))
 @classmethod
 def tearDownClass(cls): cls.browser.close();cls.pw.stop()
 def setUp(self):
  self.page=self.browser.new_page()
  self.load_wall(self.page)
 def load_wall(self,page):
  page.route('http://camera.test/**',lambda route:route.fulfill(body='<html><body></body></html>',content_type='text/html'))
  page.goto('http://camera.test/example/dashboard')
  page.add_script_tag(content=STUB)
  page.add_script_tag(content=SOURCE.read_text(),type="module")
  page.evaluate("customElements.whenDefined('ezviz-wall-tile')")
  page.evaluate('mount()')
  page.wait_for_function('tiles.every(t=>t.shadowRoot.querySelector("hui-picture-entity-card")?.shadowRoot.querySelector("video,x-player"))')
 def tearDown(self): self.page.close()
 def click(self,i): self.page.locator('ezviz-wall-tile').nth(i).locator('video').click(force=True)
 def test_digital_zoom_preserves_player_audio_and_resets(self):
  self.click(0)
  self.page.evaluate('window.originalVideo=videos()[0];window.originalCard=tiles[0]._card')
  zoom=self.page.locator('ezviz-wall-tile').nth(0)
  self.assertEqual(zoom.locator('.zoom-in').count(),1,'Digital zoom controls missing')
  zoom.locator('.zoom-in').click()
  self.assertEqual(self.page.evaluate('tiles[0]._zoom'),1.5)
  self.assertIn('scale(1.5)',self.page.evaluate('videos()[0].style.transform'))
  for _ in range(8):
   self.page.evaluate('tiles[0].shadowRoot.querySelector(".zoom-in").click()')
  self.assertEqual(self.page.evaluate('tiles[0]._zoom'),4)
  self.assertTrue(zoom.locator('.zoom-in').is_disabled())
  self.assertTrue(self.page.evaluate('videos()[0]===originalVideo && tiles[0]._card===originalCard'))
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])
  zoom.locator('.zoom-reset').click()
  self.assertEqual(self.page.evaluate('tiles[0]._zoom'),1)
  self.assertEqual(self.page.evaluate('videos()[0].style.transform'),'')
  self.assertTrue(zoom.locator('.zoom-out').is_disabled())
  self.assertEqual(self.page.evaluate('more'),[])

 def test_zoom_pan_real_pointer_keeps_selection_and_clamps(self):
  self.click(0)
  tile=self.page.locator('ezviz-wall-tile').nth(0)
  tile.locator('.zoom-in').click()
  box=tile.bounding_box()
  x=box['x']+box['width']/2;y=box['y']+box['height']/2
  self.page.mouse.move(x,y);self.page.mouse.down();self.page.mouse.move(x+45,y+15,steps=6);self.page.mouse.up()
  self.assertGreater(self.page.evaluate('tiles[0]._panX'),0)
  self.assertTrue(self.page.evaluate('tiles[0].hasAttribute("data-selected")'))
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])
  self.page.evaluate('tiles[0]._panX=1e6;tiles[0]._panY=-1e6;tiles[0]._applyZoom()')
  self.assertTrue(self.page.evaluate('Math.abs(tiles[0]._panX)<=tiles[0].getBoundingClientRect().width*.25 && Math.abs(tiles[0]._panY)<=tiles[0].getBoundingClientRect().height*.25'))
  tile.locator('.zoom-reset').click()
  self.assertEqual(self.page.evaluate('[tiles[0]._panX,tiles[0]._panY]'),[0,0])
  self.assertEqual(self.page.evaluate('videos()[0].style.touchAction'),'')

 def test_compact_zoom_dock_stays_inside_viewport_and_closes(self):
  tile=self.page.locator('ezviz-wall-tile').nth(0)
  tile.locator('.controls').wait_for(state='attached')
  self.page.set_viewport_size({'width':375,'height':667})
  self.page.evaluate('Object.assign(tiles[0].style,{display:"block",width:"158px",height:"94px"});tiles[0]._select()')
  toggle=tile.get_by_role('button',name='Digital zoom',exact=True)
  self.assertTrue(toggle.is_visible(),'Dense phone tile needs a compact zoom trigger')
  self.assertFalse(tile.locator('.zoom-in').is_visible())
  self.assertGreaterEqual(toggle.bounding_box()['width'],44)
  toggle.click()
  self.assertEqual(toggle.get_attribute('aria-expanded'),'true')
  dock=tile.locator('.zoom-controls').bounding_box()
  self.assertGreaterEqual(dock['x'],0)
  self.assertLessEqual(dock['x']+dock['width'],375)
  tile.locator('.zoom-in').click()
  self.assertEqual(self.page.evaluate('tiles[0]._zoom'),1.5)
  self.page.keyboard.press('Escape')
  self.assertFalse(tile.locator('.zoom-in').is_visible())
  self.assertTrue(toggle.evaluate('el=>el.getRootNode().activeElement===el'))
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])

 def test_desktop_keyboard_zoom_and_pan_without_resetting_audio(self):
  self.click(0)
  tile=self.page.locator('ezviz-wall-tile').nth(0)
  tile.focus()
  self.page.keyboard.press('+')
  self.assertIn('scale(1.5)',self.page.evaluate('videos()[0].style.transform'))
  self.page.keyboard.press('ArrowRight')
  self.assertNotEqual(self.page.evaluate('tiles[0]._panX'),0)
  self.page.keyboard.press('0')
  self.assertEqual(self.page.evaluate('videos()[0].style.transform'),'')
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])

 def test_touch_pinch_zooms_selected_video_without_deselecting(self):
  context=self.browser.new_context(has_touch=True,viewport={'width':390,'height':700})
  self.addCleanup(context.close)
  page=context.new_page()
  self.load_wall(page)
  page.evaluate("for(const t of tiles)Object.assign(t.style,{display:'block',width:'320px',height:'180px'})")
  page.wait_for_function('tiles.every(t=>t._controls)')
  page.evaluate('for(const v of videos()){v.style.width="320px";v.style.height="180px";}')
  page.touchscreen.tap(160,95)
  self.assertEqual(page.evaluate('videos().map(v=>v.muted)'),[False,True])
  page.evaluate('window.original=videos()[0]')
  cdp=context.new_cdp_session(page)
  def touch(kind, points):
   cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'x':x,'y':100,'id':i} for i,x in enumerate(points)]})
  touch('touchStart',[120]);touch('touchStart',[120,180]);touch('touchMove',[95,205]);touch('touchMove',[75,225]);touch('touchEnd',[])
  self.assertGreater(page.evaluate('tiles[0]._zoom||1'),2)
  before=page.evaluate('tiles[0]._panX')
  touch('touchStart',[160]);touch('touchMove',[205]);touch('touchEnd',[])
  self.assertGreater(page.evaluate('tiles[0]._panX'),before)
  self.assertTrue(page.evaluate('videos()[0]===original'))
  self.assertEqual(page.evaluate('videos().map(v=>v.muted)'),[False,True])
  self.assertEqual(page.evaluate('more'),[])
  touch('touchStart',[75]);touch('touchStart',[75,225]);touch('touchMove',[145,155]);touch('touchEnd',[])
  self.assertEqual(page.evaluate('videos()[0].style.transform'),'')
  page.touchscreen.tap(160,95)
  self.assertEqual(page.evaluate('videos().map(v=>v.muted)'),[True,True])

 def test_phone_tap_on_video_selects_even_when_native_player_consumes_touch(self):
  context=self.browser.new_context(has_touch=True,is_mobile=True,viewport={'width':390,'height':700})
  self.addCleanup(context.close)
  page=context.new_page()
  self.load_wall(page)
  page.wait_for_function('tiles.every(t=>t._controls)')
  page.evaluate('''()=>{
    const meta=document.createElement('meta');meta.name='viewport';meta.content='width=device-width, initial-scale=1';document.head.append(meta);
    for(const t of tiles)Object.assign(t.style,{display:'block',width:'320px',height:'180px'});
    for(const v of videos()){v.style.width='320px';v.style.height='180px';v.addEventListener('touchend',e=>e.preventDefault(),{passive:false});}
  }''')
  labels=page.locator('ezviz-wall-tile .name')
  self.assertFalse(labels.nth(0).is_visible())
  self.assertFalse(labels.nth(1).is_visible())
  self.assertTrue(page.locator('ezviz-wall-tile .expand').first.is_visible())
  self.assertTrue(self.page.locator('ezviz-wall-tile .name').first.is_visible())
  page.touchscreen.tap(160,95)
  self.assertTrue(labels.nth(0).is_visible())
  self.assertFalse(labels.nth(1).is_visible())
  self.assertEqual(page.evaluate('tiles.map(t=>t.hasAttribute("data-selected"))'),[True,False])
  self.assertEqual(page.evaluate('videos().map(v=>v.muted)'),[False,True])
  label=labels.nth(0).bounding_box()
  page.touchscreen.tap(160,265)
  self.assertEqual(page.evaluate('videos().map(v=>v.muted)'),[True,False])
  self.assertFalse(labels.nth(0).is_visible())
  self.assertTrue(labels.nth(1).is_visible())
  page.touchscreen.tap(label['x']+label['width']/2,label['y']+label['height']/2)
  self.assertEqual(page.evaluate('videos().map(v=>v.muted)'),[False,True])
  self.assertEqual(page.evaluate('more'),[])

 def test_mobile_selected_long_name_is_readable_on_narrow_tile(self):
  context=self.browser.new_context(has_touch=True,viewport={'width':375,'height':667},reduced_motion='reduce')
  self.addCleanup(context.close)
  page=context.new_page()
  self.load_wall(page)
  page.wait_for_function('tiles.every(t=>t._controls)')
  page.evaluate('''()=>{const t=tiles[0];Object.assign(t.style,{display:'block',width:'118px',height:'100px'});
    t.shadowRoot.querySelector('.name').textContent='Front of House';}''')
  tile=page.locator('ezviz-wall-tile').first
  label=tile.locator('.name')
  self.assertFalse(label.is_visible())
  page.touchscreen.tap(65,59)
  self.assertTrue(label.is_visible())
  self.assertTrue(label.evaluate('el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight'))
  self.assertNotEqual(label.evaluate('el=>getComputedStyle(el).textOverflow'),'ellipsis')
  viewer=tile.locator('.expand')
  self.assertGreaterEqual(viewer.bounding_box()['width'],44)
  self.assertLessEqual(label.bounding_box()['y']+label.bounding_box()['height'],viewer.bounding_box()['y'])

 def test_stream_feedback_tracks_media_and_retry_is_manual(self):
  tile=self.page.locator('ezviz-wall-tile').nth(0)
  status=tile.locator('.stream-message')
  self.page.clock.install()
  self.page.evaluate('tiles[0].refresh()')
  tile.locator('.controls').wait_for(state='attached')
  tile.evaluate('t=>Object.assign(t.style,{display:"block",width:"320px",height:"180px"})')
  self.page.clock.run_for(600)
  edge=tile.locator('.stream-edge rect')
  self.assertTrue(edge.is_visible())
  self.assertFalse(status.is_visible())
  self.assertFalse(tile.locator('.stream-spinner').count())
  self.assertEqual(edge.evaluate('el=>getComputedStyle(el).animationName'),'camera-edge-travel')
  self.page.clock.run_for(8500)
  self.assertTrue(edge.is_visible())
  self.assertFalse(status.is_visible())
  self.assertTrue(tile.locator('.stream-retry').is_visible())
  self.page.emulate_media(reduced_motion='reduce')
  self.assertEqual(edge.evaluate('el=>getComputedStyle(el).animationName'),'none')
  self.page.evaluate('''window.observedVideo=videos()[0];window.observedCard=tiles[0]._card;
    window.mediaState={paused:false,readyState:4,error:null};
    for(const key of Object.keys(mediaState))Object.defineProperty(observedVideo,key,{get:()=>mediaState[key]});
    observedVideo.dispatchEvent(new Event('playing'));''')
  self.assertFalse(status.is_visible())
  self.assertFalse(edge.is_visible())
  self.page.evaluate('mediaState.readyState=2;observedVideo.dispatchEvent(new Event("waiting"))')
  self.page.clock.run_for(100)
  self.assertFalse(status.is_visible(),'Brief buffer changes should not flash the indicator')
  self.page.clock.run_for(800)  # 300 ms debounce plus one 500 ms polling interval.
  self.assertTrue(edge.is_visible())
  self.assertFalse(status.is_visible())
  self.page.evaluate('mediaState.readyState=4;observedVideo.dispatchEvent(new Event("playing"))')
  self.assertFalse(status.is_visible())
  self.page.evaluate('mediaState.error={code:3};observedVideo.dispatchEvent(new Event("error"))')
  self.assertEqual(status.text_content(),'Video unavailable')
  self.assertTrue(self.page.evaluate('videos()[0]===observedVideo && tiles[0]._card===observedCard'))
  tile.get_by_role('button',name='Retry video: camera.example_a').click(timeout=2500)
  self.page.wait_for_function('tiles[0]._card && tiles[0]._card!==observedCard')
  self.assertIsNone(tile.get_attribute('data-selected'))

 def test_selection_is_exclusive_with_inset_pastel_border(self):
  self.click(0)
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])
  self.assertEqual(self.page.evaluate('nativeClicks'),0)
  self.assertEqual(self.page.evaluate('tiles.map(t=>t.hasAttribute("data-selected"))'),[True,False])
  self.assertEqual(self.page.evaluate('getComputedStyle(tiles[0],"::after").borderTopWidth'),'3px')
  self.assertEqual(self.page.evaluate('getComputedStyle(tiles[0],"::after").borderTopColor'),'rgb(167, 204, 240)')
  self.click(1)
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[True,False])
  self.assertEqual(self.page.evaluate('getComputedStyle(tiles[0],"::after").borderTopColor'),'rgba(0, 0, 0, 0)')

 def test_pastel_selection_color_follows_camera_group(self):
  self.page.emulate_media(reduced_motion='reduce')
  self.page.evaluate('''window.paletteTiles=['#a7ccf0','#cfb9f0','#f3c6a4','#a8dde1',null].map((accent,id)=>{
    let tile=document.createElement('ezviz-wall-tile');tile.setConfig({entity:`camera.example_${id}`,accent});document.body.append(tile);return tile;
  })''')
  self.page.wait_for_function('paletteTiles.every(t=>t._controls)')
  self.assertEqual(self.page.evaluate('''paletteTiles.map(t=>{t._select();const border=getComputedStyle(t,'::after'),icon=t.shadowRoot.querySelector('.expand svg');return [border.borderTopColor,border.opacity,getComputedStyle(icon).stroke]})'''),
                   [[color,'0.8',color] for color in ['rgb(167, 204, 240)','rgb(207, 185, 240)','rgb(243, 198, 164)','rgb(168, 221, 225)','rgb(203, 213, 225)']])
  self.assertEqual(self.page.evaluate('paletteTiles.slice(0,-1).map(t=>getComputedStyle(t,"::after").borderTopColor)'),['rgba(0, 0, 0, 0)']*4)

 def test_group_icons_and_frame_corners_match(self):
  self.page.emulate_media(reduced_motion='reduce')
  self.page.wait_for_function('tiles.every(t=>t._controls)')
  icon_colors='''tiles.map(t=>{
    const color=s=>getComputedStyle(t.shadowRoot.querySelector(s)).color;
    return [color('.speaker svg'),color('.expand svg'),color('.ptz-toggle svg'),color('.right svg'),color('.zoom-in')];
  })'''
  neutral=['rgb(255, 255, 255)']*5
  pastel=['rgb(167, 204, 240)']*5
  self.assertEqual(self.page.evaluate(icon_colors),[neutral,neutral])
  self.click(0)
  self.assertEqual(self.page.evaluate(icon_colors),[pastel,neutral])
  self.click(1)
  self.assertEqual(self.page.evaluate(icon_colors),[neutral,pastel])
  self.click(1)
  self.assertEqual(self.page.evaluate(icon_colors),[neutral,neutral])
  self.assertEqual(self.page.evaluate('''tiles.map(t=>{
    const native=getComputedStyle(t._card),card=getComputedStyle(t._card.shadowRoot.querySelector('ha-card'));
    return [native.borderTopLeftRadius,native.overflow,card.borderTopLeftRadius,getComputedStyle(t,'::after').borderTopLeftRadius];
  })'''),[['14px','hidden','14px','14px']]*2)

 def test_picture_in_picture_reuses_active_video_and_protects_it_from_refresh(self):
  self.page.emulate_media(reduced_motion='reduce')
  self.page.evaluate('''window.pipCalls=0;window.originalPipVideo=videos()[0];
   Object.defineProperty(document,'pictureInPictureEnabled',{value:true});
   Object.defineProperty(document,'pictureInPictureElement',{get:()=>window.pipElement||null});
   document.exitPictureInPicture=async()=>{window.pipElement=null;};
   Object.defineProperty(originalPipVideo,'readyState',{get:()=>4});
   originalPipVideo.requestPictureInPicture=async function(){pipCalls++;window.pipElement=this;};void 0;''')
  self.click(0)
  tile=self.page.locator('ezviz-wall-tile').nth(0)
  tile.get_by_role('button',name='More camera options').click(timeout=2000)
  pip=tile.get_by_role('button',name='Picture in picture',exact=True)
  self.assertEqual(pip.locator('svg[aria-hidden=true]').count(),1)
  self.assertEqual(pip.get_attribute('data-icon'),'pip-enter')
  box=tile.locator('.camera-options').bounding_box()
  self.assertLessEqual(box['width'],100)
  self.assertLessEqual(box['height'],52)
  hide=tile.get_by_role('button',name='Hide controls')
  for item in (pip,hide):
   rect=item.bounding_box()
   self.assertGreaterEqual(rect['width'],44)
   self.assertGreaterEqual(rect['height'],44)
  self.assertAlmostEqual(pip.bounding_box()['y'],hide.bounding_box()['y'],delta=1)
  self.assertFalse(pip.evaluate('el=>el.matches(":focus-visible")'))
  pip.click(timeout=2000)
  self.assertTrue(self.page.evaluate('pipCalls===1 && pipElement===originalPipVideo && videos()[0]===originalPipVideo'))
  self.click(1)
  self.assertTrue(self.page.evaluate('tiles[0].keepAudioPlaying && videos()[0].muted && !videos()[1].muted'))
  self.click(0)
  tile.get_by_role('button',name='More camera options').click(timeout=2000)
  exit_pip=tile.get_by_role('button',name='Exit picture in picture')
  self.assertEqual(exit_pip.locator('svg[aria-hidden=true]').count(),1)
  self.assertEqual(exit_pip.get_attribute('data-icon'),'pip-exit')
  exit_pip.click(timeout=2000)
  self.assertTrue(self.page.evaluate('document.pictureInPictureElement===null'))

 def test_hide_controls_and_reveal_without_deselection(self):
  self.page.emulate_media(reduced_motion='reduce')
  self.click(0)
  tile=self.page.locator('ezviz-wall-tile').nth(0)
  tile.get_by_role('button',name='More camera options').click(timeout=2000)
  self.assertIn('blur(',tile.locator('.camera-options').evaluate('el=>getComputedStyle(el).backdropFilter'))
  hide=tile.get_by_role('button',name='Hide controls')
  self.assertEqual(hide.locator('svg[aria-hidden=true]').count(),1)
  hide.click(timeout=2000)
  self.assertFalse(tile.locator('.speaker').is_visible())
  self.assertFalse(tile.locator('.caption').is_visible())
  self.assertIsNotNone(tile.get_attribute('data-selected'))
  self.page.keyboard.press('Escape')
  self.assertTrue(tile.locator('.speaker').is_visible())
  self.assertIsNotNone(tile.get_attribute('data-selected'))
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])

 def test_overlapping_refresh_keeps_one_player_and_controls(self):
  self.click(0)
  self.page.evaluate('tiles[0].refresh();tiles[0].refresh()')
  self.page.wait_for_timeout(100)
  self.assertEqual(self.page.evaluate('tiles[0].shadowRoot.querySelectorAll(".controls").length'),1)
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])

 def test_enter_selects_without_opening_viewer(self):
  self.page.locator('ezviz-wall-tile').nth(1).focus()
  self.page.keyboard.press('Enter')
  self.assertEqual(self.page.evaluate('more'),[])
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[True,False])
  self.page.keyboard.press('Space')
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[True,True])

 def test_pending_build_cannot_install_timer_after_disconnect(self):
  self.page.evaluate('''window.activeIntervals=new Set();window.realInterval=window.setInterval;window.realClear=window.clearInterval;
   window.setInterval=(...a)=>{const id=realInterval(...a);activeIntervals.add(id);return id;};
   window.clearInterval=id=>{activeIntervals.delete(id);realClear(id);};
   tiles[0].refresh();tiles[0].remove();''')
  self.page.wait_for_timeout(100)
  self.assertEqual(self.page.evaluate('activeIntervals.size'),0)
  self.page.evaluate('document.body.append(tiles[0])')
  self.page.wait_for_timeout(100)
  self.assertEqual(self.page.evaluate('tiles[0].shadowRoot.querySelectorAll(".controls").length'),1)
  self.click(1)  # Reattached tile is now the second DOM sibling.
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])

 def test_grid_disconnect_cancels_staggered_refresh(self):
  self.page.clock.install()
  self.page.evaluate('''window.grid=document.createElement('ezviz-camera-wall');grid.setConfig({cards:[{entity:'camera.one'},{entity:'camera.two'}]});document.body.append(grid);window.refreshCalls=0;grid._cards[1].refresh=()=>refreshCalls++;''')
  self.page.clock.fast_forward(600000)
  self.page.evaluate('refreshCalls=0;grid.remove();document.body.append(grid)')
  self.page.clock.run_for(800)
  self.assertEqual(self.page.evaluate('refreshCalls'),0)

 def test_double_click_opens_focus_view_and_reuses_existing_players(self):
  self.click(0)
  self.page.evaluate('window.beforeFocus=videos()')
  self.page.locator('ezviz-wall-tile').nth(1).locator('video').dblclick(force=True)
  viewer=self.page.get_by_role('dialog',name='Camera viewer: camera.example_b')
  self.assertTrue(viewer.is_visible())
  self.assertEqual(self.page.evaluate('more'),[])
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[True,False])
  viewer.get_by_role('button',name='Previous camera').click()
  viewer=self.page.get_by_role('dialog',name='Camera viewer: camera.example_a')
  self.assertTrue(viewer.is_visible())
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])
  viewer.get_by_role('button',name='Mute camera').click()
  self.assertTrue(self.page.evaluate('tiles[0].keepAudioPlaying && videos().every(v=>v.muted)'))
  self.page.keyboard.press('Escape')
  self.assertFalse(viewer.is_visible())
  self.assertTrue(self.page.evaluate('videos().every((v,i)=>v===beforeFocus[i])'))
  self.assertEqual(self.page.evaluate('nativeClicks'),0)
  self.assertTrue(self.page.evaluate('document.fullscreenElement===null'))

 def test_viewer_blocks_background_touch(self):
  page=self.browser.new_page(has_touch=True,viewport={'width':390,'height':844});self.addCleanup(page.close);self.load_wall(page)
  page.evaluate("tiles[1].style.cssText+=';position:fixed;top:0;left:0'; window.hits=0;tiles[1].addEventListener('pointerdown',()=>hits++,true);tiles[0]._openExpanded()")
  self.assertTrue(page.evaluate('tiles[1].inert'))
  page.touchscreen.tap(12,12)
  self.assertEqual(page.evaluate('hits'),0)
  page.get_by_role('button',name='Next camera').click()
  self.assertTrue(page.evaluate('tiles[0].inert && !tiles[1].inert'))
  page.get_by_role('button',name='Close camera viewer').click()
  page.evaluate('hits=0');page.touchscreen.tap(12,12);self.assertEqual(page.evaluate('hits'),1)

 def test_desktop_grid_snapshot(self):
  tile=self.page.locator('ezviz-wall-tile').nth(1)
  btn=tile.get_by_role('button',name='Take snapshot: camera.example_b',exact=True)
  self.assertTrue(btn.is_visible());self.page.evaluate("""async()=>{const c=document.createElement('canvas');c.getContext('2d').fillRect(0,0,32,32);videos()[1].srcObject=c.captureStream(10);await videos()[1].play()}""")
  with self.page.expect_download() as out:btn.click()
  self.assertTrue(out.value.suggested_filename.startswith('camera.example_b-'));self.assertTrue(out.value.suggested_filename.endswith('.png'));self.assertFalse(tile.evaluate("t=>t.hasAttribute('data-focus-view')||t.hasAttribute('data-selected')"))
  mobile=self.browser.new_page(has_touch=True,viewport={'width':390,'height':844})
  try:
   self.load_wall(mobile);self.assertFalse(mobile.locator('.grid-snapshot').first.is_visible());mobile.evaluate('tiles[0]._openExpanded()');self.assertTrue(mobile.get_by_role('button',name='Take snapshot',exact=True).is_visible())
  finally:mobile.close()
 def test_viewer_snapshot_download(self):
  self.page.evaluate("""async()=>{const c=document.createElement('canvas');c.width=96;c.height=64;const ctx=c.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,96,64);const v=videos()[0];v.srcObject=c.captureStream(10);await v.play();tiles[0]._openExpanded()}""")
  btn=self.page.get_by_role('button',name='Take snapshot');self.assertTrue(btn.is_visible())
  with self.page.expect_download() as out:btn.click()
  self.assertTrue(out.value.suggested_filename.endswith('.png'));data=out.value.path().read_bytes()
  self.assertEqual(data[:8],b'\x89PNG\r\n\x1a\n');self.assertEqual(__import__('struct').unpack('>II',data[16:24]),(96,64))

 def test_expand_falls_back_to_home_assistant_without_popover(self):
  self.page.evaluate('tiles[0].showPopover=undefined')
  self.page.locator('ezviz-wall-tile').first.locator('.expand').click()
  self.assertEqual(self.page.evaluate('more'),['camera.example_a'])

 def test_replaced_shadow_video_restores_only_selected_audio(self):
  self.click(0)
  self.page.evaluate('''videos().forEach(v=>{const replacement=document.createElement('video');replacement.muted=true;v.replaceWith(replacement);});''')
  self.page.wait_for_timeout(650)
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])
  self.page.locator('ezviz-wall-tile').nth(0).locator('.speaker').click()
  self.page.evaluate('tiles[0].refresh()')
  self.page.wait_for_timeout(100)
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[True,True])

 def test_active_audio_player_survives_three_reload_cycles(self):
  self.page.clock.install()
  self.page.evaluate('''window.grid=document.createElement('ezviz-camera-wall');grid.setConfig({cards:[{entity:'camera.one'},{entity:'camera.two'}]});document.body.replaceChildren(grid);window.tiles=grid._cards;''')
  self.page.wait_for_function('tiles.every(t=>t._controls)')
  self.click(0)
  self.page.evaluate('window.listeningCard=tiles[0]._card;window.backgroundCard=tiles[1]._card')
  for _ in range(3):
   self.page.clock.fast_forward(600000)
   self.page.clock.run_for(800)
   self.assertTrue(self.page.evaluate('listeningCard===tiles[0]._card'), 'Scheduled refresh destroyed the audible player')
   self.assertTrue(self.page.evaluate('backgroundCard!==tiles[1]._card'))
   self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])
   self.page.evaluate('window.backgroundCard=tiles[1]._card')
  self.page.locator('ezviz-wall-tile').nth(0).locator('.speaker').click()
  self.page.clock.fast_forward(600000)
  self.page.clock.run_for(800)
  self.assertTrue(self.page.evaluate('listeningCard!==tiles[0]._card'), 'User-muted player should rejoin scheduled refresh')

 def test_ten_minute_grid_refresh_retains_selection(self):
  self.page.clock.install()
  self.page.evaluate('''window.grid=document.createElement('ezviz-camera-wall');grid.setConfig({cards:[{entity:'camera.one'},{entity:'camera.two'}]});document.body.replaceChildren(grid);window.tiles=grid._cards;''')
  self.page.wait_for_function('tiles.every(t=>t._controls)')
  self.click(0)
  self.page.evaluate('window.oldCard=tiles[0]._card')
  self.page.clock.fast_forward(600000)
  self.page.clock.run_for(800)
  self.assertTrue(self.page.evaluate('oldCard===tiles[0]._card'))
  self.assertEqual(self.page.evaluate('videos().map(v=>v.muted)'),[False,True])
  self.assertTrue(self.page.evaluate('tiles[0].hasAttribute("data-selected")'))

if __name__=='__main__': unittest.main(verbosity=2)