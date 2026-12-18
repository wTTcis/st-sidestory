const host=parent.hostUI, storeKey='SideStory.V34.local.', readPref=(k,d)=>{try{return JSON.parse(localStorage.getItem(storeKey+k))??d}catch{return d}},writePref=(k,v)=>{try{localStorage.setItem(storeKey+k,JSON.stringify(v))}catch{}}
const prefs=readPref('view',{compact:false,decor:true,cover:'minimal',rail:394,composer:390})
const previewContext={extensionSettings:readPref('settings',{}),chatId:'local',name1:'你',name2:'王也',characters:[],chat:[{is_user:true,mes:'请写一个下雪的午后。'},{is_user:false,mes:'窗外的雪下得很轻。他把一杯热茶推到你手边，自己却坐到了最靠风口的位置。',extra:{model:'模拟回复'}}],saveSettingsDebounced(){writePref('settings',this.extensionSettings)}}
let floating=false, ready=false, opacity=96, toastTimer, selectedMark, resumeTimer
const origWarn=console.warn
function tell(msg){
 let toast=$('#v-toast')
 if(!toast.length)toast=$('<div id="v-toast" role="status">').appendTo('#ssb-modal')
 toast.text(msg).show();clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hide(),2100)
}
window.toastr={info:tell,error:tell,warning:tell,success:tell}
async function seedLibrary(){
 const cfg=getSettings()
 cfg.activePromptId=null
 if(!cfg.v3Demo){
 cfg.v3Demo=true;writePref('reads',{v3story0:Date.now()})
 cfg.regexRules.push({id:'demoTitle32',groupId:'grp_default',mode:'render',enabled:true,name:'篇首 · 花房夜话（示例）',pattern:'^(大小姐今天也在努力作恶)$',flags:'i',replaceString:'<style>.fl{display:flex;align-items:center;justify-content:center;gap:14px;color:var(--tint);font:13px/1.5 serif;letter-spacing:.25em}.fl:before,.fl:after{content:"";width:42px;height:1px;background:currentColor;opacity:.65}.title{font:700 clamp(20px,5vw,32px)/1.6 SimSun,serif;color:var(--ink);margin:10px auto 0;letter-spacing:.06em}</style><div class="fl">✦ 花房夜话 ✦</div><div class="title">$1</div>'})
 cfg.appearance.shelfViewMode='split';cfg.appearance.fontSize=17;cfg.appearance.lineHeight=1.98
 cfg.templateOptions.autoCapture=false
 cfg.prompts=samplePrompts.map((p,i)=>({id:'pr_v3_'+i,title:p.title,content:i? p.body:'暂停当前主线，另写一篇独立番外。\n\n'+p.body+'\n\n字数约两千字，以对话收尾。',tags:[['现代','轻喜剧'],['平行世界'],['书信'],['日常']][i]}))
 cfg.templates=[{id:'v3tpl1',title:'独立番外',content:'围绕 {{char}} 与 {{user}} 写一篇独立番外，主题为 {{cursor}}。'},{id:'v3tpl2',title:'双视角',content:'从两人的视角各写一次相遇，用相同的细节串联。'}]
 cfg.composer.draftCore=samplePrompts[0].body
 saveGlobalSettings()
 }
 const seed=samples.map((s,i)=>normalizeStoryRecord({id:'v3story'+i,title:s.title,character:s.who,model:['Gemini','Claude','GPT'][i%3],content:s.body+(i===0?'\n\n<details><summary>番外小记</summary>初冬，花房。桌上还留着两只没有收走的咖啡杯。</details>':''),timestamp:Date.now()-[0,1,3,5,7,10][i]*86400000,favorite:s.fav,tags:['type::'+['日常甜饼','IF平行线','前传往事','书信/论坛体','剧情补完','日常甜饼'][i],'world::'+['现代都市','现代都市','古风仙侠','架空AU','现代都市','校园青春'][i],'style::'+(i?'细腻慢热':'轻松欢脱')],promptTitle:samplePrompts[i%4].title,promptText:samplePrompts[i%4].body}))
 try{
 const before=await dbGetAllStories()
 if(!before.length&&!readPref('seeded',false))for(const s of seed)await dbPutStory(s)
 writePref('seeded',true)
 }catch{
 let mem=readPref('stories',seed)
 dbGetAllStories=async()=>mem.map(normalizeStoryRecord);dbPutStory=async s=>{mem=[s,...mem.filter(t=>t.id!==s.id)].sort((a,b)=>b.timestamp-a.timestamp);writePref('stories',mem)}
 dbDeleteStory=async id=>dbBulkDeleteStories([id]);dbBulkDeleteStories=async ids=>{mem=mem.filter(t=>!ids.includes(t.id));writePref('stories',mem)}
 }
}
function previewPaint(){
 const el=document.getElementById('ssb-modal');if(!el)return
 const st=getComputedStyle(el),v=k=>st.getPropertyValue('--ssb-'+k).trim()
 host.paint(v('bg'),v('text'),v('accent'),v('border'))
}
function applyPrefs(){
 const modal=$('#ssb-modal')
 modal.toggleClass('v-tight',!!prefs.compact).toggleClass('v-pop',floating).css({'--v-rail':prefs.rail+'px','--v-comp':prefs.composer+'px','--v-opacity':opacity+'%'})
 document.documentElement.classList.toggle('v-float',floating)
}
function vb(id,label,icon='',kind=''){return `<button type="button" class="ssb-btn ssb-btn-sm ${kind}" data-v="${id}" title="${escapeHtml(label)}">${icon?iconSvg(icon,'ssb-icon-xs'):''}<span>${escapeHtml(label)}</span></button>`}
function vbox(title,content,big=false){
 vclose();const layer=$('<div id="vbox"><div class="v-pane"><div class="v-top"><strong></strong><button class="ssb-close-btn" title="关闭" data-v="close">×</button></div><div class="v-inner"></div></div></div>').appendTo('#ssb-modal')
 layer.toggleClass('v-large',big);layer.find('strong').first().text(title);layer.find('.v-inner').html(content)
 layer.on('click',e=>{if(e.target===layer[0])vclose()})
 return layer
}
function vclose(){$('#vbox').remove()}
function previewCovers(list){
 $('#ssb-story-list').children('.ssb-book-card,.ssb-list-item').each(function(i){if(list[i]){shelfActions($(this));card33($(this),list[i])}})
 home33()
}
function previewReader(s,options,paged){
 const reader=$('#ssb-story-reader')
 $('#ssb-modal').toggleClass('v-hidden',!state.hudVisible)
 const dark=$('#ssb-modal').attr('data-mode')==='dark'
 const dnLabel=dark?'切换到日间':'切换到夜间'
 $('#ssb-hud-top-edit').before($('<button type="button" id="ssb-hud-daynight-btn" class="ssb-btn ssb-btn-sm">').attr({title:dnLabel,'aria-label':dnLabel}).html(iconSvg(dark?'sun':'moon')))
 const header=reader.find('.ssb-book-header')
 if(prefs.decor&&!paged)header.prepend(art(2,true)).addClass('v-land')
 $('#ssb-hud-top-tag').before(`<button class="ssb-btn ssb-btn-sm" id="ssb-hud-top-bm" title="添加书签">${iconSvg('bookmark')}</button>`)
 $('#ssb-hud-top-edit').after(`<button class="ssb-btn ssb-btn-sm" id="v-read-more" title="阅读工具">•••</button>`)
 $('#ssb-btn-ingest-prompt').after('<button class="ssb-btn ssb-btn-sm" id="ssb-btn-ingest-tpl">转模板</button>')
 $('#ssb-hud-theme-btn span').text('排版')
 $('#ssb-hud-theme-btn').after(`<button type="button" class="ssb-hud-nav-btn" id="ssb-btn-autoscroll">${iconSvg('play')}<span>自动阅读</span></button>`)
 $('#ssb-btn-autoscroll').on('click',()=>{if(state.autoScroll.active)stopAutoScroll();else startAutoScroll()})
 $('#v-read-more').on('click',()=>{
 const view=getSettings().appearance
 vbox('阅读工具',`<div class="v-label">阅读方式</div><div class="v-row">${['滚动','翻页','仿真翻页'].map((x,j)=>vb('mode'+j,x,'',view.readingMode===['scroll','paged','sim-paged'][j]?'ssb-btn-primary':'')).join('')}</div><div class="v-label">滚动速度</div><div class="v-row">${[.5,1,1.5,2,3].map(x=>vb('speed'+x,x+'×','',state.autoScroll.speed===x?'ssb-btn-primary':'')).join('')}</div><div class="v-label">本篇正则</div><select class="ssb-select" id="v-rx">${options}</select><div class="v-label">文章</div><div class="v-row">${vb('tagging','标签','tag')}${vb('raw','复制原文','copy')}${vb('clean','复制精简正文','copy')}${vb('export','导出','download')}${vb('cover','自定义封面','book')}${vb('theme','主题','palette')}${vb('web','网页全屏','maximize')}${vb('float','悬浮窗','float')}</div><input id="v-image" hidden type="file" accept="image/jpeg,image/png,image/webp">`)
 $('#v-rx').after(vb('titles','标题美化'))
 $('#v-rx').on('change',function(){state.readerRegexOverride=this.value;vclose();renderStoriesPanel()})
 $('#v-image').on('change',async function(){let f=this.files[0];if(!f)return
 try{const img=await createImageBitmap(f),canvas=document.createElement('canvas');canvas.width=216;canvas.height=288;const scale=Math.max(216/img.width,288/img.height),w=img.width*scale,h=img.height*scale;canvas.getContext('2d').drawImage(img,(216-w)/2,(288-h)/2,w,h);img.close();s.v3Cover=canvas.toDataURL('image/jpeg',.85);await dbPutStory(s);prefs.cover='custom';writePref('view',prefs);vclose();renderStoriesPanel()}catch{tell('图片无法读取')}})
 })
}
function previewFullscreen(){
 if(state.desktopFullscreen){setDesktopReaderFullscreen('none');return}
 setDesktopReaderFullscreen(document.fullscreenEnabled?'native':'web');toggleReaderHud(false)
}
function viewSettings(){settings33()}
function vact(act,el){
 const s=state.stories.find(t=>t.id===state.selectedStoryId)
 if(act==='close')return vclose()
 if(act==='titles')return options32()
 if(act==='settings')return viewSettings()
 if(act==='tagging'){vclose();openStoryTaggingModal([s.id]);return} if(act==='cover')return $('#v-image').click()
 if(act==='raw'||act==='clean'){copyText(act==='raw'?s.content:getProcessedBody(s,true)).then(ok=>tell(ok?'已复制':'复制失败'));return vclose()}
 if(act==='export'){vclose();return openExportSheet('single',s)}
 if(act==='web'){vclose();setDesktopReaderFullscreen('web');toggleReaderHud(false);return}
 if(act==='float'){vclose();if(state.desktopFullscreen)setDesktopReaderFullscreen(false);if(!floating){state.hallReadingOpen=true;$('#ssb-panel-stories').addClass('mobile-reading')}return host.show(!floating)}
 if(act==='theme'){vclose();return $('#ssb-appearance-btn').click()}
 if(act==='bak'){vclose();return $('#ssb-import-btn').click()}
 if(act==='fav'){state.selectedFilters=state.selectedFilters.includes('__FAV__')?[]:['__FAV__'];vclose();renderStoriesPanel();return}
 if(act.startsWith('speed')){state.autoScroll.speed=+act.slice(5);vclose();tell('自动阅读 '+state.autoScroll.speed+'×');return}
 if(act.startsWith('mode')){stopAutoScroll();getSettings().appearance.readingMode=['scroll','paged','sim-paged'][+act.slice(-1)];saveGlobalSettings();vclose();applyAppearance();renderStoriesPanel();return}
 if(act==='reset'){prefs.rail=348;prefs.composer=390}
 else if(act==='art')prefs.decor=!prefs.decor
 else if(act.startsWith('cover'))prefs.cover=['type','avatar','art','custom'][+act.slice(-1)]
 else if(act==='roomy'||act==='tight')prefs.compact=act==='tight'
 else return libraryAct(act,el)
 applyPrefs();writePref('view',prefs)
 if(state.activeTab==='stories'&&!state.editingStory)renderStoriesPanel()
 viewSettings()
}
function vDivider(node,key){
 const drag=$('<div class="v-divider" title="拖动调整分栏宽度" role="separator" aria-orientation="vertical"></div>').appendTo(node)[0]
 drag.onpointerdown=e=>{e.preventDefault();drag.setPointerCapture(e.pointerId);let a=e.clientX,w=node.getBoundingClientRect().width
 drag.onpointermove=ev=>{prefs[key]=Math.min(innerWidth*.56,Math.max(280,w+ev.clientX-a));applyPrefs()}
 drag.onlostpointercapture=()=>{drag.onpointermove=null;writePref('view',prefs)}
 }
}
function keepPosition(){
 if(state.editingStory||state.activeTab!=='stories'||!state.selectedStoryId)return
 let box=document.querySelector('#ssb-main-scroll-view');if(!box||!box.clientHeight)return
 let top=box.getBoundingClientRect().top+60
 const p=[...box.querySelectorAll('[data-para-idx]')].find(t=>t.getBoundingClientRect().bottom>top)
 if(p)selectedMark={id:state.selectedStoryId,idx:p.dataset.paraIdx,delta:p.getBoundingClientRect().top-top,wasTop:box.scrollTop<3}
}
function revive(){
 clearTimeout(resumeTimer);resumeTimer=setTimeout(()=>{
 const el=document.querySelector('#ssb-main-scroll-view'),m=selectedMark
 if(!el||!m||m.id!==state.selectedStoryId)return
 let p=el.querySelector('[data-para-idx="'+m.idx+'"]')
 if(m.wasTop)el.scrollTop=0
 else if(p)el.scrollTop+=p.getBoundingClientRect().top-el.getBoundingClientRect().top-60-m.delta
 selectedMark=null
 },100)
}
function applySkin(colors){
 let [bg,sheet,fg,accent,border]=colors
 for(let [k,c] of Object.entries({Body:fg,BlurTint:bg,ChatTint:bg,BotMesBlurTint:sheet,Border:border,Quote:accent,Em:accent})){
 let vals=c.match(/[A-Fa-f0-9]{2}/g).map(x=>parseInt(x,16))
 document.documentElement.style.setProperty('--SmartTheme'+k+'Color','rgb('+vals.join(',')+')')
 }
 $('body').css('background-color',bg);$('#chat .mes').css('background-color',sheet)
 if(ready)applyAppearance()
}
async function startPreview(){
  jQuery('.ssb-rx-top-actions').after('<button id="v-rxedit" class="ssb-btn ssb-btn-sm">新建规则 / 测试</button>')
 const modal=$('#ssb-modal')
 document.head.append(document.getElementById('vstyle'))
 setup33();syncBadge()
 $('.ssb-header-actions').prepend(vb('settings','布局','sliders'))
 $('#ssb-header-float-btn').attr('title','切换悬浮窗')
 vDivider($('.ssb-sidebar')[0],'rail');vDivider($('.ssb-composer-section')[0],'composer')
 modal.on('click','[data-v]',function(e){e.preventDefault();e.stopPropagation();vact(this.dataset.v,this)})
 document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&$('#vbox').length){e.stopImmediatePropagation();e.preventDefault();vclose()}
 else if(e.key==='Escape'&&state.editingStory){e.stopImmediatePropagation();$('#ssb-btn-cancel-edit').click()}
 if((e.ctrlKey||e.metaKey)&&e.key==='s'&&($('#v-edit-body').length||state.editingStory)){e.preventDefault();if(state.editingStory)$('#ssb-btn-save-edit').click();else $('[data-v="p-save"]').click()}
 },true)
 window.previewCall=async(k,...p)=>{
 if(k==='skin')applySkin(p[0]);if(k==='remember')keepPosition();if(k==='resume')revive()
 if(k==='role'){previewContext.name2=p[0];previewContext.chat=[];state.lastCapturedHash=''}
 if(k==='reply'){previewContext.chat.push({is_user:true,mes:p[0]},{is_user:false,mes:p[1],extra:{model:'模拟回复'}});if(state.captureEnabled)await captureLatestAssistantMessage(false)}
 if(k==='options')viewSettings()
 if(k==='hidden'){keepPosition();stopAutoScroll();if(state.desktopFullscreen)setDesktopReaderFullscreen('none')}
 if(k==='opacity'){opacity=p[0];applyPrefs()}
 if(k==='visible'){
 floating=p[0];opacity=p[1];applyPrefs()
 if(!$('#ssb-modal-overlay').hasClass('open'))await openModal(state.activeTab)
 else if(state.activeTab==='stories'&&!state.editingStory&&floating){renderStoriesPanel()}
 revive()
 }
 }
 window.addEventListener('resize',()=>{if(state.activeTab==='stories'&&!state.editingStory&&innerWidth>=900&&!$('#ssb-story-reader').children().length)renderStoriesPanel();if(selectedMark)revive()})
 document.addEventListener('pointerdown',e=>{if(e.target.closest('#ssb-header-float-btn,#ssb-btn-immersive-hide,[data-v="float"]'))keepPosition()},true)
 host.skin();applyPrefs();ready=true
 state.selectedStoryId=state.stories[0]?.id||null
 await openModal('stories')
 $('body').addClass('ready')
}
$(document).on('click','.ssb-rx-rule-item .ssb-card-head',function(e){if(!$(e.target).closest('button,label,input').length)$(this).closest('.ssb-rx-rule-item').toggleClass('v-expanded')})
$(document).on('click','#ssb-panel-regex [data-act=edit]',()=>{$('#ssb-panel-regex').addClass('v-rxedit');$('#ssb-rx-name')[0]?.scrollIntoView({block:'center'})})
$(document).on('click','#v-rxedit',()=>{$('#ssb-panel-regex').toggleClass('v-rxedit');$('#v-rxedit').text($('#ssb-panel-regex').hasClass('v-rxedit')?'收起编辑器':'新建规则 / 测试')})



