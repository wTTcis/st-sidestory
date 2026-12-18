
function titlesOf(raw){
 const text=String(raw||'').trim(),hits=new Set()
 function add(s){
  const a=String(s||'').trim().replace(/^[《「“"']+|[》」”"']+$/g,'').trim()
  if(a&&a.length<=70&&!/^(标题|指令标题|主题|正文|内容|要求|注意事项|背景|角色|格式|指令|任务|设定|规则|剧情|约束)$|^(请生成|暂停当前|正文要求|注意事项|请写|请根据)/.test(a))hits.add(a)
 }
 try{const t=JSON.parse(text);if(typeof t?.title==='string')add(t.title)}catch{}
 for(const re of [/^\s*[$＄#*]*\s*【?(?:指令标题|番外标题|标题|名称|title)】?\s*[:：=]\s*(.+)$/gim,/^\s*【(?:指令标题|标题|名称)】\s*(.+)$/gm,/<title>\s*([^<\n]+)<\/title>/gi,/^\s*#{1,6}\s+(.+)$/gm,/^\s*[【《]([^】》\n]+)[】》]\s*$/gm])for(const m of text.matchAll(re))add(m[1])
 return [...hits]
}
function titleAssist(){
 const title=$('#v-edit-title'),body=$('#v-edit-body'),line=$('<div class="title-assist"><small role="status"></small><button type="button">重新识别</button></div>').insertAfter(title.parent())
 const status=line.find('small')
 let last=''
 function scan(force){
  line.find('select').remove()
  const opts=titlesOf(body.val()),locked=title.val()&&title.val()!==last
  if(!opts.length){
   if(!locked&&last){title.val('');last=''}
   status.text(locked?'保留原有标题':force?'未找到明确的标题字段':'粘贴含标题的指令可自动识别')
   return
  }
  if(!locked){last=opts[0];title.val(last);status.text('✓ 已从正文识别')}
  else status.text('保留手动标题')
  if(opts.length>1||locked&&force){
   const select=$('<select class="ssb-select" aria-label="选择识别结果"><option value="">选择标题</option></select>').insertAfter(status)
   for(const t of opts)select.append(new Option(t,t))
   select.on('change',()=>{if(select.val())title.val(select.val()).trigger('input')})
  }
  
 }
 title.on('input',()=>{last='';status.text(title.val()?'手动标题优先':'等待识别')})
 body.on('input',()=>scan(false))
 line.find('button').on('click',()=>{scan(true);if(last)title.trigger('change')})
 scan(false)
}
function syncBadge(){
 const b=$('#ssb-modal-capture-switch'),on=state.captureEnabled
 b.attr({'aria-pressed':String(on),'aria-label':'自动抓取'+(on?'已开启':'已关闭')}).find('.ssb-cap-short').text('自动抓取 '+(on?'开':'关'))
}
let noticeTimer
function banner(text,action,run){
 clearTimeout(noticeTimer)
 $('#cap-note').remove()
 const bar=$('<div id="cap-note" role="status"><strong></strong></div>').appendTo('#ssb-modal')
 bar.find('strong').text(text)
 if(action)$('<button>').text(action).appendTo(bar).on('click',()=>{bar.remove();run()})
 $('<button aria-label="关闭提示">×</button>').appendTo(bar).on('click',()=>bar.remove())
 noticeTimer=setTimeout(()=>bar.remove(),action?6500:2200)
}
function captureNotice(story,manual){writePref('log33',[(manual?'补抓':'自动')+' · '+new Date().toLocaleString()+' · '+story.title,...readPref('log33',[])].slice(0,30));
 banner('✓ '+(manual?'补抓成功':'自动抓取成功')+' · '+story.title,'查看',()=>{
  state.selectedStoryId=story.id;state.hallReadingOpen=true
  $('[data-tab=stories]').click();$('#ssb-panel-stories').addClass('mobile-reading hall-reading');renderStoriesPanel();updateModalReadingClasses()
 })
}
function shelfActions(el){
 const ops=el.find('.ssb-card-quick-ops')
 if(!ops.length)return
 const extra=ops.find('[data-qact=export],[data-qact=tag]').hide()
 const fav=ops.find('[data-qact=fav]').prependTo(ops)
 ops.find('[data-qact=edit]').append('<span>编辑</span>')
 ops.find('[data-qact=del]').append('<span>删除</span>')
 $('<button class="more-action" title="标签与导出">•••</button>').appendTo(ops).on('click',e=>{
  e.stopPropagation()
  vbox('书籍操作','<div class="v-row"><button class="ssb-btn" id="tag31">设置标签</button><button class="ssb-btn" id="out31">导出本篇</button></div>')
  $('#tag31,#out31').on('click',function(){vclose();extra.filter('[data-qact='+(this.id==='tag31'?'tag':'export')+']').click()})
 })
}

