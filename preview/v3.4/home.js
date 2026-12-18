function setup33(){
 $('#ssb-search-input').attr('placeholder','搜索藏书、角色或标签')
 $('.ssb-shelf-search-row').append('<button id="end33" aria-label="收起搜索">×</button>')
 $('.ssb-header-actions').prepend('<button class="ssb-btn" id="find33" title="搜索与筛选"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg></button>')
 $('#find33,#end33').click(function(){
 const open=this.id==='find33'&&!$('#ssb-modal').hasClass('search33')
 $('#ssb-modal').toggleClass('search33',open)
 if(!open)$('#ssb-search-input').val('').trigger('input')
 else $('#ssb-search-input').focus()
 $('#ssb-story-list').scrollTop(0)
 })
 $('#ssb-story-list').on('pointerdown','.item33',function(e){
 if(e.target.closest('button,input')||e.button!==0||state.batchMode)return
 const id=this.dataset.book
 const timer=setTimeout(()=>{
 state.batchMode=true;state.batchSelectedIds.add(id);renderStoriesPanel()
 },550)
 $(document).one('pointerup pointercancel pointermove',()=>clearTimeout(timer))
 }).on('click','.item33',function(e){
 if(!state.batchMode&&!e.target.closest('button,input,.ssb-card-quick-ops'))record33(this.dataset.book)
 })
 $('#ssb-header-float-btn').attr('title','悬浮窗')
 $('.ssb-header-actions').after('<button id="rail33" title="收起或展开目录">◧</button>')
 $('#rail33').click(()=>$('#ssb-modal').toggleClass('railoff33'))
}
function record33(id){
 const logs=readPref('reads',{});logs[id]=Date.now();writePref('reads',logs)
}
function day33(t){
 const now=new Date(),stamp=new Date(t.timestamp||t.createdAt)
 if(isNaN(+stamp))return ''
 const n=Math.round((now.setHours(0,0,0,0)-stamp.setHours(0,0,0,0))/86400000)
 return n===0?'今天':n===1?'昨天':(stamp.getMonth()+1)+'月'+stamp.getDate()+'日'
}
function card33(el,t){
 const grid=el.hasClass('ssb-book-card'),compact=prefs.compact&&!grid,esc=escapeHtml
 el.addClass('item33').attr('data-book',t.id)
 const ops=el.find('.ssb-card-quick-ops').detach().addClass('buttons33')
 const check=el.find('.ssb-batch-chk').detach()
 const star=$('<div class="ssb-card-quick-ops fav33">').append(ops.find('[data-qact=fav]'))
 const excerpt=extractCleanExcerpt(t.content,65)
 const tags=(t.tags||[]).slice(0,2).map(k=>'<i>'+esc(formatTagDisplay(k))+'</i>').join('')
 el.empty()
 book34(el,t,grid,compact,tags,excerpt)
 ops.find('span').remove()
 ops.add(star).find('button').each(function(){this.setAttribute('aria-label',this.title)})
 el.append(star,ops,check)
 if(t.scrollProgress>0&&prefs.progress)el.append($('<i class="line32">').width(t.scrollProgress*100+'%'))
}
function layout33(mode){
 const a=getSettings().appearance
 a.shelfViewMode=mode==='grid'?'hall':'split'
 prefs.compact=mode==='compact';state.hallReadingOpen=false
 $('#ssb-panel-stories').removeClass('mobile-reading hall-reading')
 $('#ssb-modal').removeClass('railoff33');$('#ssb-story-list').scrollTop(0)
 applyPrefs();writePref('view',prefs);saveGlobalSettings();vclose();renderStoriesPanel()
}
function menu33(){
 const mode=getSettings().appearance.shelfViewMode==='hall'?'grid':prefs.compact?'compact':'list'
 vbox('藏书管理','<div class="v-label">书架布局</div><div class="v-row">'+[['list','典藏列表'],['grid','封面书架'],['compact','紧凑列表']].map(([m,l])=>'<button data-layout="'+m+'" class="ssb-btn '+(mode===m?'ssb-btn-primary':'')+'">'+l+'</button>').join('')+'</div><div class="v-label">管理</div><div class="v-row"><button class="ssb-btn" id="filter33">标签筛选</button><button class="ssb-btn" id="batch33">批量管理</button><button class="ssb-btn" id="import33">导入</button><button class="ssb-btn" id="export33">导出</button>'+vb('bak','数据备份')+'</div><div class="v-label">个性化</div><div class="v-row">'+vb('settings','封面与显示')+vb('titles','标题美化')+vb('theme','主题排版')+'<button class="ssb-btn" id="day33">切换日夜</button><button class="ssb-btn" id="log33">抓取记录</button></div>')
 $('[data-layout]').click(function(){layout33(this.dataset.layout)})
 $('#filter33').click(()=>{vclose();$('#ssb-modal').addClass('search33');$('#ssb-filter-trigger').click()})
 for(const [id,key] of [['batch','toggle-batch'],['import','import-btn'],['export','export-all'],['day','daynight-btn']])$('#'+id+'33').click(()=>{vclose();$('#ssb-'+key).click()})
 $('#log33').click(()=>vbox('最近抓取',readPref('log33',[]).map(t=>'<p>'+escapeHtml(t)+'</p>').join('')||'还没有抓取记录'))
}
function home33(){
 const list=$('#ssb-story-list'),grid=getSettings().appearance.shelfViewMode==='hall'
 const logs=readPref('reads',{}),pool=state.stories.slice().sort((a,b)=>(logs[b.id]||0)-(logs[a.id]||0))
 const s=pool.find(t=>t.id===prefs.pin)||pool[0]
 const fav=state.selectedFilters.includes('__FAV__')
 list.toggleClass('grid33',grid).toggleClass('compact33',!!prefs.compact&&!grid).toggleClass('batch33',state.batchMode)
 const bar=$('<div class="bar33"><button id="all33">全部藏书</button><button id="fav33">收藏</button><button id="grab33">补抓</button><select id="sort33" aria-label="排序"><option value="time">最近收录</option><option value="recent">最近阅读</option><option value="star">收藏优先</option><option value="words">字数最多</option></select><button id="more33" aria-label="更多与布局">•••</button></div>').prependTo(list)
 bar.find(fav?'#fav33':'#all33').addClass('on')
 $('#all33,#fav33').on('click',function(){state.selectedFilters=this.id==='fav33'?['__FAV__']:[];renderStoriesPanel()})
 $('#grab33').click(()=>$('#ssb-manual-capture').click())
 $('#sort33').val(prefs.order||'time').change(function(){prefs.order=this.value;writePref('view',prefs);renderStoriesPanel()})
 $('#more33').click(menu33)
 if(state.batchMode)$('#more33').text('完成').off().click(()=>$('#ssb-toggle-batch').click())
 if(!s||state.batchMode||prefs.noBanner||state.searchQuery||state.selectedFilters.length)return
 const hero=$('<div class="hero33" tabindex="0" role="button">'+art(2,true)+'<div class="kicker33">'+iconSvg('book')+(s.id===prefs.pin?'已置顶':logs[s.id]?'正在读':'最近收录')+'</div><div class="title33">'+escapeHtml(s.title)+'</div><div class="info33">'+escapeHtml([s.character,...(s.tags||[]).slice(0,1).map(formatTagDisplay),s.scrollProgress?Math.round(100*s.scrollProgress)+'%':''].filter(Boolean).join('  ·  '))+'</div><button class="go33">'+(logs[s.id]||s.scrollProgress?'继续阅读':'开始阅读')+'　→</button><button id="recent33" title="最近阅读与置顶">•••</button></div>').prependTo(list)
 function open(t){vclose();list.find('.item33').filter(function(){return this.dataset.book===t.id}).first().click()}
 hero.click(()=>open(s)).keydown(e=>{if(e.target===hero[0]&&e.key==='Enter')open(s)})
 $('#recent33').click(e=>{e.stopPropagation();vbox('最近阅读与置顶','<div id="history33"></div>')
 for(const t of pool.slice(0,12)){
 const line=$('<div class="v-row">').appendTo('#history33')
 $('<button style="flex:1;text-align:left">').text(t.title).appendTo(line).click(()=>open(t))
 $('<button class="ssb-btn">').text(prefs.pin===t.id?'取消置顶':'置顶').appendTo(line).click(()=>{prefs.pin=prefs.pin===t.id?'':t.id;writePref('view',prefs);vclose();renderStoriesPanel()})
 }
 })
}
function settings33(){
 vbox('显示设置','<div class="v-label">书架外观</div><div class="v-row"><button class="ssb-btn" id="layout33">切换书架布局</button>'+vb('reset','重置分栏宽度')+'</div><div class="v-label">书封</div><select class="ssb-select" id="covers33">'+[['minimal','极简图案'],['solid','纯色书封'],['letter','文字书封'],['art','风景插画'],['avatar','角色字印'],['custom','自定义图片（在阅读工具中上传）'],['none','无封面']].map(([k,l])=>'<option value="'+k+'">'+l+'</option>').join('')+'</select>'+[['noBanner','显示续读横幅'],['noSpine','显示书脊'],['words','典藏列表显示字数'],['model','典藏列表显示模型'],['excerpt','典藏列表显示摘要'],['noTags','显示标签'],['progress','显示阅读进度线']].map(([k,l])=>'<label class="check32"><input type="checkbox" data-p33="'+k+'" '+((k.startsWith('no')?!prefs[k]:prefs[k])?'checked':'')+'>'+l+'</label>').join('')+'<div class="v-row">'+vb('titles','标题美化')+vb('theme','主题与排版')+vb('bak','数据备份')+vb('fav','只看收藏')+'</div>')
 $('#layout33').click(menu33);options34()
 const portraits=$('<div class="v-row"><select class="ssb-select" aria-label="选择角色"></select><button class="ssb-btn">上传头像</button><input hidden type="file" accept="image/png,image/jpeg,image/webp"></div>').insertAfter('#covers33')
 for(const who of new Set(state.stories.map(t=>t.character)))portraits.find('select').append(new Option(who,who))
 portraits.find('button').click(()=>portraits.find('input')[0].click())
 portraits.find('input').change(async function(){
  const file=this.files[0],who=portraits.find('select').val()
  if(!who||!file)return
  try{
   const img=await createImageBitmap(file),c=document.createElement('canvas'),k=Math.max(180/img.width,240/img.height)
   c.width=180;c.height=240;c.getContext('2d').drawImage(img,(180-img.width*k)/2,(240-img.height*k)/2,img.width*k,img.height*k);img.close()
   const url=c.toDataURL('image/jpeg',.84)
   writePref('portrait-'+who,url)
   if(readPref('portrait-'+who,'')!==url)throw Error()
   if(!state.editingStory)renderStoriesPanel()
   tell('已更新 '+who+' 的本地头像')
  }catch{tell('无法保存这张图片，请检查文件和浏览器存储空间')}
 })
 $('#covers33 option[value=avatar]').text('角色头像（无图时显示字印）')
 $('#covers33').val(prefs.cover||'minimal').on('change',function(){portraits.toggle(this.value==='avatar')}).trigger('change')
 $('#covers33,[data-p33]').change(function(){
 const k=this.dataset.p33
 if(k)prefs[k]=k.startsWith('no')?!this.checked:this.checked
 else prefs.cover=this.value
 writePref('view',prefs);if(!state.editingStory)renderStoriesPanel()
 })
}
