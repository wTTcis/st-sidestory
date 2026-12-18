function order32(list){
 const logs=readPref('reads',{})
 if(prefs.order==='star')list.sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite))
 if(prefs.order==='words')list.sort((a,b)=>b.content.length-a.content.length)
 if(prefs.order==='recent')list.sort((a,b)=>(logs[b.id]||0)-(logs[a.id]||0))
 $('#look32').text(prefs.illustrated?'文艺书架':'简约书架').attr('title',prefs.illustrated?'切换为简约书架':'切换为文艺书架')
 $('#extra32').text(state.batchMode?'完成':'•••')
 $('#ssb-story-list').toggleClass('land32',!!prefs.illustrated)
 return list
}
function options32(){
 vbox('标题美化与阅读','<div class="v-label">篇首标题</div><select class="ssb-select" id="title-mode32"><option value="auto">优先匹配正则</option><option value="default">使用默认标题</option><option value="only">仅显示正则标题</option><option value="hide">隐藏篇首标题</option></select><p class="desc32">优先识别正文首行的标题标记，再匹配书名。按正则分组中的渲染顺序使用第一条有效结果。书架名称和原文保持不变。</p>'+[['noMeta','角色、日期和字数'],['noPrompt','番外指令'],['noSource','识别正文首行标题'],['noArt','默认标题插画']].map(([k,l])=>'<label class="check32"><input type="checkbox" data-opt32="'+k+'" '+(!(k==='noArt'?!prefs.decor:prefs[k])?'checked':'')+'>'+l+'</label>').join('')+'<div class="v-row"><button class="ssb-btn ssb-btn-primary" id="save32">应用</button></div>')
 $('#title-mode32').val(prefs.heading||'auto')
 $('#save32').click(()=>{
  prefs.heading=$('#title-mode32').val()
  $('[data-opt32]').each(function(){if(this.dataset.opt32==='noArt')prefs.decor=this.checked;else prefs[this.dataset.opt32]=!this.checked})
  writePref('view',prefs);vclose();if(!state.editingStory)renderStoriesPanel()
 })
}
function title32(s){
 const src=String(s.content||''),mode=prefs.heading||'auto'
 const first=src.match(/^\s*(<(标题|title|h1|h2)(?:\s+[^>\n]*)?>[^\n]*?<\/\2>|(?:#{1,2}[ \t]+|【标题】|[$＄]?标题[:：])[^\n]+|《[^》\n]+》)[ \t]*(?:\r?\n|$)/i)
 const match=!prefs.noSource&&first
 const plain=x=>String(x||'').replace(/<[^>]+>|^#+\s*|^【标题】|^[$＄]?标题[:：]|[《》\s]/g,'')
 const same=match&&plain(first[1])===plain(s.title)
 const after=match?src.slice(first[0].length):src
 let body=same?after:src
 if(mode==='hide')return {body,hide:true}
 if(mode!=='default'&&state.readerRegexOverride!=='__OFF__'){
 const subtitle=match&&after.match(/^(<(副标题|subtitle)>[^\n]*?<\/\2>)[ \t]*(?:\r?\n|$)/i)
 const sources=match?[first[1]]:[]
 if(subtitle)sources.unshift(first[1]+'\n'+subtitle[1])
 if(s.title&&!sources.includes(s.title))sources.push(s.title)
 const rules=getEffectiveRegexRules().filter(r=>r.mode==='render'&&r.titleScope!=='body')
 const pairs=rules.map(r=>[r.pattern,r.flags,r.replaceString,r.trimStrings,r.name])
  if(getSettings().appearance.useSTNativeRender!==false){
   for(const r of collectSillyTavernRegexScripts(s.character,true)){
    if(r.disabled||!r.findRegex)continue
    const expand=v=>String(v||'').replace(/\{\{char\}\}/gi,()=>s.character||getCtx().name2||'').replace(/\{\{user\}\}/gi,()=>getCtx().name1||'')
    const p=parseRegexLiteral(+r.substituteRegex>0?expand(r.findRegex):r.findRegex)
    pairs.push([p.pattern,p.flags,expand(r.replaceString),r.trimStrings,r.scriptName])
   }
  }
 for(const input of sources){
  for(const [p,f,repl,trim,name] of pairs){
   try{
    if(!p||!repl)continue
    const hit=buildSafeRegex(p,f).exec(input)
    if(!hit?.[0]||(subtitle&&input===sources[0]&&hit[0]!==input))continue
    const html=runSingleRegexRule(input,p,f,repl,trim)
    if(!html.trim()||html===input)continue
    const tpl=document.createElement('template')
    tpl.innerHTML=sanitizeRenderedHtml(html,true)
    const check=tpl.content.cloneNode(true)
    check.querySelectorAll('style,script,template').forEach(el=>el.remove())
    if(!check.textContent.trim())continue
    if(subtitle&&input===sources[0])body=after.slice(subtitle[0].length)
    else if(match&&input===first[1])body=after
    return {body,markup:tpl.content,name}
   }catch{}
  }
 }
 }
 return {body,hide:mode==='only'}
}
function mount32(s,result){
 const reader=$('#ssb-story-reader'),head=reader.find('.ssb-book-header'),title=head.find('.ssb-book-title')
 if(result.markup&&title.length){
  head.addClass('matched32').find('.art').remove()
  const shadow=title.empty()[0].attachShadow({mode:'open'})
  shadow.append(result.markup)
  title.attr('title','标题美化 · '+(result.name||'渲染规则'))
 }else if(result.hide){title.remove();head.find('.art').remove()}
 if(prefs.noMeta)head.find('.ssb-book-sub').remove()
 if(!head.text().trim()&&!result.markup)head.remove()
 const fold=reader.find('.ssb-prompt-fold')
 if(prefs.noPrompt)fold.hide()
 else{
  fold.find('.ssb-fold-ops').appendTo(fold)
  if(prefs.openPrompt)fold.prop('open',true)
  fold.on('toggle',function(){if(this.isConnected){prefs.openPrompt=this.open;writePref('view',prefs)}})
 }
 const hud=reader.find('.ssb-hud-title')
 mount32.observer?.disconnect()
 if(!result.hide&&title.length){
  hud.text('藏书阁')
  mount32.observer=new IntersectionObserver(([entry])=>{
   hud.text(entry.isIntersecting?'藏书阁':s.title)
  },{root:reader.find('#ssb-main-scroll-view,#ssb-main-paged-stage')[0]||null,rootMargin:'-36px 0px 0px 0px'})
  mount32.observer.observe(title[0])
 }
 if(state.hallReadingOpen||$('#ssb-panel-stories').hasClass('mobile-reading')){
  const logs=readPref('reads',{});logs[s.id]=Date.now();writePref('reads',logs)
 }
}

