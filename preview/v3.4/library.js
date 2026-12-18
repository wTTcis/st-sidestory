let pIndex=-1,pBatch=false,pChecked=new Set(),pTag='',splitStage,splitSel,splitParts
const pTags=s=>[...new Set(String(s).split(/[,，、\s]+/).map(x=>x.trim()).filter(Boolean))]
function previewPrompts(){
 const cfg=getSettings(),panel=$('#ssb-panel-prompts'),cards=$('#ssb-prompt-cards')
 if(!$('#v-pbar').length){
 cards.before('<div id="v-pbar"></div>')
 $('#ssb-comp-drag-handle').prepend('<button class="ssb-btn ssb-btn-sm" id="v-compdrop" data-v="foldcomp">展开</button>')
 $('.ssb-comp-actions').prepend(vb('preview','预览','book'),vb('copycombo','复制','copy'))
 panel.addClass('v-foldcomp')
 }
 const tags=[...new Set(cfg.prompts.flatMap(p=>Array.isArray(p.tags)?p.tags:[]))]
 if(pTag&&!tags.includes(pTag))pTag=''
 const key=$('#v-pbar')
 key.html(`<div class="v-row"><strong>指令库</strong><select aria-label="按标签筛选" id="v-tagfilter" class="ssb-select"><option value="">全部标签</option>${tags.map(t=>'<option>'+escapeHtml(t)+'</option>').join('')}</select><span style="flex:1"></span>${vb('batch',pBatch?'完成':'批量')}${vb('new','新建','plus','ssb-btn-primary')}</div>`+(pBatch?'<div class="v-row">'+vb('checkall','全选')+vb('mass','批量编辑')+vb('masstag','打标签')+'<span id="v-count"></span></div>':''))
 $('#v-tagfilter').val(pTag).on('change',function(){pTag=this.value;pChecked.clear();renderPromptsPanel()})
 cards.children('.ssb-prompt-lib-card').each(function(i){
 const card=$(this),p=cfg.prompts[i],tags=Array.isArray(p.tags)?p.tags:[]
 card.attr('data-idx',i)
 if(pTag&&!tags.includes(pTag)){card.remove();return}
 card.find('[data-act=edit]').off().attr('data-v','edit').removeAttr('data-act')
 card.off('click','[data-act="edit"]')
 if(pBatch)card.find('.ssb-card-head').prepend($('<input type="checkbox" aria-label="选择此条">').prop('checked',pChecked.has(p.id)).on('change',function(){if(this.checked)pChecked.add(p.id);else pChecked.delete(p.id);$('#v-count').text('已选 '+pChecked.size)}))
 card.find('.ssb-card-title').attr('data-v','edit').css('cursor','pointer')
 const toolbar=card.find('.ssb-prompt-card-toolbar'),code=card.find('.ssb-card-code')
 toolbar.before(code)
 code.attr('data-v','details').attr('title','展开或收起全文')
 if(tags.length)code.before('<div class="v-tags">'+tags.map(t=>'<i>'+escapeHtml(t)+'</i>').join('')+'</div>')
 const left=toolbar.find('.ssb-prompt-card-ops-left')
 left.find('[data-act=fill]').after(toolbar.find('[data-v=edit]'))
 toolbar.append(toolbar.find('[data-act=delete]'));toolbar.find('[data-act=tocomp]').text('组合');toolbar.append(vb('pmore','更多'))
 })
 $('#v-count').text('已选 '+pChecked.size)
}
function promptEdit(idx){
 const cfg=getSettings(),p=cfg.prompts[idx]||{title:'',content:'',tags:[]}
 pIndex=idx
 const key='draft-'+(p.id||'new'),saved=readPref(key,null)
 vbox(p.id?'编辑指令':'新建指令',`<div class="v-peditor">${saved?'<div class="v-row">有未保存草稿 '+vb('prestore','恢复')+vb('pdrop','丢弃')+'</div>':''}<label>指令标题<input id="v-edit-title" class="ssb-input" placeholder="未命名指令"></label><label>标签<input id="v-edit-tags" class="ssb-input" placeholder="多个标签用逗号分隔"></label><textarea class="ssb-textarea" id="v-edit-body" aria-label="指令正文" placeholder="输入指令内容"></textarea><div class="v-row"><span id="v-words"></span><span style="flex:1"></span>${vb('close','返回')}${vb('p-save','保存修改','save','ssb-btn-primary')}</div></div>`,true)
 const put=t=>{$('#v-edit-title').val(t.title);$('#v-edit-tags').val((t.tags||[]).join('，'));$('#v-edit-body').val(t.content);$('#v-words').text(t.content.length+' 字')}
 put(p);titleAssist()
 $('[data-v=prestore]').on('click',function(){put(saved);$(this).parent().remove()})
 $('[data-v=pdrop]').on('click',function(){writePref(key,null);$(this).parent().remove()})
 $('.v-peditor').on('input change','input,textarea',()=>{const t=getPromptEdit();writePref(key,t);$('#v-words').text(t.content.length+' 字')})
 document.getElementById('v-edit-body').focus()
}
function getPromptEdit(){return {title:$('#v-edit-title').val(),content:$('#v-edit-body').val(),tags:pTags($('#v-edit-tags').val())}}
function splitOpen(p,quick){
 splitParts=['','',''];splitSel=[0,0]
 vbox(quick?'快速拆分':'选区拆分',`<div class="v-label">${quick?'按分隔符拆分，留空按空行分段':'选中文字后，指定它在组合台中的位置'}</div>${quick?'<input class="ssb-input" id="v-sep" placeholder="例如 ---">':''}<textarea class="ssb-textarea" rows="7" id="v-src" aria-label="待拆分内容"></textarea><div class="v-row">${quick?vb('autosplit','拆分预览'):['前段','核心','后段'].map((n,i)=>vb('take'+i,'设为'+n)).join('')}</div>${['前段约束','核心剧情','后段约束'].map((s,i)=>`<label class="v-label">${s}<textarea rows="2" class="ssb-textarea" id="v-part${i}"></textarea></label>`).join('')}<div class="v-row">${vb('close','取消')}${vb('applysplit','送入组合台','layers','ssb-btn-primary')}</div>`,true)
 $('#v-src').val(p.content).on('select keyup mouseup touchend',function(){splitSel=[this.selectionStart,this.selectionEnd]})
 if(quick)libraryAct('autosplit')
}
function libraryAct(act,el){
 const cfg=getSettings(),idx=el?$(el).closest('[data-idx]').attr('data-idx'):undefined
 if(idx!==undefined)pIndex=Number(idx)
 const p=cfg.prompts[pIndex],selected=cfg.prompts.filter(t=>pChecked.has(t.id))
 const done=()=>{saveGlobalSettings();vclose();renderPromptsPanel()}
 const unfold=()=>{$('#ssb-panel-prompts').removeClass('v-foldcomp');$('#v-compdrop').text('收起');$('.ssb-composer-section')[0]?.scrollIntoView({block:'nearest'})}
 switch(act){
 case 'foldcomp':$('#ssb-panel-prompts').toggleClass('v-foldcomp');$('#v-compdrop').text($('#ssb-panel-prompts').hasClass('v-foldcomp')?'展开':'收起');break
 case 'preview':vbox('组合预览','<pre class="v-text">'+escapeHtml(buildComposedPromptText()||'组合台为空')+'</pre>'+vb('copycombo','复制组合','copy'));break
 case 'copycombo':copyText(buildComposedPromptText()).then(ok=>tell(ok?'已复制组合':'复制失败'));break
 case 'details':$(el).toggleClass('v-open');break
 case 'pmore':vbox(p.title,'<div class="v-row">'+vb('split','选区拆分')+vb('fast','快速拆分')+vb('ptpl','存为模板')+vb('pout','导出')+vb('pdel','删除','','ssb-btn-danger')+'</div>');break
 case 'ptpl':cfg.templates.unshift({id:'tpl_'+Date.now(),title:p.title,content:p.content});done();tell('已存入通用模板');break
 case 'pout':vclose();$('[data-idx="'+pIndex+'"] [data-act=exp-one]').trigger('click');break
 case 'pdel':if(confirm('删除指令「'+p.title+'」？')){pChecked.delete(p.id);cfg.prompts.splice(pIndex,1);done()}break
 case 'edit':promptEdit(pIndex);break
 case 'new':promptEdit(-1);break
 case 'p-save':{const t=getPromptEdit();if(!t.content.trim())return tell('请先输入内容');if(!t.title.trim())t.title='未命名指令'
 if(p)Object.assign(p,t);else cfg.prompts.unshift({...t,id:'v3_'+Date.now()});writePref('draft-'+(p?.id||'new'),null);pTag='';done();tell('指令已保存');break}
 case 'split':case 'fast':splitOpen(p,act==='fast');break
 case 'autosplit':{let sep=$('#v-sep').val(),text=$('#v-src').val(),parts=text.split(sep||/\n\s*\n/).map(t=>t.trim()).filter(Boolean)
 if(parts.length<3){$('#v-part1').val(text);$('#v-part0,#v-part2').val('');tell('不足三段，可调整分隔符或手动修改');break}
 $('#v-part0').val(parts.shift());$('#v-part2').val(parts.pop());$('#v-part1').val(parts.join('\n\n'));break}
 case 'take0':case 'take1':case 'take2':{let t=$('#v-src').val().slice(...splitSel);if(!t)return tell('请先选中文字');$('#v-part'+act.at(-1)).val(t);break}
 case 'applysplit':{const arr=[0,1,2].map(j=>$('#v-part'+j).val());if(!arr[1].trim())return tell('请指定核心剧情')
 if(cfg.composer.draftCore.trim()&&!confirm('用这三段替换组合台草稿？原指令将保留。'))return
 Object.assign(cfg.composer,{draftPrefix:arr[0],draftCore:arr[1],draftSuffix:arr[2],enablePrefix:!!arr[0],enableSuffix:!!arr[2]});done();unfold();tell('已载入三段内容');break}
 case 'batch':pBatch=!pBatch;pChecked.clear();renderPromptsPanel();break
 case 'checkall':{let all=$('#ssb-prompt-cards input[type=checkbox]'),on=all.filter(':checked').length!==all.length;all.prop('checked',on).trigger('change');break}
 case 'mass':case 'masstag':{
 if(!selected.length)return tell('请先选择指令')
 const tag=act==='masstag'
 vbox((tag?'批量追加标签':'批量替换正文')+' · '+selected.length+' 条',`<input id="v-find" class="ssb-input" placeholder="${tag?'用逗号分隔多个标签':'查找文字'}">${tag?'':'<textarea id="v-to" rows="3" class="ssb-textarea" placeholder="替换内容，留空即删除匹配文字"></textarea>'}<div class="v-row">${vb('checkchanges','预览修改')}${vb('commit','确认修改','','ssb-btn-primary')}</div><pre class="v-text" id="v-summary"></pre>`)
 const diff=()=>{const f=$('#v-find').val(),r=$('#v-to').val()||'';return f.trim()?selected.map(s=>({s,next:tag?[...new Set([...(s.tags||[]),...pTags(f)])]:s.content.split(f).join(r)})).filter(x=>tag||x.s.content!==x.next):[]}
 const commit=$('[data-v=commit]').prop('disabled',true)
 $('#vbox').on('input',()=>commit.prop('disabled',true))
 $('[data-v=checkchanges]').on('click',()=>{let arr=diff();$('#v-summary').text(arr.map(({s,next})=>s.title+'\n'+(tag?next.join('、'):next)).join('\n\n')||'没有匹配内容');commit.prop('disabled',!arr.length)})
 commit.on('click',()=>{const arr=diff();if(arr.some(x=>!tag&&!x.next.trim()))return tell('修改后正文不能为空');arr.forEach(({s,next})=>s[tag?'tags':'content']=next);done();tell('已更新 '+arr.length+' 条指令')});break}
 }
}
$(document).on('click','#ssb-prompt-cards [data-act=tocomp]',()=>{$('#ssb-panel-prompts').removeClass('v-foldcomp');$('#v-compdrop').text('收起')})
